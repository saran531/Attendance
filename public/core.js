/* Attendance rules shared by the server (Node) and the browser. No data is hard-coded here: locations,
   holidays, leave types, departments and policies all come from the database. */
(function (root) {
'use strict';
const pad = n => String(n).padStart(2, '0');
const kParse = k => [+k.slice(0, 4), +k.slice(5, 7), +k.slice(8, 10)];
const kAdd = (k, n) => { const [y, m, d] = kParse(k); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const dow = k => { const [y, m, d] = kParse(k); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const monthEnd = mk => new Date(Date.UTC(+mk.slice(0, 4), +mk.slice(5, 7), 0)).toISOString().slice(0, 10);
const toMin = s => { if (!s) return null; const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const fm = m => pad(Math.floor((((m % 1440) + 1440) % 1440) / 60)) + ':' + pad(((m % 60) + 60) % 60);
const fmtH = h => h ? (+h).toFixed(1) : '0.0';
const fmtD = n => Number.isInteger(n) ? String(n) : (+n).toFixed(1);
const pct = x => x == null ? '–' : Math.round(x * 100) + '%';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const csvq = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dshort = k => +k.slice(8, 10) + ' ' + MON[+k.slice(5, 7) - 1];
const dlong = k => +k.slice(8, 10) + ' ' + MON[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4);

const fmts = {};
function parts(ms, tz) {
  let f = fmts[tz];
  if (!f) {
    const o = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' };
    try { f = new Intl.DateTimeFormat('en-CA', { ...o, timeZone: tz }); } catch (e) { f = new Intl.DateTimeFormat('en-CA', { ...o, timeZone: 'UTC' }); }
    fmts[tz] = f;
  }
  const o = {}; f.formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; });
  return { date: o.year + '-' + o.month + '-' + o.day, min: (+o.hour % 24) * 60 + +o.minute, sec: +o.second, hour: +o.hour % 24, minute: +o.minute, second: +o.second };
}
function tzOffset(ms, tz) { const p = parts(ms, tz), [y, m, d] = kParse(p.date); return Date.UTC(y, m - 1, d, 0, p.min, p.sec) - Math.floor(ms / 1000) * 1000; }
function zoned(k, min, tz) { const [y, m, d] = kParse(k), g = Date.UTC(y, m - 1, d, 0, min); let ms = g - tzOffset(g, tz); ms = g - tzOffset(ms, tz); return ms; }
const hostTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } };

/* Every key an admin can override per group of people (Admin → Policies). */
const POLICY_KEYS = ['start', 'grace', 'hours', 'defBreak', 'workdays', 'otMin', 'otRate', 'otEligible', 'halfDayHours', 'minHours', 'lateMarks'];

function defSettings() {
  return {
    org: '', logo: '', tz: hostTz(), start: '09:00', grace: 10, hours: 8, defBreak: 60, workdays: [1, 2, 3, 4, 5],
    locs: {}, companies: [], policies: [], blackouts: [],
    alertRate: 90, lateLimit: 3, idle: 30, depts: [],
    shifts: [], otMin: 30, otApproval: true, otRate: 1, offDayRate: 1, toil: true, toilExpiry: 0,
    multiPunch: false, halfDayHours: 0, minHours: 0, lateMarks: 0, corrLimit: 0, reqCountsPresent: true,
    geo: 'off', offices: [], selfie: 'off', photoDays: 30,
    ipAllow: [], ipMode: 'off', kioskRestrict: 'off', deviceMode: 'off',
    leaveL2Days: 0, escalateHours: 0,
    maxSession: 12, branches: [], smtp: {}, sso: {}, payConnectors: [], mgrSignoff: false, appUrl: '',
    levels: { lv: 1, cr: 1, ot: 1, rq: 1, co: 1 }, rejectReason: true, minBreak: 0, maxBreak: 0, toilApproval: false, deptInfo: {},
    twoFactor: 'off', pwMin: 8, pwComplex: false, lockMinutes: 5, lockAfter: 5,
    retention: { auditDays: 0, mailDays: 0, attendanceYears: 0 },
    webhooks: [],
    onboardingTemplates: [
      { id: 'otpl-std', name: 'Standard onboarding', tasks: ['Sign the employment contract', 'Collect ID and address proof', 'Assign a laptop and work accounts', 'Add to payroll and benefits', 'Introduce the team and assign a buddy', 'Book the first-week check-in'] },
      { id: 'otpl-mgr', name: 'Manager onboarding', tasks: ['Complete standard onboarding', 'Share team goals and budget', 'Set up weekly one-to-ones', 'Introduce key stakeholders'] }
    ],
    leaveTypes: [],
    mail: { newReq: true, decisions: true, lateLimit: true, digest: true, digestAt: '10:30', remindStaff: false, missedOut: true, missedOutAt: '20:00',
      weekly: true, weeklyAt: '09:00', weeklyExtra: '', monthly: false, monthlyTo: '', welcome: true, reset: true, escalation: true }
  };
}
/* Default leave types seeded only into a brand-new workspace (blank()). Existing databases keep whatever leaveTypes they already saved, because normalise() lets the saved settings win. */
const DEFAULT_LEAVE_TYPES = [
  { name: 'Annual leave', days: 14, carry: 5, accrue: true, paid: true },
  { name: 'Medical leave', days: 14, carry: 0, accrue: false, paid: true, certDays: 2 },
  { name: 'Emergency leave', days: 3, carry: 0, accrue: false, paid: true },
  { name: 'Compassionate leave', days: 3, carry: 0, accrue: false, paid: true },
  { name: 'Unpaid leave', days: null, carry: 0, accrue: false, paid: false }
];
function blank() {
  const settings = defSettings(); settings.leaveTypes = DEFAULT_LEAVE_TYPES.map(t => ({ ...t }));
  return { v: 4, settings, users: {}, teams: {}, days: {}, leaves: {}, corr: {}, dec: {}, roster: {}, holidays: {}, audit: [], mailLog: [], mailState: {},
    roles: {}, reqs: {}, swaps: {}, openShifts: {}, notes: {}, announce: {}, reports: {}, apiKeys: {}, resets: {}, devices: {}, certs: {}, payroll: {}, absAck: {}, perf: { goals: {}, reviews: {} } };
}
function normalise(d) {
  const b = blank(), o = { ...b, ...d, settings: { ...b.settings, ...(d.settings || {}) } };
  o.settings.mail = { ...b.settings.mail, ...((d.settings || {}).mail || {}) };
  o.settings.retention = { ...b.settings.retention, ...((d.settings || {}).retention || {}) };
  o.settings.levels = { ...b.settings.levels, ...((d.settings || {}).levels || {}) };
  if (!o.settings.deptInfo || typeof o.settings.deptInfo !== 'object' || Array.isArray(o.settings.deptInfo)) o.settings.deptInfo = {};
  ['users', 'teams', 'days', 'leaves', 'corr', 'dec', 'roster', 'holidays', 'mailState', 'roles', 'reqs', 'swaps', 'openShifts', 'notes', 'announce', 'reports', 'apiKeys', 'resets', 'devices', 'certs', 'payroll', 'absAck'].forEach(k => { if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {}; });
  if (!o.perf || typeof o.perf !== 'object' || Array.isArray(o.perf)) o.perf = {}; ['goals', 'reviews'].forEach(k => { if (!o.perf[k] || typeof o.perf[k] !== 'object' || Array.isArray(o.perf[k])) o.perf[k] = {}; });
  ['smtp', 'sso'].forEach(k => { if (!o.settings[k] || typeof o.settings[k] !== 'object' || Array.isArray(o.settings[k])) o.settings[k] = {}; });
  ['shifts', 'offices', 'policies', 'blackouts', 'companies', 'webhooks', 'ipAllow', 'depts', 'leaveTypes', 'onboardingTemplates', 'branches', 'payConnectors'].forEach(k => { if (!Array.isArray(o.settings[k])) o.settings[k] = []; });
  const L = o.settings.locs && typeof o.settings.locs === 'object' && !Array.isArray(o.settings.locs) ? o.settings.locs : {};
  Object.keys(L).forEach(r => { L[r] = { start: '', grace: null, tz: o.settings.tz, company: '', branch: '', ...L[r] }; });
  Object.values(o.users).forEach(u => { if (u.region && !L[u.region]) L[u.region] = { start: '', grace: null, tz: o.settings.tz, company: '' }; });
  o.settings.locs = L;
  if (Array.isArray(d.holidays)) d.holidays.forEach(h => { if (h && h.id) o.holidays[h.id] = h; });
  ['audit', 'mailLog'].forEach(k => { if (!Array.isArray(o[k])) o[k] = []; });
  if (d.decisions && typeof d.decisions === 'object') Object.entries(d.decisions).forEach(([k, v]) => { const i = k.indexOf('_'); const uid = k.slice(0, i); (o.dec[uid] = o.dec[uid] || {})['lv_' + k.slice(i + 1)] = v; });
  delete o.decisions; delete o.photos; o.v = 4;
  if (d.settings && d.settings.al != null && !(d.settings.leaveTypes)) { /* very old single-file backups had fixed leave fields: keep them as real leave types */
    o.settings.leaveTypes = [{ name: 'Annual leave', days: +d.settings.al, carry: 0, accrue: false, paid: true }];
    if (d.settings.ml != null) o.settings.leaveTypes.push({ name: 'Medical leave', days: +d.settings.ml, carry: 0, accrue: false, paid: true });
  }
  delete o.settings.al; delete o.settings.ml;
  return o;
}

function makeCore(env) {
  const DB = () => env.getD(), ST = () => DB().settings, now = () => env.now();
  const users = () => DB().users;
  const tzOfRegion = rg => (((ST().locs || {})[rg] || {}).tz) || ST().tz || 'UTC';
  const tzOf = uid => tzOfRegion((users()[uid] || {}).region);
  const todayOf = uid => parts(now(), uid ? tzOf(uid) : (ST().tz || 'UTC')).date;
  const hmOf = (ms, uid) => ms ? fm(parts(ms, tzOf(uid)).min) : '–';
  const nm = id => (users()[id] || {}).name || 'Former user';
  const regOf = id => (users()[id] || {}).region || '';
  const recs = id => DB().days[id] || {};
  const leavesOf = id => Object.values(DB().leaves[id] || {});
  const reqsOf = id => Object.values(DB().reqs[id] || {});
  const decOf = (id, k) => (DB().dec[id] || {})[k];
  const lvStatus = (id, l) => { const s = (decOf(id, 'lv_' + l.id) || {}).status; return s === 'approved' || s === 'rejected' || s === 'withdrawn' ? s : 'pending'; };
  const lvStage = (id, l) => ((decOf(id, 'lv_' + l.id) || {}).status === 'pending2' ? 2 : 1);
  const rqStatus = (id, q) => (decOf(id, 'rq_' + q.id) || {}).status || 'pending';
  const holOn = (k, rg) => rg ? Object.values(DB().holidays).find(h => h.date === k && h.region === rg) : null;
  const ltypes = () => ST().leaveTypes || [];
  const ltOf = name => ltypes().find(t => t.name === name) || { name, days: null, paid: true };

  /* ----- policies: admin-defined overrides for groups of people (department, location, role or one person) */
  const polCache = new WeakMap();
  function pol(uid) {
    const S = ST(), list = S.policies; if (!uid || !Array.isArray(list) || !list.length) return S;
    const u = users()[uid]; if (!u) return S;
    let m = polCache.get(list); if (!m) { m = new Map(); polCache.set(list, m); }
    const key = uid + '|' + (u.dept || '') + '|' + (u.region || '') + '|' + (u.role || ''); if (m.has(key)) return m.get(key);
    let set = null;
    for (const p of list) { const w = p.match || {}; if (w.dept && w.dept !== u.dept) continue; if (w.region && w.region !== u.region) continue; if (w.role && w.role !== u.role) continue; if (w.uid && w.uid !== uid) continue; set = { ...(set || {}), ...(p.set || {}) }; }
    const out = set ? { ...S, ...set, _set: set } : S; m.set(key, out); return out;
  }
  function ruleFor(rg, uid) {
    const L = (ST().locs || {})[rg] || {}, o = (uid ? pol(uid)._set : null) || {};
    return { start: o.start || L.start || ST().start, grace: o.grace != null && o.grace !== '' ? Number(o.grace) : (L.grace == null || L.grace === '' ? Number(ST().grace || 0) : Number(L.grace)) };
  }
  const shiftById = id => (ST().shifts || []).find(s => s.id === id);
  function shiftFor(uid, k) {
    const ro = (DB().roster[uid] || {})[k], u = users()[uid] || {}, P = pol(uid);
    if (ro === 'off') return { off: true, name: 'Day off' };
    const s = shiftById(ro || u.shift);
    if (s) return { id: s.id, name: s.name, start: s.start, end: s.end, grace: +s.grace || 0, hours: +s.hours || +P.hours, overnight: !!(s.end && s.end < s.start), rostered: !!ro };
    const L = ruleFor(u.region, uid); return { name: 'Standard', start: L.start, end: '', grace: L.grace, hours: +P.hours, rostered: false };
  }
  const isWorkdayNoRoster = (uid, k) => (pol(uid).workdays || [1, 2, 3, 4, 5]).includes(dow(k)) && !holOn(k, regOf(uid));
  function isWorkday(uid, k) { const ro = (DB().roster[uid] || {})[k]; if (ro === 'off') return false; if (ro) return true; return isWorkdayNoRoster(uid, k); }
  const inMinOf = (r, uid) => r.inMin != null ? r.inMin : parts(r.in, tzOf(uid)).min;
  const permOn = (uid, k) => reqsOf(uid).find(q => q.kind === 'permission' && q.date === k && rqStatus(uid, q) === 'approved');
  function lateMin(r, uid) {
    if (!r || !r.in) return 0; const sh = shiftFor(uid, r.date); if (sh.off || !sh.start) return 0;
    let start = toMin(sh.start); const pq = permOn(uid, r.date); if (pq && toMin(pq.from) <= start && toMin(pq.to) > start) start = toMin(pq.to);
    const d = inMinOf(r, uid) - start; return d > sh.grace ? d : 0;
  }
  const isLate = (r, uid) => lateMin(r, uid) > 0;
  const sessionsOf = r => r.segs && r.segs.length ? r.segs : [{ in: r.in, out: r.out }];
  function breakMin(r, uid) { const mb = +pol(uid).minBreak || 0, v = r.breaks && r.breaks.length ? r.breaks.reduce((a, b) => a + ((b.e || (r.out ? b.s : now())) - b.s) / 6e4, 0) : (r.brk == null ? +pol(uid).defBreak : +r.brk); return Math.max(v, mb); }
  function hoursOf(r, uid) {
    if (!r || !r.in) return 0; const live = r.date >= kAdd(todayOf(uid), -1); let ms = 0;
    sessionsOf(r).forEach(s => { const end = s.out || (live ? now() : s.in); ms += Math.max(0, end - s.in); });
    return Math.max(0, ms / 36e5 - breakMin(r, uid) / 60);
  }
  function otRaw(r, uid) { if (!r || !r.out) return 0; const sh = shiftFor(uid, r.date), P = pol(uid); if (P.otEligible === false || (users()[uid] || {}).otEligible === false) return 0; const full = isWorkday(uid, r.date) ? (sh.hours || +P.hours) : 0; const ot = hoursOf(r, uid) - full; return full && ot * 60 >= (+P.otMin || 0) ? Math.round(ot * 100) / 100 : 0; }
  function otCounted(r, uid) { const raw = otRaw(r, uid); if (!raw) return 0; if (!ST().otApproval) return raw; const d = decOf(uid, 'ot_' + r.date); return d && d.status === 'approved' ? raw : 0; }
  const otWeighted = (r, uid) => otCounted(r, uid) * (+pol(uid).otRate || 1);
  /* Replacement leave a day of work on a non-working day would earn, before any approval. */
  function toilRaw(r, uid) { if (!ST().toil || !r || !r.out || isWorkday(uid, r.date)) return 0; const h = hoursOf(r, uid), f = +pol(uid).hours; return h >= f * .75 ? 1 : h >= f * .4 ? .5 : 0; }
  function toilOf(r, uid) { const raw = toilRaw(r, uid); if (!raw || !ST().toilApproval) return raw; const d = decOf(uid, 'co_' + r.date); return d && d.status === 'approved' ? raw : 0; }
  /* Short or half days on working days, from the minimum-hours policy. 1 = full day, .5 = half day, 0 = counts as absent. */
  function dayFraction(r, uid) {
    if (!r || !r.in || !r.out || !isWorkday(uid, r.date)) return 1; const P = pol(uid), h = hoursOf(r, uid), mn = +P.minHours || 0, hf = +P.halfDayHours || 0;
    if (mn > 0 && h < mn) return 0; if (hf > 0 && h < hf) return .5; return 1;
  }
  const joined = id => { const u = users()[id]; return u ? (u.joinDate || (u.created ? parts(u.created, tzOf(id)).date : '')) : ''; };
  const exitOf = id => (users()[id] || {}).exitDate || '';
  function leaveDays(uid, l, lo, hi) {
    const a = l.from > lo ? l.from : lo, b = l.to < hi ? l.to : hi; if (a > b) return 0;
    if (l.part && l.part !== 'full' && l.from === l.to) return isWorkday(uid, l.from) ? .5 : 0;
    let n = 0; for (let k = a; k <= b; k = kAdd(k, 1)) if (isWorkday(uid, k)) n++; return n;
  }
  function openRec(uid) {
    const t = todayOf(uid), r = recs(uid)[t]; if (r && r.in && !r.out) return r;
    const yk = kAdd(t, -1), y = recs(uid)[yk];
    if (y && y.in && !y.out) { const sh = shiftFor(uid, yk); if (sh.overnight && parts(now(), tzOf(uid)).min < toMin(sh.end) + 360) return y; }
    return null;
  }
  const onLeave = (id, k) => leavesOf(id).find(l => l.from <= k && l.to >= k && lvStatus(id, l) === 'approved');
  const onDutyOn = (id, k) => reqsOf(id).find(q => (q.kind === 'wfh' || q.kind === 'onduty') && q.from <= k && q.to >= k && rqStatus(id, q) === 'approved');
  function dayStatus(id, k) {
    const today = todayOf(id); if (k > today) return 'future'; const j = joined(id); if (j && k < j) return 'before'; const ex = exitOf(id); if (ex && k > ex) return 'after';
    const r = recs(id)[k]; if (r && r.in) return isLate(r, id) ? 'late' : 'present';
    if (!isWorkday(id, k)) return holOn(k, regOf(id)) ? 'holiday' : 'off';
    const lv = onLeave(id, k); if (lv && !(lv.part && lv.part !== 'full')) return 'leave'; if (lv) return k === today ? 'pending' : 'leave';
    if (ST().reqCountsPresent !== false && onDutyOn(id, k)) return 'present';
    return k === today ? 'pending' : 'absent';
  }
  function flagsOf(rate, counted, late) { const f = []; if (rate != null && counted >= 3 && rate * 100 < ST().alertRate) f.push('Attendance ' + pct(rate)); if (late >= ST().lateLimit) f.push(late + ' late arrivals'); return f; }
  function personRange(id, from, to) {
    const today = todayOf(id), j = joined(id), ex = exitOf(id), P = pol(id), wd = P.workdays || [1, 2, 3, 4, 5], last = to < today ? to : today, st = { present: 0, late: 0, leave: 0, absent: 0 }; let wdays = 0, hol = 0;
    for (let k = from; k <= to; k = kAdd(k, 1)) {
      if (j && k < j) continue; if (ex && k > ex) continue;
      if (isWorkday(id, k)) wdays++; else if (holOn(k, regOf(id)) && wd.includes(dow(k)) && !(DB().roster[id] || {})[k]) hol++;
      if (k <= last) { const x = dayStatus(id, k); if (st[x] != null) st[x]++; }
    }
    const ds = Object.values(recs(id)).filter(r => r.date >= from && r.date <= to && r.in && (!ex || r.date <= ex)), h = ds.reduce((a, r) => a + hoursOf(r, id), 0);
    const lv = leavesOf(id).filter(l => l.from <= to && l.to >= from && lvStatus(id, l) === 'approved');
    let paidLv = 0, unpaidLv = 0; lv.forEach(l => { const n = leaveDays(id, l, from, to); if (ltOf(l.kind).paid === false) unpaidLv += n; else paidLv += n; });
    const p = st.present + st.late, rate = p + st.absent ? p / (p + st.absent) : null, lateRecs = ds.filter(r => isLate(r, id)), u = users()[id] || {};
    const halfDays = ds.filter(r => dayFraction(r, id) === .5).length, shortDays = ds.filter(r => dayFraction(r, id) === 0).length;
    const lm = +P.lateMarks || 0, lateLop = lm > 0 ? Math.floor(lateRecs.length / lm) * .5 : 0;
    const lop = st.absent + unpaidLv + halfDays * .5 + shortDays + lateLop;
    return { id, name: nm(id), dept: u.dept || '', emp: u.empId || '', region: u.region || '', from, to, wdays, hol, present: ds.length, late: lateRecs.length,
      lateMins: lateRecs.reduce((a, r) => a + lateMin(r, id), 0), leave: paidLv + unpaidLv, paidLv, unpaidLv, absent: st.absent, hours: h, avg: ds.length ? h / ds.length : 0, rate,
      ot: ds.reduce((a, r) => a + otCounted(r, id), 0), otW: ds.reduce((a, r) => a + otWeighted(r, id), 0), toil: ds.reduce((a, r) => a + toilOf(r, id), 0),
      offHours: ds.filter(r => !isWorkday(id, r.date)).reduce((a, r) => a + hoursOf(r, id), 0),
      halfDays, shortDays, lateLop, lop, payable: Math.max(0, wdays + hol - lop),
      missed: ds.filter(r => !r.out && r.date < kAdd(today, -1)).length, flags: flagsOf(rate, p + st.absent, lateRecs.length), ds, lv };
  }
  const personMonth = (id, mk) => personRange(id, mk + '-01', monthEnd(mk));
  function usedLeave(uid, name, y, inclPending) { y = String(y); return leavesOf(uid).filter(l => l.kind === name && (lvStatus(uid, l) === 'approved' || (inclPending && lvStatus(uid, l) === 'pending'))).reduce((a, l) => a + leaveDays(uid, l, y + '-01-01', y + '-12-31'), 0); }
  function toilEarned(uid, y) {
    const exp = +ST().toilExpiry || 0, t = todayOf(uid);
    return Object.values(recs(uid)).filter(r => r.date.startsWith(String(y)) && (!exp || kAdd(r.date, exp) >= t)).reduce((a, r) => a + toilOf(r, uid), 0);
  }
  function balance(uid, t, y, inclPending) {
    y = String(y); const used = usedLeave(uid, t.name, y, inclPending);
    if (t.toil) { const e = toilEarned(uid, y); return { ent: e, carry: 0, used, left: (+ST().toilExpiry || 0) ? Math.max(0, e - used) : e - used }; }
    if (t.days == null || t.days === '') return { unlimited: true, used };
    const today = todayOf(uid), cy = +today.slice(0, 4), days = +t.days, jy = +(joined(uid) || '1970').slice(0, 4);
    const ent = t.accrue ? (+y < cy ? days : +y > cy ? 0 : Math.round(days * (+today.slice(5, 7)) / 12 * 2) / 2) : days;
    const carry = t.carry > 0 && jy < +y ? Math.min(+t.carry, Math.max(0, days - usedLeave(uid, t.name, +y - 1))) : 0;
    return { ent, carry, used, left: ent + carry - used };
  }
  function todayState(id) {
    const t = todayOf(id), o = openRec(id), r = recs(id)[t]; if (o) return 'in'; if (r && r.in) return 'out';
    if (holOn(t, regOf(id)) && !isWorkday(id, t)) return 'holiday'; const lv = onLeave(id, t); if (lv && !(lv.part && lv.part !== 'full')) return 'leave';
    if (!isWorkday(id, t)) return 'off'; return 'none';
  }
  function shiftLabel(uid, k) { const s = shiftFor(uid, k); return s.off ? 'Day off' : s.name + (s.start ? ' ' + s.start + (s.end ? '–' + s.end : '') : ''); }
  const activeIds = () => Object.values(users()).filter(u => u.active !== false).map(u => u.id);
  /* People who must appear in payroll for a month: active staff plus anyone who left during or after that month. */
  const payrollIds = mk => Object.values(users()).filter(u => u.active !== false || (u.exitDate && u.exitDate >= mk + '-01')).map(u => u.id);
  function teamOf(uid) {
    const u = users()[uid]; if (!u) return [];
    if (env.scopeIds) return env.scopeIds(uid).filter(i => users()[i] && users()[i].active !== false);
    if (u.role === 'admin') return activeIds(); return Object.values(users()).filter(x => x.active !== false && x.manager === uid).map(x => x.id);
  }

  function weekly(ids, from, to, heading) {
    const rows = ids.map(id => personRange(id, from, to)).sort((a, b) => a.name.localeCompare(b.name));
    const mk = (to < todayOf() ? to : todayOf()).slice(0, 7), mrows = ids.map(id => personMonth(id, mk));
    const tot = rows.reduce((a, r) => ({ p: a.p + r.present, l: a.l + r.late, v: a.v + r.leave, ab: a.ab + r.absent, h: a.h + r.hours, o: a.o + r.ot }), { p: 0, l: 0, v: 0, ab: 0, h: 0, o: 0 });
    const flagged = mrows.filter(r => r.flags.length), missed = rows.reduce((a, r) => a + r.missed, 0);
    const range = dshort(from) + ' – ' + dlong(to), pl = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
    const td = 'style="padding:6px 8px;border-bottom:1px solid #e3e6eb;text-align:right"', th = 'style="padding:6px 8px;border-bottom:2px solid #1F2937;text-align:right;font-size:12px;color:#5b6472"';
    const org = String(ST().org || '').replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Attendance System';
    const html = `<div style="font-family:Arial,sans-serif;color:#111827;font-size:14px;max-width:720px"><p style="margin:0 0 8px;color:#5b6472;font-size:12px;font-weight:bold">${esc(org)}</p><h2 style="margin:0 0 4px">Weekly attendance summary</h2><p style="margin:0 0 16px;color:#5b6472">${esc([org, heading, range].filter(Boolean).join(' · '))}</p>
<p style="margin:0 0 16px"><b>${tot.p}</b> days present · <b>${tot.l}</b> late · <b>${fmtD(tot.v)}</b> leave days · <b>${pl(tot.ab, 'absence')}</b> · <b>${fmtH(tot.h)}</b> hours · <b>${fmtH(tot.o)}</b> overtime hours</p>
<table style="border-collapse:collapse;width:100%"><tr><th style="padding:6px 8px;border-bottom:2px solid #1F2937;text-align:left;font-size:12px;color:#5b6472">Employee</th><th ${th}>Present</th><th ${th}>Late</th><th ${th}>Leave</th><th ${th}>Absent</th><th ${th}>Hours</th><th ${th}>Overtime</th></tr>
${rows.map(r => `<tr><td style="padding:6px 8px;border-bottom:1px solid #e3e6eb">${esc(r.name)}</td><td ${td}>${r.present}</td><td ${td}>${r.late}</td><td ${td}>${fmtD(r.leave)}</td><td ${td}>${r.absent}</td><td ${td}>${fmtH(r.hours)}</td><td ${td}>${fmtH(r.ot)}</td></tr>`).join('') || '<tr><td style="padding:6px 8px">No staff in scope.</td></tr>'}</table>
<h3 style="margin:20px 0 6px">Needs attention (month to date)</h3>${flagged.length ? '<ul style="margin:0;padding-left:18px">' + flagged.map(r => `<li>${esc(r.name)}: ${esc(r.flags.join(', '))}</li>`).join('') + '</ul>' : '<p style="margin:0">Nobody is below the alert levels.</p>'}
<h3 style="margin:20px 0 6px">Actions</h3><ul style="margin:0;padding-left:18px"><li>${pl(missed, 'missed clock-out')} in this period</li></ul>
<p style="margin:20px 0 0;color:#5b6472;font-size:12px">Alert levels: below ${ST().alertRate}% attendance or ${ST().lateLimit}+ late arrivals in a month. Automatic message from ${esc(org)}.</p></div>`;
    const text = `Weekly attendance summary — ${org}, ${range}\n\n${rows.map(r => `${r.name}: ${r.present} present, ${r.late} late, ${fmtD(r.leave)} leave, ${r.absent} absent, ${fmtH(r.hours)} h, ${fmtH(r.ot)} h overtime`).join('\n')}\n\nNeeds attention: ${flagged.length ? flagged.map(r => r.name + ' (' + r.flags.join(', ') + ')').join('; ') : 'none'}\nMissed clock-outs: ${missed}\n\nAutomatic message from ${org}.`;
    return { html, text, subject: `${org}: Weekly attendance summary · ${range}`, rows };
  }
  function payrollCsv(ids, mk) {
    const rows = ids.map(id => personMonth(id, mk)).sort((a, b) => a.name.localeCompare(b.name));
    return ['Employee ID,Employee,Department,Location,Month,Working days,Weekday public holidays,Days present,Paid leave days,Unpaid leave days,Absent days,Half days,Short days,Late-mark LOP days,Payable days,Late arrivals,Late minutes,Total hours,Approved overtime hours,Weighted overtime hours,Off-day hours,Replacement leave earned',
      ...rows.map(r => [csvq(r.emp), csvq(r.name), csvq(r.dept), csvq(r.region), mk, r.wdays, r.hol, r.present, fmtD(r.paidLv), fmtD(r.unpaidLv), r.absent, r.halfDays, r.shortDays, fmtD(r.lateLop), fmtD(r.payable), r.late, r.lateMins, fmtH(r.hours), fmtH(r.ot), fmtH(r.otW), fmtH(r.offHours), fmtD(r.toil)].join(','))].join('\n');
  }
  return { tzOfRegion, tzOf, todayOf, hmOf, nm, regOf, recs, leavesOf, reqsOf, decOf, lvStatus, lvStage, rqStatus, holOn, ltypes, ltOf, pol, ruleFor, shiftById, shiftFor, isWorkday, isWorkdayNoRoster, inMinOf,
    lateMin, isLate, breakMin, sessionsOf, hoursOf, otRaw, otCounted, otWeighted, toilOf, toilRaw, dayFraction, joined, exitOf, leaveDays, openRec, onLeave, onDutyOn, permOn, dayStatus, flagsOf, personRange, personMonth, usedLeave, toilEarned, balance,
    todayState, shiftLabel, activeIds, payrollIds, teamOf, weekly, payrollCsv };
}
const util = { pad, kAdd, dow, monthEnd, toMin, fm, fmtH, fmtD, pct, esc, csvq, DOW, MON, dshort, dlong, parts, zoned, hostTz, POLICY_KEYS, defSettings, blank, normalise };
if (typeof module !== 'undefined' && module.exports) module.exports = { makeCore, util }; else { root.makeCore = makeCore; root.AttUtil = util; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
