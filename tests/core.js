'use strict';
/* Unit tests for the attendance rules in public/core.js, with fixed dates and a fixed clock.  Run: node tests/core.js */
const { makeCore, util } = require('../public/core.js');
let pass = 0, fail = 0;
const eq = (a, b, m) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; console.log(`  ✗ ${m} (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`); } };
const NOW = Date.UTC(2026, 11, 15, 12, 0); // Tue 15 Dec 2026, 12:00 UTC

function world() {
  const D = util.blank(); D.settings.tz = 'UTC'; D.settings.locs = { HQ: { start: '', grace: null, tz: 'UTC', company: '' } };
  const mk = (id, extra) => { D.users[id] = { id, name: id.toUpperCase(), region: 'HQ', dept: 'Ops', role: 'staff', active: true, joinDate: '2026-01-01', ...extra }; D.days[id] = {}; D.leaves[id] = {}; D.reqs[id] = {}; D.dec[id] = {}; };
  mk('u1'); mk('u2', { dept: 'Sales' }); mk('u3', { active: false, exitDate: '2026-11-10' });
  const C = makeCore({ getD: () => D, now: () => NOW });
  const rec = (uid, date, i, o, x) => { const [y, m, d] = date.split('-').map(Number), t = s => { const [h, mi] = s.split(':').map(Number); return Date.UTC(y, m - 1, d, h, mi); }; D.days[uid][date] = { date, in: t(i), inMin: +i.slice(0, 2) * 60 + +i.slice(3), out: o ? t(o) : null, breaks: [], brk: 0, ...x }; return D.days[uid][date]; };
  return { D, C, rec };
}

console.log('• lateness and approved short leave');
{ const { D, C, rec } = world();
  eq(C.lateMin(rec('u1', '2026-12-01', '09:20', '17:30'), 'u1'), 20, 'late by 20 minutes after a 10 minute grace');
  eq(C.lateMin(rec('u1', '2026-12-02', '09:08', '17:30'), 'u1'), 0, 'inside the grace period is not late');
  D.reqs.u1.p1 = { id: 'p1', kind: 'permission', date: '2026-12-03', from: '09:00', to: '10:00' };
  eq(C.lateMin(rec('u1', '2026-12-03', '09:55', '17:30'), 'u1'), 55, 'pending short leave does not excuse lateness');
  D.dec.u1.rq_p1 = { status: 'approved' }; eq(C.lateMin(D.days.u1['2026-12-03'], 'u1'), 0, 'approved short leave covering the start excuses lateness'); }

console.log('• policies for groups of people');
{ const { D, C } = world();
  D.settings.policies = [{ id: 'p', name: 'Ops short day', match: { dept: 'Ops' }, set: { start: '08:00', hours: 6, grace: 0 } }];
  const a = C.shiftFor('u1', '2026-12-03'), b = C.shiftFor('u2', '2026-12-03'); eq([a.start, a.hours, a.grace], ['08:00', 6, 0], 'matching person gets the policy'); eq([b.start, b.hours, b.grace], ['09:00', 8, 10], 'others keep the organisation rules');
  D.settings.policies = [...D.settings.policies, { id: 'q', name: 'Person override', match: { uid: 'u1' }, set: { hours: 7 } }]; eq(C.shiftFor('u1', '2026-12-03').hours, 7, 'a later, narrower policy wins');
  D.settings.policies = [{ id: 'r', name: 'Sat shift', match: { dept: 'Ops' }, set: { workdays: [1, 2, 3, 4, 5, 6] } }]; eq([C.isWorkday('u1', '2026-12-05'), C.isWorkday('u2', '2026-12-05')], [true, false], 'working days can differ per group'); }

console.log('• half days, short days and late marks');
{ const { D, C, rec } = world();
  D.settings.policies = [{ id: 'p', name: 'Ops', match: { dept: 'Ops' }, set: { halfDayHours: 4, minHours: 1, lateMarks: 2 } }];
  eq(C.dayFraction(rec('u1', '2026-12-01', '09:00', '17:00'), 'u1'), 1, 'full day'); eq(C.dayFraction(rec('u1', '2026-12-02', '09:00', '12:00'), 'u1'), .5, 'under the half-day threshold');
  eq(C.dayFraction(rec('u1', '2026-12-03', '09:00', '09:30'), 'u1'), 0, 'under the minimum counts as absent'); eq(C.dayFraction(rec('u2', '2026-12-02', '09:00', '12:00'), 'u2'), 1, 'other groups are unaffected');
  eq(C.dayFraction(rec('u1', '2026-12-05', '09:00', '09:10'), 'u1'), 1, 'days off are never short days');
  ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'].forEach(d => rec('u1', d, '09:40', '17:40')); const p = C.personRange('u1', '2026-12-07', '2026-12-10');
  eq([p.late, p.lateLop], [4, 1], 'every 2 late marks cost half a day'); eq(p.lop, 1, 'loss of pay includes late marks'); }

console.log('• payroll days');
{ const { D, C } = world();
  let p = C.personMonth('u1', '2026-11'); eq([p.wdays, p.absent, p.payable], [21, 21, 0], 'a month with no attendance and no leave pays nothing');
  D.holidays.h1 = { id: 'h1', date: '2026-11-26', name: 'Test holiday', region: 'HQ' }; p = C.personMonth('u1', '2026-11'); eq([p.wdays, p.hol, p.absent, p.payable], [20, 1, 20, 1], 'weekday holidays are paid but not working days');
  D.settings.leaveTypes = [{ name: 'Paid', days: 20, paid: true }, { name: 'Unpaid', days: null, paid: false }];
  D.leaves.u1.l1 = { id: 'l1', kind: 'Paid', from: '2026-11-02', to: '2026-11-04', part: 'full' }; D.dec.u1.lv_l1 = { status: 'approved' }; D.leaves.u1.l2 = { id: 'l2', kind: 'Unpaid', from: '2026-11-05', to: '2026-11-05', part: 'full' }; D.dec.u1.lv_l2 = { status: 'approved' };
  p = C.personMonth('u1', '2026-11'); eq([p.paidLv, p.unpaidLv, p.absent, p.lop], [3, 1, 16, 17], 'paid leave is paid, unpaid leave is loss of pay');
  D.leaves.u1.l3 = { id: 'l3', kind: 'Paid', from: '2026-11-06', to: '2026-11-06', part: 'am' }; D.dec.u1.lv_l3 = { status: 'approved' }; eq(C.leaveDays('u1', D.leaves.u1.l3, '2026-11-06', '2026-11-06'), .5, 'half-day leave counts as half');
  const csv = C.payrollCsv(['u1'], '2026-11'); eq(csv.split('\n')[0].includes('Half days') && csv.split('\n')[0].includes('Payable days'), true, 'payroll file has the columns payroll needs'); eq(csv.split('\n').length, 2, 'one row per person'); }

console.log('• leavers stay in payroll for their last month');
{ const { D, C } = world();
  eq([C.payrollIds('2026-11').includes('u3'), C.payrollIds('2026-12').includes('u3'), C.payrollIds('2026-10').includes('u3')], [true, false, true], 'inactive staff appear until the month after they leave');
  const p = C.personMonth('u3', '2026-11'); eq(p.wdays, 7, 'days after the last working day are not counted'); eq(C.dayStatus('u3', '2026-11-12'), 'after', 'status after leaving');
  D.users.u1.joinDate = '2026-11-16'; eq(C.personMonth('u1', '2026-11').wdays, 11, 'days before joining are not counted'); }

console.log('• overtime, split sessions, replacement leave');
{ const { D, C, rec } = world();
  D.settings.otApproval = false; D.settings.otMin = 30; D.settings.otRate = 1.5; const r = rec('u1', '2026-12-01', '09:00', '19:00'); eq([C.otRaw(r, 'u1'), C.otCounted(r, 'u1'), C.otWeighted(r, 'u1')], [2, 2, 3], 'overtime and its weighted value');
  D.settings.otApproval = true; eq(C.otCounted(r, 'u1'), 0, 'unapproved overtime does not count'); D.dec.u1.ot_2026_12_01 = { status: 'approved' }; D.dec.u1['ot_2026-12-01'] = { status: 'approved' }; eq(C.otCounted(r, 'u1'), 2, 'approved overtime counts');
  const s = rec('u1', '2026-12-02', '09:00', '17:00', { segs: [{ in: Date.UTC(2026, 11, 2, 9), out: Date.UTC(2026, 11, 2, 12) }, { in: Date.UTC(2026, 11, 2, 13), out: Date.UTC(2026, 11, 2, 17) }] }); eq(C.hoursOf(s, 'u1'), 7, 'split sessions add up and the gap is not paid');
  D.settings.toil = true; D.settings.toilExpiry = 30; rec('u1', '2026-11-28', '09:00', '17:00'); rec('u1', '2026-11-14', '09:00', '17:00'); eq(C.toilEarned('u1', 2026), 1, 'replacement leave expires after the set number of days'); D.settings.toilExpiry = 0; eq(C.toilEarned('u1', 2026), 2, 'no expiry keeps all of it'); }

console.log('• approved work from home and on-duty');
{ const { D, C } = world();
  eq(C.dayStatus('u1', '2026-12-07'), 'absent', 'no record means absent'); D.reqs.u1.w1 = { id: 'w1', kind: 'wfh', from: '2026-12-07', to: '2026-12-08' }; eq(C.dayStatus('u1', '2026-12-07'), 'absent', 'a pending request does not count');
  D.dec.u1.rq_w1 = { status: 'approved' }; eq([C.dayStatus('u1', '2026-12-07'), C.dayStatus('u1', '2026-12-08'), C.dayStatus('u1', '2026-12-09')], ['present', 'present', 'absent'], 'approved days count as present');
  D.settings.reqCountsPresent = false; eq(C.dayStatus('u1', '2026-12-07'), 'absent', 'the setting can turn that off'); }

console.log('• leave balances');
{ const { D, C } = world(); const t = { name: 'Annual', days: 12, carry: 3, accrue: true, paid: true }; D.settings.leaveTypes = [t];
  let b = C.balance('u1', t, 2026, false); eq([b.ent, b.used], [12, 0], 'accrued to date (December = full year)'); D.leaves.u1.a = { id: 'a', kind: 'Annual', from: '2026-12-21', to: '2026-12-23', part: 'full' }; eq(C.balance('u1', t, 2026, true).left, 12 + b.carry - 3, 'pending leave reduces what is left'); eq(C.balance('u1', t, 2026, false).used, 0, 'pending leave is not used yet');
  D.settings.leaveTypes = [{ name: 'Free', days: null }]; eq(C.balance('u1', D.settings.leaveTypes[0], 2026, true).unlimited, true, 'unlimited leave types'); }

console.log('• email summary and scope');
{ const { D, C } = world(); D.settings.org = 'Org'; const w = C.weekly(['u1', 'u2'], '2026-12-07', '2026-12-13', 'All'); eq(w.html.includes('Weekly attendance summary') && w.text.includes('Org'), true, 'weekly summary builds'); const C2 = makeCore({ getD: () => D, now: () => NOW, scopeIds: () => ['u2'] }); eq(C2.teamOf('u1'), ['u2'], 'team scope can come from the permission layer'); }

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
