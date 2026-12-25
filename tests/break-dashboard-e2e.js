'use strict';
/**
 * Browser E2E test for employee break visibility across Admin/HR dashboards,
 * status transitions ("Working"/"Late" -> "On Break" -> "Working"/"Late"),
 * preserved clock-in time, preserved break start/end history, and SQLite persistence across restarts.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { startTestMongo } = require('./mongo-helper');

const ROOT = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { pass++; console.log('  OK: ' + msg); }
  else { fail++; failures.push(msg); console.log('  FAIL: ' + msg); }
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

async function startServer(port, env) {
  const base = 'http://127.0.0.1:' + port + '/';
  const srv = spawn('node', ['server.js'], { cwd: ROOT, env: { ...process.env, ...env, PORT: String(port), HOST: '127.0.0.1' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base + 'healthz')).ok) return { srv, base }; } catch (e) { }
    await sleep(100);
  }
  srv.kill();
  throw new Error('Server failed to start on port ' + port);
}

async function getRowCells(page, paneSel, nameText) {
  return page.evaluate(({ paneSel, nameText }) => {
    const pane = document.querySelector(paneSel);
    if (!pane) return null;
    const rows = Array.from(pane.querySelectorAll('table tbody tr'));
    const tr = rows.find(r => r.innerText.includes(nameText));
    if (!tr) return null;
    return Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim());
  }, { paneSel, nameText });
}

(async () => {
  const mongo = await startTestMongo('twin_nova_brk_e2e');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-brk-e2e-'));
  const port = 3985;
  const dataDir = path.join(tmp, 'data');
  let srvObj = await startServer(port, { ...mongo.env, DATA_DIR: dataDir });
  const base = srvObj.base;
  const br = await launchBrowser();
  const errs = [];

  try {
    // 1. Setup admin, shift (late vs on-time), and two employees
    const adminCtx = await br.newContext();
    const a = await adminCtx.newPage();
    a.on('pageerror', e => errs.push('admin pageerror: ' + e.message));
    await a.goto(base);
    await a.waitForSelector('#suOrg');
    await a.fill('#suOrg', 'Break Visibility Co');
    await a.fill('#suName', 'Alice Admin');
    await a.fill('#suUser', 'alice');
    await a.fill('#suPass', 'AdminPass123!');
    await a.fill('#suEmail', 'alice@test.local');
    await a.fill('#suRegion', 'HQ');
    await a.click('#suForm button.pri');
    await a.waitForSelector('#p-home:not([hidden])');

    // Create two shifts + policy settings + two employees via browser API
    const setupRes = await a.evaluate(async () => {
      const call = (type, p) => window.API.act(type, p);
      // Set all 7 days as working days so test passes regardless of day of week
      await call('settings', { patch: { workdays: [0, 1, 2, 3, 4, 5, 6], start: '00:05', grace: 0 } });
      await call('shiftAdd', { name: 'EarlyShift', start: '00:01', end: '23:59', grace: 0, workdays: [0, 1, 2, 3, 4, 5, 6] });
      await call('shiftAdd', { name: 'LateNightShift', start: '23:55', end: '23:59', grace: 120, workdays: [0, 1, 2, 3, 4, 5, 6] });
      const st = await window.API.getState();
      const earlyShift = (st.settings.shifts || []).find(s => s.name === 'EarlyShift');
      const lateShift = (st.settings.shifts || []).find(s => s.name === 'LateNightShift');
      const u1 = await call('addUser', {
        name: 'LateTester', username: 'latetester', password: 'EmpPass123!',
        role: 'staff', region: 'HQ', shift: earlyShift.id, joinDate: '2025-01-01'
      });
      const u2 = await call('addUser', {
        name: 'OnTimeTester', username: 'ontimetester', password: 'EmpPass123!',
        role: 'staff', region: 'HQ', shift: lateShift.id, joinDate: '2025-01-01'
      });
      return { u1, u2 };
    });
    ok(setupRes.u1.ok && setupRes.u2.ok, 'created two employees (late shift & on-time shift)');

    // 2. Employee 1 (LateTester) logs in and changes temp password
    const emp1Ctx = await br.newContext();
    const e1 = await emp1Ctx.newPage();
    e1.on('pageerror', e => errs.push('emp1 pageerror: ' + e.message));
    await e1.goto(base);
    await e1.waitForSelector('#lgForm');
    await e1.fill('#lgUser', 'latetester');
    await e1.fill('#lgPass', 'EmpPass123!');
    await e1.click('#lgForm button[type="submit"]');
    await e1.waitForSelector('#p-gate:not([hidden])');
    await e1.evaluate(() => window.App.doAct('pw', { old: 'EmpPass123!', new: 'NewEmpPass123!' }));

    // Employee 2 (OnTimeTester) logs in and changes temp password
    const emp2Ctx = await br.newContext();
    const e2 = await emp2Ctx.newPage();
    e2.on('pageerror', e => errs.push('emp2 pageerror: ' + e.message));
    await e2.goto(base);
    await e2.waitForSelector('#lgForm');
    await e2.fill('#lgUser', 'ontimetester');
    await e2.fill('#lgPass', 'EmpPass123!');
    await e2.click('#lgForm button[type="submit"]');
    await e2.waitForSelector('#p-gate:not([hidden])');
    await e2.evaluate(() => window.App.doAct('pw', { old: 'EmpPass123!', new: 'NewEmpPass123!' }));

    // 3. Both employees clock in via UI (#clock)
    await e1.goto(base + '#clock');
    await e1.waitForSelector('#clockMainBtn:not([disabled])');
    await e1.click('#clockMainBtn');
    await e1.waitForFunction(() => document.getElementById('clockMainBtn')?.textContent?.includes('Clock out'));

    await e2.goto(base + '#clock');
    await e2.waitForSelector('#clockMainBtn:not([disabled])');
    await e2.click('#clockMainBtn');
    await e2.waitForFunction(() => document.getElementById('clockMainBtn')?.textContent?.includes('Clock out'));

    const punchInData = await a.evaluate(async () => {
      const s = await window.API.getState();
      const tdy = window.App.C.todayOf();
      const u1 = Object.values(s.users).find(u => u.username === 'latetester');
      const u2 = Object.values(s.users).find(u => u.username === 'ontimetester');
      return {
        u1Id: u1.id,
        u2Id: u2.id,
        u1In: window.App.C.hmOf(s.days[u1.id][tdy].in, u1.id),
        u2In: window.App.C.hmOf(s.days[u2.id][tdy].in, u2.id),
        u1Late: window.App.C.isLate(s.days[u1.id][tdy], u1.id),
        u2Late: window.App.C.isLate(s.days[u2.id][tdy], u2.id)
      };
    });
    ok(!!punchInData.u1In && !!punchInData.u2In, `both employees clocked in (${punchInData.u1In}, ${punchInData.u2In})`);

    // 4. Admin opens HR Dashboard (#hr-home) & Attendance Admin (#attendance-admin) & Team (#team)
    await a.goto(base + '#hr-home');
    await a.waitForSelector('#p-hr-home table');
    await a.reload();
    await a.waitForSelector('#p-hr-home table');

    let hrLateRow = await getRowCells(a, '#p-hr-home', 'LateTester');
    let hrOnTimeRow = await getRowCells(a, '#p-hr-home', 'OnTimeTester');
    ok(hrLateRow && hrLateRow[2] === punchInData.u1In, `HR dashboard displays LateTester with clock-in time ${punchInData.u1In} (${JSON.stringify(hrLateRow)})`);
    ok(hrOnTimeRow && hrOnTimeRow[2] === punchInData.u2In, `HR dashboard displays OnTimeTester with clock-in time ${punchInData.u2In} (${JSON.stringify(hrOnTimeRow)})`);
    const u1PreBreakStatus = hrLateRow[1];
    const u2PreBreakStatus = hrOnTimeRow[1];

    // 5. Both employees click Start Break in UI
    await e1.click('#clockBrkBtn');
    await e1.waitForFunction(() => document.getElementById('clockBrkBtn')?.textContent?.toLowerCase().includes('end'));
    ok((await e1.textContent('#clockStateTxt')).includes('On Break'), 'LateTester clock page displays On Break');

    await e2.click('#clockBrkBtn');
    await e2.waitForFunction(() => document.getElementById('clockBrkBtn')?.textContent?.toLowerCase().includes('end'));
    ok((await e2.textContent('#clockStateTxt')).includes('On Break'), 'OnTimeTester clock page displays On Break');

    // 6. Admin refreshes HR dashboard & checks all dashboards during active break
    await a.goto(base + '#hr-home');
    await a.reload();
    await a.waitForSelector('#p-hr-home table');

    hrLateRow = await getRowCells(a, '#p-hr-home', 'LateTester');
    hrOnTimeRow = await getRowCells(a, '#p-hr-home', 'OnTimeTester');
    ok(hrLateRow !== null, 'LateTester remains visible in HR dashboard during active break');
    ok(hrLateRow && hrLateRow[1] === 'On Break', `LateTester status on HR dashboard is "On Break" (got "${hrLateRow && hrLateRow[1]}")`);
    ok(hrLateRow && hrLateRow[2] === punchInData.u1In, `LateTester original clock-in time unchanged (${hrLateRow && hrLateRow[2]})`);
    ok(hrOnTimeRow !== null, 'OnTimeTester remains visible in HR dashboard during active break');
    ok(hrOnTimeRow && hrOnTimeRow[1] === 'On Break', `OnTimeTester status on HR dashboard is "On Break" (got "${hrOnTimeRow && hrOnTimeRow[1]}")`);
    ok(hrOnTimeRow && hrOnTimeRow[2] === punchInData.u2In, `OnTimeTester original clock-in time unchanged (${hrOnTimeRow && hrOnTimeRow[2]})`);

    const hrDashRes = await a.evaluate(async () => (await window.API.act('hrDashboard', {})).data);
    ok(hrDashRes.counts.break === 2, `server hrDashboard counts.break === 2 during active break (got ${hrDashRes.counts.break})`);

    // Attendance admin during active break
    await a.goto(base + '#attendance-admin');
    await a.waitForSelector('#p-attendance-admin table');
    const aaLateRow = await getRowCells(a, '#p-attendance-admin', 'LateTester');
    const aaOnTimeRow = await getRowCells(a, '#p-attendance-admin', 'OnTimeTester');
    ok(aaLateRow && aaLateRow[1] === 'On Break' && aaLateRow[2] === punchInData.u1In && aaLateRow[4].includes('ongoing'),
      `Attendance Admin displays LateTester as "On Break" with original clock-in and ongoing break (${JSON.stringify(aaLateRow)})`);
    ok(aaOnTimeRow && aaOnTimeRow[1] === 'On Break' && aaOnTimeRow[2] === punchInData.u2In && aaOnTimeRow[4].includes('ongoing'),
      `Attendance Admin displays OnTimeTester as "On Break" with original clock-in and ongoing break (${JSON.stringify(aaOnTimeRow)})`);

    // Team overview during active break
    await a.goto(base + '#team');
    await a.waitForSelector('#p-team table');
    const tmLateRow = await getRowCells(a, '#p-team', 'LateTester');
    ok(tmLateRow && tmLateRow[1] === 'On Break' && tmLateRow[2] === punchInData.u1In,
      `Team overview displays LateTester as "On Break" with original clock-in (${JSON.stringify(tmLateRow)})`);

    // Employees page during active break
    await a.goto(base + '#employees');
    await a.waitForSelector('#empTable table');
    const empLateRow = await getRowCells(a, '#p-employees', 'LateTester');
    const empOnTimeRow = await getRowCells(a, '#p-employees', 'OnTimeTester');
    ok(empLateRow && empLateRow[5] === 'On Break', `Employees page displays LateTester as "On Break" (${JSON.stringify(empLateRow)})`);
    ok(empOnTimeRow && empOnTimeRow[5] === 'On Break', `Employees page displays OnTimeTester as "On Break" (${JSON.stringify(empOnTimeRow)})`);

    // 7. Both employees click End Break
    await e1.click('#clockBrkBtn');
    await e1.waitForFunction(() => document.getElementById('clockBrkBtn')?.textContent?.toLowerCase().includes('start'));
    await e2.click('#clockBrkBtn');
    await e2.waitForFunction(() => document.getElementById('clockBrkBtn')?.textContent?.toLowerCase().includes('start'));

    // 8. Admin checks HR Dashboard & Attendance Admin after End Break
    await a.goto(base + '#hr-home');
    await a.reload();
    await a.waitForSelector('#p-hr-home table');

    hrLateRow = await getRowCells(a, '#p-hr-home', 'LateTester');
    hrOnTimeRow = await getRowCells(a, '#p-hr-home', 'OnTimeTester');
    ok(hrLateRow && hrLateRow[1] === u1PreBreakStatus && hrLateRow[2] === punchInData.u1In && /\d{2}:\d{2}\u2013\d{2}:\d{2}/.test(hrLateRow[3]),
      `After End Break, LateTester returns to "${u1PreBreakStatus}", clock-in "${punchInData.u1In}", break times shown (${JSON.stringify(hrLateRow)})`);
    ok(hrOnTimeRow && hrOnTimeRow[1] === u2PreBreakStatus && hrOnTimeRow[2] === punchInData.u2In && /\d{2}:\d{2}\u2013\d{2}:\d{2}/.test(hrOnTimeRow[3]),
      `After End Break, OnTimeTester returns to "${u2PreBreakStatus}", clock-in "${punchInData.u2In}", break times shown (${JSON.stringify(hrOnTimeRow)})`);

    // Employee checks My Attendance history (#attendance)
    await e1.goto(base + '#attendance');
    await e1.waitForSelector('#attBody tr');
    const myAttText = await e1.textContent('#attBody');
    ok(/\d{2}:\d{2}\u2013\d{2}:\d{2}/.test(myAttText), 'Employee My Attendance preserves break start and end times');

    // Employees page after End Break returns to working status
    await a.goto(base + '#employees');
    await a.waitForSelector('#empTable table');
    const empLateAfter = await getRowCells(a, '#p-employees', 'LateTester');
    const empOnTimeAfter = await getRowCells(a, '#p-employees', 'OnTimeTester');
    ok(empLateAfter && empLateAfter[5] === 'Late', `Employees page returns LateTester to "Late" after break (${JSON.stringify(empLateAfter)})`);
    ok(empOnTimeAfter && empOnTimeAfter[5] === 'On time', `Employees page returns OnTimeTester to "On time" after break (${JSON.stringify(empOnTimeAfter)})`);

    // 9. Restart server to verify SQLite persistence of clock-in & break start/end times
    srvObj.srv.kill();
    await sleep(300);
    srvObj = await startServer(port, { ...mongo.env, DATA_DIR: dataDir });

    await a.goto(base + '#hr-home');
    await a.reload();
    await a.waitForSelector('#p-hr-home table');
    hrLateRow = await getRowCells(a, '#p-hr-home', 'LateTester');
    ok(hrLateRow && hrLateRow[1] === u1PreBreakStatus && hrLateRow[2] === punchInData.u1In && /\d{2}:\d{2}\u2013\d{2}:\d{2}/.test(hrLateRow[3]),
      `After server restart & page reload, clock-in (${punchInData.u1In}), status, and break times persist in SQLite`);

    await adminCtx.close();
    await emp1Ctx.close();
    await emp2Ctx.close();
    ok(errs.length === 0, 'zero uncaught browser JS errors' + (errs.length ? ': ' + errs.join('; ') : ''));
  } finally {
    await br.close();
    srvObj.srv.kill();
    await mongo.stop();
    await sleep(400);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { }
  }

  console.log(`\nBreak Dashboard E2E: ${pass} passed, ${fail} failed`);
  if (fail) {
    console.log('Failures:\n - ' + failures.join('\n - '));
    process.exit(1);
  }
})().catch(e => { console.error(e); process.exit(1); });
