#!/usr/bin/env node
'use strict';
/* Opt-in demo workspace.
 *
 *   npm run demo:seed            add demo people and sample history (safe to run twice)
 *   npm run demo:seed -- --reset reset the demo people's passwords
 *
 * The live administrator, Yogesh, is never changed. Every demo record uses a
 * stable id and is merged into the existing database, so real data is kept.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { util } = require('../public/core.js');
const { createMongoConnection } = require('../database/connection');
const { initializeDatabase } = require('../database/initialize');
const createRepositories = require('../database/repositories');
const backupMod = require('../database/backup');

try {
  fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').split('\n').forEach(l => {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] == null) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
} catch (e) { }

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const TZ = 'Asia/Calcutta';
const PASSWORD = 'Demo#12345';
const RESET = process.argv.includes('--reset');
let conn, repos, seed, D;
const now = Date.now();
const today = util.parts(now, TZ).date;
const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
const people = {};
const addDays = util.kAdd;
const dow = util.dow;

function hash(pw, salt) {
  return new Promise((resolve, reject) => crypto.scrypt(pw, salt, 32, { N: 16384, r: 8, p: 1 }, (e, key) => e ? reject(e) : resolve(key.toString('hex'))));
}
async function account(key, spec) {
  const id = spec.id;
  const existing = D.users[id];
  const salt = crypto.randomBytes(16).toString('hex');
  const pw = await hash(PASSWORD, salt);
  const base = {
    id, name: spec.name, username: spec.username, empId: spec.empId, dept: spec.dept, title: spec.title,
    region: 'Madurai', shift: spec.shift || 'gen', role: spec.role, manager: spec.manager || '', email: spec.email,
    active: true, created: spec.created || now - 240 * 864e5, joinDate: spec.joinDate, mustChange: !!spec.mustChange
  };
  if (!existing || RESET) Object.assign(base, { salt, algo: 'scrypt', hash: pw, pwAt: now });
  D.users[id] = existing ? Object.assign(existing, base, RESET ? { salt, algo: 'scrypt', hash: pw, pwAt: now } : {}) : base;
  people[key] = id;
  return id;
}

function notification(uid, title, body, kind, at, read) {
  const list = (D.notes[uid] = D.notes[uid] || []);
  const id = 'ndemo' + crypto.createHash('sha1').update(uid + title).digest('hex').slice(0, 12);
  if (list.some(n => n.id === id)) return;
  list.push({
    id,
    at: at || now - 3600e3, kind: kind || 'info', title, body: body || '', read: !!read, ref: ''
  });
}
function decision(uid, key, by, status, when) {
  (D.dec[uid] = D.dec[uid] || {})[key] = { status, by, at: when || now - 864e5, comment: '', stage: 1 };
}

(async () => {
  conn = createMongoConnection(process.env);
  await initializeDatabase(conn);
  repos = createRepositories(conn);
  seed = await repos.loadFullState();
  D = util.normalise(seed);
  // ---- additive settings -------------------------------------------------
  const S = D.settings;
  S.depts = [...new Set([...(S.depts || []), 'Engineering', 'Design', 'People Ops', 'Finance'])];
  const shifts = [
    { id: 'gen', name: 'General 9–6', start: '09:00', end: '18:00', grace: 10, hours: 8 },
    { id: 'early', name: 'Early 8–5', start: '08:00', end: '17:00', grace: 10, hours: 8 },
    { id: 'late', name: 'Late 10–7', start: '10:00', end: '19:00', grace: 10, hours: 8 }
  ];
  shifts.forEach(s => { if (!S.shifts.some(x => x.id === s.id)) S.shifts.push(s); });
  if (!S.leaveTypes.length) {
    S.leaveTypes = [
      { name: 'Casual leave', days: 12, carry: 3, accrue: true, paid: true },
      { name: 'Sick leave', days: 10, carry: 0, accrue: false, paid: true, certDays: 2 },
      { name: 'Earned leave', days: 15, carry: 5, accrue: true, paid: true },
      { name: 'Unpaid leave', days: null, carry: 0, accrue: false, paid: false }
    ];
  }
  const holidays = [
    ['2026-12-25', 'Christmas Day'],
    ['2027-01-01', 'New Year’s Day'],
    ['2027-01-14', 'Pongal'],
    ['2027-01-15', 'Thiruvalluvar Day'],
    ['2027-01-26', 'Republic Day']
  ];
  holidays.forEach(([date, name], i) => {
    const id = 'hdemo' + (i + 1);
    if (!Object.values(D.holidays).some(h => h.date === date && h.region === 'Madurai')) {
      D.holidays[id] = { id, date, name, region: 'Madurai', type: 'Public' };
    }
  });

  // ---- demo people (admin, HR, manager, five employees) -----------------
  await account('admin', { id: 'udemo0001', name: 'Dev Anand', username: 'demo.admin', empId: 'TN-100', dept: 'People Ops', title: 'Workspace Administrator', role: 'admin', email: 'demo.admin@faithandlifetech.com', joinDate: '2023-04-03' });
  await account('hr', { id: 'udemo0002', name: 'Meera Krishnan', username: 'demo.hr', empId: 'TN-101', dept: 'People Ops', title: 'HR Business Partner', role: 'hr', manager: 'udemo0001', email: 'demo.hr@faithandlifetech.com', joinDate: '2024-02-12' });
  await account('manager', { id: 'udemo0003', name: 'Arjun Raman', username: 'demo.manager', empId: 'TN-102', dept: 'Engineering', title: 'Engineering Manager', role: 'manager', manager: 'udemo0001', email: 'demo.manager@faithandlifetech.com', joinDate: '2023-08-21' });
  await account('employee', { id: 'udemo0004', name: 'Aarav Sen', username: 'demo.employee', empId: 'TN-103', dept: 'Engineering', title: 'Software Engineer', role: 'staff', manager: 'udemo0003', email: 'demo.employee@faithandlifetech.com', joinDate: '2025-01-06' });
  await account('riya', { id: 'udemo0005', name: 'Riya Nair', username: 'demo.riya', empId: 'TN-104', dept: 'Design', title: 'Product Designer', role: 'staff', manager: 'udemo0003', email: 'demo.riya@faithandlifetech.com', joinDate: '2025-03-17' });
  await account('arun', { id: 'udemo0006', name: 'Arun Kumar', username: 'demo.arun', empId: 'TN-105', dept: 'Engineering', title: 'Senior Engineer', role: 'staff', manager: 'udemo0003', email: 'demo.arun@faithandlifetech.com', joinDate: '2024-06-10' });
  await account('kavya', { id: 'udemo0007', name: 'Kavya Iyer', username: 'demo.kavya', empId: 'TN-106', dept: 'People Ops', title: 'People Operations Executive', role: 'staff', manager: 'udemo0002', email: 'demo.kavya@faithandlifetech.com', joinDate: '2025-07-01' });
  await account('sam', { id: 'udemo0008', name: 'Sam Fernandes', username: 'demo.sam', empId: 'TN-107', dept: 'Finance', title: 'Finance Analyst', role: 'staff', manager: 'udemo0003', email: 'demo.sam@faithandlifetech.com', joinDate: '2024-11-04' });
  await account('neha', { id: 'udemo0009', name: 'Neha Menon', username: 'demo.neha', empId: 'TN-108', dept: 'Design', title: 'UX Researcher', role: 'staff', manager: 'udemo0003', email: 'demo.neha@faithandlifetech.com', joinDate: addDays(today, -3), created: now - 3 * 864e5, mustChange: true });
  await account('vikram', { id: 'udemo0010', name: 'Vikram Rao', username: 'demo.vikram', empId: 'TN-109', dept: 'Engineering', title: 'QA Engineer', role: 'staff', manager: 'udemo0003', email: 'demo.vikram@faithandlifetech.com', joinDate: addDays(today, -1), created: now - 1 * 864e5, mustChange: true });

  // ---- onboarding checklists (standard template) and one leaver ---------
  const std = (D.settings.onboardingTemplates || [])[0] || { id: '', tasks: [] };
  const onboardDemo = (id, doneCount) => {
    const u = D.users[id]; if (!u || (u.onboard && Array.isArray(u.onboard.tasks))) return;
    u.onboard = {
      done: false, at: now, templateId: std.id,
      tasks: (std.tasks || []).map((label, i) => ({ id: 'tk' + id.slice(-4) + (i + 1), label, done: i < doneCount, ...(i < doneCount ? { at: now - (doneCount - i) * 6 * 3600e3, by: 'udemo0002' } : {}) }))
    };
  };
  onboardDemo('udemo0009', 4); onboardDemo('udemo0010', 2);
  D.users['udemo0008'].exitDate = addDays(today, 21);
  D.users['udemo0008'].offboard = { reason: 'Relocating to Bengaluru', at: now - 2 * 864e5, by: 'udemo0002' };

  // ---- attendance for the last six weeks (generated overtime is approved) --
  const holidaySet = new Set(Object.values(D.holidays).filter(h => h.region === 'Madurai').map(h => h.date));
  const leaveDays = new Set(['udemo0005:' + addDays(today, 4), 'udemo0005:' + addDays(today, 5)]);
  const staffIds = ['udemo0001', 'udemo0002', 'udemo0003', 'udemo0004', 'udemo0005', 'udemo0006', 'udemo0007', 'udemo0008'];
  for (let back = 42; back >= 1; back--) {
    const date = addDays(today, -back);
    if ([0, 6].includes(dow(date)) || holidaySet.has(date)) continue;
    staffIds.forEach((uid, u) => {
      if (leaveDays.has(uid + ':' + date)) return;
      const day = util.zoned(date, 0, TZ) / 864e5;
      const late = (Math.floor(day) + u * 3) % 9 === 0;
      const inMin = (late ? 9 * 60 + 17 + u : 9 * 60 + u + (back % 4));
      const outMin = 18 * 60 + 5 + ((u * 7 + back) % 26);
      const brkS = util.zoned(date, 13 * 60 + (u % 3) * 10, TZ);
      const brkE = brkS + (45 + (u * 5) % 20) * 60e3;
      (D.days[uid] = D.days[uid] || {})[date] = {
        date, in: util.zoned(date, inMin, TZ), inMin, out: util.zoned(date, outMin, TZ),
        mode: (back + u) % 7 === 0 ? 'Work from home' : 'Office',
        breaks: [{ s: brkS, e: brkE }], brk: 60, geo: null, photo: false, ip: '',
        lateMin: Math.max(0, inMin - 9 * 60 - 10), late: inMin > 9 * 60 + 10
      };
      // Approve the generated overtime so month-end opens with a clean readiness check.
      if (outMin - inMin - Math.round((brkE - brkS) / 60000) > 480) {
        const approver = D.users[uid].manager || uid;
        if (!(D.dec[uid] || {})['ot_' + date]) decision(uid, 'ot_' + date, approver, 'approved', now - back * 864e5);
      }
    });
  }

  // ---- leave history and pending approvals -------------------------------
  const leave = (uid, id, kind, from, to, created, decBy, status) => {
    (D.leaves[uid] = D.leaves[uid] || {})[id] = { id, kind, from, to, part: 'full', reason: kind === 'Sick leave' ? 'Fever and rest advised.' : 'Family commitment.', created };
    if (decBy) decision(uid, 'lv_' + id, decBy, status || 'approved', created + 864e5);
  };
  leave('udemo0004', 'ldemo1', 'Sick leave', addDays(today, -14), addDays(today, -14), now - 15 * 864e5, 'udemo0003');
  leave('udemo0004', 'ldemo2', 'Casual leave', addDays(today, 4), addDays(today, 5), now - 6 * 3600e3);
  leave('udemo0005', 'ldemo3', 'Earned leave', addDays(today, 4), addDays(today, 5), now - 3 * 864e5, 'udemo0003');
  leave('udemo0006', 'ldemo4', 'Casual leave', addDays(today, -21), addDays(today, -21), now - 22 * 864e5, 'udemo0003');
  leave('udemo0007', 'ldemo5', 'Sick leave', addDays(today, -7), addDays(today, -7), now - 8 * 864e5, 'udemo0002');

  // ---- one pending correction and one approved correction ----------------
  (D.corr['udemo0008'] = D.corr['udemo0008'] || {})['cdemo1'] = {
    id: 'cdemo1', date: addDays(today, -2), in: '09:04', out: '18:20', reason: 'Forgot to clock out.', created: now - 26 * 3600e3
  };
  (D.corr['udemo0005'] = D.corr['udemo0005'] || {})['cdemo2'] = {
    id: 'cdemo2', date: addDays(today, -9), in: '09:58', out: '18:40', reason: 'Client call ran late.', created: now - 10 * 864e5
  };
  decision('udemo0005', 'cr_cdemo2', 'udemo0003', 'approved', now - 9 * 864e5);

  // ---- WFH and short-leave requests --------------------------------------
  (D.reqs['udemo0006'] = D.reqs['udemo0006'] || {})['rdemo1'] = {
    id: 'rdemo1', kind: 'wfh', from: addDays(today, 2), to: addDays(today, 3), reason: 'Home internet installation.', created: now - 5 * 3600e3
  };
  (D.reqs['udemo0007'] = D.reqs['udemo0007'] || {})['rdemo2'] = {
    id: 'rdemo2', kind: 'permission', date: addDays(today, -4), from: '15:00', to: '17:00', reason: 'Bank appointment.', created: now - 5 * 864e5
  };
  decision('udemo0007', 'rq_rdemo2', 'udemo0002', 'approved', now - 4 * 864e5);

  // ---- roster and announcements ------------------------------------------
  ['udemo0005', 'udemo0006'].forEach((uid, n) => {
    (D.roster[uid] = D.roster[uid] || {})[addDays(today, n + 1)] = n ? 'late' : 'early';
  });
  (D.announce['ademo1'] = D.announce['ademo1'] || {
    id: 'ademo1', title: 'December all-hands', body: 'Join us in the Madurai cafeteria at 4 pm on 19 December for the quarterly update and team awards.', until: '2026-12-19', audience: {}, by: 'udemo0002', created: now - 2 * 864e5
  });
  (D.announce['ademo2'] = D.announce['ademo2'] || {
    id: 'ademo2', title: 'Holiday calendar published', body: 'The 2027 holiday calendar is now available under My leave. Book your year-end leave early.', until: '2027-01-31', audience: {}, by: 'udemo0002', created: now - 5 * 864e5
  });

  // ---- notifications for each role ---------------------------------------
  notification('udemo0003', 'Two requests are waiting', 'Aarav Sen has asked for casual leave and Arun Kumar has asked to work from home.', 'approval', now - 40 * 60e3);
  notification('udemo0003', 'Sam Fernandes asked for a correction', 'Attendance correction for ' + addDays(today, -2) + '.', 'approval', now - 25 * 60e3);
  notification('udemo0004', 'Welcome to Faithandlife People', 'Your employee workspace is ready. Clock in from Time clock or the Home screen.', 'info', now - 2 * 864e5, true);
  notification('udemo0004', 'Your leave request is pending', 'Casual leave for ' + addDays(today, 4) + ' is with Arjun Raman.', 'leave', now - 5 * 3600e3);
  notification('udemo0002', 'Two people joined this month', 'Neha Menon and Vikram Rao are finishing their checklists.', 'info', now - 864e5);
  notification('udemo0002', 'Sam Fernandes is leaving', `Last working day ${addDays(today, 21)}. The Finance handover is in progress.`, 'info', now - 2 * 864e5);
  notification('udemo0005', 'Your leave was approved', 'Earned leave for ' + addDays(today, 4) + ' to ' + addDays(today, 5) + '.', 'decision', now - 2 * 864e5, true);

  D.audit.push({ at: now, by: 'udemo0001', action: 'Demo workspace loaded', detail: 'Faithandlife People demo people and sample history' });

  // ---- save with a pre-seed backup ---------------------------------------
  const backupsDir = path.join(DATA_DIR, 'backups');
  const safety = await backupMod.createSafetyBackup(conn, seed, backupsDir, 'pre-demo-' + stamp, process.env);
  await repos.replaceFullState(D, { initSource: 'demo-seed' });
  await conn.close();

  console.log('Demo workspace added to MongoDB database: ' + conn.dbName);
  console.log('Backup before seeding: ' + safety.mongoFile);
  console.log('');
  console.log('  Administrator  demo.admin     / ' + PASSWORD);
  console.log('  HR             demo.hr        / ' + PASSWORD);
  console.log('  Manager        demo.manager   / ' + PASSWORD);
  console.log('  Employee       demo.employee  / ' + PASSWORD);
  console.log('  Employee       demo.riya      / ' + PASSWORD);
  console.log('');
  console.log('Yogesh (yogesh31) was not changed.');
})().catch(async err => { try { if (conn) await conn.close(); } catch (e) { } console.error(err); process.exit(1); });
