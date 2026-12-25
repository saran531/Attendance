'use strict';
/* Day-to-day actions: clock in/out, leave, requests, corrections, approvals, rosters, swaps and open shifts. */
const fs = require('fs'), path = require('path');
const { util: CU } = require('../public/core.js');
const { kAdd, toMin, fmtH, fmtD, esc, parts, zoned, dshort, dlong } = CU;
const { need, isDate, isTime, str, uidNew, distM, fmtDist, ipAllowed } = require('./util');

module.exports = function (X) {
  const C = X.C, MODES = ['Office', 'Work from home', 'Client site'], reg = X.reg;
  const D = () => X.D, S = () => X.D.settings;
  const photoPath = (uid, date) => path.join(X.DIRS.photos, uid.replace(/[^A-Za-z0-9]/g, ''), date.replace(/[^0-9-]/g, '') + '.jpg');
  const certPath = (id, ext) => path.join(X.DIRS.certs, String(id).replace(/[^A-Za-z0-9]/g, '') + '.' + ext);
  const lvDates = l => dshort(l.from) + (l.to !== l.from ? ' – ' + dlong(l.to) : ' ' + l.from.slice(0, 4)) + (l.part && l.part !== 'full' ? ' (' + (l.part === 'am' ? 'morning' : 'afternoon') + ')' : '');
  const effVal = (uid, date) => ((D().roster[uid] || {})[date]) || (D().users[uid] || {}).shift || '';
  const expressible = v => v === 'off' || !!C.shiftById(v);
  Object.assign(X, { photoPath, certPath, lvDates });

  // ---------- clock in / out (server time is the official time)
  async function punch(uid, p) {
    const open = C.openRec(uid), t = Date.now(), tz = C.tzOf(uid), s = S();
    if (open) {
      const note = str(p.note, 120);
      await X.tx(async () => {
        const b = (open.breaks || []).find(x => !x.e); if (b) b.e = t;
        if (open.segs && open.segs.length) open.segs[open.segs.length - 1].out = t;
        open.out = t; if (!(open.breaks && open.breaks.length) && open.brk == null) open.brk = p.brk == null || p.brk === '' ? +s.defBreak : Math.min(240, Math.max(0, +p.brk || 0));
        if (note) {
          const existing = String(open.note || '').trim();
          const incoming = note.trim();
          if (!existing) open.note = str(incoming, 120);
          else if (incoming && incoming !== existing) {
            const partsList = existing.split(/\s*·\s*/).map(x => x.trim()).filter(Boolean);
            if (!partsList.includes(incoming)) open.note = str(existing + ' · ' + incoming, 120);
          }
        }
        await X.repos.attendance.upsertDay(uid, open.date, open);
      });
      X.emit('clock.out', { user: uid, name: C.nm(uid), at: t, hours: +C.hoursOf(open, uid).toFixed(2) });
      return { res: 'out', msg: `${p.quick ? C.nm(uid) + ' clocked' : 'Clocked'} out at ${C.hmOf(t, uid)} · ${fmtH(C.hoursOf(open, uid))} h.` };
    }
    const k = C.todayOf(uid), ex = C.recs(uid)[k];
    if (ex && ex.in) {
      if (!s.multiPunch) return { res: 'done', msg: (p.quick ? C.nm(uid) + ' has' : 'You have') + ' already clocked in and out today.' };
      await X.tx(async () => {
        ex.segs = ex.segs && ex.segs.length ? ex.segs : [{ in: ex.in, out: ex.out }]; ex.segs.push({ in: t, out: null }); ex.out = null; if (!(ex.breaks && ex.breaks.length)) ex.brk = 0;
        await X.repos.attendance.upsertDay(uid, k, ex);
      });
      X.emit('clock.in', { user: uid, name: C.nm(uid), at: t, session: ex.segs.length });
      return { res: 'in', msg: `${p.quick ? C.nm(uid) + ' clocked' : 'Clocked'} in again at ${C.hmOf(t, uid)} (session ${ex.segs.length}).` };
    }
    const mode = MODES.includes(p.mode) ? p.mode : 'Office';
    const ipOk = !(s.ipAllow || []).length ? null : ipAllowed(p.ip, s.ipAllow);
    if (s.ipMode === 'require' && mode === 'Office' && ipOk === false) return { res: 'blocked', msg: 'You are not on the office network. Connect to the office Wi-Fi, or choose Work from home or Client site.' };
    if (!p.kiosk && p.req && s.deviceMode === 'require' && X.auth.deviceStatus(p.req, uid) !== 'approved') return { res: 'blocked', msg: 'This device has not been approved yet. Ask an admin to approve it (Admin → Security → Devices).' };
    let geo = null;
    if (s.geo !== 'off') {
      const g = p.geo || {};
      if (typeof g.lat === 'number' && typeof g.lng === 'number' && Math.abs(g.lat) <= 90 && Math.abs(g.lng) <= 180) {
        geo = { lat: +g.lat.toFixed(5), lng: +g.lng.toFixed(5), acc: Math.round(+g.acc || 0) };
        let best = null; (s.offices || []).forEach(o => { const d = distM(geo, o); if (!best || d < best.d) best = { o, d }; });
        if (best) { geo.office = best.o.name; geo.dist = Math.round(best.d); geo.ok = best.d <= +best.o.radius + Math.min(geo.acc, 100); }
        if (s.geo === 'require' && mode === 'Office' && best && !geo.ok) return { res: 'blocked', msg: `You are ${fmtDist(geo.dist)} from ${best.o.name}. Clock in at the office, or choose Work from home or Client site.` };
      } else {
        if (s.geo === 'require' && mode === 'Office') return { res: 'blocked', msg: 'Your location is needed to clock in at the office. Allow location in the browser and try again. ' + str(g.err, 100) };
        geo = { err: str(g.err, 100) || 'No location' };
      }
    }
    let photo = false, photoFail = false, photoMeta = null;
    if (s.selfie && s.selfie !== 'off') {
      const m = typeof p.photo === 'string' && p.photo.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
      if (m && m[1].length < 400000) {
        const f = photoPath(uid, k), buf = Buffer.from(m[1], 'base64');
        fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); photo = true;
        photoMeta = { id: 'ph_' + uid + '_' + k, uid, kind: 'photo', refId: k, date: k, relPath: path.relative(X.DATA, f).replace(/\\/g, '/'), origName: k + '.jpg', mimeType: 'image/jpeg', sizeBytes: buf.length, created: t };
      }
      else if (s.selfie === 'require') return { res: 'blocked', msg: 'A photo is required to clock in. Allow the camera and try again.' };
      else photoFail = true;
    }
    const rec = { date: k, in: t, inMin: parts(t, tz).min, out: null, mode, note: str(p.note, 120), breaks: [], geo, photo, photoFail, ip: p.ip || '' }; if (ipOk != null) rec.ipOk = ipOk;
    rec.lateMin = C.lateMin(rec, uid); rec.late = rec.lateMin > 0;
    await X.tx(async () => {
      (D().days[uid] = D().days[uid] || {})[k] = rec;
      await X.repos.attendance.upsertDay(uid, k, rec);
      if (photoMeta) await X.repos.files.upsert(photoMeta);
    });
    X.emit('clock.in', { user: uid, name: C.nm(uid), at: t, late: rec.late, mode });
    if (rec.late && X.on('lateLimit')) {
      const n = Object.values(C.recs(uid)).filter(r => r.date.slice(0, 7) === k.slice(0, 7) && C.isLate(r, uid)).length;
      if (n === +s.lateLimit) {
        const subj = `${C.nm(uid)} has been late ${n} times this month`;
        await X.sendMail(X.approverEmails(uid), subj, `<p><b>${esc(C.nm(uid))}</b> clocked in late today at ${C.hmOf(t, uid)} (${rec.lateMin} min after the start time). That is <b>${n} late arrivals</b> this month, which reaches the alert level.</p>`, { kind: 'Late limit' });
        await X.notifyMany(X.approverIds(uid), { kind: 'alert', title: subj, body: 'Reached the monthly late-arrival alert level.' });
      }
    }
    return { res: 'in', msg: `${p.quick ? C.nm(uid) + ' clocked' : 'Clocked'} in at ${C.hmOf(t, uid)}${rec.late ? ' (late by ' + rec.lateMin + ' min)' : ''}.` };
  }
  X.punch = punch;
  reg('punch', null, async c => punch(c.uid, { ...c.p, ip: c.ip, req: c.req }));
  reg('break', null, async c => {
    const o = C.openRec(c.uid); need(o, 'You are not clocked in.');
    let ended = false;
    await X.tx(async () => {
      o.breaks = o.breaks || [];
      const b = o.breaks.find(x => !x.e);
      if (b) { b.e = Date.now(); ended = true; } else o.breaks.push({ s: Date.now() });
      await X.repos.attendance.upsertDay(c.uid, o.date, o);
    });
    return { msg: ended ? 'Break ended.' : 'Break started.' };
  });

  // ---------- leave
  function prepCert(id, cert, uid) {
    if (!cert) return { certMeta: null, fileMeta: null };
    const m = typeof cert.data === 'string' && cert.data.match(/^data:(application\/pdf|image\/jpeg|image\/png);base64,([A-Za-z0-9+/=]+)$/);
    need(m, 'Attach a PDF, JPEG or PNG file.');
    const buf = Buffer.from(m[2], 'base64'); need(buf.length <= 3e6, 'The attachment is over 3 MB.');
    const ext = m[1] === 'application/pdf' ? 'pdf' : m[1] === 'image/png' ? 'png' : 'jpg';
    const dest = certPath(id, ext), name = str(cert.name, 80) || 'document.' + ext;
    fs.mkdirSync(X.DIRS.certs, { recursive: true }); fs.writeFileSync(dest, buf);
    return {
      certMeta: { name, ext, size: buf.length },
      fileMeta: uid ? { id: 'ct_' + id, uid, kind: 'cert', refId: id, date: '', relPath: path.relative(X.DATA, dest).replace(/\\/g, '/'), origName: name, mimeType: m[1], sizeBytes: buf.length, created: Date.now() } : null
    };
  }
  const rmCertDisk = l => { if (l && l.cert) { try { fs.unlinkSync(certPath(l.id, l.cert.ext)); } catch (e) { } } };
  const rmCertDb = async l => { if (l && l.cert) await X.repos.files.removeByRef('cert', l.id); };
  function leaveCheck(uid, p, o = {}) {
    const s = S(), today = C.todayOf(uid), kind = str(p.kind, 40), from = p.from, to = p.to || p.from, part = from === to && ['am', 'pm'].includes(p.part) ? p.part : 'full';
    need(C.ltypes().some(t => t.name === kind), 'Unknown leave type.'); need(isDate(from) && isDate(to), 'Pick valid dates.'); need(to >= from, 'End date is before start date.'); need(to <= kAdd(from, 366), 'That range is too long.');
    const t = C.ltOf(kind), nm = C.nm(uid);
    if (!o.override) {
      need(from >= kAdd(today, -31), 'Leave can start up to 31 days in the past. For older dates ask your manager or an admin to add it.');
      const notice = +t.notice || 0; if (notice > 0) need(from >= kAdd(today, notice), `${kind} needs ${notice} day${notice === 1 ? '' : 's'} notice.`);
      const bo = (s.blackouts || []).find(b => b.from <= to && b.to >= from && (!(b.types || []).length || b.types.includes(kind)));
      need(!bo, bo ? `Leave is not allowed from ${dshort(bo.from)} to ${dlong(bo.to)}${bo.reason ? ' (' + bo.reason + ')' : ''}.` : '');
    }
    const l = { id: o.id || uidNew('L'), kind, from, to, part, reason: str(p.reason, 200), created: o.created || Date.now() }, n = C.leaveDays(uid, l, from, to);
    need(n > 0, (o.other ? nm + ' does' : 'You do') + ' not work on those dates.'); if (+t.maxRun > 0) need(n <= +t.maxRun, `${kind} is limited to ${t.maxRun} working days at a time.`);
    need(!C.leavesOf(uid).some(x => x.id !== o.id && x.from <= to && x.to >= from && !['rejected', 'withdrawn'].includes(C.lvStatus(uid, x))), (o.other ? nm + ' already has' : 'You already have') + ' leave on some of those dates.');
    const saved = o.id && (D().leaves[uid] || {})[o.id]; if (saved) delete D().leaves[uid][o.id];
    try { for (const y of new Set([from.slice(0, 4), to.slice(0, 4)])) { const b = C.balance(uid, t, y, true); if (!b.unlimited) { const nd = C.leaveDays(uid, l, y + '-01-01', y + '-12-31'); need(nd <= b.left, `Not enough ${kind.toLowerCase()} in ${y}: ${fmtD(Math.max(0, b.left))} left after pending requests, ${fmtD(nd)} needed.`); } } }
    finally { if (saved) D().leaves[uid][o.id] = saved; }
    if (!o.override && +t.certDays > 0 && n > +t.certDays) need(p.cert || (saved && saved.cert), `${kind} longer than ${t.certDays} day${+t.certDays === 1 ? '' : 's'} needs a supporting document (for example a medical certificate).`);
    return { l, n, t };
  }
  async function leaveCreate(uid, actor, p, auto) {
    const me = D().users[uid], other = actor !== uid, { l, n } = leaveCheck(uid, p, { override: other, other });
    const prepared = p.cert ? prepCert(l.id, p.cert, uid) : { certMeta: null, fileMeta: null };
    if (prepared.certMeta) l.cert = prepared.certMeta; if (other) l.by = actor;
    await X.tx(async () => {
      (D().leaves[uid] = D().leaves[uid] || {})[l.id] = l;
      await X.repos.requests.upsertLeave(uid, l);
      if (prepared.fileMeta) await X.repos.files.upsert(prepared.fileMeta);
      if (auto) {
        const d = { status: 'approved', by: actor, at: Date.now() };
        D().dec[uid] = { ...(D().dec[uid] || {}), ['lv_' + l.id]: d };
        await X.repos.requests.upsertDec(uid, 'lv_' + l.id, d);
      }
      await X.audit(actor, other ? 'Leave added for someone' : 'Leave requested', `${me.name} ${l.kind} ${l.from}${l.to !== l.from ? ' to ' + l.to : ''}${l.part !== 'full' ? ' ' + l.part : ''}`);
    });
    X.emit('leave.requested', { user: uid, name: me.name, kind: l.kind, from: l.from, to: l.to, days: n, auto: !!auto });
    if (!auto) {
      const ids = X.approverIds(uid); await X.notifyMany(ids, { kind: 'approval', title: `Leave request from ${me.name}`, body: `${l.kind} · ${lvDates(l)} · ${fmtD(n)} day${n === 1 ? '' : 's'}`, ref: 'lv_' + l.id });
      if (X.on('newReq')) await X.sendMail(X.approverEmails(uid), `Leave request from ${me.name}`, `<p><b>${esc(me.name)}</b> asked for <b>${esc(l.kind.toLowerCase())}</b>:</p><p style="font-size:16px"><b>${esc(lvDates(l))}</b> · ${fmtD(n)} working day${n === 1 ? '' : 's'}</p>${l.reason ? `<p>Reason: ${esc(l.reason)}</p>` : ''}<p>Approve or reject it in Team → Approvals.</p>`, { kind: 'New request' });
    } else { await X.notify(uid, { kind: 'leave', title: 'Leave added for you', body: `${l.kind} · ${lvDates(l)}`, ref: 'lv_' + l.id }); }
    return { l, n };
  }
  reg('leaveReq', null, async c => { await leaveCreate(c.uid, c.uid, c.p, false); const me = c.me; return { msg: me.manager || X.has(c.uid, 'approve') ? 'Sent for approval.' : 'Saved. You have no manager assigned, so an admin will approve it.' }; });
  reg('leaveFor', 'approve', async c => { const t = c.p.uid; need(t && X.D.users[t] && t !== c.uid && X.canManage(c.uid, t), 'You can only add leave for people you manage.'); const { l } = await leaveCreate(t, c.uid, c.p, c.p.autoApprove !== false); return { msg: `Added ${l.kind.toLowerCase()} for ${C.nm(t)}.` }; });
  reg('leaveEdit', null, async c => {
    const old = (D().leaves[c.uid] || {})[c.p.id]; need(old && C.lvStatus(c.uid, old) === 'pending' && !(D().dec[c.uid] || {})['lv_' + old.id], 'Only pending requests can be edited.');
    const { l, n } = leaveCheck(c.uid, c.p, { id: old.id, created: old.created }); if (old.cert) l.cert = old.cert;
    const prepared = c.p.cert ? prepCert(l.id, c.p.cert, c.uid) : { certMeta: null, fileMeta: null };
    if (prepared.certMeta) l.cert = prepared.certMeta;
    await X.tx(async () => { D().leaves[c.uid][l.id] = l; await X.repos.requests.upsertLeave(c.uid, l); if (c.p.cert) await rmCertDb(old); if (prepared.fileMeta) await X.repos.files.upsert(prepared.fileMeta); await X.audit(c.uid, 'Leave edited', `${c.me.name} ${l.kind} ${l.from}`); });
    if (c.p.cert && old.cert && (!prepared.certMeta || prepared.certMeta.ext !== old.cert.ext)) rmCertDisk(old);
    await X.notifyMany(X.approverIds(c.uid), { kind: 'approval', title: `Updated leave request from ${c.me.name}`, body: `${l.kind} · ${lvDates(l)} · ${fmtD(n)} days`, ref: 'lv_' + l.id }); return { msg: 'Updated.' };
  });
  reg('leaveCancel', null, async c => {
    const l = (D().leaves[c.uid] || {})[c.p.id]; need(l, 'Request not found.'); const st = C.lvStatus(c.uid, l), today = C.todayOf(c.uid);
    need(st === 'pending' || (st === 'approved' && l.from > today), 'Only pending requests, or approved leave that has not started, can be cancelled.');
    await X.tx(async () => {
      delete D().leaves[c.uid][c.p.id]; if (D().dec[c.uid]) delete D().dec[c.uid]['lv_' + c.p.id];
      await rmCertDb(l); await X.repos.requests.deleteLeave(c.uid, c.p.id); await X.repos.requests.deleteDec(c.uid, 'lv_' + c.p.id);
      await X.audit(c.uid, st === 'approved' ? 'Approved leave cancelled' : 'Leave cancelled', `${c.me.name} ${l.kind} ${l.from}`);
    });
    rmCertDisk(l);
    if (st === 'approved') await X.notifyMany(X.approverIds(c.uid), { kind: 'leave', title: `${c.me.name} cancelled approved leave`, body: `${l.kind} · ${lvDates(l)}` }); return {};
  });
  reg('leaveRevoke', 'approve', async c => {
    const t = c.p.uid, l = (D().leaves[t] || {})[c.p.id]; need(l && X.canManage(c.uid, t) && t !== c.uid, 'Not allowed.');
    await X.tx(async () => {
      delete D().leaves[t][c.p.id]; if (D().dec[t]) delete D().dec[t]['lv_' + c.p.id];
      await rmCertDb(l); await X.repos.requests.deleteLeave(t, c.p.id); await X.repos.requests.deleteDec(t, 'lv_' + c.p.id);
      await X.audit(c.uid, 'Leave revoked', `${C.nm(t)} ${l.kind} ${l.from}`);
    });
    rmCertDisk(l);
    await X.notify(t, { kind: 'leave', title: 'Your leave was cancelled by ' + c.me.name, body: `${l.kind} · ${lvDates(l)}` });
    if (X.on('decisions')) await X.sendMail(X.emailOf(t), 'Leave cancelled', `<p>Your leave (<b>${esc(l.kind)} · ${esc(lvDates(l))}</b>) was cancelled by ${esc(c.me.name)}.</p>`, { kind: 'Decision' }); return {};
  });
  reg('leaveCert', null, async c => {
    const t = c.p.uid || c.uid, l = (D().leaves[t] || {})[c.p.id]; need(l && (t === c.uid || (X.has(c.uid, 'approve') && X.canManage(c.uid, t))), 'Not allowed.'); need(c.p.cert, 'Attach a file.');
    const oldCert = l.cert ? { ...l } : null;
    const prepared = prepCert(l.id, c.p.cert, t);
    await X.tx(async () => { await rmCertDb(oldCert); l.cert = prepared.certMeta; await X.repos.requests.upsertLeave(t, l); if (prepared.fileMeta) await X.repos.files.upsert(prepared.fileMeta); });
    if (oldCert && prepared.certMeta && prepared.certMeta.ext !== oldCert.cert.ext) rmCertDisk(oldCert);
    return { msg: 'Attached.' };
  });

  // ---------- attendance corrections and other requests
  const CORR_KINDS = new Set(['missed_in', 'missed_out', 'time', 'status']);
  reg('corrReq', null, async c => {
    const p = c.p, today = C.todayOf(c.uid); need(isDate(p.date) && p.date <= today && p.date >= kAdd(today, -31), 'Pick a date within the last 31 days.'); need(isTime(p.in), 'Enter the in time.'); need(!p.out || isTime(p.out), 'Out time is not valid.');
    const lim = +S().corrLimit || 0; if (lim > 0) need(Object.values(D().corr[c.uid] || {}).filter(x => x.date.slice(0, 7) === p.date.slice(0, 7)).length < lim, `You can ask for at most ${lim} corrections per month.`);
    const id = uidNew('C'), kind = CORR_KINDS.has(p.kind) ? p.kind : 'time';
    const r = { id, date: p.date, in: p.in, out: p.out || '', reason: str(p.reason, 160), created: Date.now() };
    if (kind !== 'time') r.kind = kind;
    need(r.reason, 'Give a reason.');
    const prepared = p.cert ? prepCert(id, p.cert, c.uid) : { certMeta: null, fileMeta: null };
    if (prepared.certMeta) r.cert = prepared.certMeta;
    await X.tx(async () => { (D().corr[c.uid] = D().corr[c.uid] || {})[id] = r; await X.repos.requests.upsertCorr(c.uid, r); if (prepared.fileMeta) await X.repos.files.upsert(prepared.fileMeta); await X.audit(c.uid, 'Correction requested', `${c.me.name} ${r.date} ${r.in}–${r.out || '?'}`); });
    await X.notifyMany(X.approverIds(c.uid), { kind: 'approval', title: `Attendance correction from ${c.me.name}`, body: `${dlong(r.date)} · ${r.in}–${r.out || '?'}`, ref: 'cr_' + id });
    if (X.on('newReq')) await X.sendMail(X.approverEmails(c.uid), `Attendance correction from ${c.me.name}`, `<p><b>${esc(c.me.name)}</b> asked to change their record for <b>${esc(dlong(r.date))}</b> to <b>${esc(r.in)}–${esc(r.out || '?')}</b>.</p><p>Reason: ${esc(r.reason)}</p><p>Approve or reject it in Team → Approvals.</p>`, { kind: 'New request' });
    return { msg: 'Sent to your manager.' };
  });
  reg('corrCancel', null, async c => { const r = (D().corr[c.uid] || {})[c.p.id]; need(r && !C.decOf(c.uid, 'cr_' + c.p.id), 'Only pending requests can be cancelled.'); await X.tx(async () => { await rmCertDb(r); delete D().corr[c.uid][c.p.id]; await X.repos.requests.deleteCorr(c.uid, c.p.id); }); rmCertDisk(r); return {}; });
  reg('reqNew', null, async c => {
    const p = c.p, kind = str(p.kind, 12), today = C.todayOf(c.uid); need(['wfh', 'onduty', 'permission'].includes(kind), 'Unknown request type.');
    const q = { id: uidNew('R'), kind, reason: str(p.reason, 200), created: Date.now() }; need(q.reason, 'Give a reason.');
    if (kind === 'permission') {
      need(isDate(p.date) && p.date >= kAdd(today, -31) && p.date <= kAdd(today, 90), 'Pick a date within the last 31 days or the next 90.'); need(isTime(p.from) && isTime(p.to) && toMin(p.to) > toMin(p.from), 'Enter a start time and a later end time.'); need(toMin(p.to) - toMin(p.from) <= 240, 'Short leave is limited to 4 hours.');
      Object.assign(q, { date: p.date, from: p.from, to: p.to });
    } else {
      need(isDate(p.from) && isDate(p.to || p.from) && (p.to || p.from) >= p.from && (p.to || p.from) <= kAdd(p.from, 30) && p.from >= kAdd(today, -31) && p.from <= kAdd(today, 180), 'Pick valid dates (up to 31 days at a time).'); Object.assign(q, { from: p.from, to: p.to || p.from });
    }
    need(!C.reqsOf(c.uid).some(x => x.kind === kind && !['rejected', 'withdrawn'].includes(C.rqStatus(c.uid, x)) && (kind === 'permission' ? x.date === q.date && toMin(x.from) < toMin(q.to) && toMin(x.to) > toMin(q.from) : x.from <= q.to && x.to >= q.from)), 'You already have a request for that time.');
    const label = { wfh: 'Work from home', onduty: 'On duty', permission: 'Short leave' }[kind], when = kind === 'permission' ? `${dlong(q.date)} ${q.from}–${q.to}` : q.from === q.to ? dlong(q.from) : `${dshort(q.from)} – ${dlong(q.to)}`;
    await X.tx(async () => { (D().reqs[c.uid] = D().reqs[c.uid] || {})[q.id] = q; await X.repos.requests.upsertReq(c.uid, q); await X.audit(c.uid, label + ' requested', `${c.me.name} ${when}`); });
    await X.notifyMany(X.approverIds(c.uid), { kind: 'approval', title: `${label} request from ${c.me.name}`, body: when, ref: 'rq_' + q.id });
    if (X.on('newReq')) await X.sendMail(X.approverEmails(c.uid), `${label} request from ${c.me.name}`, `<p><b>${esc(c.me.name)}</b> asked for <b>${esc(label.toLowerCase())}</b>: ${esc(when)}.</p><p>Reason: ${esc(q.reason)}</p><p>Approve or reject it in Team → Approvals.</p>`, { kind: 'New request' });
    return { msg: 'Sent for approval.' };
  });
  reg('reqCancel', null, async c => { const q = (D().reqs[c.uid] || {})[c.p.id]; need(q && C.rqStatus(c.uid, q) === 'pending', 'Only pending requests can be cancelled.'); await X.tx(async () => { delete D().reqs[c.uid][c.p.id]; await X.repos.requests.deleteReq(c.uid, c.p.id); }); return {}; });

  // ---------- approvals
  async function recalc(t, date) { const r = C.recs(t)[date]; if (r && r.in) { await X.tx(async () => { r.lateMin = C.lateMin(r, t); r.late = r.lateMin > 0; await X.repos.attendance.upsertDay(t, date, r); }); } }
  reg('decide', null, async c => {
    need(X.has(c.uid, 'approve') || X.has(c.uid, 'approve.final'), 'Not allowed.'); const t = c.p.uid, k = String(c.p.key || ''), s = c.p.status; need(['approved', 'rejected'].includes(s), 'Bad decision.');
    need(X.canManage(c.uid, t), 'You can only decide for people you manage.');
    need(t !== c.uid || X.soleAdmin(c.uid), 'You cannot approve or reject your own requests.'); const comment = str(c.p.comment, 200);
    const cur = C.decOf(t, k); need(!(cur && (cur.status === 'approved' || cur.status === 'rejected')), 'Already decided.');
    let what = '', detail = '', stage1 = false;
    if (k.startsWith('lv_')) {
      const l = (D().leaves[t] || {})[k.slice(3)]; need(l, 'Request not found.'); what = 'Leave'; detail = `${l.kind} · ${lvDates(l)}`;
      const L2 = +S().leaveL2Days || 0, n = C.leaveDays(t, l, l.from, l.to);
      if (cur && cur.status === 'pending2') need(X.has(c.uid, 'approve.final'), 'This leave needs final approval from someone who has that permission.');
      stage1 = s === 'approved' && L2 > 0 && n >= L2 && !X.has(c.uid, 'approve.final');
    } else if (k.startsWith('cr_')) {
      const r0 = (D().corr[t] || {})[k.slice(3)]; need(r0, 'Request not found.'); what = 'Correction'; detail = `${dlong(r0.date)} · ${r0.in}–${r0.out || '?'}`;
    } else if (k.startsWith('ot_')) { const r = C.recs(t)[k.slice(3)]; need(r && C.otRaw(r, t) > 0, 'No overtime on that day.'); what = 'Overtime'; detail = `${dlong(r.date)} · ${fmtH(C.otRaw(r, t))} h`; }
    else if (k.startsWith('rq_')) {
      const q = (D().reqs[t] || {})[k.slice(3)]; need(q, 'Request not found.'); what = { wfh: 'Work from home', onduty: 'On-duty', permission: 'Short leave' }[q.kind];
      detail = q.kind === 'permission' ? `${dlong(q.date)} ${q.from}–${q.to}` : `${dshort(q.from)}${q.to !== q.from ? ' – ' + dlong(q.to) : ''}`;
    } else need(false, 'Unknown request.');
    const dec = { status: stage1 ? 'pending2' : s, by: c.uid, at: Date.now(), comment, stage: stage1 ? 1 : cur ? 2 : 1 };
    await X.tx(async () => {
      if (k.startsWith('cr_') && s === 'approved') {
        const r0 = D().corr[t][k.slice(3)], tz = C.tzOf(t), days = (D().days[t] = D().days[t] || {}), r = days[r0.date] || { date: r0.date, mode: 'Office', breaks: [] };
        r.in = zoned(r0.date, toMin(r0.in), tz); r.inMin = toMin(r0.in); delete r.segs; r.out = null;
        if (r0.out) { let o = zoned(r0.date, toMin(r0.out), tz); if (o <= r.in) o += 864e5; r.out = o; }
        r.fixedBy = c.uid; r.fixedAt = Date.now(); r.lateMin = C.lateMin(r, t); r.late = r.lateMin > 0; days[r0.date] = r;
        await X.repos.attendance.upsertDay(t, r0.date, r);
      }
      (D().dec[t] = D().dec[t] || {})[k] = dec;
      await X.repos.requests.upsertDec(t, k, dec);
      if (k.startsWith('rq_')) { const q = D().reqs[t][k.slice(3)]; if (q.kind === 'permission') await recalc(t, q.date); }
      await X.audit(c.uid, `${what} ${stage1 ? 'approved (first level)' : s}`, `${C.nm(t)}: ${detail}${comment ? ' — ' + comment : ''}`);
    });
    if (stage1) {
      const finals = Object.keys(D().users).filter(i => D().users[i].active !== false && X.has(i, 'approve.final') && X.canManage(i, t) && i !== t);
      await X.notifyMany(finals, { kind: 'approval', title: `Final approval needed: ${C.nm(t)}`, body: detail, ref: k });
      if (X.on('newReq')) await X.sendMail(finals.map(X.emailOf).filter(Boolean), `Final approval needed: ${C.nm(t)}`, `<p>${esc(c.me.name)} approved ${esc(detail)} for <b>${esc(C.nm(t))}</b>. Long leave needs a final approval in Team → Approvals.</p>`, { kind: 'New request' });
      return { msg: 'Approved at first level. Waiting for final approval.' };
    }
    X.emit('request.decided', { user: t, name: C.nm(t), what, status: s, detail, by: c.me.name });
    if (t !== c.uid) {
      await X.notify(t, { kind: 'decision', title: `${what} request ${s}`, body: detail + (comment ? ' — ' + comment : ''), ref: k });
      if (X.on('decisions')) await X.sendMail(X.emailOf(t), `${what} request ${s}`, `<p>Your ${esc(what.toLowerCase())} request (<b>${esc(detail)}</b>) was <b>${s}</b> by ${esc(c.me.name)}.</p>${comment ? `<p>Comment: ${esc(comment)}</p>` : ''}`, { kind: 'Decision' });
    }
    return {};
  });

  // ---------- manager tools
  reg('fixOut', 'attendance.edit', async c => {
    need(X.canManage(c.uid, c.p.uid), 'You can only fix records for people you manage.'); const r = C.recs(c.p.uid)[c.p.date]; need(r && r.in && !r.out, 'No open record on that day.'); need(isTime(c.p.time), 'Enter a time.');
    await X.tx(async () => {
      let o = zoned(c.p.date, toMin(c.p.time), C.tzOf(c.p.uid)); const last = r.segs && r.segs.length ? r.segs[r.segs.length - 1] : null, from = last ? last.in : r.in; if (o <= from) o += 864e5; if (last) last.out = o; r.out = o; r.fixedBy = c.uid; r.fixedAt = Date.now();
      await X.repos.attendance.upsertDay(c.p.uid, c.p.date, r); await X.audit(c.uid, 'Missed clock-out fixed', `${C.nm(c.p.uid)} ${c.p.date} out ${c.p.time}`);
    });
    await X.notify(c.p.uid, { kind: 'attendance', title: 'Your missed clock-out was fixed', body: `${dlong(c.p.date)} · out ${c.p.time}` }); return {};
  });
  reg('manualEntry', 'attendance.edit', async c => {
    const p = c.p, t = p.uid, today = C.todayOf(t); need(t && X.D.users[t] && X.canManage(c.uid, t) && t !== c.uid, 'You can only add records for people you manage.'); need(isDate(p.date) && p.date <= today && p.date >= kAdd(today, -92), 'Pick a date within the last 92 days.');
    need(isTime(p.in), 'Enter the in time.'); need(!p.out || isTime(p.out), 'Out time is not valid.'); const tz = C.tzOf(t);
    await X.tx(async () => {
      const r = { ...((D().days[t] || {})[p.date] || {}), date: p.date, breaks: [], mode: MODES.includes(p.mode) ? p.mode : 'Office' };
      delete r.segs; r.in = zoned(p.date, toMin(p.in), tz); r.inMin = toMin(p.in); r.out = null; if (p.out) { let o = zoned(p.date, toMin(p.out), tz); if (o <= r.in) o += 864e5; r.out = o; }
      if (p.brk != null && p.brk !== '') r.brk = Math.min(240, Math.max(0, +p.brk || 0)); else delete r.brk; r.note = str(p.note, 120); r.manual = true; r.fixedBy = c.uid; r.fixedAt = Date.now(); r.lateMin = C.lateMin(r, t); r.late = r.lateMin > 0;
      (D().days[t] = D().days[t] || {})[p.date] = r; await X.repos.attendance.upsertDay(t, p.date, r); await X.audit(c.uid, 'Manual attendance entry', `${C.nm(t)} ${p.date} ${p.in}–${p.out || '?'}`);
    });
    await X.notify(t, { kind: 'attendance', title: 'An attendance entry was added for you', body: `${dlong(p.date)} · ${p.in}–${p.out || '?'}` }); return { msg: 'Saved.' };
  });
  reg('roster', 'roster.manage', async c => {
    need(X.canManage(c.uid, c.p.uid), 'You can only roster people you manage.'); need(isDate(c.p.date), 'Bad date.'); const v = c.p.value || '';
    need(v === '' || v === 'off' || C.shiftById(v), 'Unknown shift.');
    const label = v ? (v === 'off' ? 'Day off' : C.shiftById(v).name) : 'Default';
    await X.tx(async () => {
      const m = (D().roster[c.p.uid] = D().roster[c.p.uid] || {}); if (v) m[c.p.date] = v; else delete m[c.p.date];
      await X.repos.attendance.setRoster(c.p.uid, c.p.date, v); await X.audit(c.uid, 'Roster changed', `${C.nm(c.p.uid)} ${c.p.date}: ${label}`);
    });
    if (c.p.uid !== c.uid) await X.notify(c.p.uid, { kind: 'shift', title: 'Schedule updated', body: `${dlong(c.p.date)}: ${label} (by ${c.me.name})` });
    return {};
  });
  reg('weeklySend', 'reports.view', async c => {
    need(isDate(c.p.from) && isDate(c.p.to), 'Pick a week.'); const to = X.splitMails(c.p.recipients); need(to.length, 'Enter at least one email address.'); need(X.mailReady(), 'Email is not set up on the server yet. Ask whoever hosts the app to add the SMTP settings.');
    const w = C.weekly(C.teamOf(c.uid), c.p.from, c.p.to, X.scopeOf(c.uid) === 'all' ? 'All staff' : 'Team of ' + c.me.name), r = await X.sendMail(to, w.subject, w.html, { raw: true, text: w.text, kind: 'Weekly summary' });
    need(r.ok, 'Sending failed: ' + r.err); await X.audit(c.uid, 'Weekly summary emailed', to.join(', ')); return { msg: 'Sent to ' + to.join(', ') + '.' };
  });
  reg('delegate', 'approve', async c => {
    const p = c.p; if (!p.to) { delete c.me.delegate; await X.tx(async () => { await X.repos.users.upsertUser(c.me); await X.audit(c.uid, 'Delegation cleared', c.me.name); }); return { msg: 'Delegation removed.' }; }
    need(X.D.users[p.to] && p.to !== c.uid && X.D.users[p.to].active !== false, 'Pick a colleague.'); need(isDate(p.from) && isDate(p.until) && p.until >= p.from && p.until <= kAdd(p.from, 120), 'Pick valid dates (up to 120 days).');
    c.me.delegate = { to: p.to, from: p.from, until: p.until };
    await X.tx(async () => { await X.repos.users.upsertUser(c.me); await X.audit(c.uid, 'Approvals delegated', `${c.me.name} → ${C.nm(p.to)} ${p.from}–${p.until}`); });
    await X.notify(p.to, { kind: 'info', title: `${c.me.name} delegated approvals to you`, body: `${dlong(p.from)} – ${dlong(p.until)}` }); return { msg: 'Saved.' };
  });

  // ---------- shift swaps
  reg('swapReq', null, async c => {
    const p = c.p, today = C.todayOf(c.uid), w = X.D.users[p.with]; need(w && w.active !== false && p.with !== c.uid, 'Pick a colleague.'); need(isDate(p.date) && p.date >= today && p.date <= kAdd(today, 60), 'Pick a date in the next 60 days.');
    const a = effVal(c.uid, p.date), b = effVal(p.with, p.date); need(a !== b, 'You are both on the same shift that day.'); need(expressible(a) && expressible(b), 'Swaps work between named shifts and days off. Ask a manager to set up the shifts first.');
    need(!Object.values(D().swaps).some(s => ['asked', 'accepted'].includes(s.status) && s.date === p.date && (s.from === c.uid || s.to === c.uid || s.from === p.with || s.to === p.with)), 'One of you already has a swap for that day.');
    const s = { id: uidNew('W'), date: p.date, from: c.uid, to: p.with, fromVal: a, toVal: b, note: str(p.note, 120), status: 'asked', created: Date.now(), chain: [{ by: c.uid, at: Date.now(), status: 'asked', comment: str(p.note, 120) }] };
    await X.tx(async () => { D().swaps[s.id] = s; await X.repos.attendance.upsertSwap(s); await X.audit(c.uid, 'Swap requested', `${c.me.name} ↔ ${w.name} ${p.date}`); });
    await X.notify(p.with, { kind: 'swap', title: `${c.me.name} asked to swap shifts`, body: `${dlong(p.date)}: you ${a === 'off' ? 'would work' : 'would be off'}`, ref: s.id }); return { msg: 'Sent to ' + w.name + '.' };
  });
  reg('swapAnswer', null, async c => {
    const s = D().swaps[c.p.id]; need(s && s.to === c.uid && s.status === 'asked', 'Request not found.');
    await X.tx(async () => {
      s.status = c.p.accept ? 'accepted' : 'declined'; s.answered = Date.now(); (s.chain = s.chain || []).push({ by: c.uid, at: s.answered, status: s.status, comment: str(c.p.comment, 120) });
      await X.repos.attendance.upsertSwap(s); await X.audit(c.uid, 'Swap ' + s.status, `${C.nm(s.from)} ↔ ${c.me.name} ${s.date}`);
    });
    await X.notify(s.from, { kind: 'swap', title: `${c.me.name} ${c.p.accept ? 'accepted' : 'declined'} your swap`, body: dlong(s.date) });
    if (c.p.accept) await X.notifyMany(X.approverIds(s.from, 'roster.manage'), { kind: 'approval', title: `Shift swap to approve`, body: `${C.nm(s.from)} ↔ ${c.me.name} · ${dlong(s.date)}`, ref: s.id }); return {};
  });
  reg('swapCancel', null, async c => { const s = D().swaps[c.p.id]; need(s && s.from === c.uid && ['asked', 'accepted'].includes(s.status), 'Request not found.'); await X.tx(async () => { s.status = 'withdrawn'; (s.chain = s.chain || []).push({ by: c.uid, at: Date.now(), status: 'withdrawn', comment: str(c.p.comment, 120) }); await X.repos.attendance.upsertSwap(s); await X.audit(c.uid, 'Swap withdrawn', `${c.me.name} ${s.date}`); }); return { msg: 'Request withdrawn.' }; });
  reg('swapDecide', 'roster.manage', async c => {
    const s = D().swaps[c.p.id]; need(s && s.status === 'accepted', 'Only accepted swaps can be decided.'); need(X.canManage(c.uid, s.from) && X.canManage(c.uid, s.to), 'You can only decide swaps for people you manage.'); need(['approved', 'rejected'].includes(c.p.status), 'Bad decision.'); const comment = str(c.p.comment, 200); if (c.p.status === 'rejected' && S().rejectReason) need(comment, 'Give a reason for rejecting.');
    if (c.p.status === 'approved') {
      need(s.date >= C.todayOf(s.from) && effVal(s.from, s.date) === s.fromVal && effVal(s.to, s.date) === s.toVal, 'Their rosters changed since the request. Ask them to request again.');
    }
    await X.tx(async () => {
      if (c.p.status === 'approved') {
        const set = async (u, v) => { const m = (D().roster[u] = D().roster[u] || {}); if (v === (D().users[u].shift || '')) { delete m[s.date]; await X.repos.attendance.setRoster(u, s.date, ''); } else { m[s.date] = v; await X.repos.attendance.setRoster(u, s.date, v); } };
        await set(s.from, s.toVal); await set(s.to, s.fromVal);
      }
      s.status = c.p.status; s.by = c.uid; s.at = Date.now(); s.comment = comment; (s.chain = s.chain || []).push({ by: c.uid, at: s.at, status: s.status, comment });
      await X.repos.attendance.upsertSwap(s);
      await X.audit(c.uid, 'Swap ' + s.status, `${C.nm(s.from)} ↔ ${C.nm(s.to)} ${s.date}${comment ? ' — ' + comment : ''}`);
    });
    await X.notifyMany([s.from, s.to], { kind: 'swap', title: `Shift swap ${s.status}`, body: dlong(s.date) + (comment ? ' — ' + comment : '') }); return {};
  });

  // ---------- open shifts
  reg('openPost', 'roster.manage', async c => {
    const p = c.p, today = C.todayOf(c.uid); need(isDate(p.date) && p.date >= today, 'Pick a date from today on.'); need(C.shiftById(p.shift), 'Pick a shift.'); need(X.D.settings.locs[p.region], 'Pick a location.');
    const o = { id: uidNew('Q'), date: p.date, shift: p.shift, region: p.region, slots: Math.min(20, Math.max(1, +p.slots || 1)), note: str(p.note, 120), by: c.uid, claims: [], assigned: [], status: 'open', created: Date.now() };
    await X.tx(async () => { D().openShifts[o.id] = o; await X.repos.attendance.upsertOpenShift(o); await X.audit(c.uid, 'Open shift posted', `${p.region} ${p.date} ${C.shiftById(p.shift).name}`); });
    await X.notifyMany(Object.values(D().users).filter(u => u.active !== false && u.region === p.region && u.id !== c.uid).map(u => u.id), { kind: 'shift', title: 'Open shift available', body: `${dlong(p.date)} · ${C.shiftById(p.shift).name}`, ref: o.id }); return { msg: 'Posted.' };
  });
  reg('openClaim', null, async c => {
    const o = D().openShifts[c.p.id]; need(o && o.status === 'open', 'That shift is no longer open.'); need(c.me.region === o.region, 'This shift is at another location.'); need(!o.claims.some(x => x.uid === c.uid) && !o.assigned.includes(c.uid), 'You already asked for this shift.');
    need(!C.onLeave(c.uid, o.date), 'You are on leave that day.'); need(effVal(c.uid, o.date) !== o.shift, 'You are already on that shift.');
    await X.tx(async () => { o.claims.push({ uid: c.uid, at: Date.now() }); await X.repos.attendance.upsertOpenShift(o); });
    await X.notifyMany(X.approverIds(c.uid, 'roster.manage'), { kind: 'approval', title: `${c.me.name} wants an open shift`, body: dlong(o.date) + ' · ' + C.shiftById(o.shift).name, ref: o.id }); return { msg: 'Sent. A manager will confirm.' };
  });
  reg('openWithdraw', null, async c => { const o = D().openShifts[c.p.id]; need(o, 'Not found.'); await X.tx(async () => { o.claims = o.claims.filter(x => x.uid !== c.uid); await X.repos.attendance.upsertOpenShift(o); }); return {}; });
  reg('openAssign', 'roster.manage', async c => {
    const o = D().openShifts[c.p.id]; need(o && o.status === 'open', 'That shift is no longer open.'); const t = c.p.uid; need(o.claims.some(x => x.uid === t) && X.canManage(c.uid, t), 'Pick someone who asked and who you manage.');
    await X.tx(async () => {
      (D().roster[t] = D().roster[t] || {})[o.date] = o.shift; await X.repos.attendance.setRoster(t, o.date, o.shift);
      o.assigned.push(t); o.claims = o.claims.filter(x => x.uid !== t); if (o.assigned.length >= o.slots) o.status = 'filled';
      await X.repos.attendance.upsertOpenShift(o);
      await X.audit(c.uid, 'Open shift assigned', `${C.nm(t)} ${o.date}`);
    });
    await X.notify(t, { kind: 'shift', title: 'You got the open shift', body: dlong(o.date) + ' · ' + C.shiftById(o.shift).name }); return {};
  });
  reg('openClose', 'roster.manage', async c => { const o = D().openShifts[c.p.id]; need(o, 'Not found.'); await X.tx(async () => { o.status = 'closed'; await X.repos.attendance.upsertOpenShift(o); }); return {}; });
};
