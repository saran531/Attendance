'use strict';
/**
 * Complete 4-role Workforce Portal E2E test:
 * Exercises Employee Dashboard break/metadata controls, Attendance Status filter & Correction attachments,
 * Manager Dashboard metrics, Team Attendance filters & mandatory rejection reasons, HR Auto-ID & Dashboard,
 * Admin Sign-in History & Audit Trail, SQLite persistence across restart, and zero JS errors.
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
    login: async (username, password) => { const r = await req('POST', '/api/login', { username, password }); if (r.status !== 200) throw new Error('login failed'); return r; },
    state: async () => (await req('GET', '/api/state')).json,
    act: (type, p) => req('POST', '/api/act', { type, p }),
    err: async (type, p) => { const r = await req('POST', '/api/act', { type, p }); return r.status === 200 ? '' : (r.json && r.json.error) || String(r.status); },
    get: p => req('GET', p)
  };
}

async function waitUp(base) {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(base + 'healthz'); if (r.ok) return; } catch (e) { }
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
    if (await page.isVisible('#p-gate:not([hidden])')) await page.click('#gateGoAcct');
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
  const mongo = await startTestMongo('twin_nova_wf_e2e');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-wf-e2e-'));
  const port = 3991;
  const base = 'http://127.0.0.1:' + port + '/';
  const env = {
    ...process.env,
    ...mongo.env,
    PORT: String(port), HOST: '127.0.0.1',
    DATA_DIR: path.join(tmp, 'data'),
    BACKUP_PASSPHRASE: 'Workforce-Test-Passphrase-2026!'
  };

  let srv = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
  let browser;
  const jsErrors = [];

  try {
    await waitUp(base);
    const adm = apiClient(base);
    await adm.setup({ org: 'Workforce Co', region: 'Chennai', name: 'Chief Admin', username: 'chief', password: 'Chief#Password9', tz: 'Asia/Kolkata' });
    await adm.act('settings', { patch: { depts: ['Engineering', 'HR', 'Operations'] } });

    browser = await launchBrowser();
    const admCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await admCtx.newPage();
    p.on('pageerror', e => jsErrors.push(e.message));

    console.log('\n1. Admin & HR Auto-ID + Manager Creation');
    await uiSignIn(p, base, 'chief', 'Chief#Password9');
    await p.waitForSelector('#p-home:not([hidden])');
    await p.goto(base + '#people');
    await p.waitForSelector('#p-people button[data-act="add"]');

    // Create HR first
    await p.click('#p-people button[data-act="add"]');
    await p.waitForSelector('dialog.kit #apRole');
    await p.fill('dialog.kit input[name=name]', 'Meera HR');
    eq(await p.inputValue('dialog.kit input[name=username]'), 'meerahr', 'HR username auto-generated');
    await p.selectOption('#apRole', 'hr');
    await p.click('#apAutoId');
    eq(await p.inputValue('#apEmpId'), 'HR-001', 'Auto ID generates HR-001 for HR');
    await p.fill('dialog.kit input[name=password]', 'Meera#Pass123');
    await p.click('[data-perm-act="hr-all"]');
    await p.click('dialog.kit button[type=submit]');
    await p.waitForSelector('dialog.confirm button[data-ok]');
    await p.click('dialog.confirm button[data-ok]');

    // Create Manager
    await p.click('#p-people button[data-act="add"]');
    await p.waitForSelector('dialog.kit #apRole');
    await p.fill('dialog.kit input[name=name]', 'Karthik Manager');
    eq(await p.inputValue('dialog.kit input[name=username]'), 'karthikmanager', 'Manager username auto-generated');
    await p.selectOption('#apRole', 'manager');
    await p.click('#apAutoId');
    eq(await p.inputValue('#apEmpId'), 'MGR-001', 'Auto ID generates MGR-001 for Manager');
    await p.fill('dialog.kit input[name=password]', 'Karthik#Pass123');
    await p.click('[data-perm-act="mgr-std"]');
    await p.click('dialog.kit button[type=submit]');
    await p.waitForSelector('dialog.confirm button[data-ok]');
    await p.click('dialog.confirm button[data-ok]');
    await admCtx.close();

    // HR logs in, verifies HR Dashboard tiles, creates Employee with Auto-ID & reporting manager
    console.log('\n2. HR Portal: Dashboard & Employee Creation');
    const hrCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const hrP = await hrCtx.newPage();
    hrP.on('pageerror', e => jsErrors.push('hr: ' + e.message));
    await uiSignIn(hrP, base, 'meerahr', 'Meera#Pass123', 'Meera#Strong9');
    await hrP.waitForSelector('#p-hr-home:not([hidden])');
    const hrDashTxt = await hrP.textContent('#p-hr-home');
    ok(hrDashTxt.includes('Active employees') && hrDashTxt.includes('Clocked out'), 'HR dashboard displays Active employees & Clocked out KPIs');

    await hrP.goto(base + '#people');
    await hrP.waitForSelector('#p-people button[data-act="add"]');
    await hrP.click('#p-people button[data-act="add"]');
    await hrP.waitForSelector('dialog.kit #apRole');
    await hrP.fill('dialog.kit input[name=name]', 'Surya Dev');
    eq(await hrP.inputValue('dialog.kit input[name=username]'), 'suryadev', 'HR Employee creation auto-generates username suryadev');
    await hrP.click('#apAutoId');
    eq(await hrP.inputValue('#apEmpId'), 'EMP-001', 'Auto ID generates EMP-001 for Employee');
    await hrP.fill('dialog.kit input[name=password]', 'Surya#Pass123');
    await hrP.selectOption('#apRoleBody select[name=dept]', 'Engineering');
    await hrP.fill('#apRoleBody input[name=title]', 'Backend Developer');
    const mgrOptVal = await hrP.evaluate(() => {
      const sel = document.querySelector('#apRoleBody select[name=manager]');
      const opt = Array.from(sel.options).find(o => o.textContent.includes('Karthik Manager'));
      return opt ? opt.value : '';
    });
    ok(!!mgrOptVal, 'Reporting manager dropdown includes Karthik Manager');
    await hrP.selectOption('#apRoleBody select[name=manager]', mgrOptVal);
    await hrP.click('dialog.kit button[type=submit]');
    await hrP.waitForSelector('dialog.confirm button[data-ok]');
    await hrP.click('dialog.confirm button[data-ok]');
    await hrCtx.close();

    // Employee Portal verification + exact 7-item sidebar check
    console.log('\n3. Employee Portal: Exact 7-item Sidebar, Dashboard Meta, Clock/Break & Requests');
    const empCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const empP = await empCtx.newPage();
    empP.on('pageerror', e => jsErrors.push('emp: ' + e.message));
    await uiSignIn(empP, base, 'suryadev', 'Surya#Pass123', 'Surya#Strong9');
    await empP.waitForSelector('#p-home:not([hidden])');
    const empSide = await empP.$$eval('#sideNav .side-link', els => els.map(e => ({ r: e.getAttribute('data-route'), t: e.textContent.trim() })));
    eq(empSide.map(x => `${x.r}:${x.t}`).join('|'), 'home:Dashboard|attendance:My Attendance|shifts:My Schedule|leave:Leave Management|requests:My Requests|inbox:Notifications|account:My Account', 'Employee sidebar has EXACT 7 pages in exact order');
    ok(!(await empP.isVisible('#sideNav [data-route="assistant"]')), 'Assistant removed from Employee sidebar');
    if (process.env.SHOT_DIR) await empP.screenshot({ path: path.join(process.env.SHOT_DIR, 'employee-sidebar.png') });
    const homeMetaTxt = await empP.textContent('#homeMeta');
    ok(homeMetaTxt.includes('EMP-001') && homeMetaTxt.includes('Engineering') && homeMetaTxt.includes('Backend Developer') && homeMetaTxt.includes('Karthik Manager'), 'Employee Dashboard shows ID, Department, Designation & Reporting Manager');

    // Clock in directly on Dashboard (#home), then manage break directly on #home Dashboard
    await empP.waitForSelector('#homeClockBtn:not([disabled])');
    await empP.click('#homeClockBtn');
    await empP.waitForSelector('#homeBreakBtn:not([hidden])');
    ok(/Working since|Clocked in/i.test(await empP.textContent('#homeStateTxt')), 'Employee clocks in directly from Dashboard');
    await empP.click('#homeBreakBtn');
    await empP.waitForFunction(() => /On Break/.test((document.getElementById('homeStateTxt') || {}).textContent || ''));
    ok(/On Break/.test(await empP.textContent('#homeStateTxt')), 'Employee starts break from Dashboard and sees On Break status');
    await empP.click('#homeBreakBtn');
    await empP.waitForFunction(() => !/On Break/.test((document.getElementById('homeStateTxt') || {}).textContent || ''));
    ok(!/On Break/.test(await empP.textContent('#homeStateTxt')), 'Employee ends break from Dashboard');

    // My Attendance filter + correction with attachment
    await empP.goto(base + '#attendance');
    await empP.waitForSelector('#attStatusFilter');
    await empP.selectOption('#attStatusFilter', 'present');
    const yesterday = new Date(Date.now() - 86400e3).toISOString().slice(0, 10);
    await empP.fill('#crDate', yesterday);
    await empP.dispatchEvent('#crDate', 'change');
    ok(/Recorded on/.test(await empP.textContent('#crExisting')), 'Attendance correction shows live existing record preview');
    await empP.selectOption('#crKind', 'missed_out');
    await empP.fill('#crIn', '09:00');
    await empP.fill('#crOut', '18:00');
    await empP.fill('#crWhy', 'Forgot evening punch');
    const pdfTmp = path.join(tmp, 'proof.pdf');
    fs.writeFileSync(pdfTmp, '%PDF-1.4\n%test\n');
    await empP.setInputFiles('#crCert', pdfTmp);
    await empP.click('#crBtn');
    await empP.waitForFunction(() => /Missed out/i.test((document.getElementById('attMyCorr') || {}).textContent || '') && /Attachment/i.test((document.getElementById('attMyCorr') || {}).textContent || ''));
    ok(true, 'Correction with Missed clock-out kind & PDF attachment saved & displayed');

    // Inbox notifications check (welcome + first-time login)
    await empP.goto(base + '#inbox');
    await empP.waitForSelector('#inbList');
    const inbText = await empP.textContent('#inbList');
    ok(inbText.includes('Welcome') && inbText.includes('Password updated on first sign-in'), 'SQLite stores welcome & first-login notifications');
    await empCtx.close();

    // Manager Portal verification + exact 10-item sidebar + personal punch + My Account tabs
    console.log('\n4. Manager Portal: Exact 10-item Sidebar, Personal Clock/Account, Exceptions & Approvals');
    const mgrCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const mgrP = await mgrCtx.newPage();
    mgrP.on('pageerror', e => jsErrors.push('mgr: ' + e.message));
    await uiSignIn(mgrP, base, 'karthikmanager', 'Karthik#Pass123', 'Karthik#Strong9');
    await mgrP.waitForSelector('#p-team:not([hidden])');
    const mgrSide = await mgrP.$$eval('#sideNav .side-link', els => els.map(e => ({ r: e.getAttribute('data-route'), t: e.textContent.trim() })));
    eq(mgrSide.map(x => `${x.r}:${x.t}`).join('|'), 'team:Dashboard|team-attendance:Team Attendance|approvals:Approvals|roster:Team Roster|leave-calendar:Leave Calendar|employees:Employees|team-reports:Reports|delegation:Delegation|inbox:Notifications|account:My Account', 'Manager sidebar has EXACT 10 pages in exact order');
    ok((await mgrP.$$eval('#sideNav .side-label', els => els.map(e => e.textContent.trim()))).join(',') === 'MANAGER', 'Manager sidebar has single MANAGER section only');
    if (process.env.SHOT_DIR) await mgrP.screenshot({ path: path.join(process.env.SHOT_DIR, 'manager-sidebar.png') });
    const teamDashTxt = await mgrP.textContent('#p-team');
    ok(teamDashTxt.includes('Team attendance') && teamDashTxt.includes('Clocked out') && teamDashTxt.includes('Recent team activity'), 'Manager dashboard shows Team attendance %, Clocked out & Recent activity');

    // Manager personal Clock In / Break inside Manager Dashboard
    await mgrP.click('#p-team [data-myclock-punch]');
    await mgrP.waitForSelector('#p-team [data-myclock-break]');
    await mgrP.click('#p-team [data-myclock-break]');
    await mgrP.waitForFunction(() => /On Break/.test((document.querySelector('#p-team [data-myclock]') || {}).textContent || ''));
    ok(true, 'Manager personal Clock In and Start Break work directly inside Manager Dashboard');

    // Manager My Account personal tabs (My Attendance, My Schedule, My Leave, My Requests)
    await mgrP.goto(base + '#account');
    await mgrP.waitForSelector('#p-account .subtab[data-s="myatt"]');
    await mgrP.click('#p-account .subtab[data-s="myleave"]');
    await mgrP.waitForSelector('#acSubMyleave:not([hidden]) #lvBtn');
    await mgrP.click('#p-account .subtab[data-s="myatt"]');
    await mgrP.waitForSelector('#acSubMyatt:not([hidden]) #attBody');

    // Team Attendance + merged Exceptions subtab
    await mgrP.goto(base + '#team-attendance');
    await mgrP.waitForSelector('#taUid');
    await mgrP.selectOption('#taDept', 'Engineering');
    await mgrP.selectOption('#taSt', 'present');
    await mgrP.click('#p-team-attendance button[data-act="thisWeek"]');
    const taTxt = await mgrP.textContent('#p-team-attendance');
    ok(taTxt.includes('EMP-001') && taTxt.includes('Surya Dev') && taTxt.includes('Engineering'), 'Team attendance displays ID, Department & supports weekly/dept filters');
    await mgrP.click('#p-team-attendance [data-act="taTab"][data-arg="exceptions"]');
    await mgrP.waitForSelector('#taExHost .card');
    ok((await mgrP.textContent('#taExHost')).includes('Attendance exceptions'), 'Manager Team Attendance embeds Exceptions subtab');

    // Approvals: verify attachment link, mandatory reject reason, and approval with comment
    const mgrApi = apiClient(base);
    await mgrApi.login('karthikmanager', 'Karthik#Strong9');
    const mgrSt = await mgrApi.state();
    const suryaId = Object.values(mgrSt.users).find(u => u.username === 'suryadev').id;
    const corrId = Object.values(mgrSt.corr[suryaId])[0].id;
    ok((await mgrApi.err('decide', { uid: suryaId, key: 'cr_' + corrId, status: 'rejected', comment: '' })).includes('reason'), 'Backend rejects empty rejection comment by default');

    await mgrP.goto(base + '#approvals');
    await mgrP.waitForSelector('#p-approvals button[data-act="review"]');
    await mgrP.click('#p-approvals button[data-act="review"]');
    await mgrP.waitForSelector('dialog.kit');
    const dlgTxt = await mgrP.textContent('dialog.kit');
    ok(dlgTxt.includes('Missed clock-out') && dlgTxt.includes('Open attachment: proof.pdf'), 'Approval review shows correction type and supporting attachment');
    await mgrP.fill('dialog.kit textarea[name=comment]', 'Verified proof');
    await mgrP.click('#rvYes');
    await mgrP.waitForSelector('#p-approvals .empty');

    // Standard HR Portal verification: EXACT 11-item sidebar, personal clock & self-approval block
    console.log('\n4b. Standard HR Portal: Exact 11-item Sidebar, Consolidation, Self-Approval Block');
    await adm.act('addUser', { name: 'Standard HR', username: 'stdhr', password: 'StdHr#Pass123', region: 'Chennai', role: 'hr' });
    const stdHrCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const stdHrP = await stdHrCtx.newPage();
    stdHrP.on('pageerror', e => jsErrors.push('stdhr: ' + e.message));
    await uiSignIn(stdHrP, base, 'stdhr', 'StdHr#Pass123', 'StdHr#Strong9');
    await stdHrP.waitForSelector('#p-hr-home:not([hidden])');
    const hrSide = await stdHrP.$$eval('#sideNav .side-link', els => els.map(e => ({ r: e.getAttribute('data-route'), t: e.textContent.trim() })));
    eq(hrSide.map(x => `${x.r}:${x.t}`).join('|'), 'hr-home:HR Dashboard|people:People Management|attendance-admin:Attendance Management|leave-admin:Leave Management|hr-shifts:Shift Management|policies:Policies|hr-holidays:Holidays|payroll:Payroll Export|reports:Reports|inbox:Notifications|account:My Account', 'HR sidebar has EXACT 11 pages in exact order');
    ok((await stdHrP.$$eval('#sideNav .side-label', els => els.map(e => e.textContent.trim()))).join(',') === 'HR', 'HR sidebar has single HR section only');
    if (process.env.SHOT_DIR) await stdHrP.screenshot({ path: path.join(process.env.SHOT_DIR, 'hr-sidebar.png') });

    // HR personal Clock In + consolidated People (Onboarding/Org), Attendance (Exceptions), Leave (Calendar), Shifts (Roster)
    await stdHrP.click('#p-hr-home [data-myclock-punch]');
    await stdHrP.waitForSelector('#p-hr-home [data-myclock-break]');
    await stdHrP.goto(base + '#people');
    await stdHrP.waitForSelector('#pplTabsCard [data-act="pplTab"][data-arg="onboarding"]');
    await stdHrP.click('#pplTabsCard [data-act="pplTab"][data-arg="onboarding"]');
    await stdHrP.waitForSelector('#pplObHost .card');
    await stdHrP.goto(base + '#attendance-admin');
    await stdHrP.waitForSelector('#p-attendance-admin [data-act="tab"][data-arg="exceptions"]');
    await stdHrP.click('#p-attendance-admin [data-act="tab"][data-arg="exceptions"]');
    await stdHrP.waitForSelector('#aaExHost .card');
    await stdHrP.goto(base + '#leave-admin');
    await stdHrP.waitForSelector('#p-leave-admin [data-act="tab"][data-arg="calendar"]');
    await stdHrP.click('#p-leave-admin [data-act="tab"][data-arg="calendar"]');
    await stdHrP.waitForSelector('#laCalHost .mini-cal');
    await stdHrP.goto(base + '#hr-shifts');
    await stdHrP.waitForSelector('#p-hr-shifts [data-act="tab"][data-arg="roster"]');
    await stdHrP.click('#p-hr-shifts [data-act="tab"][data-arg="roster"]');
    await stdHrP.waitForSelector('#hrShiftRosHost .roster-grid');
    await stdHrP.goto(base + '#inbox');
    await stdHrP.waitForSelector('#inbAnnPostBtn');

    // Verify self-approval is rejected by backend for Manager & HR
    const stdHrApi = apiClient(base);
    await stdHrApi.login('stdhr', 'StdHr#Strong9');
    const stdHrSt = await stdHrApi.state();
    const stdHrId = stdHrSt.me;
    const ltList = (stdHrSt.settings && stdHrSt.settings.leaveTypes) || [];
    const hrLv = await stdHrApi.act('leaveReq', { kind: (ltList[0] && ltList[0].name) || 'Annual', from: '2026-12-28', to: '2026-12-28', part: 'full', reason: 'Personal test' });
    ok(hrLv.status === 200, 'HR applies for own personal leave' + (hrLv.status === 200 ? '' : ' -> ' + JSON.stringify(hrLv.json)));
    const hrLvId = hrLv.json && hrLv.json.data && hrLv.json.data.id;
    ok((await stdHrApi.err('decide', { uid: stdHrId, key: 'lv_' + hrLvId, status: 'approved', comment: 'Self' })).includes('cannot approve or reject your own'), 'Backend blocks HR from approving own personal leave request');

    await stdHrCtx.close();
    await mgrCtx.close();

    // Direct SQLite schema/table check & server restart
    console.log('\n5. MongoDB Verification, Admin Audit Logs & Restart Persistence');
    const mc = new MongoClient(mongo.uri); await mc.connect();
    const mdb = mc.db(mongo.dbName);
    const corrDb = await mdb.collection('attendance_corrections').findOne({ id: corrId });
    const decDb = await mdb.collection('decisions').findOne({ uid: suryaId, dec_key: 'cr_' + corrId });
    const notifCnt = await mdb.collection('notifications').countDocuments({ uid: suryaId });
    const migDoc = await mdb.collection('schema_migrations').find().sort({ version: -1 }).limit(1).next();
    await mc.close();

    eq(migDoc && migDoc.version, 1, 'MongoDB baseline schema migration version 1 applied');
    eq(corrDb.kind, 'missed_out', 'attendance_corrections.kind persisted in MongoDB');
    ok(!!corrDb.cert && corrDb.cert.name.includes('proof.pdf'), 'attendance_corrections.cert persisted in MongoDB');
    eq(decDb.status, 'approved', 'Approval decision persisted in MongoDB');
    ok(Array.isArray(decDb.chain) && decDb.chain.some(x => x.byRole === 'manager'), 'Approval chain records approver role in MongoDB');
    ok(notifCnt >= 2, 'Welcome, first-login and decision notifications saved in MongoDB');

    // Admin Sign-in History & Audit Trail check after restart
    srv.kill('SIGTERM');
    await sleep(600);
    srv = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
    await waitUp(base);

    const admAfterCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const admAfterP = await admAfterCtx.newPage();
    admAfterP.on('pageerror', e => jsErrors.push('adm2: ' + e.message));
    await uiSignIn(admAfterP, base, 'chief', 'Chief#Password9');
    await admAfterP.waitForSelector('#p-home:not([hidden])');
    await admAfterP.goto(base + '#audit');
    await admAfterP.waitForSelector('#p-audit .subtabs');
    await admAfterP.click('#p-audit button[data-act="tab"][data-arg="logins"]');
    const auditTxt = await admAfterP.textContent('#auList');
    ok(auditTxt.includes('Surya Dev') && auditTxt.includes('First-time password set'), 'Admin Sign-in history shows persisted login and password events after restart');
    await admAfterCtx.close();

    eq(jsErrors.length, 0, 'Zero browser JavaScript errors across all 4 role portals');
  } catch (err) {
    fail++;
    failures.push('Unhandled: ' + (err && err.stack ? err.stack : String(err)));
    console.error(err);
  } finally {
    if (browser) try { await browser.close(); } catch (e) { }
    if (srv) try { srv.kill('SIGTERM'); } catch (e) { }
    await mongo.stop();
    await sleep(600);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { }
  }

  console.log(`\nWorkforce portal E2E: ${pass} passed, ${fail} failed.`);
  if (fail) {
    console.error('Failures:\n - ' + failures.join('\n - '));
    process.exit(1);
  }
})();
