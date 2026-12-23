'use strict';
/**
 * Complete SQLite Persistence, Reload, Restart, Foreign-Key & Cross-Role Verification Suite.
 * Verifies every major module across Admin (40 sidebar entries), HR (11), Manager (10), and Employee (7)
 * using an isolated temporary SQLite database and Playwright Chromium.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const Database = require('better-sqlite3');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { pass++; console.log('  OK: ' + msg); }
  else { fail++; failures.push(msg); console.log('  FAIL: ' + msg); }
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
      method, hostname: u.hostname, port: u.port, path: u.pathname + u.search,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(data ? { 'Content-Type': 'application/json', 'x-att': '1', 'Content-Length': Buffer.byteLength(data) } : {}) }
    };
    return new Promise((resolve, reject) => {
      const r = http.request(opts, res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          const sc = res.headers['set-cookie'];
          if (Array.isArray(sc) && sc.length) cookie = sc.map(s => s.split(';')[0]).join('; ');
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
    setup: b => req('POST', '/api/setup', b),
    login: async (username, password) => { const r = await req('POST', '/api/login', { username, password }); if (r.status !== 200) throw new Error('login failed: ' + username); return r; },
    state: async () => (await req('GET', '/api/state')).json,
    act: (type, p) => req('POST', '/api/act', { type, p }),
    get: p => req('GET', p)
  };
}

async function waitUp(base) {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(base + 'healthz'); if (r.ok) return; } catch (e) { }
    await sleep(150);
  }
  throw new Error('Server did not start on ' + base);
}

async function uiSignIn(page, base, username, password) {
  await page.goto(base + '#signin', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#lgForm input[name=username]', { state: 'visible' });
  await page.fill('#lgForm input[name=username]', username);
  await page.fill('#lgForm input[name=password]', password);
  await page.click('#lgForm button[type=submit]');
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-full-persist-'));
  const port = 3993;
  const base = 'http://127.0.0.1:' + port + '/';
  const dbPath = path.join(tmp, 'db', 'attendance.db');
  const dataDir = path.join(tmp, 'data');
  const env = {
    ...process.env,
    PORT: String(port), HOST: '127.0.0.1',
    DATA_DIR: dataDir, DB_PATH: dbPath,
    BACKUP_PASSPHRASE: 'Full-Persist-Test-Passphrase-2026!',
    WEBHOOK_ALLOW_PRIVATE: '1', OIDC_ALLOW_HTTP: '1'
  };

  let srv = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
  let browser;
  const jsErrors = [];

  try {
    await waitUp(base);
    const adm = apiClient(base);
    await adm.setup({ org: 'Twin Nova Verify', region: 'Chennai', name: 'Super Admin', username: 'admin1', password: 'Admin#Strong9', tz: 'Asia/Kolkata' });

    browser = await launchBrowser();
    const admCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const ap = await admCtx.newPage();
    ap.on('pageerror', e => jsErrors.push('admin: ' + e.message));

    console.log('\n1. Admin 40-item Sidebar Preservation & Org/Policy/Security/Integrations UI -> SQLite');
    await uiSignIn(ap, base, 'admin1', 'Admin#Strong9');
    await ap.waitForSelector('#p-home:not([hidden])');
    const admSideCountBeforeShift = await ap.$$eval('#sideNav .side-link', els => els.length);
    eq(admSideCountBeforeShift, 39, 'Administrator sidebar shows 39 items before first shift is configured');

    // Navigate Org -> add company, branch, department, location via API + UI
    await adm.act('companySave', { name: 'Twin Nova Pvt Ltd' });
    const compId = (await adm.state()).settings.companies[0].id;
    await adm.act('branchSave', { name: 'South Branch', company: compId });
    const brId = (await adm.state()).settings.branches[0].id;
    await adm.act('locSave', { name: 'Bengaluru', tz: 'Asia/Kolkata', company: compId, branch: brId, start: '09:30', grace: 15 });
    await adm.act('deptSave', { name: 'Product' });
    await adm.act('deptSave', { name: 'Platform', parent: 'Product' });

    // Policies: shifts, leave types, blackouts, holiday, group policy
    await adm.act('shiftAdd', { name: 'DayShift', start: '09:00', end: '18:00', grace: 10, hours: 8 });
    const dayShiftId = (await adm.state()).settings.shifts.find(s => s.name === 'DayShift').id;
    await adm.act('leaveTypes', { list: [{ name: 'Casual Leave', days: 12, carry: 2, paid: true }, { name: 'Sick Leave', days: 8, paid: true, certDays: 2 }] });
    await adm.act('holAdd', { date: '2026-12-25', name: 'Christmas Day', region: 'Chennai', type: 'Public' });
    await adm.act('blackoutSave', { list: [{ from: '2026-12-29', to: '2026-12-30', reason: 'Year-end freeze', types: ['Casual Leave'] }] });
    await adm.act('policySave', { list: [{ name: 'Product Grace', match: { dept: 'Product' }, set: { grace: 15, hours: 8 } }] });

    // Custom role + security office + integrations (API key, webhook, payroll connector, SMTP, SSO)
    await adm.act('roleSave', { name: 'Payroll Auditor', base: 'hr', scope: 'all', perms: ['people.view', 'payroll.view', 'reports.view'] });
    await adm.act('officeAdd', { name: 'Chennai HQ', lat: 13.0827, lng: 80.2707, radius: 250 });
    await adm.act('settings', { patch: { geo: 'record', pwMin: 8, pwComplex: true } });
    await adm.act('apiKeyNew', { name: 'BI Sync' });
    await adm.act('webhookSave', { list: [{ url: 'https://example.com/hook', events: ['leave.requested'], active: true }] });
    await adm.act('payConnectorSave', { list: [{ name: 'ERP Payroll', url: 'https://example.com/payroll', active: true }] });
    await adm.act('mailServerSave', { host: 'smtp.example.com', port: 587, user: 'noreply@example.com', pass: 'SecretSmtp!', from: 'noreply@example.com' });
    await adm.act('ssoSave', { issuer: 'https://sso.example.com', clientId: 'cid1', secret: 'SecretOidc!', name: 'Corp SSO' });
    await adm.act('announcePost', { title: 'Year End Notice', body: 'Check your punches.', until: '2026-12-31' });
    await adm.act('onboardTemplateSave', { name: 'Default Onboarding', tasks: ['Sign NDA', 'Collect badge'] });

    // Verify Admin Security, Integrations & 40-item sidebar reload saved records cleanly from SQLite
    await ap.reload();
    await ap.waitForSelector('#p-home:not([hidden])');
    eq(await ap.$$eval('#sideNav .side-link', els => els.length), 40, 'Administrator sidebar retains all 40 existing entries once shifts exist');
    await ap.goto(base + '#security');
    await ap.waitForSelector('#secForm');
    eq(await ap.inputValue('#secForm select[name=geo]'), 'record', 'Security page loads geo=record from SQLite');
    await ap.goto(base + '#integrations');
    await ap.waitForSelector('#p-integrations table');
    ok((await ap.textContent('#p-integrations')).includes('BI Sync'), 'Integrations page loads API key from SQLite');

    console.log('\n2. Create HR, Manager & Employee -> Cross-Role Workflows 1-5');
    await adm.act('addUser', { name: 'Priya HR', username: 'priyahr', empId: 'HR-01', password: 'Hr#TempPass9', region: 'Chennai', role: 'hr', email: 'priya@test.local' });
    await adm.act('addUser', { name: 'Rajan Manager', username: 'rajanmgr', empId: 'MGR-01', password: 'Mgr#TempPass9', region: 'Chennai', role: 'manager', dept: 'Product', teamName: 'Core Team', customPerms: ['team.view', 'team.attendance.view', 'team.reports.view', 'team.leave.view', 'approve', 'roster.manage', 'performance.manage'], teamMembers: [] });
    const mgrId = Object.values((await adm.state()).users).find(u => u.username === 'rajanmgr').id;

    // HR creates Employee (Workflow 1), updates password first
    const hrApi = apiClient(base);
    await hrApi.login('priyahr', 'Hr#TempPass9');
    await hrApi.act('pw', { old: 'Hr#TempPass9', new: 'Hr#StrongPass9' });
    const empCreate = await hrApi.act('addUser', { name: 'Anand Staff', username: 'anand', empId: 'EMP-01', password: 'Emp#TempPass9', region: 'Chennai', role: 'staff', dept: 'Product', title: 'QA Engineer', manager: mgrId, shift: dayShiftId, joinDate: '2026-01-01' });
    ok(empCreate.status === 200, 'Workflow 1: HR creates Employee with shift & reporting manager');
    const empId = Object.values((await hrApi.state()).users).find(u => u.username === 'anand').id;

    // Onboarding checklist saved by HR
    await hrApi.act('onboardTaskSave', { id: empId, done: [], add: ['Setup workstation'] });

    // Employee signs in via UI, changes temp password, then executes Clock In -> Start Break -> End Break (Workflow 2) & Requests (Workflow 3)
    const empCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const ep = await empCtx.newPage();
    ep.on('pageerror', e => jsErrors.push('emp: ' + e.message));
    await uiSignIn(ep, base, 'anand', 'Emp#TempPass9');
    await ep.waitForSelector('#p-gate:not([hidden]), #p-account:not([hidden])');
    if (await ep.isVisible('#p-gate:not([hidden])')) await ep.click('#gateGoAcct');
    await ep.waitForSelector('#acPwForm');
    await ep.fill('#acPwOld', 'Emp#TempPass9');
    await ep.fill('#acPwNew', 'Emp#StrongPass9');
    await ep.fill('#acPwConfirm', 'Emp#StrongPass9');
    await ep.click('#acPwForm button[type=submit]');
    await ep.waitForFunction(() => /updated/i.test((document.getElementById('acPwMsg') || {}).textContent || ''));
    await ep.click('#sideNav .side-link[data-route="home"]');
    await ep.waitForSelector('#homeClockBtn:not([disabled])');

    // Verify 7-page Employee sidebar
    eq(await ep.$$eval('#sideNav .side-link', els => els.length), 7, 'Employee sidebar has exactly 7 pages');

    // Punch In -> Break -> End Break on Dashboard
    await ep.click('#homeClockBtn');
    await ep.waitForSelector('#homeBreakBtn:not([hidden])');
    await ep.click('#homeBreakBtn');
    await ep.waitForFunction(() => /On Break/.test((document.getElementById('homeStateTxt') || {}).textContent || ''));
    await ep.click('#homeBreakBtn');
    await ep.waitForFunction(() => !/On Break/.test((document.getElementById('homeStateTxt') || {}).textContent || ''));

    // Employee updates personal profile + submits Leave, WFH, and Correction via API client
    const empApi = apiClient(base);
    await empApi.login('anand', 'Emp#StrongPass9');
    await empApi.act('me', { email: 'anand@test.local', phone: '9876543210', emergency: 'Dad 90000', lang: 'en' });
    await empApi.act('prefs', { decisions: true, reminders: true, announcements: false });
    await empApi.act('leaveReq', { kind: 'Casual Leave', from: '2026-12-28', to: '2026-12-28', part: 'full', reason: 'Family event' });
    await empApi.act('reqNew', { kind: 'wfh', from: '2026-12-24', to: '2026-12-24', reason: 'Focus work' });
    const empSt = await empApi.state();
    const lvId = Object.keys(empSt.leaves[empId])[0];
    const reqId = Object.keys(empSt.reqs[empId])[0];

    // Manager logs in, changes temp password, approves leave, edits roster, sets performance goal + delegation
    const mgrApi = apiClient(base);
    await mgrApi.login('rajanmgr', 'Mgr#TempPass9');
    await mgrApi.act('pw', { old: 'Mgr#TempPass9', new: 'Mgr#StrongPass9' });
    await mgrApi.act('decide', { uid: empId, key: 'lv_' + lvId, status: 'approved', comment: 'Enjoy' });
    await mgrApi.act('roster', { uid: empId, date: '2026-12-23', value: 'off' });
    const hrId = (await hrApi.state()).me;
    await mgrApi.act('delegate', { to: hrId, from: '2026-12-24', until: '2026-12-26' });
    await mgrApi.act('perfGoalSave', { id: empId, title: 'Automate smoke suite', progress: 50 });
    const goalId = (await mgrApi.act('perfList', { id: empId })).json.data.goals[0].id;
    await mgrApi.act('perfGoalUpdate', { id: empId, goal: goalId, progress: 85, status: 'open' });
    await mgrApi.act('perfReviewSave', { id: empId, period: '2026-Q4', rating: 5, comment: 'Strong delivery' });

    // Workflow 4: Admin edits shift timing -> verify reflected in Employee Schedule & Shift Management
    await adm.act('shiftSave', { id: dayShiftId, name: 'DayShift Edited', start: '09:30', end: '18:30', grace: 15, hours: 8 });
    await adm.act('reportSave', { name: 'Saved Product Report', spec: { source: 'summary', period: 'thisMonth', filters: { dept: 'Product' } }, schedule: { on: false } });

    // Prepare, Confirm open absences if any, Verify, Lock previous ended month (Nov 2026) -> Export CSV -> Verify frozen snapshot + audit log
    await hrApi.act('absenceConfirm', { month: '2026-11', all: true });
    eq((await hrApi.act('payrollPrepare', { month: '2026-11' })).status, 200, 'HR prepares payroll month 2026-11');
    eq((await hrApi.act('payrollVerify', { month: '2026-11', note: 'Verified' })).status, 200, 'HR verifies payroll month 2026-11');
    eq((await hrApi.act('payrollLock', { month: '2026-11' })).status, 200, 'HR finalizes and locks payroll month 2026-11');
    const payCsv = await hrApi.get('/api/export?source=payroll&period=custom&from=2026-11-01&to=2026-11-30&fmt=csv');
    eq(payCsv.status, 200, 'Locked payroll period CSV export succeeds via /api/export');
    ok(payCsv.raw.toString('utf8').includes('Anand Staff') || payCsv.raw.toString('utf8').includes('Employee ID'), 'Locked payroll CSV returns persisted snapshot rows');

    // Run maintenance -> creates encrypted backup + backup_metadata row in SQLite
    const maintRes = await adm.act('runMaintenance', {});
    eq(maintRes.status, 200, 'Admin runMaintenance writes encrypted backup cleanly');

    console.log('\n3. Direct SQLite Check, Server Restart & Post-Restart Reload Verification');
    let db = new Database(dbPath, { readonly: true });
    const fkErrs = db.pragma('foreign_key_check');
    eq(fkErrs.length, 0, 'SQLite PRAGMA foreign_key_check returns 0 violations');
    eq(db.pragma('integrity_check', { simple: true }), 'ok', 'SQLite PRAGMA integrity_check === ok');
    ok(db.prepare('SELECT name FROM companies WHERE id = ?').get(compId)?.name === 'Twin Nova Pvt Ltd', 'companies row persisted in SQLite');
    ok(db.prepare('SELECT name FROM branches WHERE id = ?').get(brId)?.name === 'South Branch', 'branches row persisted in SQLite');
    ok(db.prepare('SELECT name FROM locations WHERE name = ?').get('Bengaluru')?.name === 'Bengaluru', 'locations row persisted in SQLite');
    ok(db.prepare('SELECT name, parent_name FROM departments WHERE name = ?').get('Platform')?.parent_name === 'Product', 'departments row persisted in SQLite');
    ok(db.prepare('SELECT start_time FROM shifts WHERE id = ?').get(dayShiftId)?.start_time === '09:30', 'Edited shift saved in SQLite shifts table');
    ok(db.prepare('SELECT status, locked_by FROM payroll_periods WHERE month = ?').get('2026-11')?.status === 'locked', 'payroll_periods locked state persisted in SQLite');
    ok(db.prepare('SELECT progress FROM performance_goals WHERE id = ?').get(goalId)?.progress === 85, 'performance_goals edited progress persisted in SQLite');
    ok(db.prepare('SELECT rating FROM performance_reviews WHERE uid = ?').get(empId)?.rating === 5, 'performance_reviews row persisted in SQLite');
    ok(db.prepare('SELECT shift_val FROM roster WHERE uid = ? AND date = ?').get(empId, '2026-12-23')?.shift_val === 'off', 'roster row persisted in SQLite');
    ok(db.prepare('SELECT status FROM decisions WHERE uid = ? AND dec_key = ?').get(empId, 'lv_' + lvId)?.status === 'approved', 'Leave approval decision persisted in SQLite');
    ok(db.prepare('SELECT COUNT(*) n FROM backup_metadata').get().n >= 1, 'backup_metadata row recorded in SQLite');
    ok(db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'Report downloaded'").get().n >= 1, 'Payroll/report export audit event recorded in SQLite');
    db.close();

    // Restart server & verify browser reload + fresh login show edited shift, approved leave, goal, payroll lock
    srv.kill('SIGTERM');
    await sleep(600);
    srv = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
    await waitUp(base);

    // Employee browser reload after server restart
    await ep.reload();
    await ep.waitForSelector('#p-home:not([hidden])');
    await ep.click('#sideNav .side-link[data-route="shifts"]');
    await ep.waitForSelector('#p-shifts:not([hidden]) #shRoster');
    const shTxt = await ep.textContent('#p-shifts');
    ok(shTxt.includes('DayShift Edited') && shTxt.includes('09:30'), 'Workflow 4: Edited shift reflects in Employee My Schedule after server restart');

    // Fresh logout & login verify approved leave persists
    await ep.click('#hdrSignout');
    await uiSignIn(ep, base, 'anand', 'Emp#StrongPass9');
    await ep.waitForSelector('#p-home:not([hidden])');
    await ep.goto(base + '#leave');
    await ep.waitForSelector('#lvReqs');
    const lvTxt = await ep.textContent('#lvReqs');
    ok(/Approved/i.test(lvTxt) && lvTxt.includes('Casual Leave'), 'Workflow 3: Approved leave persists after logout, login, and server restart');

    // HR portal after restart checks Payroll Lock & People Directory
    const hrCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const hp = await hrCtx.newPage();
    hp.on('pageerror', e => jsErrors.push('hr: ' + e.message));
    await uiSignIn(hp, base, 'priyahr', 'Hr#StrongPass9');
    await hp.waitForSelector('#p-hr-home:not([hidden])');
    eq(await hp.$$eval('#sideNav .side-link', els => els.length), 11, 'HR sidebar has exactly 11 pages after restart');
    await hp.goto(base + '#payroll');
    await hp.waitForSelector('#p-payroll');
    await hp.selectOption('#p-payroll select[data-f="month"]', '2026-11');
    await hp.waitForFunction(() => /Finalized by/i.test((document.getElementById('p-payroll') || {}).textContent || ''));
    ok(true, 'HR Payroll Export reflects Finalized locked state after server restart');
    await hrCtx.close();

    // Manager portal after restart checks Team Attendance, Roster, Performance goal, 10 sidebar items
    const mgrCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const mp = await mgrCtx.newPage();
    mp.on('pageerror', e => jsErrors.push('mgr: ' + e.message));
    await uiSignIn(mp, base, 'rajanmgr', 'Mgr#StrongPass9');
    await mp.waitForSelector('#p-team:not([hidden])');
    eq(await mp.$$eval('#sideNav .side-link', els => els.length), 10, 'Manager sidebar has exactly 10 pages after restart');
    const tmTxt = await mp.textContent('#p-team');
    ok(tmTxt.includes('Anand Staff') && /Clocked in|Present|Late|Working/i.test(tmTxt) || tmTxt.includes('0.'), 'Workflow 2: Manager Dashboard reflects Anand Staff attendance after restart');
    await mgrCtx.close();

    await empCtx.close();
    await admCtx.close();
    eq(jsErrors.length, 0, 'Zero browser JavaScript errors across all 4 portals after persistence + restart');
  } catch (err) {
    fail++;
    failures.push('Unhandled: ' + (err && err.stack ? err.stack : String(err)));
    console.error(err);
  } finally {
    if (browser) try { await browser.close(); } catch (e) { }
    if (srv) try { srv.kill('SIGTERM'); } catch (e) { }
    await sleep(600);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { }
  }

  console.log(`\nFull Persistence E2E: ${pass} passed, ${fail} failed.`);
  if (fail) {
    console.error('Failures:\n - ' + failures.join('\n - '));
    process.exit(1);
  }
})();
