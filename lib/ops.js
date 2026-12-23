'use strict';
/* Operations layer. Loaded last so it can wrap and extend the earlier modules.
   - approvals with a full decision history, configurable levels, bulk decisions and rejection reasons (replaces work.js "decide")
   - withdrawn requests that stay on record (replaces the delete-on-cancel actions)
   - original attendance records preserved whenever a record is corrected
   - payroll periods: prepare, verify, lock (with a frozen snapshot) and unlock with a reason
   - onboarding, offboarding, invitations, departments, shift editing, notification preferences
   - overtime and comp-off requests */
const crypto = require('crypto');
const { util: CU } = require('../public/core.js');
const { kAdd, monthEnd, dlong, dshort, fmtD, fmtH, esc, zoned, toMin } = CU;
const { need, isDate, isTime, str, num, uidNew, isEmail } = require('./util');

module.exports = function (X) {
  const C = X.C, A = X.auth, reg = X.reg, D = () => X.D, S = () => X.D.settings;
  const r2 = v => Math.round((+v || 0) * 100) / 100;
  const tempPw = () => crypto.randomBytes(9).toString('base64').replace(/[^A-Za-z0-9]/g, 'x').slice(0, 12) + 'a1';

  // ---------- period lock helpers
  const months = (from, to) => { const out = []; for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = kAdd(m + '-01', 32).slice(0, 7)) out.push(m); return out; };
  const lockedMonth = (from, to) => months(from, to || from).find(m => (D().payroll[m] || {}).status === 'locked') || '';
  const assertOpen = (from, to) => { const m = lockedMonth(from, to); need(!m, `Attendance for ${m} is finalized. Ask HR to unlock that month first.`); };
  Object.assign(X, { lockedMonth, assertOpen });
  X.wants = (uid, cat) => { const u = D().users[uid]; return !(u && u.prefs && u.prefs.mail && u.prefs.mail[cat] === false); };

  /* Wrap an existing action: pre() runs before it (and may throw), post() after it. */
  const hook = (name, pre, post) => {
    const h = X.actions[name]; if (!h) return;
    X.actions[name] = { perm: h.perm, fn: async c => { const ctx = pre ? await pre(c) : undefined; const r = await h.fn(c); if (post) await post(c, r, ctx); return r; } };
  };
  const snap = (rec, why, by) => ({ at: Date.now(), by, why, in: rec.in, out: rec.out, inMin: rec.inMin, brk: rec.brk, mode: rec.mode, note: rec.note, segs: rec.segs ? rec.segs.map(s => ({ ...s })) : undefined, breaks: rec.breaks ? rec.breaks.map(b => ({ ...b })) : undefined });
  const pushHist = (uid, date, s) => { const rec = (D().days[uid] || {})[date]; if (rec) { X.tx(() => { rec.hist = [...(rec.hist || []), s].slice(-20); X.repos.attendance.upsertDay(uid, date, rec); }); } };

  // ---------- only a full administrator creates HR accounts (HR can create employees and managers)
  const baseOf = p => (p.roleId && D().roles[p.roleId] ? D().roles[p.roleId].base : p.role);
  const noHrByHr = (c, base) => need(base !== 'hr' || X.permsOf(c.uid).has('*'), 'Only an administrator can create HR accounts.');
  hook('addUser', c => noHrByHr(c, baseOf(c.p)));
  hook('updUser', c => { const u = D().users[c.p.id]; if (u && u.role !== 'hr') noHrByHr(c, baseOf({ role: c.p.role === undefined ? u.role : c.p.role, roleId: c.p.roleId === undefined ? u.roleId : c.p.roleId })); });
  hook('usersImport', c => { if (!X.permsOf(c.uid).has('*') && (c.p.rows || []).some(r => Array.isArray(r) && String(r[6] || '').toLowerCase() === 'hr')) need(false, 'Only an administrator can import HR accounts.'); });

  // ---------- period locks on every action that changes a month's attendance
  ['leaveReq', 'leaveFor', 'leaveEdit'].forEach(n => hook(n, c => { if (isDate(c.p.from)) assertOpen(c.p.from, isDate(c.p.to) ? c.p.to : c.p.from); }));
  hook('corrReq', c => { if (isDate(c.p.date)) assertOpen(c.p.date); });
  hook('reqNew', c => { const p = c.p, a = p.kind === 'permission' ? p.date : p.from; if (isDate(a)) assertOpen(a, p.kind !== 'permission' && isDate(p.to) ? p.to : a); });
  hook('roster', c => { if (isDate(c.p.date)) assertOpen(c.p.date); });
  hook('swapDecide', c => { const s = D().swaps[c.p.id]; if (s) assertOpen(s.date); });
  hook('openAssign', c => { const o = D().openShifts[c.p.id]; if (o) assertOpen(o.date); });

  // ---------- keep the original record whenever a manager changes one
  ['fixOut', 'manualEntry'].forEach(n => hook(n, c => {
    if (isDate(c.p.date)) assertOpen(c.p.date); const r = (C.recs(c.p.uid) || {})[c.p.date];
    return r && r.in ? snap(r, n === 'fixOut' ? 'Missed clock-out fixed' : 'Manual entry replaced the record', c.uid) : null;
  }, (c, r, s) => { if (s) pushHist(c.p.uid, c.p.date, s); }));

  // ---------- break limit: flag long breaks to the approvers
  hook('punch', c => C.openRec(c.uid) || null, (c, r, open) => {
    const mx = +S().maxBreak || 0; if (!open || !mx || !r || r.res !== 'out' || !(open.breaks || []).length) return; const m = C.breakMin(open, c.uid);
    if (m > mx) { X.tx(() => { open.breakOver = Math.round(m - mx); X.repos.attendance.upsertDay(c.uid, open.date, open); }); X.notifyMany(X.approverIds(c.uid), { kind: 'alert', title: `${c.me.name} went over the break limit`, body: `${Math.round(m)} min taken, limit ${mx} min` }); }
  });

  // ---------- withdrawn requests stay on record
  const setDec = (u, k, d) => { (D().dec[u] = D().dec[u] || {})[k] = d; X.repos.requests.upsertDec(u, k, d); };
  const withdrawn = (uid, key, by, comment) => { const prev = C.decOf(uid, key); setDec(uid, key, { status: 'withdrawn', by, at: Date.now(), comment, prev: prev ? { status: prev.status, by: prev.by, at: prev.at } : undefined, chain: [...((prev && prev.chain) || []), { by, at: Date.now(), status: 'withdrawn' }] }); };
  reg('leaveCancel', null, async c => {
    const l = (D().leaves[c.uid] || {})[c.p.id]; need(l, 'Request not found.'); const st = C.lvStatus(c.uid, l), today = C.todayOf(c.uid);
    need(st === 'pending' || (st === 'approved' && l.from > today), 'Only pending requests, or approved leave that has not started, can be withdrawn.'); assertOpen(l.from, l.to);
    X.tx(() => { withdrawn(c.uid, 'lv_' + l.id, c.uid, str(c.p.comment, 200)); X.audit(c.uid, st === 'approved' ? 'Approved leave withdrawn' : 'Leave withdrawn', `${c.me.name} ${l.kind} ${l.from}`); });
    if (st === 'approved') X.notifyMany(X.approverIds(c.uid), { kind: 'leave', title: `${c.me.name} withdrew approved leave`, body: `${l.kind} · ${X.lvDates(l)}` }); return { msg: 'Request withdrawn.' };
  });
  reg('corrCancel', null, async c => {
    const r = (D().corr[c.uid] || {})[c.p.id], d = r && C.decOf(c.uid, 'cr_' + r.id); need(r && (!d || d.status === 'pending2'), 'Only pending requests can be withdrawn.'); assertOpen(r.date);
    X.tx(() => { withdrawn(c.uid, 'cr_' + r.id, c.uid, ''); X.audit(c.uid, 'Correction withdrawn', `${c.me.name} ${r.date}`); }); return { msg: 'Request withdrawn.' };
  });
  reg('reqCancel', null, async c => {
    const q = (D().reqs[c.uid] || {})[c.p.id]; need(q && ['pending', 'pending2'].includes(C.rqStatus(c.uid, q)), 'Only pending requests can be withdrawn.'); assertOpen(q.kind === 'permission' ? q.date : q.from, q.kind === 'permission' ? q.date : q.to);
    X.tx(() => { withdrawn(c.uid, 'rq_' + q.id, c.uid, ''); X.audit(c.uid, 'Request withdrawn', `${c.me.name} ${q.kind}`); }); return { msg: 'Request withdrawn.' };
  });
  reg('leaveRevoke', 'approve', async c => {
    const t = c.p.uid, l = (D().leaves[t] || {})[c.p.id]; need(l && X.canManage(c.uid, t) && t !== c.uid, 'Not allowed.'); assertOpen(l.from, l.to);
    const prev = C.decOf(t, 'lv_' + l.id), comment = str(c.p.comment, 200) || 'Cancelled by ' + c.me.name;
    X.tx(() => {
      setDec(t, 'lv_' + l.id, { status: 'rejected', revoked: true, by: c.uid, at: Date.now(), comment, chain: [...((prev && prev.chain) || []), { by: c.uid, at: Date.now(), status: 'rejected', comment }] });
      X.audit(c.uid, 'Leave revoked', `${C.nm(t)} ${l.kind} ${l.from}`);
    });
    X.notify(t, { kind: 'leave', title: 'Your leave was cancelled by ' + c.me.name, body: `${l.kind} · ${X.lvDates(l)}` });
    if (X.on('decisions') && X.wants(t, 'decisions')) X.sendMail(X.emailOf(t), 'Leave cancelled', `<p>Your leave (<b>${esc(l.kind)} · ${esc(X.lvDates(l))}</b>) was cancelled by ${esc(c.me.name)}.</p>`, { kind: 'Decision' }); return {};
  });

  // ---------- approvals: history, levels, bulk, reasons
  const LABEL = { lv: 'Leave', cr: 'Correction', ot: 'Overtime', rq: 'Request', co: 'Comp-off' }, RQ = { wfh: 'Work from home', onduty: 'On-duty', permission: 'Short leave' };
  function recalc(t, date) { const r = C.recs(t)[date]; if (r && r.in) { r.lateMin = C.lateMin(r, t); r.late = r.lateMin > 0; X.repos.attendance.upsertDay(t, date, r); } }
  function decideOne(actorId, actor, t, k, s, comment) {
    need(['approved', 'rejected'].includes(s), 'Bad decision.'); need(D().users[t], 'Person not found.');
    need(X.canManage(actorId, t), 'You can only decide for people you manage.');
    need(t !== actorId || X.soleAdmin(actorId), 'You cannot approve or reject your own requests.');
    const cur = C.decOf(t, k); need(!(cur && cur.status === 'withdrawn'), 'This request was withdrawn.'); need(!(cur && (cur.status === 'approved' || cur.status === 'rejected')), 'Already decided.');
    if (s === 'rejected' && S().rejectReason) need(comment, 'Give a reason for rejecting.');
    const kind = k.slice(0, 2), id = k.slice(3); let what = LABEL[kind], detail = '', needL2 = (+(S().levels || {})[kind] || 1) >= 2, apply = null, after = null;
    if (kind === 'lv') {
      const l = (D().leaves[t] || {})[id]; need(l, 'Request not found.'); assertOpen(l.from, l.to); detail = `${l.kind} · ${X.lvDates(l)}`;
      const L2 = +S().leaveL2Days || 0; if (L2 > 0 && C.leaveDays(t, l, l.from, l.to) >= L2) needL2 = true;
    } else if (kind === 'cr') {
      const r0 = (D().corr[t] || {})[id]; need(r0, 'Request not found.'); assertOpen(r0.date); detail = `${dlong(r0.date)} · ${r0.in}–${r0.out || '?'}`;
      apply = () => {
        const tz = C.tzOf(t), days = (D().days[t] = D().days[t] || {}), r = days[r0.date] || { date: r0.date, mode: 'Office', breaks: [] };
        if (r.in) r.hist = [...(r.hist || []), snap(r, 'Correction approved', actorId)].slice(-20); else r.hist = [...(r.hist || []), { at: Date.now(), by: actorId, why: 'Correction approved (there was no clock-in on record)' }];
        r.in = zoned(r0.date, toMin(r0.in), tz); r.inMin = toMin(r0.in); delete r.segs; r.out = null;
        if (r0.out) { let o = zoned(r0.date, toMin(r0.out), tz); if (o <= r.in) o += 864e5; r.out = o; }
        r.fixedBy = actorId; r.fixedAt = Date.now(); r.lateMin = C.lateMin(r, t); r.late = r.lateMin > 0; days[r0.date] = r;
        X.repos.attendance.upsertDay(t, r0.date, r);
      };
    } else if (kind === 'ot') {
      const r = C.recs(t)[id]; need(r && C.otRaw(r, t) > 0, 'No overtime on that day.'); assertOpen(r.date); detail = `${dlong(r.date)} · ${fmtH(C.otRaw(r, t))} h`;
    } else if (kind === 'rq') {
      const q = (D().reqs[t] || {})[id]; need(q, 'Request not found.'); what = RQ[q.kind]; const a = q.kind === 'permission' ? q.date : q.from, b = q.kind === 'permission' ? q.date : q.to; assertOpen(a, b);
      detail = q.kind === 'permission' ? `${dlong(q.date)} ${q.from}–${q.to}` : `${dshort(q.from)}${q.to !== q.from ? ' – ' + dlong(q.to) : ''}`; after = () => { if (q.kind === 'permission') recalc(t, q.date); };
    } else if (kind === 'co') {
      const r = C.recs(t)[id]; need(r && C.toilRaw(r, t) > 0, 'No comp-off was earned on that day.'); assertOpen(r.date); detail = `${dlong(r.date)} · ${fmtD(C.toilRaw(r, t))} day`;
    } else need(false, 'Unknown request.');
    const isFinal = X.has(actorId, 'approve.final'), second = !!(cur && cur.status === 'pending2');
    if (second) need(isFinal, 'This request needs final approval from someone who has that permission.');
    const stage1 = s === 'approved' && needL2 && !isFinal && !second, stage = stage1 ? 1 : second ? 2 : 1;
    X.tx(() => {
      if (s === 'approved' && !stage1 && apply) apply();
      const prevStatus = cur ? cur.status : 'pending';
      setDec(t, k, { status: stage1 ? 'pending2' : s, by: actorId, byRole: actor.role || '', at: Date.now(), comment, stage, prev: { status: prevStatus, by: cur ? cur.by : undefined, at: cur ? cur.at : undefined }, chain: [...((cur && cur.chain) || []), { by: actorId, byRole: actor.role || '', at: Date.now(), status: stage1 ? 'approved' : s, stage, prevStatus, comment }] });
      if (after) after();
      X.audit(actorId, `${what} ${stage1 ? 'approved (first level)' : s}`, `${C.nm(t)}: ${detail}${comment ? ' — ' + comment : ''}`);
    });
    if (stage1) {
      const finals = Object.keys(D().users).filter(i => D().users[i].active !== false && X.has(i, 'approve.final') && X.canManage(i, t) && i !== t); X.notifyMany(finals, { kind: 'approval', title: `Final approval needed: ${C.nm(t)}`, body: detail, ref: k });
      if (X.on('newReq')) X.sendMail(finals.map(X.emailOf).filter(Boolean), `Final approval needed: ${C.nm(t)}`, `<p>${esc(actor.name)} approved ${esc(detail)} for <b>${esc(C.nm(t))}</b>. It needs a final approval in Team → Approvals.</p>`, { kind: 'New request' });
      return { msg: 'Approved at first level. Waiting for final approval.' };
    }
    X.emit('request.decided', { user: t, name: C.nm(t), what, status: s, detail, by: actor.name });
    if (t !== actorId) {
      X.notify(t, { kind: 'decision', title: `${what} request ${s}`, body: detail + (comment ? ' — ' + comment : ''), ref: k });
      if (X.on('decisions') && X.wants(t, 'decisions')) X.sendMail(X.emailOf(t), `${what} request ${s}`, `<p>Your ${esc(what.toLowerCase())} request (<b>${esc(detail)}</b>) was <b>${s}</b> by ${esc(actor.name)}.</p>${comment ? `<p>Comment: ${esc(comment)}</p>` : ''}`, { kind: 'Decision' });
    }
    return { msg: s === 'approved' ? 'Approved.' : 'Rejected.' };
  }
  reg('decide', null, async c => { need(X.has(c.uid, 'approve') || X.has(c.uid, 'approve.final'), 'Not allowed.'); return decideOne(c.uid, c.me, c.p.uid, String(c.p.key || ''), c.p.status, str(c.p.comment, 200)); });
  reg('decideBulk', null, async c => {
    need(X.has(c.uid, 'approve') || X.has(c.uid, 'approve.final'), 'Not allowed.'); const items = Array.isArray(c.p.items) ? c.p.items.slice(0, 100) : []; need(items.length, 'Pick at least one request.'); const ok = [], failed = [];
    for (const it of items) { try { decideOne(c.uid, c.me, String(it.uid || ''), String(it.key || ''), c.p.status, str(c.p.comment, 200)); ok.push(it.key); } catch (e) { if (e instanceof X.U.UserErr) failed.push({ uid: it.uid, key: it.key, error: e.message }); else throw e; } }
    return { msg: `${ok.length} ${c.p.status}${failed.length ? `, ${failed.length} could not be decided` : ''}.`, data: { ok, failed } };
  });

  // ---------- overtime and comp-off requests
  reg('otReq', null, async c => {
    const d = c.p.date; need(isDate(d), 'Pick a date.'); const r = C.recs(c.uid)[d]; need(r && r.out && C.otRaw(r, c.uid) > 0, 'There is no overtime on that day.'); assertOpen(d); need(!C.decOf(c.uid, 'ot_' + d), 'That overtime already has a decision.');
    r.otReq = Date.now(); X.tx(() => { X.repos.attendance.upsertDay(c.uid, d, r); X.audit(c.uid, 'Overtime requested', `${c.me.name} ${d}`); }); X.notifyMany(X.approverIds(c.uid), { kind: 'approval', title: `Overtime approval needed: ${c.me.name}`, body: `${dlong(d)} · ${fmtH(C.otRaw(r, c.uid))} h`, ref: 'ot_' + d }); return { msg: 'Sent to your manager.' };
  });
  reg('compReq', null, async c => {
    const d = c.p.date; need(isDate(d), 'Pick a date.'); const r = C.recs(c.uid)[d]; need(S().toil, 'Comp-off is not turned on.'); need(r && r.out && C.toilRaw(r, c.uid) > 0, 'No comp-off was earned on that day. It needs work on a day off or holiday.'); assertOpen(d); need(!C.decOf(c.uid, 'co_' + d), 'That day already has a decision.');
    r.coReq = Date.now(); X.tx(() => { X.repos.attendance.upsertDay(c.uid, d, r); X.audit(c.uid, 'Comp-off requested', `${c.me.name} ${d}`); }); X.notifyMany(X.approverIds(c.uid), { kind: 'approval', title: `Comp-off request from ${c.me.name}`, body: `${dlong(d)} · ${fmtD(C.toilRaw(r, c.uid))} day`, ref: 'co_' + d }); return { msg: 'Sent to your manager.' };
  });

  // ---------- payroll periods
  const snapRow = (id, mk) => {
    const p = C.personMonth(id, mk), u = D().users[id];
    return { month: mk, id, emp: u.empId || '', name: u.name, dept: u.dept || '', region: u.region || '', wdays: p.wdays, hol: p.hol, present: p.present, paidLv: r2(p.paidLv), unpaidLv: r2(p.unpaidLv), absent: p.absent, halfDays: p.halfDays, shortDays: p.shortDays, lateLop: r2(p.lateLop), payable: r2(p.payable), late: p.late, lateMins: p.lateMins, hours: r2(p.hours), ot: r2(p.ot), otW: r2(p.otW), offHours: r2(p.offHours), toil: r2(p.toil) };
  };
  const liveRows = mk => C.payrollIds(mk).filter(i => !D().users[i].erased).map(i => snapRow(i, mk)).sort((a, b) => a.name.localeCompare(b.name));
  X.payrollRows = mk => { const per = D().payroll[mk]; return per && per.status === 'locked' && per.snapshot ? per.snapshot : liveRows(mk); };
  function periodChecks(mk) {
    const from = mk + '-01', to = monthEnd(mk), today = C.todayOf(), items = [], add = (uid, type, detail, key) => items.push({ uid, name: C.nm(uid), type, detail, key: key || '' });
    C.payrollIds(mk).forEach(id => {
      if (D().users[id].erased) return;
      const ack = (D().absAck || {})[id] || {};
      for (let k = from; k <= to && k < today; k = kAdd(k, 1)) if (C.dayStatus(id, k) === 'absent' && !ack[k]) add(id, 'Absent without a clock-in', dlong(k), 'ab_' + k);
      C.leavesOf(id).forEach(l => { if (l.from <= to && l.to >= from && C.lvStatus(id, l) === 'pending') add(id, 'Pending leave', `${l.kind} · ${X.lvDates(l)}`, 'lv_' + l.id); });
      Object.values(D().corr[id] || {}).forEach(r => { const d = C.decOf(id, 'cr_' + r.id); if (r.date >= from && r.date <= to && (!d || d.status === 'pending2')) add(id, 'Pending correction', dlong(r.date), 'cr_' + r.id); });
      C.reqsOf(id).forEach(q => { const a = q.kind === 'permission' ? q.date : q.from, b = q.kind === 'permission' ? q.date : q.to; if (a <= to && b >= from && ['pending', 'pending2'].includes(C.rqStatus(id, q))) add(id, 'Pending request', `${RQ[q.kind]} · ${dlong(a)}`, 'rq_' + q.id); });
      Object.values(C.recs(id)).forEach(r => {
        if (r.date < from || r.date > to) return;
        if (r.in && !r.out && r.date < kAdd(today, -1)) add(id, 'Missed clock-out', dlong(r.date), '');
        if (S().otApproval && C.otRaw(r, id) > 0 && !C.decOf(id, 'ot_' + r.date)) add(id, 'Overtime awaiting approval', `${dlong(r.date)} · ${fmtH(C.otRaw(r, id))} h`, 'ot_' + r.date);
        if (S().toil && S().toilApproval && C.toilRaw(r, id) > 0 && !C.decOf(id, 'co_' + r.date)) add(id, 'Comp-off awaiting approval', dlong(r.date), 'co_' + r.date);
      });
    });
    return items;
  }
  const monthOf = p => { const mk = String((p && p.month) || ''); need(/^\d{4}-(0[1-9]|1[0-2])$/.test(mk), 'Pick a month.'); return mk; };
  const period = mk => (D().payroll[mk] = D().payroll[mk] || { month: mk, status: 'open', history: [] });
  const log = (per, by, action, reason) => { per.history = [...(per.history || []), { at: Date.now(), by, action, reason: reason || '' }].slice(-50); };

  // ---------- manager sign-off: a manager confirms their team's month is complete before HR verifies it
  X.periodChecks = periodChecks;
  /* Managers with at least one person reporting to them in that month, mapped to those people. */
  const managersOf = mk => {
    const ids = new Set(C.payrollIds(mk).filter(i => D().users[i] && !D().users[i].erased)), by = {};
    Object.values(D().users).forEach(u => { const m = D().users[u.manager]; if (u.manager && u.manager !== u.id && ids.has(u.id) && m && m.active !== false) (by[u.manager] = by[u.manager] || []).push(u.id); });
    Object.values(D().teams || {}).forEach(t => {
      const m = t && D().users[t.managerUid];
      if (!m || m.active === false) return;
      (t.members || []).forEach(eid => { if (eid !== m.id && ids.has(eid)) { (by[m.id] = by[m.id] || []); if (!by[m.id].includes(eid)) by[m.id].push(eid); } });
    });
    return by;
  };
  function signoffStatus(mk) {
    const so = (D().payroll[mk] || {}).signoffs || {}, by = managersOf(mk);
    const managers = Object.keys(by).map(id => ({ id, name: C.nm(id), team: by[id].length, signed: so[id] ? { at: so[id].at, by: so[id].by, note: so[id].note || '' } : null })).sort((a, b) => a.name.localeCompare(b.name));
    return { required: !!S().mgrSignoff, managers, waiting: managers.filter(m => !m.signed).length };
  }
  X.signoffStatus = signoffStatus;
  /* A manager signs for their own team; a delegate signs for the manager who handed approvals to them. */
  const signFor = c => { const mgr = String((c.p && c.p.manager) || c.uid); need(D().users[mgr] && (mgr === c.uid || X.delegatorsOf(c.uid).includes(mgr)), 'You can only sign off for your own team.'); return mgr; };
  reg('payrollSignoffInfo', 'approve', async c => {
    const mk = monthOf(c.p), mgr = signFor(c), team = managersOf(mk)[mgr] || [], set = new Set(team), per = D().payroll[mk] || { status: 'open' };
    return { data: { month: mk, manager: mgr, status: per.status || 'open', ended: monthEnd(mk) < C.todayOf(), team: team.map(i => ({ id: i, name: C.nm(i) })), items: periodChecks(mk).filter(i => set.has(i.uid)).slice(0, 300), signed: (per.signoffs || {})[mgr] || null, required: !!S().mgrSignoff } };
  });
  reg('payrollSignoff', 'approve', async c => {
    const mk = monthOf(c.p), mgr = signFor(c), team = managersOf(mk)[mgr] || [], per = D().payroll[mk] || { month: mk, status: 'open', history: [] };
    need(team.length, 'Nobody reported to you in that month.'); need(monthEnd(mk) < C.todayOf(), 'The month is not over yet.'); need(per.status !== 'locked', 'This month is already finalized.');
    if (c.p.revoke) {
      need((per.signoffs || {})[mgr], 'There is no sign-off to withdraw.');
      X.tx(() => { const p = period(mk); delete p.signoffs[mgr]; log(p, c.uid, 'Manager sign-off withdrawn', C.nm(mgr)); X.repos.payroll.upsertPayroll(mk, p); X.audit(c.uid, 'Manager month-end sign-off withdrawn', `${mk}: ${C.nm(mgr)}`); });
      return { msg: 'Sign-off withdrawn.' };
    }
    const set = new Set(team), items = periodChecks(mk).filter(i => set.has(i.uid));
    need(!items.length, `${items.length} item${items.length === 1 ? ' is' : 's are'} still open for the team (pending approvals, missed clock-outs or unconfirmed absences). Resolve them first.`);
    X.tx(() => {
      const p = period(mk);
      (p.signoffs = p.signoffs || {})[mgr] = { by: c.uid, at: Date.now(), people: team.length, note: str(c.p.note, 200) };
      log(p, c.uid, 'Manager sign-off', `${C.nm(mgr)}${mgr !== c.uid ? ' (by ' + c.me.name + ')' : ''}: ${team.length} people`);
      X.repos.payroll.upsertPayroll(mk, p); X.audit(c.uid, 'Manager month-end sign-off', `${mk}: ${C.nm(mgr)}, ${team.length} people`);
    });
    X.notifyMany(Object.keys(D().users).filter(i => D().users[i].active !== false && X.has(i, 'payroll.prepare') && i !== c.uid), { kind: 'info', title: `${C.nm(mgr)} signed off ${mk}`, body: `${team.length} people` });
    return { msg: 'Signed off. HR can see that your team is complete.' };
  });
  reg('payrollCheck', 'payroll.prepare', async c => { const mk = monthOf(c.p), all = periodChecks(mk); return { data: { month: mk, items: all.slice(0, 500), total: all.length, ended: monthEnd(mk) < C.todayOf(), signoff: signoffStatus(mk) } }; });
  reg('payrollPrepare', 'payroll.prepare', async c => {
    const mk = monthOf(c.p); need(monthEnd(mk) < C.todayOf(), 'The month is not over yet.'); const existing = D().payroll[mk]; need(!existing || existing.status !== 'locked', 'This month is already finalized.'); const items = periodChecks(mk);
    X.tx(() => { const per = period(mk); Object.assign(per, { status: 'prepared', preparedBy: c.uid, preparedAt: Date.now(), checks: { total: items.length }, verifiedBy: undefined, verifiedAt: undefined }); log(per, c.uid, 'Prepared'); X.repos.payroll.upsertPayroll(mk, per); X.audit(c.uid, 'Payroll month prepared', `${mk}: ${items.length} open items`); });
    return { msg: items.length ? `Prepared. ${items.length} item${items.length === 1 ? '' : 's'} still need attention before you can verify.` : 'Prepared. Nothing is waiting, you can verify the month.' };
  });
  reg('payrollVerify', 'payroll.prepare', async c => {
    const mk = monthOf(c.p), per = D().payroll[mk]; need(per && per.status === 'prepared', 'Prepare the month first.'); const items = periodChecks(mk); need(!items.length, `${items.length} item${items.length === 1 ? ' is' : 's are'} still open (pending approvals or missed clock-outs). Resolve them first.`);
    if (S().mgrSignoff) { const w = signoffStatus(mk).managers.filter(m => !m.signed); need(!w.length, `Waiting for manager sign-off from ${w.slice(0, 5).map(m => m.name).join(', ')}${w.length > 5 ? ' and ' + (w.length - 5) + ' more' : ''}.`); }
    X.tx(() => { Object.assign(per, { status: 'verified', verifiedBy: c.uid, verifiedAt: Date.now(), note: str(c.p.note, 200) }); log(per, c.uid, 'Verified', per.note); X.repos.payroll.upsertPayroll(mk, per); X.audit(c.uid, 'Payroll month verified', mk); }); return { msg: 'Verified.' };
  });
  reg('payrollLock', 'payroll.lock', async c => {
    const mk = monthOf(c.p), per = D().payroll[mk]; need(per && per.status === 'verified', 'Verify the month before finalizing it.'); need(!periodChecks(mk).length, 'New open items appeared. Prepare and verify the month again.');
    X.tx(() => { per.snapshot = liveRows(mk); Object.assign(per, { status: 'locked', lockedBy: c.uid, lockedAt: Date.now() }); log(per, c.uid, 'Finalized'); X.repos.payroll.upsertPayroll(mk, per); X.audit(c.uid, 'Payroll month finalized', `${mk}: ${per.snapshot.length} people`); });
    X.emit('payroll.locked', { month: mk, people: per.snapshot.length }); X.notifyMany(Object.keys(D().users).filter(i => D().users[i].active !== false && X.has(i, 'payroll.prepare') && i !== c.uid), { kind: 'info', title: `Attendance for ${mk} was finalized`, body: `${per.snapshot.length} people. The payroll export is ready.` });
    return { msg: 'Finalized. The month is locked and the payroll export is frozen.' };
  });
  reg('payrollUnlock', 'payroll.unlock', async c => {
    const mk = monthOf(c.p), per = D().payroll[mk], reason = str(c.p.reason, 200); need(per && per.status === 'locked', 'This month is not finalized.'); need(reason.length >= 5, 'Give a reason for unlocking.');
    X.tx(() => { Object.assign(per, { status: 'prepared', unlockedBy: c.uid, unlockedAt: Date.now(), unlockReason: reason, signoffs: {}, verifiedBy: undefined, verifiedAt: undefined }); delete per.snapshot; log(per, c.uid, 'Unlocked', reason); X.repos.payroll.upsertPayroll(mk, per); X.audit(c.uid, 'Payroll month unlocked', `${mk}: ${reason}`); });
    X.emit('payroll.unlocked', { month: mk, reason }); return { msg: 'Unlocked. Prepare and verify the month again before finalizing.' };
  });

  // ---------- onboarding and offboarding
  const onboardTemplates = () => Array.isArray(S().onboardingTemplates) ? S().onboardingTemplates : [];
  const makeTasks = tpl => ((tpl && tpl.tasks) || []).map(label => ({ id: uidNew('tk'), label, done: false }));
  function ensureOnboard(u) {
    u.onboard = u.onboard || { done: false, at: Date.now() };
    if (!Array.isArray(u.onboard.tasks)) {
      const tpl = onboardTemplates()[0];
      u.onboard.tasks = makeTasks(tpl);
      u.onboard.templateId = tpl ? tpl.id : '';
    }
    return u.onboard;
  }
  ['addUser', 'usersImport'].forEach(n => hook(n, () => new Set(Object.keys(D().users)), (c, r, before) => {
    const tpl = onboardTemplates()[0];
    X.tx(() => {
      Object.values(D().users).forEach(u => {
        if (before.has(u.id) || u.onboard) return;
        u.onboard = { done: false, at: Date.now(), templateId: tpl ? tpl.id : '', tasks: makeTasks(tpl) };
        X.repos.users.upsertUser(u);
      });
    });
  }));
  reg('onboardTaskSave', 'onboarding.manage', async c => {
    const u = D().users[c.p.id]; need(u && X.canManage(c.uid, u.id), 'Not found.');
    const curTasks = (u.onboard && Array.isArray(u.onboard.tasks)) ? u.onboard.tasks : makeTasks(onboardTemplates()[0]);
    const add = (Array.isArray(c.p.add) ? c.p.add : String(c.p.add || '').split('\n')).map(x => str(x, 120)).filter(Boolean).slice(0, 50);
    need(curTasks.length + add.length <= 50, 'A checklist can have up to 50 tasks.');
    let doneCnt = 0, totCnt = 0;
    X.tx(() => {
      const ob = ensureOnboard(u), done = new Set((Array.isArray(c.p.done) ? c.p.done : []).map(String));
      ob.tasks.forEach(t => {
        const was = t.done; t.done = done.has(t.id);
        if (t.done && !was) { t.at = Date.now(); t.by = c.uid; }
        if (!t.done) { delete t.at; delete t.by; }
      });
      add.forEach(label => ob.tasks.push({ id: uidNew('tk'), label, done: false }));
      X.repos.users.upsertUser(u);
      doneCnt = ob.tasks.filter(t => t.done).length; totCnt = ob.tasks.length;
      X.audit(c.uid, 'Onboarding checklist updated', `${u.name}: ${doneCnt}/${totCnt}`);
    });
    return { msg: `Checklist saved: ${doneCnt} of ${totCnt} done.` };
  });
  reg('onboardApply', 'onboarding.manage', async c => {
    const u = D().users[c.p.id]; need(u && X.canManage(c.uid, u.id), 'Not found.');
    const tpl = onboardTemplates().find(t => t.id === str(c.p.template, 40)); need(tpl, 'Pick a checklist template.');
    let count = 0;
    X.tx(() => { const ob = ensureOnboard(u); ob.templateId = tpl.id; ob.tasks = makeTasks(tpl); count = ob.tasks.length; X.repos.users.upsertUser(u); X.audit(c.uid, 'Onboarding template applied', `${u.name}: ${tpl.name}`); });
    return { msg: `Applied “${tpl.name}” with ${count} task${count === 1 ? '' : 's'}.` };
  });
  reg('onboardTemplateSave', 'onboarding.manage', async c => {
    const name = str(c.p.name, 60); need(name, 'Give the template a name.');
    const tasks = (Array.isArray(c.p.tasks) ? c.p.tasks : String(c.p.tasks || '').split('\n')).map(x => str(x, 120)).filter(Boolean);
    need(tasks.length <= 50, 'A template can have up to 50 tasks.');
    const id = str(c.p.id, 40), existing = id && onboardTemplates().find(t => t.id === id);
    X.tx(() => {
      const list = S().onboardingTemplates = onboardTemplates();
      const cur = id && list.find(t => t.id === id);
      if (cur) Object.assign(cur, { name, tasks }); else list.push({ id: uidNew('tpl'), name, tasks });
      X.repos.settings.saveOnboardingTemplates(list); X.audit(c.uid, cur ? 'Onboarding template saved' : 'Onboarding template added', name);
    });
    return { msg: existing ? 'Template saved.' : 'Template added.' };
  });
  reg('onboardTemplateDel', 'onboarding.manage', async c => {
    const id = str(c.p.id, 40), i = onboardTemplates().findIndex(t => t.id === id);
    need(i >= 0, 'Not found.'); let removedName = '';
    X.tx(() => {
      const list = S().onboardingTemplates = onboardTemplates();
      const [t] = list.splice(i, 1); removedName = t.name;
      X.repos.settings.saveOnboardingTemplates(list); X.audit(c.uid, 'Onboarding template removed', t.name);
    });
    return { msg: `Removed “${removedName}”. People already using it keep their tasks.` };
  });
  reg('onboardDone', null, async c => {
    const p = c.p, me = c.me; need(p.confirm === true, 'Confirm that your details are correct.'); const email = str(p.email, 80), phone = str(p.phone, 30); need(email || phone, 'Enter an email address or a phone number.'); need(!email || isEmail(email), 'That email address is not valid.');
    X.tx(() => { Object.assign(me, { email, phone, emergency: str(p.emergency, 80) }); me.onboard = { ...(me.onboard || {}), done: true, at: Date.now() }; X.repos.users.upsertUser(me); X.audit(c.uid, 'Onboarding completed', me.name); });
    X.notifyMany(X.approverIds(c.uid), { kind: 'info', title: `${me.name} finished onboarding`, body: '' }); return { msg: 'Welcome aboard.' };
  });
  reg('inviteResend', null, async c => {
    need(X.has(c.uid, 'onboarding.manage') || X.has(c.uid, 'people.edit'), 'Not allowed.');
    const u = D().users[c.p.id]; need(u && X.canManage(c.uid, u.id), 'Not found.'); need(u.active !== false, 'This person is inactive.');
    if (X.emailOf(u.id) && X.mailReady()) {
      const t = A.makeReset(u.id, 72, 'invite'), url = X.link('reset=' + t);
      const m = X.welcomeEmail(u, url, 72);
      await X.sendMail(X.emailOf(u.id), m.subject, m.html, m.opts);
      X.audit(c.uid, 'Invitation sent again', u.name); return { msg: 'Invitation emailed.' };
    }
    const uNext = { ...u }; const tmp = tempPw(); await A.setPw(uNext, tmp); uNext.mustChange = true;
    X.tx(() => { Object.assign(u, uNext); X.repos.users.upsertUser(u); A.dropSessionsOf(u.id); X.audit(c.uid, 'Temporary password issued', u.name); });
    return { msg: 'Email is not available, so give them this temporary password: ' + tmp, data: tmp };
  });
  reg('offboard', 'onboarding.manage', async c => {
    const p = c.p, u = D().users[p.id]; need(u && X.canManage(c.uid, u.id), 'Not found.'); need(u.id !== c.uid && !X.soleAdmin(u.id), 'You cannot offboard yourself or the last administrator.'); need(isDate(p.exitDate), 'Pick the last working day.');
    const reports = Object.values(D().users).filter(x => x.manager === u.id && x.active !== false), to = p.reassignTo && D().users[p.reassignTo] && p.reassignTo !== u.id ? p.reassignTo : '';
    need(!reports.length || to, `${u.name} still has ${reports.length} direct report${reports.length === 1 ? '' : 's'}. Pick who they report to now.`);
    X.tx(() => {
      u.exitDate = p.exitDate; u.offboard = { reason: str(p.reason, 200), at: Date.now(), by: c.uid }; if (p.exitDate < C.todayOf(u.id)) { u.active = false; A.dropSessionsOf(u.id); }
      reports.forEach(x => { x.manager = to; });
      X.repos.users.upsertUser(u);
      reports.forEach(x => X.repos.users.upsertUser(x));
      X.audit(c.uid, 'Offboarding', `${u.name}: last day ${p.exitDate}${u.offboard.reason ? ' — ' + u.offboard.reason : ''}${reports.length ? `, ${reports.length} reports moved to ${C.nm(to)}` : ''}`);
    });
    if (to && reports.length) X.notify(to, { kind: 'info', title: `${reports.length} people now report to you`, body: `After ${u.name} leaves` });
    return { msg: `${u.name} will leave on ${p.exitDate}.` + (reports.length ? ` ${reports.length} direct report${reports.length === 1 ? ' was' : 's were'} reassigned.` : '') };
  });

  // ---------- departments and shifts
  reg('deptSave', 'departments.manage', async c => {
    const p = c.p, name = str(p.name, 40), old = str(p.old, 40), s = S(); need(name, 'Enter a department name.'); need(!s.depts.some(d => d === name && d !== old), 'A department with that name exists.'); need(!old || s.depts.includes(old), 'Department not found.');
    need(!p.head || D().users[p.head], 'Pick an existing person as head.'); const parent = p.parent ? str(p.parent, 40) : ''; need(!parent || (s.depts.includes(parent) && parent !== name && parent !== old), 'Pick another department as the parent.');
    let up = parent; for (let i = 0; up && i < 20; i++) { need(up !== old && up !== name, 'A department cannot sit under itself.'); up = ((s.deptInfo || {})[up] || {}).parent || ''; }
    X.tx(() => {
      if (old && old !== name) {
        s.depts = s.depts.map(d => d === old ? name : d); const info = s.deptInfo || {}; if (info[old]) { info[name] = info[old]; delete info[old]; } Object.values(info).forEach(i => { if (i.parent === old) i.parent = name; });
        Object.values(D().users).forEach(u => { if (u.dept === old) { u.dept = name; X.repos.users.upsertUser(u); } });
        (s.policies || []).forEach(pl => { if (pl.match && pl.match.dept === old) pl.match.dept = name; });
        X.repos.settings.savePolicies(s.policies || []);
      } else if (!old) { need(s.depts.length < 60, 'Too many departments.'); s.depts.push(name); }
      s.deptInfo = s.deptInfo || {}; s.deptInfo[name] = { head: p.head || '', parent };
      X.repos.settings.saveDepartments(s.depts, s.deptInfo);
      X.audit(c.uid, 'Department saved', name);
    });
    return { msg: 'Saved.' };
  });
  reg('deptDel', 'departments.manage', async c => {
    const n = str(c.p.name, 40), s = S(); need(s.depts.includes(n), 'Not found.'); need(!Object.values(D().users).some(u => u.dept === n), 'People are still in that department.'); need(!Object.values(s.deptInfo || {}).some(i => i.parent === n), 'Other departments sit under it.');
    X.tx(() => { s.depts = s.depts.filter(d => d !== n); delete (s.deptInfo || {})[n]; X.repos.settings.saveDepartments(s.depts, s.deptInfo); X.audit(c.uid, 'Department removed', n); }); return {};
  });
  reg('shiftSave', 'settings.manage', async c => {
    const p = c.p, sh = (S().shifts || []).find(x => x.id === p.id), name = str(p.name, 30); need(sh, 'Shift not found.'); need(name && isTime(p.start) && isTime(p.end), 'Enter a name, start and end.');
    X.tx(() => { Object.assign(sh, { name, start: p.start, end: p.end, grace: num(p.grace, 0, 120, 0), hours: num(p.hours, 1, 14, 8) }); X.repos.settings.saveShifts(S().shifts); X.audit(c.uid, 'Shift edited', `${name} ${p.start}–${p.end}`); }); return { msg: 'Saved.' };
  });

  // ---------- settings added by this layer, and personal notification preferences
  reg('settingsMore', 'settings.manage', async c => {
    const x = c.p.patch || {}, s = S();
    X.tx(() => {
      if ('levels' in x) { const L = {}; ['lv', 'cr', 'ot', 'rq', 'co'].forEach(k => { L[k] = +((x.levels || {})[k]) >= 2 ? 2 : 1; }); s.levels = L; }
      if ('rejectReason' in x) s.rejectReason = !!x.rejectReason; if ('toilApproval' in x) s.toilApproval = !!x.toilApproval; if ('mgrSignoff' in x) s.mgrSignoff = !!x.mgrSignoff;
      if ('minBreak' in x) s.minBreak = num(x.minBreak, 0, 240, 0); if ('maxBreak' in x) s.maxBreak = num(x.maxBreak, 0, 480, 0);
      X.repos.settings.saveScalarSettings(s, D().v); X.audit(c.uid, 'Settings saved', Object.keys(x).join(', '));
    }); return { msg: 'Saved.' };
  });
  reg('prefs', null, async c => { const m = {}; ['decisions', 'reminders', 'announcements'].forEach(k => { m[k] = c.p[k] !== false; }); X.tx(() => { c.me.prefs = { mail: m }; X.repos.users.upsertUser(c.me); }); return { msg: 'Saved.' }; });
  // ---------- absences: confirm days with no clock-in so a month can move on to verification
  reg('absenceConfirm', 'attendance.edit', async c => {
    const p = c.p, today = C.todayOf(); let n = 0;
    const selfOk = i => i !== c.uid || X.soleAdmin(c.uid);
    const pendingAck = [];
    const ackSnap = (D().absAck = D().absAck || {});
    const planConfirm = (id, k) => { if (k >= today || C.dayStatus(id, k) !== 'absent') return; assertOpen(k); const m = ackSnap[id] || {}; if (!m[k] && !pendingAck.some(([pi, pk]) => pi === id && pk === k)) { pendingAck.push([id, k, { by: c.uid, at: Date.now() }]); n++; } };
    if (p.all) { const mk = monthOf(p); X.scopeList(c.uid).concat([c.uid]).filter((i, x, a) => a.indexOf(i) === x && D().users[i] && !D().users[i].erased && selfOk(i) && (i === c.uid || X.canManage(c.uid, i))).forEach(i => { for (let k = mk + '-01'; k <= monthEnd(mk); k = kAdd(k, 1)) planConfirm(i, k); }); }
    else {
      const t = String(p.uid || ''); need(D().users[t] && selfOk(t) && (t === c.uid || X.canManage(c.uid, t)), 'You can only confirm absences for people you manage.');
      const dates = (Array.isArray(p.dates) ? p.dates : []).filter(isDate).slice(0, 62); need(dates.length, 'Pick at least one day.'); dates.forEach(k => planConfirm(t, k));
    }
    need(n, 'There were no unconfirmed absences to confirm.');
    X.tx(() => {
      const ack = (D().absAck = D().absAck || {});
      pendingAck.forEach(([id, k, a]) => { (ack[id] = ack[id] || {})[k] = a; X.repos.attendance.upsertAbsAck(id, k, a); });
      X.audit(c.uid, 'Absences confirmed', `${n} day${n === 1 ? '' : 's'}`);
    });
    return { msg: `Confirmed ${n} absent day${n === 1 ? '' : 's'}. They count as loss of pay unless leave or a correction is added.` };
  });

  // ---------- notifications: archive instead of deleting, so the history stays
  reg('notifClear', null, async c => { X.tx(() => { (D().notes[c.uid] || []).forEach(n => { n.archived = true; n.read = true; }); X.repos.logs.syncUserNotifications(c.uid, D().notes[c.uid]); }); return { msg: 'Notifications archived.' }; });
  reg('notifArchive', null, async c => { X.tx(() => { (D().notes[c.uid] || []).forEach(n => { if (n.id === c.p.id) { n.archived = true; n.read = true; } }); X.repos.logs.syncUserNotifications(c.uid, D().notes[c.uid]); }); return {}; });
  reg('notifRestore', null, async c => { X.tx(() => { (D().notes[c.uid] || []).forEach(n => { if (n.id === c.p.id) n.archived = false; }); X.repos.logs.syncUserNotifications(c.uid, D().notes[c.uid]); }); return {}; });

  // ---------- team leave calendar for employees: colleagues' dates only, never the leave type or reason
  reg('teamCalendar', null, async c => {
    const me = c.me, mk = String((c.p && c.p.month) || C.todayOf(c.uid).slice(0, 7)); need(/^\d{4}-(0[1-9]|1[0-2])$/.test(mk), 'Pick a month.');
    const from = mk + '-01', to = monthEnd(mk), peers = new Set();
    Object.values(D().users).forEach(u => { if (u.active === false || u.erased || u.id === c.uid) return; if ((me.manager && (u.manager === me.manager || u.id === me.manager)) || u.manager === c.uid || (!me.manager && me.dept && u.dept === me.dept && u.region === me.region)) peers.add(u.id); });
    const people = [...peers].slice(0, 60).map(id => {
      const leaves = C.leavesOf(id).filter(l => l.from <= to && l.to >= from && ['approved', 'pending'].includes(C.lvStatus(id, l))).map(l => ({ from: l.from, to: l.to, part: l.part || 'full', status: C.lvStatus(id, l) }));
      const off = []; for (let k = from; k <= to; k = kAdd(k, 1)) if (!C.isWorkday(id, k)) off.push(k);
      return { id, name: C.nm(id), leaves, off };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const holidays = Object.values(D().holidays).filter(h => h.region === me.region && h.date >= from && h.date <= to).map(h => ({ date: h.date, name: h.name }));
    return { data: { month: mk, people, holidays } };
  });

  // ---------- attendance trends per person over recent months (managers, HR, admins: people in their scope)
  reg('trend', 'reports.view', async c => {
    const n = Math.min(12, Math.max(2, Math.round(+(c.p && c.p.months) || 6))); let m = C.todayOf(c.uid).slice(0, 7); const months = []; for (let i = 0; i < n; i++) { months.unshift(m); m = kAdd(m + '-01', -1).slice(0, 7); }
    const ids = X.scopeList(c.uid).filter(i => i !== c.uid && D().users[i] && !D().users[i].erased && D().users[i].active !== false).slice(0, 200);
    const rows = ids.map(id => ({ id, name: C.nm(id), dept: D().users[id].dept || '', series: months.map(mk => { const p = C.personMonth(id, mk); return { month: mk, rate: p.rate == null ? null : Math.round(p.rate * 100), present: p.present, late: p.late, absent: p.absent, hours: r2(p.hours), ot: r2(p.ot), partial: mk === C.todayOf(id).slice(0, 7) }; }) })).sort((a, b) => a.name.localeCompare(b.name));
    return { data: { months, rows } };
  });
  // ---------- HR dashboard aggregation (org-level numbers for HR → HR dashboard; scoped to what the caller can see)
  reg('hrDashboard', 'people.view', async c => {
    const ids = X.visibleIds(c.uid).filter(i => D().users[i] && !D().users[i].erased);
    const canAtt = X.has(c.uid, 'attendance.view'), canLv = X.has(c.uid, 'leave.view'), canPay = X.has(c.uid, 'payroll.view');
    const todayCounts = { in: 0, late: 0, break: 0, out: 0, leave: 0, absent: 0, notin: 0, off: 0 };
    const tdy = C.todayOf(c.uid), y = (+tdy.slice(0, 4));
    if (canAtt) {
      ids.forEach(id => {
        const u = D().users[id]; if (u.active === false && !u.exitDate) return;
        const st = C.dayStatus(id, C.todayOf(id));
        const rec = C.recs(id)[C.todayOf(id)];
        const open = C.openRec(id), brk = !!(open && (open.breaks || []).some(b => !b.e));
        if (u.active === false) return;
        if (st === 'leave') todayCounts.leave++;
        else if (st === 'off' || st === 'holiday') todayCounts.off++;
        else if (st === 'future' || st === 'before' || st === 'after') { /* not expected today */ }
        else if (open) { if (brk) todayCounts.break++; else if (st === 'late') todayCounts.late++; else todayCounts.in++; }
        else if (rec && rec.in) { if (st === 'late') todayCounts.late++; else todayCounts.out++; }
        else if (st === 'absent') todayCounts.absent++;
        else todayCounts.notin++;
      });
    }
    let pending = 0, missed14 = 0;
    ids.forEach(id => {
      if (canLv) C.leavesOf(id).forEach(l => { if (C.lvStatus(id, l) === 'pending' || C.lvStatus(id, l) === 'pending2') pending++; });
      if (canAtt) {
        Object.values(D().corr[id] || {}).forEach(r => { const d = C.decOf(id, 'cr_' + r.id); if (!d || d.status === 'pending2') pending++; });
        Object.values(C.recs(id)).forEach(r => { if (r.in && !r.out && r.date >= kAdd(tdy, -14) && r.date < kAdd(tdy, -1)) missed14++; });
      }
      if (canLv || canAtt) C.reqsOf(id).forEach(q => { if (['pending', 'pending2'].includes(C.rqStatus(id, q))) pending++; });
    });
    const prevMk = kAdd(tdy.slice(0, 7) + '-01', -1).slice(0, 7);
    const checks = canPay ? periodChecks(prevMk).filter(i => ids.includes(i.uid)) : [];
    const dept = {}, loc = {};
    ids.forEach(i => { const u = D().users[i]; if (u.active === false) return; const dk = u.dept || 'No department', lk = u.region || 'No location'; dept[dk] = (dept[dk] || 0) + 1; loc[lk] = (loc[lk] || 0) + 1; });
    const back = kAdd(tdy, -30), ahead = kAdd(tdy, 30);
    const leaveTotals = canLv ? (S().leaveTypes || []).filter(t => !t.toil && t.days != null && t.days !== '').map(t => {
      let left = 0, used = 0; ids.forEach(id => { const u = D().users[id]; if (u.active === false) return; const b = C.balance(id, t, y, false); if (!b.unlimited) { left += Math.max(0, b.left); used += b.used; } });
      return { name: t.name, left: r2(left), used: r2(used), paid: t.paid !== false };
    }) : [];
    return { data: {
      today: tdy, headcount: ids.filter(i => D().users[i].active !== false).length, total: ids.length,
      counts: todayCounts, pending, missedClockOuts14: missed14,
      joiners30: ids.filter(i => { const u = D().users[i]; return u.joinDate && u.joinDate >= back && u.joinDate <= tdy; }).length,
      leavers30: ids.filter(i => { const u = D().users[i]; return u.exitDate && u.exitDate >= tdy && u.exitDate <= ahead; }).length,
      onboarding: ids.filter(i => D().users[i].onboard && D().users[i].onboard.done === false).length,
      readiness: canPay ? { month: prevMk, status: (D().payroll[prevMk] || {}).status || 'open', openItems: checks.length, signoff: signoffStatus(prevMk) } : null,
      byDept: dept, byLocation: loc, leaveTotals
    } };
  });

  // ---------- payroll integration connectors (Integrations → Payroll connector)
  /* A connector is an HTTPS endpoint that receives the frozen/live payroll rows for a month as signed JSON (same HMAC scheme as webhooks). Secrets stay server-side and are masked in state. */
  const { publicHttps } = require('./util');
  reg('payConnectorSave', 'integrations.manage', async c => {
    need(Array.isArray(c.p.list) && c.p.list.length <= 10, 'Up to 10 payroll connectors.');
    const old = Object.fromEntries((S().payConnectors || []).map(x => [x.id, x]));
    const next = c.p.list.map(x => {
      const url = str(x.url, 300); need(publicHttps(url) || X.ENV.WEBHOOK_ALLOW_PRIVATE === '1', 'Connector addresses must be public https URLs.');
      const id = x.id && old[x.id] ? x.id : uidNew('PC');
      return { id, name: str(x.name, 60) || 'Payroll connector', url, secret: x.secret ? str(x.secret, 120) : (old[id] ? old[id].secret : crypto.randomBytes(18).toString('hex')), active: x.active !== false, note: str(x.note, 120) };
    });
    X.tx(() => { S().payConnectors = next; X.repos.settings.savePayConnectors(S().payConnectors); X.audit(c.uid, 'Payroll connectors saved', S().payConnectors.length + ' connectors'); }); return { msg: 'Saved.' };
  });
  const connectorOf = id => (S().payConnectors || []).find(x => x.id === id);
  reg('payConnectorTest', 'integrations.manage', async c => {
    const h = connectorOf(c.p.id); need(h, 'Connector not found.'); need(publicHttps(h.url) || X.ENV.WEBHOOK_ALLOW_PRIVATE === '1', 'Connector addresses must be public https URLs.');
    const r = await X.deliverHook(h, 'payroll.test', { hello: 'world' });
    return { msg: r.err ? 'Failed: ' + r.err : 'Delivered (HTTP ' + r.status + ').' };
  });
  reg('payConnectorSync', 'payroll.prepare', async c => {
    const h = connectorOf(c.p.id); need(h && h.active !== false, 'Pick an active payroll connector (Admin → Integrations → Payroll connector).');
    const mk = monthOf(c.p), rows = X.payrollRows(mk);
    const r = await X.deliverHook(h, 'payroll.sync', { month: mk, status: (D().payroll[mk] || {}).status || 'open', people: rows.length, rows });
    X.audit(c.uid, 'Payroll sent to connector', `${h.name}: ${mk}, ${rows.length} people, HTTP ${r.status}${r.err ? ', ' + r.err : ''}`); X.saveSoon();
    need(!r.err && r.status >= 200 && r.status < 300, 'The payroll system did not accept the delivery' + (r.err ? ': ' + r.err : ' (HTTP ' + r.status + ').'));
    return { msg: `Sent ${rows.length} people for ${mk} to ${h.name} (HTTP ${r.status}).` };
  });
  void uidNew;
};
