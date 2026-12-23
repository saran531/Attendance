'use strict';
/* Scheduled emails, escalations, scheduled reports, nightly backup and clean-up. */
const fs = require('fs'), path = require('path');
const { util: CU } = require('../public/core.js');
const { kAdd, dow, toMin, fm, esc, parts, dlong, pad } = CU;
const { need } = require('./util');

module.exports = function (X) {
  const C = X.C, D = () => X.D, S = () => X.D.settings;
  function jobOnce(key, fn) { if (D().mailState[key]) return; D().mailState[key] = Date.now(); X.repos.logs.setJobState(key, D().mailState[key]); Promise.resolve().then(fn).catch(e => console.error('[job]', key, e)); }
  const inWindow = (nowMin, at) => { const a = toMin(at); return nowMin >= a && nowMin < a + 180; };

  function digest(rg, date) {
    const ids = C.activeIds().filter(id => C.regOf(id) === rg);
    const status = id => { const r = C.recs(id)[date]; if (r && r.in) return C.isLate(r, id) ? 'late' : 'in'; if (!C.isWorkday(id, date)) return 'off'; const lv = C.onLeave(id, date); if (lv && !(lv.part && lv.part !== 'full')) return 'leave'; if (C.onDutyOn(id, date) && S().reqCountsPresent !== false) return 'in'; return 'missing'; };
    const st = {}; ids.forEach(id => { st[id] = status(id); });
    const block = team => { const miss = team.filter(i => st[i] === 'missing'), late = team.filter(i => st[i] === 'late'); if (!miss.length && !late.length) return '';
      return (miss.length ? `<h3 style="margin:16px 0 6px">Not clocked in (${miss.length})</h3><ul>${miss.map(i => `<li>${esc(C.nm(i))} · ${esc(C.shiftLabel(i, date))}</li>`).join('')}</ul>` : '')
        + (late.length ? `<h3 style="margin:16px 0 6px">Late today (${late.length})</h3><ul>${late.map(i => { const r = C.recs(i)[date]; return `<li>${esc(C.nm(i))} · in at ${C.hmOf(r.in, i)} (${C.lateMin(r, i)} min late)</li>`; }).join('')}</ul>` : ''); };
    Object.values(D().users).filter(u => u.active !== false && X.has(u.id, 'approve')).forEach(m => {
      const scope = new Set(X.scopeList(m.id)), team = ids.filter(i => scope.has(i)); if (!team.length) return; const b = block(team);
      if (b) X.sendMail(X.emailOf(m.id), `Attendance today (${rg}): ${team.filter(i => st[i] === 'missing').length} not in, ${team.filter(i => st[i] === 'late').length} late`, `<p>${esc(dlong(date))}, as of ${esc(fm(parts(Date.now(), C.tzOfRegion(rg)).min))} ${esc(rg)} time.</p>${b}`, { kind: 'Daily digest' });
    });
    if (X.on('remindStaff')) ids.filter(i => st[i] === 'missing').forEach(i => { X.notify(i, { kind: 'reminder', title: 'You have not clocked in today', body: dlong(date) }); X.sendMail(X.wants(i, 'reminders') ? X.emailOf(i) : '', 'Reminder: you have not clocked in today', `<p>Hi ${esc(D().users[i].name.split(' ')[0])}, we have no clock-in for you today (${esc(dlong(date))}). If you are working, please clock in now. If you are on leave, apply for it in the Leave tab.</p>`, { kind: 'Staff reminder' }); });
  }
  function missedOut(rg, date) {
    C.activeIds().filter(id => C.regOf(id) === rg).forEach(id => { const r = C.recs(id)[date]; if (r && r.in && !r.out && !C.shiftFor(id, date).overnight) { X.notify(id, { kind: 'reminder', title: 'Did you forget to clock out?', body: 'You clocked in at ' + C.hmOf(r.in, id) }); X.sendMail(X.wants(id, 'reminders') ? X.emailOf(id) : '', 'Did you forget to clock out?', `<p>You clocked in today at ${C.hmOf(r.in, id)} and have not clocked out yet. If you have finished, clock out now, or ask your manager to fix the time tomorrow.</p>`, { kind: 'Missed clock-out' }); } });
  }
  function weeklyJob(from, to) {
    const extra = X.splitMails(S().mail.weeklyExtra);
    Object.values(D().users).filter(u => u.active !== false && X.has(u.id, 'reports.view')).forEach(m => { const team = C.teamOf(m.id); if (!team.length || !X.emailOf(m.id)) return; const w = C.weekly(team, from, to, X.scopeOf(m.id) === 'all' ? 'All staff' : 'Team of ' + m.name); X.sendMail(X.emailOf(m.id), w.subject, w.html, { raw: true, text: w.text, kind: 'Weekly summary' }); });
    if (extra.length) { const w = C.weekly(C.activeIds(), from, to, 'All staff'); X.sendMail(extra, w.subject, w.html, { raw: true, text: w.text, kind: 'Weekly summary' }); }
  }
  function monthlyJob(mk) {
    const to = X.splitMails(S().mail.monthlyTo); if (!to.length) return; const ids = C.payrollIds(mk);
    X.sendMail(to, `Payroll attendance export · ${mk}`, `<p>Attached is the attendance payroll export for <b>${esc(mk)}</b> covering ${ids.length} people (including anyone who left this month).</p><p>Payable days = working days + weekday public holidays − loss-of-pay days (unpaid leave, absences, half and short days, late-mark deductions). Check it against your payroll rules before paying.</p>`,
      { kind: 'Monthly payroll', attachments: [{ filename: `payroll-${mk}.csv`, content: '\ufeff' + C.payrollCsv(ids, mk), contentType: 'text/csv' }] });
  }
  /* Requests nobody has answered for a while go to the people who can give final approval. */
  function escalate() {
    const hrs = +S().escalateHours || 0; if (!hrs || !X.on('escalation')) return; const cut = Date.now() - hrs * 3600e3, items = [];
    Object.keys(D().users).forEach(id => {
      C.leavesOf(id).forEach(l => { if (C.lvStatus(id, l) === 'pending' && C.lvStage(id, l) === 1 && l.created < cut) items.push([id, 'lv_' + l.id, `${l.kind} · ${X.lvDates(l)}`]); });
      Object.values(D().corr[id] || {}).forEach(r => { if (!C.decOf(id, 'cr_' + r.id) && r.created < cut) items.push([id, 'cr_' + r.id, `Correction · ${dlong(r.date)}`]); });
      C.reqsOf(id).forEach(q => { if (C.rqStatus(id, q) === 'pending' && q.created < cut) items.push([id, 'rq_' + q.id, `${q.kind} request`]); });
    });
    items.forEach(([id, k, what]) => { const key = 'esc:' + id + ':' + k; if (D().mailState[key]) return; D().mailState[key] = Date.now(); X.repos.logs.setJobState(key, D().mailState[key]); const to = Object.keys(D().users).filter(i => D().users[i].active !== false && i !== id && (X.has(i, 'approve.final') || X.permsOf(i).has('*')) && X.canManage(i, id));
      X.notifyMany(to, { kind: 'approval', title: `Waiting more than ${hrs} hours: ${C.nm(id)}`, body: what, ref: k }); X.sendMail(to.map(X.emailOf).filter(Boolean), `Request waiting: ${C.nm(id)}`, `<p>${esc(C.nm(id))}'s request (<b>${esc(what)}</b>) has had no answer for more than ${hrs} hours.</p>`, { kind: 'Escalation' }); });
  }
  function scheduledReports(nowMs) {
    Object.values(D().reports).forEach(r => {
      const sc = r.schedule; if (!sc || !sc.on) return; const o = D().users[r.owner]; if (!o || o.active === false) return; const p = parts(nowMs, C.tzOf(o.id));
      if (sc.freq === 'weekly' && dow(p.date) !== sc.dow) return; if (sc.freq === 'monthly' && +p.date.slice(8) !== sc.dom) return; if (!inWindow(p.min, sc.at)) return;
      jobOnce(`rep:${r.id}:${p.date}`, async () => { const f = X.reportFile(r.owner, r.spec, sc.fmt); await X.sendMail(X.splitMails(sc.to), `${r.name} · ${f.rep.from} to ${f.rep.to}`, `<p>Attached is the scheduled report <b>${esc(r.name)}</b> (${esc(f.rep.title)}, ${esc(f.rep.from)} to ${esc(f.rep.to)}), ${f.rep.rows.length} rows.</p>`, { kind: 'Scheduled report', attachments: [{ filename: f.name, content: f.buf, contentType: f.mime }] }); });
    });
  }
  async function maintenance(date) {
    const out = { backup: '', photosRemoved: 0, retention: {} }, cut = kAdd(date, -(+S().photoDays || 30));
    try { fs.readdirSync(X.DIRS.photos).forEach(d => { const dir = path.join(X.DIRS.photos, d); fs.readdirSync(dir).forEach(f => { if (f.slice(0, 10) < cut) { fs.unlinkSync(path.join(dir, f)); out.photosRemoved++; } }); }); } catch (e) { console.error('[photos]', e.message); }
    try { out.backup = await X.writeBackup(date); } catch (e) { out.backupError = e.message; console.error('[backup]', e.message); }
    const old = Date.now() - 70 * 864e5;
    const R = S().retention || {};
    X.tx(() => {
      X.repos.files.removePhotosBefore(cut);
      Object.keys(D().mailState).forEach(k => { if (D().mailState[k] < old) delete D().mailState[k]; });
      X.repos.logs.pruneJobStateBefore(old);
      if (R.auditDays > 0) { const c = Date.now() - R.auditDays * 864e5, n = D().audit.length; D().audit = D().audit.filter(a => a.at >= c); X.repos.logs.pruneAuditBefore(c); out.retention.audit = n - D().audit.length; }
      if (R.mailDays > 0) { const c = Date.now() - R.mailDays * 864e5, n = D().mailLog.length; D().mailLog = D().mailLog.filter(a => a.at >= c); X.repos.logs.pruneMailBefore(c); out.retention.mail = n - D().mailLog.length; }
      if (R.attendanceYears > 0) { const c = kAdd(date, -Math.round(R.attendanceYears * 365)); let n = 0; Object.values(D().days).forEach(m => Object.keys(m).forEach(k => { if (k < c) { delete m[k]; n++; } })); X.repos.attendance.deleteDaysBefore(c); out.retention.attendance = n; }
      Object.values(D().users).forEach(u => { if (u.active !== false && u.exitDate && u.exitDate < C.todayOf(u.id)) { u.active = false; X.repos.users.upsertUser(u); X.auth.dropSessionsOf(u.id); X.audit('', 'Left on last working day', u.name); } });
      Object.keys(D().devices).forEach(k => { const d = D().devices[k]; if (d.kind === 'user' && d.status !== 'approved' && Date.now() - d.last > 400 * 864e5) { delete D().devices[k]; X.repos.users.deleteDevice(k); } });
      Object.keys(D().announce).forEach(k => { const a = D().announce[k]; if (a.until && a.until < kAdd(date, -30)) { delete D().announce[k]; X.repos.logs.deleteAnnouncement(k); } });
      X.auth.pruneSessions();
    });
    return out;
  }
  function tick() {
    if (!Object.keys(D().users).length) return; const M = S().mail || {}, nowMs = Date.now();
    [...new Set(C.activeIds().map(C.regOf).filter(Boolean))].forEach(rg => { const p = parts(nowMs, C.tzOfRegion(rg));
      if (M.digest && inWindow(p.min, M.digestAt)) jobOnce(`digest:${rg}:${p.date}`, () => digest(rg, p.date));
      if (M.missedOut && inWindow(p.min, M.missedOutAt)) jobOnce(`missed:${rg}:${p.date}`, () => missedOut(rg, p.date)); });
    const o = parts(nowMs, S().tz || 'UTC'); jobOnce('maint:' + o.date, () => maintenance(o.date));
    if (M.weekly && dow(o.date) === 1 && inWindow(o.min, M.weeklyAt)) jobOnce('weekly:' + o.date, () => weeklyJob(kAdd(o.date, -7), kAdd(o.date, -1)));
    if (M.monthly && o.date.endsWith('-01') && inWindow(o.min, M.weeklyAt)) { const pm = kAdd(o.date, -1).slice(0, 7); jobOnce('monthly:' + pm, () => monthlyJob(pm)); }
    if (o.min % 10 === 0 || !X._escDone) { X._escDone = true; escalate(); } scheduledReports(nowMs);
  }
  X.reg('runMaintenance', 'data.manage', async c => {
    try { X.backup.requireBackupPassphrase(X.ENV); } catch (e) { throw new X.U.UserErr(e.message); }
    const r = await maintenance(C.todayOf());
    need(!r.backupError, 'Backup failed: ' + r.backupError);
    X.audit(c.uid, 'Maintenance run now', JSON.stringify(r).slice(0, 200));
    return { msg: 'Encrypted backup written (' + r.backup + ') and clean-up done.', data: r };
  });
  X.jobs = { tick, maintenance, digest, weeklyJob, monthlyJob, escalate, scheduledReports, jobOnce };
  need(true); void pad;
};
