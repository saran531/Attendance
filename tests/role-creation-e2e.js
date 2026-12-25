'use strict';
/**
 * Comprehensive E2E test for Role-Based Dynamic User Creation (Employee, HR, Manager, Admin),
 * SQLite schema & relational persistence across server restarts, Manager team scoping,
 * and backend + frontend RBAC enforcement.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { MongoClient } = require('mongodb');
const { startTestMongo } = require('./mongo-helper');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ✓ ' + msg); }
  else { fail++; failures.push(msg); console.log('  ✗ ' + msg); }
}
function eq(a, b, msg) {
  ok(a === b, msg + (a === b ? '' : ` (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`));
}

async function launchBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const exe of candidates) {
    if (fs.existsSync(exe)) return chromium.launch({ executablePath: exe });
  }
  return chromium.launch();
}

function apiClient(base) {
  let cookie = '';
  async function req(method, p, body) {
    const u = new URL(p, base);
    const data = body ? JSON.stringify(body) : null;
    const opts = {
      method,
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(data ? { 'Content-Type': 'application/json', 'x-att': '1', 'Content-Length': Buffer.byteLength(data) } : {})
      }
    };
    return new Promise((resolve, reject) => {
      const r = http.request(opts, res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          const sc = res.headers['set-cookie'];
          if (Array.isArray(sc) && sc.length) {
            cookie = sc.map(s => s.split(';')[0]).join('; ');
          }
          const raw = Buffer.concat(chunks);
          let json = null;
          try { json = JSON.parse(raw.toString('utf8')); } catch (e) { }
          resolve({ status: res.statusCode, json, raw });
        });
      });
      r.on('error', reject);
      if (data) r.write(data);
      r.end();
    });
  }
  return {
    async setup(b) { return req('POST', '/api/setup', b); },
    async login(username, password) {
      const r = await req('POST', '/api/login', { username, password });
      if (r.status !== 200) throw new Error('login failed: ' + (r.json && r.json.error));
      return r;
    },
    async state() { return (await req('GET', '/api/state')).json; },
    async act(type, p) { return req('POST', '/api/act', { type, p }); },
    async err(type, p) {
      const r = await req('POST', '/api/act', { type, p });
      return r.status === 200 ? '' : (r.json && r.json.error) || String(r.status);
    },
    get(p) { return req('GET', p); }
  };
}

async function waitUp(base) {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(base + 'healthz');
      if (r.ok) return;
    } catch (e) { }
    await sleep(200);
  }
  throw new Error('Server did not start on ' + base);
}

async function uiSignIn(page, base, username, password, newPw) {
  await page.goto(base + '#signin', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#lgForm input[name=username]', { state: 'visible' });
  await page.fill('#lgForm input[name=username]', username);
  await page.fill('#lgForm input[name=password]', password);
  await page.click('#lgForm button[type=submit]');
  if (newPw) {
    await page.waitForSelector('#p-gate:not([hidden]), #p-account:not([hidden])');
    if (await page.isVisible('#p-gate:not([hidden])')) {
      await page.click('#gateGoAcct');
    }
    await page.waitForSelector('#p-account:not([hidden])');
    await page.click('#p-account .subtab[data-s="password"]');
    await page.waitForSelector('#acSubPassword:not([hidden])');
    await page.fill('#acPwOld', password);
    await page.fill('#acPwNew', newPw);
    await page.fill('#acPwConfirm', newPw);
    await page.click('#acPwForm button[type=submit]');
    await page.waitForFunction(() => /updated/i.test((document.getElementById('acPwMsg') || {}).textContent || ''), { timeout: 10000 });
    await page.click('#hdrSignout');
    await page.waitForSelector('#lgForm input[name=username]', { state: 'visible' });
    await page.fill('#lgForm input[name=username]', username);
    await page.fill('#lgForm input[name=password]', newPw);
    await page.click('#lgForm button[type=submit]');
  }
}

(async () => {
  const mongo = await startTestMongo('twin_nova_role_e2e');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-role-e2e-'));
  const port = 3989;
  const base = 'http://127.0.0.1:' + port + '/';
  const env = {
    ...process.env,
    ...mongo.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    DATA_DIR: path.join(tmp, 'data'),
    BACKUP_PASSPHRASE: 'Test-Role-Passphrase-2026-Secure!'
  };

  let srv = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
  let browser;
  const jsErrors = [];

  try {
    await waitUp(base);
    ok(true, 'MongoDB server started and initialized cleanly');

    // Bootstrap workspace via API
    const adm = apiClient(base);
    const setupRes = await adm.setup({
      org: 'RoleTest Co',
      region: 'Chennai',
      name: 'Super Admin',
      username: 'superadmin',
      password: 'Admin#Password9',
      tz: 'Asia/Kolkata'
    });
    eq(setupRes.status, 200, 'First-run admin setup succeeds');
    await adm.act('settings', { patch: { depts: ['Engineering', 'Sales', 'HR', 'Finance', 'Operations'] } });

    browser = await launchBrowser();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    p.on('pageerror', e => jsErrors.push('pageerror: ' + e.message));

    console.log('\n1. Admin UI: Dynamic Add Person Role Switching & Creation');
    await uiSignIn(p, base, 'superadmin', 'Admin#Password9');
    await p.waitForSelector('#p-home:not([hidden])');
    await p.goto(base + '#people');
    await p.waitForSelector('#p-people button[data-act="add"]');

    // Open Add Person modal and test dynamic switching & retention of common fields
    await p.click('#p-people button[data-act="add"]');
    await p.waitForSelector('dialog.kit #apRole');

    // Verify Employee fields & field order initially (Role BEFORE ID)
    const fieldOrder = () => p.evaluate(() => {
      const labels = Array.from(document.querySelectorAll('dialog.kit .role-sec:first-child .form-grid label'));
      return labels.map(l => l.textContent.trim());
    });
    eq((await fieldOrder()).slice(0, 6).join(' | '), 'Full name | Username | Email | Role | Employee ID | Location', 'Employee form puts Role before Employee ID');
    eq(await p.textContent('#apIdLabel'), 'Employee ID', 'Initial role Employee shows Employee ID label');
    ok(await p.isVisible('#apRoleBody input[name=title]'), 'Employee role shows Job title input');

    // Test auto-generated username dynamically from Full Name (before manual edit)
    await p.fill('dialog.kit input[name=name]', 'Gokul');
    eq(await p.inputValue('dialog.kit input[name=username]'), 'gokul', 'Auto-generated username for "Gokul" is "gokul"');
    await p.fill('dialog.kit input[name=name]', 'Gokul Nath');
    eq(await p.inputValue('dialog.kit input[name=username]'), 'gokulnath', 'Auto-generated username for "Gokul Nath" is "gokulnath"');
    await p.fill('dialog.kit input[name=name]', 'Arun Kumar @!');
    eq(await p.inputValue('dialog.kit input[name=username]'), 'arunkumar', 'Auto-generated username strips spaces and special characters -> "arunkumar"');

    // Fill common fields (manual edit on username) before switching role
    await p.fill('dialog.kit input[name=username]', 'kavyahr');
    await p.fill('dialog.kit input[name=name]', 'Kavya HR Renamed');
    eq(await p.inputValue('dialog.kit input[name=username]'), 'kavyahr', 'Manually edited username is NOT overwritten when Full Name changes');
    await p.fill('dialog.kit input[name=name]', 'Kavya HR');
    eq(await p.inputValue('dialog.kit input[name=username]'), 'kavyahr', 'Manually edited username stays custom across further Full Name edits');
    await p.fill('dialog.kit input[name=email]', 'kavya@test.local');
    await p.fill('dialog.kit #apEmpId', 'HR-101');
    await p.fill('dialog.kit input[name=password]', 'Kavya#Pass123');

    // Switch role to HR -> check order, retention & dynamic UI
    await p.selectOption('#apRole', 'hr');
    await p.waitForSelector('input[name="hrPerms[]"]');
    eq((await fieldOrder()).slice(0, 6).join(' | '), 'Full name | Username | Email | Role | HR ID | Location', 'HR form puts Role before HR ID');
    eq(await p.textContent('#apIdLabel'), 'HR ID', 'HR role switches ID label to HR ID');
    eq(await p.inputValue('dialog.kit input[name=name]'), 'Kavya HR', 'Common field Full Name retained on role switch');
    eq(await p.inputValue('dialog.kit input[name=username]'), 'kavyahr', 'Common field Username retained on role switch');
    eq(await p.inputValue('dialog.kit #apEmpId'), 'HR-101', 'Common field ID retained on role switch');

    // Verify ALL 11 HR permission checkboxes exist and NONE are auto-checked
    const hrBoxes = await p.locator('input[name="hrPerms[]"]').all();
    eq(hrBoxes.length, 11, 'HR role renders all 11 permission checkboxes');
    const hrCheckedCount = await p.locator('input[name="hrPerms[]"]:checked').count();
    eq(hrCheckedCount, 0, 'HR permissions are NOT auto-checked by default');

    // Switch role to Manager -> check order, retention & cleared role-specific & Manager fields
    await p.selectOption('#apRole', 'manager');
    await p.waitForSelector('input[name="mgrPerms[]"]');
    eq((await fieldOrder()).slice(0, 6).join(' | '), 'Full name | Username | Email | Role | Manager ID | Location', 'Manager form puts Role before Manager ID');
    eq(await p.textContent('#apIdLabel'), 'Manager ID', 'Manager role switches ID label to Manager ID');
    eq(await p.inputValue('dialog.kit input[name=name]'), 'Kavya HR', 'Common fields retained switching HR -> Manager');
    ok((await p.locator('input[name="hrPerms[]"]').count()) === 0, 'HR checkboxes removed when switching to Manager');
    const mgrBoxes = await p.locator('input[name="mgrPerms[]"]').all();
    eq(mgrBoxes.length, 7, 'Manager role renders all 7 permission checkboxes');
    ok(!(await p.isChecked('input[name="mgrPerms[]"][value="team.payroll.view"]')), 'Manager Team Payroll permission is unchecked by default');

    // Create 2 Employees first (Alice Assigned, Bob Unassigned)
    await p.selectOption('#apRole', 'staff');
    await p.fill('dialog.kit input[name=name]', 'Alice Employee');
    await p.fill('dialog.kit input[name=username]', 'alice');
    await p.fill('dialog.kit input[name=email]', 'alice@test.local');
    await p.fill('dialog.kit #apEmpId', 'EMP-001');
    await p.fill('dialog.kit input[name=password]', 'Alice#Pass123');
    await p.selectOption('#apRoleBody select[name=dept]', 'Engineering');
    await p.fill('#apRoleBody input[name=title]', 'Software Engineer');
    await p.click('dialog.kit button[type=submit]');
    await p.waitForSelector('dialog.confirm button[data-ok]');
    await p.click('dialog.confirm button[data-ok]');

    await p.click('#p-people button[data-act="add"]');
    await p.waitForSelector('dialog.kit #apRole');
    await p.fill('dialog.kit input[name=name]', 'Bob Unassigned');
    await p.fill('dialog.kit input[name=username]', 'bob');
    await p.fill('dialog.kit input[name=email]', 'bob@test.local');
    await p.fill('dialog.kit #apEmpId', 'EMP-002');
    await p.fill('dialog.kit input[name=password]', 'Bob#Pass123');
    await p.selectOption('#apRoleBody select[name=dept]', 'Sales');
    await p.click('dialog.kit button[type=submit]');
    await p.waitForSelector('dialog.confirm button[data-ok]');
    await p.click('dialog.confirm button[data-ok]');

    // Verify duplicate Full Name generates sequential unique usernames (arunkumar, arunkumar01, arunkumar02) & saved users can log in
    await p.click('#p-people button[data-act="add"]');
    await p.waitForSelector('dialog.kit #apRole');
    await p.fill('dialog.kit input[name=name]', 'Arun Kumar');
    eq(await p.inputValue('dialog.kit input[name=username]'), 'arunkumar', 'First "Arun Kumar" gets username "arunkumar"');
    await p.fill('dialog.kit input[name=password]', 'Arun#Pass123');
    await p.click('dialog.kit button[type=submit]');
    await p.waitForSelector('dialog.confirm button[data-ok]');
    await p.click('dialog.confirm button[data-ok]');

    await p.click('#p-people button[data-act="add"]');
    await p.waitForSelector('dialog.kit #apRole');
    await p.fill('dialog.kit input[name=name]', 'Arun Kumar');
    eq(await p.inputValue('dialog.kit input[name=username]'), 'arunkumar01', 'Second "Arun Kumar" auto-increments to "arunkumar01"');
    await p.fill('dialog.kit input[name=password]', 'Arun1#Pass123');
    await p.click('dialog.kit button[type=submit]');
    await p.waitForSelector('dialog.confirm button[data-ok]');
    await p.click('dialog.confirm button[data-ok]');

    await p.click('#p-people button[data-act="add"]');
    await p.waitForSelector('dialog.kit #apRole');
    await p.fill('dialog.kit input[name=name]', 'Arun Kumar');
    eq(await p.inputValue('dialog.kit input[name=username]'), 'arunkumar02', 'Third "Arun Kumar" auto-increments to "arunkumar02"');
    await p.click('dialog.kit [data-close]');

    // Backend uniqueness validation check & auto-generated user login check
    eq(await adm.err('addUser', { name: 'Dup Arun', username: 'arunkumar', password: 'Dup#Password9', region: 'Chennai', role: 'staff' }), 'That username is taken.', 'Backend enforces username uniqueness');
    const arun01Api = apiClient(base);
    await arun01Api.login('arunkumar01', 'Arun1#Pass123');
    ok(!!(await arun01Api.state()).me, 'Newly created user logs in with sequential auto-generated username "arunkumar01"');

    // Now create HR user with Department = Other ("People Ops"), Job Title = Senior HR Executive, Contract, and partial permissions
    await p.click('#p-people button[data-act="add"]');
    await p.waitForSelector('dialog.kit #apRole');
    await p.fill('dialog.kit input[name=name]', 'Kavya HR');
    await p.fill('dialog.kit input[name=username]', 'kavyahr');
    await p.fill('dialog.kit input[name=email]', 'kavya@test.local');
    await p.fill('dialog.kit #apEmpId', 'HR-101');
    await p.selectOption('#apRole', 'hr');
    await p.waitForSelector('#apHrDept');
    await p.fill('dialog.kit input[name=password]', 'Kavya#Pass123');
    await p.selectOption('#apHrDept', 'Other');
    await p.fill('#apHrDeptOther', 'People Ops');
    await p.selectOption('#apHrTitle', 'Senior HR Executive');
    await p.selectOption('#apRoleBody select[name=employmentType]', 'Contract');
    // Grant ONLY: View Employee Records, View Leave Requests, Approve / Reject Leave Requests
    await p.check('input[name="hrPerms[]"][value="people.view"]');
    await p.check('input[name="hrPerms[]"][value="leave.view"]');
    await p.check('input[name="hrPerms[]"][value="approve"]');
    await p.click('dialog.kit button[type=submit]');
    await p.waitForSelector('dialog.confirm button[data-ok]');
    await p.click('dialog.confirm button[data-ok]');

    // Now create Manager user assigning ONLY Alice Employee -> Team Size auto-calculates to 1
    await p.click('#p-people button[data-act="add"]');
    await p.waitForSelector('dialog.kit #apRole');
    await p.fill('dialog.kit input[name=name]', 'Vikram Manager');
    await p.fill('dialog.kit input[name=username]', 'vikrammgr');
    await p.fill('dialog.kit input[name=email]', 'vikram@test.local');
    await p.fill('dialog.kit #apEmpId', 'MGR-201');
    await p.selectOption('#apRole', 'manager');
    await p.waitForSelector('input[name="teamMembers[]"]');
    await p.fill('dialog.kit input[name=password]', 'Vikram#Pass123');
    await p.selectOption('#apMgrDept', 'Engineering');
    await p.selectOption('#apMgrTitle', 'Department Head');
    await p.selectOption('#apRoleBody select[name=employmentType]', 'Full-time');
    await p.fill('input[name=teamName]', 'Alpha Engineering');
    const stText0 = await p.textContent('[data-team-size]');
    eq(stText0.trim(), 'Team Size: 0', 'Team Size starts at 0 before assigning members');

    const stAfterCheck = await p.evaluate(() => {
      const labels = Array.from(document.querySelectorAll('.team-member-opt'));
      const alice = labels.find(l => l.textContent.includes('Alice Employee'));
      if (!alice) return '';
      const cb = alice.querySelector('input');
      cb.click();
      return document.querySelector('[data-team-size]').textContent.trim();
    });
    eq(stAfterCheck, 'Team Size: 1', 'Team Size auto-calculates to 1 when Alice is assigned');

    // Grant ONLY: View Assigned Team Members, View Team Attendance, View Team Leave Requests, Approve / Reject Team Leave Requests
    await p.check('input[name="mgrPerms[]"][value="team.view"]');
    await p.check('input[name="mgrPerms[]"][value="team.attendance.view"]');
    await p.check('input[name="mgrPerms[]"][value="team.leave.view"]');
    await p.check('input[name="mgrPerms[]"][value="approve"]');
    await p.click('dialog.kit button[type=submit]');
    await p.waitForSelector('dialog.confirm button[data-ok]');
    await p.click('dialog.confirm button[data-ok]');

    // Test responsive layout on mobile viewport (390x844) without horizontal overflow
    await p.setViewportSize({ width: 390, height: 844 });
    await p.click('#p-people button[data-act="add"]');
    await p.waitForSelector('dialog.kit #apRole');
    await p.selectOption('#apRole', 'manager');
    await p.waitForSelector('input[name="teamMembers[]"]');
    const overflow = await p.evaluate(() => {
      const dlg = document.querySelector('dialog.kit');
      const r = dlg.getBoundingClientRect();
      return r.width > window.innerWidth + 1;
    });
    ok(!overflow, 'Dynamic Add Person modal fits mobile viewport (390px) cleanly');
    await p.click('dialog.kit [data-close]');
    await p.setViewportSize({ width: 1280, height: 900 });

    console.log('\n2. MongoDB Collections, Documents, Indexes & Validation');
    const mc = new MongoClient(mongo.uri); await mc.connect();
    const mdb = mc.db(mongo.dbName);
    const hrRow = await mdb.collection('users').findOne({ username: 'kavyahr' });
    const mgrRow = await mdb.collection('users').findOne({ username: 'vikrammgr' });
    const aliceRow = await mdb.collection('users').findOne({ username: 'alice' });
    const hrPermsRows = (await mdb.collection('user_role_permissions').find({ uid: hrRow.id }).sort({ perm: 1 }).toArray()).map(r => r.perm);
    const mgrPermsRows = (await mdb.collection('user_role_permissions').find({ uid: mgrRow.id }).sort({ perm: 1 }).toArray()).map(r => r.perm);
    const teamRow = await mdb.collection('manager_teams').findOne({ manager_uid: mgrRow.id });
    const teamMembers = (await mdb.collection('manager_team_members').find({ team_id: teamRow.id }).toArray()).map(r => r.employee_uid);
    const idxPerms = (await mdb.collection('user_role_permissions').indexes()).map(x => x.name);
    const idxTeam = (await mdb.collection('manager_team_members').indexes()).map(x => x.name);
    await mc.close();

    eq(hrRow.empId, 'HR-101', 'MongoDB saved HR ID into users.empId');
    eq(hrRow.dept, 'People Ops', 'MongoDB saved custom HR "Other" department');
    eq(hrRow.title, 'Senior HR Executive', 'MongoDB saved HR Job Title');
    eq(hrRow.employmentType, 'Contract', 'MongoDB saved HR Employment Type');
    eq(hrRow.hasCustomPerms, true, 'MongoDB flagged HR user hasCustomPerms = true');
    eq(hrPermsRows.join(','), 'approve,leave.view,people.view', 'MongoDB saved exact HR permissions in user_role_permissions');
    eq(mgrRow.empId, 'MGR-201', 'MongoDB saved Manager ID');
    eq(mgrRow.employmentType, 'Full-time', 'MongoDB saved Manager Employment Type');
    eq(mgrPermsRows.join(','), 'approve,team.attendance.view,team.leave.view,team.view', 'MongoDB saved exact Manager permissions in user_role_permissions');
    eq(teamRow.name, 'Alpha Engineering', 'MongoDB saved manager_teams doc with Team Name');
    eq(teamMembers.join(','), aliceRow.id, 'MongoDB saved exact assigned employee in manager_team_members');
    ok(idxPerms.some(n => n.includes('ux_user_role_perms_uid_perm')), 'Index ux_user_role_perms_uid_perm exists');
    ok(idxTeam.some(n => n.includes('ix_manager_team_members_emp')), 'Index ix_manager_team_members_emp exists');

    // Negative server-side validation & escalation checks
    eq(await adm.err('addUser', { name: 'Dup', username: 'dupemp', password: 'Dup#Password9', empId: 'HR-101', region: 'Chennai', role: 'staff' }), 'That employee ID is already in use.', 'Duplicate HR/Employee ID rejected');
    eq(await adm.err('addUser', { name: 'Bad Type', username: 'badtype', password: 'Bad#Password9', region: 'Chennai', role: 'hr', employmentType: 'Intern', customPerms: [] }), 'Pick a valid employment type (Full-time, Part-time, or Contract).', 'Invalid employment type rejected');
    eq(await adm.err('addUser', { name: 'Bad Perm', username: 'badperm', password: 'Bad#Password9', region: 'Chennai', role: 'hr', customPerms: ['*'] }), 'Unknown permission: *', 'Wildcard escalation rejected on customPerms');
    eq(await adm.err('addUser', { name: 'Bad Member', username: 'badmem', password: 'Bad#Password9', region: 'Chennai', role: 'manager', teamMembers: ['nonexistent-id'], customPerms: [] }), 'Every assigned team member must be an existing active employee.', 'Nonexistent team member rejected');

    console.log('\n3. Server Restart Persistence');
    srv.kill('SIGTERM');
    await sleep(600);
    srv = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
    await waitUp(base);

    const admAfter = apiClient(base);
    await admAfter.login('superadmin', 'Admin#Password9');
    const stAfter = await admAfter.state();
    const restartedTeam = Object.values(stAfter.teams || {}).find(t => t.managerUid === mgrRow.id);
    ok(!!stAfter.users[hrRow.id] && stAfter.users[hrRow.id].employmentType === 'Contract', 'HR user & employmentType persist across server restart');
    ok(!!restartedTeam && restartedTeam.name === 'Alpha Engineering' && restartedTeam.members.join(',') === aliceRow.id, 'Manager team & members persist across server restart');

    console.log('\n4. Role-Based Login Dashboards & Strict Backend + Frontend RBAC');
    // Employee signs in, changes temp password, tests personal attendance + break + blocked APIs
    const empCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const empPage = await empCtx.newPage();
    empPage.on('pageerror', e => jsErrors.push('emp pageerror: ' + e.message));
    await uiSignIn(empPage, base, 'alice', 'Alice#Pass123', 'Alice#NewPass9');
    await empPage.waitForSelector('#p-home:not([hidden])');
    ok(empPage.url().includes('#home'), 'Employee lands on Home dashboard (#home)');
    ok(!(await empPage.isVisible('#sideNav [data-route="hr-home"]')), 'Employee does not see HR dashboard nav link');
    ok(!(await empPage.isVisible('#sideNav [data-route="team"]')), 'Employee does not see Manager Team nav link');
    await empCtx.close();

    const aliceApi = apiClient(base);
    await aliceApi.login('alice', 'Alice#NewPass9');
    eq((await aliceApi.act('punch', { mode: 'Office' })).json.res, 'in', 'Employee clocks in normally');
    eq((await aliceApi.act('break', {})).json.msg, 'Break started.', 'Employee starts break normally');
    eq((await aliceApi.act('break', {})).json.msg, 'Break ended.', 'Employee ends break normally');
    eq(await aliceApi.err('addUser', { name: 'X', username: 'xemp', password: 'Xx#Password9', region: 'Chennai' }), 'Not allowed.', 'Employee blocked from addUser');
    eq(await aliceApi.err('hrDashboard', {}), 'Not allowed.', 'Employee blocked from hrDashboard');
    eq(await aliceApi.err('payrollPrepare', { month: '2026-01' }), 'Not allowed.', 'Employee blocked from payrollPrepare');

    // Restricted HR logs in -> opens HR dashboard (#hr-home) & blocks unauthorized modules
    const hrCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const hrPage = await hrCtx.newPage();
    hrPage.on('pageerror', e => jsErrors.push('hr pageerror: ' + e.message));
    await uiSignIn(hrPage, base, 'kavyahr', 'Kavya#Pass123', 'Kavya#NewPass9');
    await hrPage.waitForSelector('#p-hr-home:not([hidden])');
    ok(hrPage.url().includes('#hr-home'), 'HR user automatically lands on HR dashboard (#hr-home)');
    ok(await hrPage.isVisible('#sideNav [data-route="people"]'), 'HR sees People directory (people.view granted)');
    ok(await hrPage.isVisible('#sideNav [data-route="leave-admin"]'), 'HR sees Leave admin (leave.view granted)');
    ok(!(await hrPage.isVisible('#sideNav [data-route="approvals"]')), 'HR sidebar excludes standalone Approvals (merged into Leave/Attendance Management)');
    ok(!(await hrPage.isVisible('#sideNav [data-route="payroll"]')), 'HR does NOT see Payroll nav (payroll unchecked)');
    ok(!(await hrPage.isVisible('#sideNav [data-route="attendance-admin"]')), 'HR does NOT see Attendance admin (attendance unchecked)');
    ok(!(await hrPage.isVisible('#sideNav [data-route="reports"]')), 'HR does NOT see Reports nav (reports unchecked)');
    await hrPage.goto(base + '#people');
    await hrPage.waitForSelector('#p-people:not([hidden])');
    ok(!(await hrPage.isVisible('#p-people button[data-act="add"]')), 'HR without Add New Employees permission does not see Add person button');
    await hrCtx.close();

    const hrApi = apiClient(base);
    await hrApi.login('kavyahr', 'Kavya#NewPass9');
    const hrState = await hrApi.state();
    ok(!hrState.days[aliceRow.id], 'Backend state does NOT expose attendance days to HR without attendance.view');
    eq(Object.keys(hrState.payroll || {}).length, 0, 'Backend state does NOT expose payroll periods to HR without payroll permission');
    eq(await hrApi.err('addUser', { name: 'Hack', username: 'hackemp', password: 'Hack#Password9', region: 'Chennai' }), 'Not allowed.', 'HR without Add New Employees blocked from addUser');
    eq(await hrApi.err('updUser', { id: aliceRow.id, dept: 'Sales', region: 'Chennai', role: 'staff', active: true }), 'Not allowed.', 'HR without Edit Employee Records blocked from updUser');
    eq(await hrApi.err('payrollPrepare', { month: '2026-01' }), 'Not allowed.', 'HR without Manage Payroll blocked from payrollPrepare');
    eq(await hrApi.err('reportRun', { spec: { source: 'summary', period: 'thisMonth' } }), 'Not allowed.', 'HR without Generate Reports blocked from reportRun');

    // Manager logs in -> opens Manager dashboard (#team) & ONLY accesses assigned team member Alice
    const mgrCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const mgrPage = await mgrCtx.newPage();
    mgrPage.on('pageerror', e => jsErrors.push('mgr pageerror: ' + e.message));
    await uiSignIn(mgrPage, base, 'vikrammgr', 'Vikram#Pass123', 'Vikram#NewPass9');
    await mgrPage.waitForSelector('#p-team:not([hidden])');
    ok(mgrPage.url().includes('#team'), 'Manager user automatically lands on Team overview (#team)');
    const teamText = await mgrPage.textContent('#p-team');
    ok(teamText.includes('Alice Employee'), 'Manager Team overview shows assigned employee Alice');
    ok(!teamText.includes('Bob Unassigned'), 'Manager Team overview hides unassigned employee Bob');
    ok(!(await mgrPage.isVisible('#sideNav [data-route="payroll"]')), 'Manager does NOT see Team payroll nav (default unchecked)');
    ok(!(await mgrPage.isVisible('#sideNav [data-route="performance"]')), 'Manager does NOT see Performance nav (unchecked)');
    ok(!(await mgrPage.isVisible('#sideNav [data-route="team-reports"]')), 'Manager does NOT see Team reports nav (unchecked)');
    await mgrCtx.close();

    const mgrApi = apiClient(base);
    await mgrApi.login('vikrammgr', 'Vikram#NewPass9');
    const mgrState = await mgrApi.state();
    const bobRow = Object.values(stAfter.users).find(u => u.username === 'bob');
    ok(!!mgrState.users[aliceRow.id], 'Manager backend state includes assigned Alice');
    ok(!mgrState.users[bobRow.id], 'Manager backend state strictly excludes unassigned Bob');
    ok(!mgrState.days[bobRow.id], 'Manager backend state strictly excludes unassigned Bob attendance');
    eq((await mgrApi.get('/api/export?source=payroll&period=lastMonth&fmt=csv')).status, 400, 'Manager without Team Payroll blocked from payroll export');
    eq(await mgrApi.err('reportRun', { spec: { source: 'payroll', period: 'lastMonth' } }), 'Not allowed.', 'Manager without reports/payroll blocked from payroll reportRun');
    eq(await mgrApi.err('manualEntry', { uid: bobRow.id, date: '2026-01-05', in: '09:00', out: '17:00' }), 'Not allowed.', 'Manager without attendance.edit blocked from manualEntry');
    eq(await mgrApi.err('leaveFor', { uid: bobRow.id, kind: 'Casual leave', from: '2026-01-10', to: '2026-01-10', reason: 'test' }), 'You can only add leave for people you manage.', 'Manager blocked from acting on unassigned employee');

    eq(jsErrors.length, 0, 'Zero uncaught browser JS errors across Admin, Employee, HR and Manager sessions');
  } catch (err) {
    fail++;
    failures.push('Unhandled error: ' + (err && err.stack ? err.stack : String(err)));
    console.error(err);
  } finally {
    if (browser) try { await browser.close(); } catch (e) { }
    if (srv) try { srv.kill('SIGTERM'); } catch (e) { }
    await mongo.stop();
    await sleep(600);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { }
  }

  console.log(`\nRole creation E2E: ${pass} passed, ${fail} failed.`);
  if (fail) {
    console.error('Failures:\n - ' + failures.join('\n - '));
    process.exit(1);
  }
})();
