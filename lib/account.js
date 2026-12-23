'use strict';
/* Account actions: my details, password, two-step sign-in, sessions, notifications, announcements and personal data export. */
const { util: CU } = require('../public/core.js');
const { kAdd } = CU;
const { need, isDate, str, uidNew, isEmail, sha } = require('./util');

module.exports = function (X) {
  const reg = X.reg, A = X.auth, D = () => X.D;
  const LANGS = ['en', 'ms', 'hi', 'ta'];

  /* Everything stored about one person, for their own download or an admin's data-access request. */
  function exportUser(t) {
    const u = { ...D().users[t] }; ['hash', 'salt', 'algo', 'tfa', 'tfaPending'].forEach(k => delete u[k]);
    return { exportedAt: new Date().toISOString(), profile: u, attendance: D().days[t] || {}, leave: D().leaves[t] || {}, corrections: D().corr[t] || {}, requests: D().reqs[t] || {}, decisions: D().dec[t] || {}, roster: D().roster[t] || {},
      notifications: D().notes[t] || [], devices: Object.values(D().devices).filter(d => d.uid === t).map(d => ({ label: d.label, first: d.first, last: d.last, status: d.status })), activity: D().audit.filter(a => a.by === t).slice(-500) };
  }
  X.exportUser = exportUser;

  reg('me', null, async c => { const p = c.p; need(!p.email || isEmail(str(p.email, 80)), 'That email address is not valid.'); X.tx(() => { Object.assign(c.me, { email: str(p.email, 80), phone: str(p.phone, 30), emergency: str(p.emergency, 80), lang: LANGS.includes(p.lang) ? p.lang : 'en' }); X.repos.users.upsertUser(c.me); }); return { msg: 'Saved.' }; });
  reg('pw', null, async c => {
    need(await A.checkPw(c.me, c.p.old), 'Current password is wrong.'); const e = A.pwCheck(c.p.new); need(!e, e); need(c.p.new !== c.p.old, 'Choose a different password.');
    const wasMust = !!c.me.mustChange;
    const uNext = { ...c.me }; await A.setPw(uNext, c.p.new); delete uNext.mustChange;
    X.tx(() => { Object.assign(c.me, uNext); delete c.me.mustChange; X.repos.users.upsertUser(c.me); A.dropSessionsOf(c.uid, c.sess && c.sess.key); X.audit(c.uid, wasMust ? 'First-time password set' : 'Password changed', c.me.name); });
    if (wasMust) X.notify(c.uid, { kind: 'info', title: 'Password updated on first sign-in', body: 'Your account is now active across the portal.' });
    return { msg: 'Password updated. Other devices were signed out.' };
  });

  // ---------- two-step sign-in
  reg('tfaSetup', null, async c => {
    need(!(c.me.tfa && c.me.tfa.on), 'Two-step sign-in is already on.'); const secret = A.newSecret();
    X.tx(() => { c.me.tfaPending = { secret, at: Date.now() }; X.repos.users.upsertUser(c.me); });
    const issuer = encodeURIComponent(D().settings.org || 'Attendance');
    return { data: { secret, uri: `otpauth://totp/${issuer}:${encodeURIComponent(c.me.username)}?secret=${secret}&issuer=${issuer}&digits=6&period=30` } };
  });
  reg('tfaEnable', null, async c => {
    const pend = c.me.tfaPending; need(pend && Date.now() - pend.at < 15 * 6e4, 'Start the setup again.'); need(require('./util').totpOk(pend.secret, c.p.code), 'That code is not right. Check the time on your phone and try again.');
    const codes = A.recoveryCodes();
    X.tx(() => { c.me.tfa = { secret: pend.secret, on: true, rec: codes.map(x => sha(x)), at: Date.now() }; delete c.me.tfaPending; delete c.me.mustTfa; X.repos.users.upsertUser(c.me); X.audit(c.uid, 'Two-step sign-in on', c.me.name); });
    return { msg: 'Two-step sign-in is on. Save your recovery codes now: they are shown only once.', data: { codes } };
  });
  reg('tfaDisable', null, async c => {
    need(c.me.tfa && c.me.tfa.on, 'Two-step sign-in is not on.'); need(!A.needTfaSetup({ ...c.me, tfa: null }), 'Your organisation requires two-step sign-in.'); need(await A.checkPw(c.me, c.p.password), 'Password is wrong.');
    X.tx(() => { delete c.me.tfa; X.repos.users.upsertUser(c.me); X.audit(c.uid, 'Two-step sign-in off', c.me.name); });
    return { msg: 'Two-step sign-in is off.' };
  });
  reg('tfaReset', 'people.edit', async c => {
    const u = D().users[c.p.id]; need(u && X.canManage(c.uid, u.id), 'Not found.');
    need(u.role !== 'admin' || X.permsOf(c.uid).has('*'), 'Only a full administrator can reset an administrator.');
    X.tx(() => { delete u.tfa; delete u.tfaPending; X.repos.users.upsertUser(u); A.dropSessionsOf(u.id); X.audit(c.uid, 'Two-step sign-in reset', u.name); });
    return { msg: 'Reset. They can set it up again.' };
  });
  reg('sessionRevoke', null, async c => { A.revokeSession(c.uid, str(c.p.id, 20)); return {}; });
  reg('sessionRevokeOthers', null, async c => { A.dropSessionsOf(c.uid, c.sess && c.sess.key); X.audit(c.uid, 'Other sessions signed out', c.me.name); return { msg: 'Signed out of other devices.' }; });

  // ---------- notifications and announcements
  reg('notifRead', null, async c => { X.tx(() => { const a = D().notes[c.uid] || []; a.forEach(n => { if (c.p.all || n.id === c.p.id) n.read = true; }); X.repos.logs.syncUserNotifications(c.uid, a); }); return {}; });
  reg('notifClear', null, async c => { X.tx(() => { D().notes[c.uid] = []; X.repos.logs.deleteUserNotifications(c.uid); }); return {}; });
  reg('announcePost', 'announce.manage', async c => {
    const p = c.p, title = str(p.title, 100), body = str(p.body, 1000); need(title && body, 'Enter a title and message.'); need(!p.until || isDate(p.until), 'Pick a valid end date.');
    const aud = {}; if (p.dept) aud.dept = str(p.dept, 40); if (p.region) { need(D().settings.locs[p.region], 'Unknown location.'); aud.region = p.region; }
    const a = { id: uidNew('A'), title, body, until: p.until || '', audience: aud, by: c.uid, created: Date.now() };
    X.tx(() => { D().announce[a.id] = a; X.repos.logs.upsertAnnouncement(a); X.audit(c.uid, 'Announcement posted', title); });
    const to = Object.values(D().users).filter(u => u.active !== false && (!aud.dept || u.dept === aud.dept) && (!aud.region || u.region === aud.region) && u.id !== c.uid).map(u => u.id); X.notifyMany(to, { kind: 'announce', title, body: body.slice(0, 200), ref: a.id });
    if (p.email && X.mailReady()) X.sendMail(to.filter(i => X.wants(i, 'announcements')).map(X.emailOf).filter(Boolean), title, `<p>${require('../public/core.js').util.esc(body).replace(/\n/g, '<br>')}</p>`, { kind: 'Announcement' }); return { msg: 'Posted.' };
  });
  reg('announceDel', 'announce.manage', async c => { need(D().announce[c.p.id], 'Not found.'); X.tx(() => { delete D().announce[c.p.id]; X.repos.logs.deleteAnnouncement(c.p.id); }); return {}; });
  /* Employee document upload: a person can link their own documents (same https-link model as HR's docAdd, but only ever on their own record). */
reg('docAddSelf', null, async c => {
  const name = str(c.p.name, 60), url = str(c.p.url, 400); need(name, 'Give the document a name.'); need(!url || /^https:\/\//.test(url), 'Links must start with https://');
  c.me.docs = c.me.docs || []; need(c.me.docs.length < 50, 'Too many documents.');
  X.tx(() => { c.me.docs.push({ name, url, by: c.uid, at: Date.now() }); X.repos.users.upsertUser(c.me); X.audit(c.uid, 'Document linked (self)', name); });
  return { msg: 'Document added.' };
});
reg('docDelSelf', null, async c => { need(c.me.docs && c.me.docs[+c.p.i], 'Not found.'); X.tx(() => { c.me.docs.splice(+c.p.i, 1); X.repos.users.upsertUser(c.me); X.audit(c.uid, 'Document removed (self)', c.me.name); }); return {}; });
reg('myData', null, async c => { X.audit(c.uid, 'Own data downloaded', c.me.name); X.saveSoon(); return { data: exportUser(c.uid) }; });
  reg('userData', 'people.manage', async c => { need(D().users[c.p.id], 'Not found.'); X.audit(c.uid, 'Person data exported', D().users[c.p.id].name); X.saveSoon(); return { data: exportUser(c.p.id) }; });
  void kAdd;
};
