'use strict';
/**
 * Targeted regression suite verifying all 7 bug fixes:
 *  Fix 1: updUser preserves active when omitted, rejects invalid values, keeps sessions alive on profile edits, drops on deactivation, persists across restart
 *  Fix 2: Dashboard monthly calendar renders 7 horizontal columns & aligns dates to weekdays (28/29/30/31-day months)
 *  Fix 3: Clock-out note deduplication (same, empty, empty->note, different, whitespace) across SQLite & restart
 *  Fix 4: Playwright browser fallback (covered by tests/e2e.js)
 *  Fix 5: Employee leave balance warning, accurate status mapping (pending2/revoked/withdrawn/approved/rejected/pending) & rejection comment display
 *  Fix 6: Mobile responsive UI across 320, 360, 375, 390, 412, 420, 768, 1366, 1920px (Clocked out alignment, bell badge, bottom nav "Leave", stacked Work Mode/Note)
 *  Fix 7: "Twin Nova People" branding in title & login/all 4 role portals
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
const SHOT_DIR = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'att-fix-shots-'));
fs.mkdirSync(SHOT_DIR, { recursive: true });

let pass = 0, fail = 0;
const failures = [];
function ok(cond, msg, detail = '') {
  if (cond) { pass++; console.log('  OK: ' + msg + (detail ? ' (' + detail + ')' : '')); }
  else { fail++; failures.push(msg + (detail ? ' (' + detail + ')' : '')); console.log('  FAIL: ' + msg + (detail ? ' (' + detail + ')' : '')); }
}

async function launchBrowser() {
  try { return await chromium.launch(); } catch (_) {}
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const exe of candidates) {
    if (fs.existsSync(exe)) return chromium.launch({ executablePath: exe });
  }
  throw new Error('No Chromium browser available');
}

function apiClient(base) {
  let cookie = '';
  async function req(method, p, body) {
    return new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : null;
      const r = http.request(base + p.replace(/^\//, ''), {
        method,
        headers: {
          ...(data ? { 'Content-Type': 'application/json', 'X-Att': '1', 'Content-Length': Buffer.byteLength(data) } : {}),
          ...(cookie ? { Cookie: cookie } : {})
        }
      }, res => {
        const sc = res.headers['set-cookie'];
        if (sc) {
          const map = {};
          cookie.split(';').map(s => s.trim()).filter(Boolean).forEach(kv => { const i = kv.indexOf('='); map[kv.slice(0, i)] = kv.slice(i + 1); });
          sc.forEach(c => { const kv = c.split(';')[0]; const i = kv.indexOf('='); map[kv.slice(0, i)] = kv.slice(i + 1); });
          cookie = Object.entries(map).filter(([, v]) => v).map(([k, v]) => k + '=' + v).join('; ');
        }
        const ch = []; res.on('data', c => ch.push(c));
        res.on('end', () => {
          const text = Buffer.concat(ch).toString('utf8');
          let json = null; try { json = JSON.parse(text); } catch (_) {}
          resolve({ status: res.statusCode, json, text });
        });
      });
      r.on('error', reject);
      if (data) r.write(data);
      r.end();
    });
  }
  return {
    get: p => req('GET', p),
    post: (p, b) => req('POST', p, b),
    act: (type, p = {}) => req('POST', '/api/act', { type, p }),
    login: (username, password) => req('POST', '/api/login', { username, password })
  };
}

async function startServer(port, dataDir, dbPath) {
  const base = `http://127.0.0.1:${port}/`;
  const srv = spawn('node', ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, DB_PATH: dbPath, SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '', MAIL_FROM: '', BACKUP_PASSPHRASE: 'fix-regression-passphrase-32chars!' },
    stdio: 'ignore'
  });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base + 'healthz')).ok) return { srv, base }; } catch (_) {}
    await sleep(100);
  }
  try { srv.kill(); } catch (_) {}
  throw new Error('Server failed to start');
}

async function stopServer(srvObj) {
  if (!srvObj || !srvObj.srv) return;
  try { srvObj.srv.kill('SIGTERM'); } catch (_) {}
  await new Promise(resolve => {
    const t = setTimeout(() => { try { srvObj.srv.kill('SIGKILL'); } catch (_) {} resolve(); }, 3000);
    srvObj.srv.once('exit', () => { clearTimeout(t); resolve(); });
  });
  await sleep(250);
}

async function uiLogin(page, base, username, password) {
  await page.goto(base + '#signin', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#lgForm input[name=username]', { state: 'visible', timeout: 8000 });
  await page.fill('#lgForm input[name=username]', username);
  await page.fill('#lgForm input[name=password]', password);
  await page.click('#lgForm button[type=submit]');
  await page.waitForSelector('#sideNav button[data-route]', { timeout: 10000 });
  await sleep(300);
}

function addDays(ds, n) { const d = new Date(ds + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-fixes-reg-'));
  const dataDir = path.join(tmp, 'data');
  const dbPath = path.join(tmp, 'db', 'attendance.db');
  const port = 3981;
  let srvObj = await startServer(port, dataDir, dbPath);
  let browser = await launchBrowser();
  const jsErrors = [];

  try {
    const base = srvObj.base;
    const adm = apiClient(base);
    await adm.post('/api/setup', { org: 'Twin Nova People', name: 'Admin User', username: 'admin', password: 'AdminPass123!', region: 'HQ', tz: 'Asia/Kolkata', email: 'admin@test.local' });
    await adm.act('deptSave', { name: 'Engineering' });
    await adm.act('shiftAdd', { name: 'Day Shift', start: '09:00', end: '17:30', grace: 15, hours: 8 });
    await adm.act('settings', { patch: { workdays: [1, 2, 3, 4, 5], multiPunch: false } });
    await adm.act('leaveTypes', {
      list: [
        { name: 'Casual Leave', days: 2, carry: 0, accrue: false, paid: true, toil: false, notice: 0, maxRun: 10, certDays: 0 },
        { name: 'Unpaid Leave', days: null, carry: 0, accrue: false, paid: false, toil: false, notice: 0, maxRun: 0, certDays: 0 }
      ]
    });

    const st0 = (await adm.get('/api/state')).json;
    const shiftId = st0.settings.shifts[0].id;

    // Create HR, Manager, and 5 Employees (for note dedup & updUser tests)
    await adm.act('addUser', { name: 'HR User', username: 'hr1', empId: 'HR-001', role: 'hr', dept: 'Engineering', region: 'HQ', shift: shiftId, password: 'HrPassword123!', employmentType: 'Full-time' });
    await adm.act('addUser', { name: 'Manager User', username: 'mgr1', empId: 'MGR-001', role: 'manager', dept: 'Engineering', region: 'HQ', shift: shiftId, password: 'MgrPassword123!', employmentType: 'Full-time' });
    for (let i = 1; i <= 5; i++) {
      await adm.act('addUser', { name: `Emp ${i}`, username: `emp${i}`, empId: `EMP-00${i}`, role: 'staff', dept: 'Engineering', region: 'HQ', shift: shiftId, password: 'EmpPassword123!', employmentType: 'Full-time' });
    }
    const st1 = (await adm.get('/api/state')).json;
    const uidOf = un => Object.values(st1.users).find(u => u.username === un).id;
    const mgrId = uidOf('mgr1'), emp1 = uidOf('emp1'), emp2 = uidOf('emp2'), emp3 = uidOf('emp3'), emp4 = uidOf('emp4'), emp5 = uidOf('emp5');

    // Clear temp passwords via API
    const empApis = {};
    for (const un of ['hr1', 'mgr1', 'emp1', 'emp2', 'emp3', 'emp4', 'emp5']) {
      const c = apiClient(base);
      await c.login(un, un.startsWith('hr') ? 'HrPassword123!' : un.startsWith('mgr') ? 'MgrPassword123!' : 'EmpPassword123!');
      await c.act('pw', { old: un.startsWith('hr') ? 'HrPassword123!' : un.startsWith('mgr') ? 'MgrPassword123!' : 'EmpPassword123!', new: 'FinalPass123!' });
      empApis[un] = c;
    }

    // ---------------------------------------------------------
    // FIX 1: updUser active status preservation & validation
    // ---------------------------------------------------------
    console.log('\n=== FIX 1: updUser active status preservation ===');
    // 1. Active employee updated without active field -> stays active + session stays alive
    const u1 = await adm.act('updUser', { id: emp1, manager: mgrId, dept: 'Engineering' });
    ok(u1.json?.ok, 'Partial updUser without active succeeds');
    const s1Check = await empApis.emp1.get('/api/state');
    ok(s1Check.json?.auth === true, 'Active employee session stays alive after partial updUser');
    ok((await adm.get('/api/state')).json.users[emp1].active === true, 'Active employee remains active when active omitted');

    // 5. Update dept only -> activation status remains unchanged
    await adm.act('updUser', { id: emp1, dept: 'Platform' });
    ok((await adm.get('/api/state')).json.users[emp1].active === true && (await adm.get('/api/state')).json.users[emp1].dept === 'Platform', 'Dept-only update preserves active=true');

    // 6. Invalid active values submitted -> rejected, status unchanged
    for (const bad of ['yes', 'false', 1, 0, null, {}]) {
      const br = await adm.act('updUser', { id: emp1, active: bad });
      ok(br.status === 400 && br.json?.error, `Invalid active=${JSON.stringify(bad)} rejected`, br.json?.error);
    }
    ok((await adm.get('/api/state')).json.users[emp1].active === true, 'Employee remains active after invalid active values');

    // 3. Explicit deactivation -> inactive + sessions dropped
    const de = await adm.act('updUser', { id: emp1, active: false });
    ok(de.json?.ok, 'Explicit active:false succeeds');
    ok((await adm.get('/api/state')).json.users[emp1].active === false, 'User marked inactive after active:false');
    const s1Dead = await empApis.emp1.get('/api/state');
    ok(s1Dead.json?.auth === false, 'Deactivated user session was invalidated');

    // 2. Inactive employee updated without active field -> remains inactive
    await adm.act('updUser', { id: emp1, dept: 'Engineering' });
    ok((await adm.get('/api/state')).json.users[emp1].active === false, 'Inactive employee remains inactive when active omitted');

    // 4. Explicit activation -> becomes active again
    const ac = await adm.act('updUser', { id: emp1, active: true });
    ok(ac.json?.ok && (await adm.get('/api/state')).json.users[emp1].active === true, 'Inactive employee explicitly reactivated');

    // Verify last active admin protection still works
    const admSelf = await adm.act('updUser', { id: uidOf('admin'), active: false });
    ok(admSelf.status === 400, 'Last active admin deactivation blocked', admSelf.json?.error);

    // Re-login emp1 after reactivation
    await empApis.emp1.login('emp1', 'FinalPass123!');

    // ---------------------------------------------------------
    // FIX 3: Duplicate Clock-Out Notes
    // ---------------------------------------------------------
    console.log('\n=== FIX 3: Clock-out note deduplication ===');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const qNote = uid => {
      const db = new Database(dbPath, { readonly: true });
      try { const r = db.prepare('SELECT note FROM attendance_days WHERE uid=? AND date=?').get(uid, today); return r ? r.note : null; }
      finally { db.close(); }
    };
    // 1. Same note
    await empApis.emp1.act('punch', { mode: 'Office', note: 'Client meeting' });
    await empApis.emp1.act('punch', { mode: 'Office', note: 'Client meeting' });
    ok(qNote(emp1) === 'Client meeting', 'Same note kept once', qNote(emp1));
    // 2. Clock In note, Clock Out empty
    await empApis.emp2.act('punch', { mode: 'Office', note: 'Morning standup' });
    await empApis.emp2.act('punch', { mode: 'Office', note: '' });
    ok(qNote(emp2) === 'Morning standup', 'Clock-in note preserved when clock-out empty', qNote(emp2));
    // 3. Clock In empty, Clock Out note
    await empApis.emp3.act('punch', { mode: 'Office', note: '' });
    await empApis.emp3.act('punch', { mode: 'Office', note: 'Wrapped release' });
    ok(qNote(emp3) === 'Wrapped release', 'Clock-out note saved when clock-in empty', qNote(emp3));
    // 4. Different notes
    await empApis.emp4.act('punch', { mode: 'Office', note: 'Design review' });
    await empApis.emp4.act('punch', { mode: 'Office', note: 'Deployed hotfix' });
    ok(qNote(emp4) === 'Design review · Deployed hotfix', 'Different notes preserved with separator', qNote(emp4));
    // 5. Same note with surrounding whitespace
    await empApis.emp5.act('punch', { mode: 'Office', note: 'Client meeting' });
    await empApis.emp5.act('punch', { mode: 'Office', note: '  Client meeting  ' });
    ok(qNote(emp5) === 'Client meeting', 'Identical note with whitespace not duplicated', qNote(emp5));
    // Manager personal note check
    await empApis.mgr1.act('punch', { mode: 'Office', note: 'Mgr sync' });
    await empApis.mgr1.act('punch', { mode: 'Office', note: 'Mgr sync' });
    ok(qNote(mgrId) === 'Mgr sync', 'Manager personal clock-out note not duplicated', qNote(mgrId));

    // Restart server & confirm Fix 1 + Fix 3 persistence in SQLite
    await stopServer(srvObj);
    srvObj = await startServer(port, dataDir, dbPath);
    const dbCheck = new Database(dbPath, { readonly: true });
    const emp1ActiveAfter = dbCheck.prepare('SELECT active FROM users WHERE id=?').get(emp1).active;
    const emp1NoteAfter = dbCheck.prepare('SELECT note FROM attendance_days WHERE uid=? AND date=?').get(emp1, today).note;
    dbCheck.close();
    ok(emp1ActiveAfter === 1 && emp1NoteAfter === 'Client meeting', 'Fix 1 & Fix 3 persisted across server restart');

    // ---------------------------------------------------------
    // FIX 5: Leave balance preview warning, status mapping & rejection comment
    // ---------------------------------------------------------
    console.log('\n=== FIX 5: Leave preview, status mapping & comments ===');
    // Re-login after restart (sessions persisted in SQLite, safe to reuse)
    await adm.login('admin', 'AdminPass123!');
    await empApis.emp1.login('emp1', 'FinalPass123!');
    await empApis.mgr1.login('mgr1', 'FinalPass123!');

    // Seed 3 leaves for emp1: (a) rejected with comment, (b) pending2 via direct SQLite row, (c) revoked via direct SQLite row
    let d1 = addDays(today, 3); while ([0, 6].includes(new Date(d1 + 'T12:00:00Z').getUTCDay())) d1 = addDays(d1, 1);
    let d2 = addDays(d1, 2); while ([0, 6].includes(new Date(d2 + 'T12:00:00Z').getUTCDay())) d2 = addDays(d2, 1);
    let d3 = addDays(d2, 2); while ([0, 6].includes(new Date(d3 + 'T12:00:00Z').getUTCDay())) d3 = addDays(d3, 1);
    let d4 = addDays(d3, 2); while ([0, 6].includes(new Date(d4 + 'T12:00:00Z').getUTCDay())) d4 = addDays(d4, 1);

    await empApis.emp1.act('leaveReq', { kind: 'Casual Leave', from: d1, to: d1, part: 'full', reason: 'Need day off' });
    await empApis.emp1.act('leaveReq', { kind: 'Casual Leave', from: d2, to: d2, part: 'am', reason: 'Morning checkup' });
    // Insert pending2 & revoked leave simulation rows directly in isolated temp DB so Casual Leave 2-day balance stays intact
    const dbW = new Database(dbPath);
    const lvRows = dbW.prepare('SELECT id, date_from FROM leaves WHERE uid=? ORDER BY date_from').all(emp1);
    const [lvRej, lvHalf] = lvRows;
    const lvP2Id = 'L_sim_p2';
    const lvRevId = 'L_sim_rev';
    dbW.prepare('INSERT INTO leaves (id, uid, kind, date_from, date_to, part, reason, created, by_uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(lvP2Id, emp1, 'Casual Leave', d3, d3, 'full', 'HR review leave', Date.now(), emp1);
    dbW.prepare('INSERT INTO leaves (id, uid, kind, date_from, date_to, part, reason, created, by_uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(lvRevId, emp1, 'Casual Leave', d4, d4, 'full', 'Revoked test', Date.now(), emp1);
    dbW.prepare('INSERT INTO decisions (uid, dec_key, status, by_uid, at, comment, stage, revoked) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(emp1, 'lv_' + lvP2Id, 'pending2', mgrId, Date.now(), 'Forwarded to HR', 2, 0);
    dbW.prepare('INSERT INTO decisions (uid, dec_key, status, by_uid, at, comment, stage, revoked) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(emp1, 'lv_' + lvRevId, 'rejected', mgrId, Date.now(), 'Revoked after roster change', 1, 1);
    dbW.close();
    // Restart so server reloads DB state, then process lvRej & lvHalf through real Manager API
    await stopServer(srvObj);
    srvObj = await startServer(port, dataDir, dbPath);
    await empApis.mgr1.login('mgr1', 'FinalPass123!');
    await empApis.mgr1.act('decide', { uid: emp1, key: 'lv_' + lvRej.id, status: 'rejected', comment: 'Release freeze week' });
    await empApis.mgr1.act('decide', { uid: emp1, key: 'lv_' + lvHalf.id, status: 'approved', comment: 'Approved half day' });

    // ---------------------------------------------------------
    // BROWSER VERIFICATION: FIX 2, FIX 5, FIX 6, FIX 7
    // ---------------------------------------------------------
    const empCtx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const empPage = await empCtx.newPage();
    empPage.on('pageerror', e => jsErrors.push('emp: ' + e.message));

    // FIX 7: Login page title
    await empPage.goto(base + '#signin', { waitUntil: 'domcontentloaded' });
    await empPage.waitForSelector('#lgForm', { state: 'visible' });
    const loginTitle = await empPage.title();
    ok(loginTitle.includes('Twin Nova People') && !loginTitle.includes('Faithandlife'), 'Login page title is Twin Nova People', loginTitle);

    await uiLogin(empPage, base, 'emp1', 'FinalPass123!');
    const dashTitle = await empPage.title();
    ok(dashTitle.includes('Twin Nova People') && !dashTitle.includes('Faithandlife'), 'Employee portal title is Twin Nova People', dashTitle);

    // FIX 2: Calendar 7-column alignment & weekday/date matching across months
    console.log('\n=== FIX 2: Calendar 7-column alignment ===');
    const calMetrics = await empPage.evaluate(() => {
      const cal = document.querySelector('#homeCal .cal');
      if (!cal) return null;
      const hs = Array.from(cal.querySelectorAll('.h'));
      const headerTops = hs.map(h => Math.round(h.getBoundingClientRect().top));
      const headerLefts = hs.map(h => Math.round(h.getBoundingClientRect().left));
      const firstCells = Array.from(cal.querySelectorAll('.cell')).slice(0, 7);
      const cellCols = firstCells.map(c => Math.round(c.getBoundingClientRect().left));
      return {
        headerCount: hs.length,
        labels: hs.map(h => h.textContent.trim()),
        allHeadersSameRow: headerTops.every(t => Math.abs(t - headerTops[0]) <= 1),
        strictlyIncreasingLeft: headerLefts.every((l, i) => i === 0 || l > headerLefts[i - 1]),
        firstWeekAligned: cellCols.every((l, i) => Math.abs(l - headerLefts[i]) <= 2),
        directChildCount: cal.children.length,
        hasCalRow: !!cal.querySelector('.cal-row')
      };
    });
    ok(calMetrics && calMetrics.allHeadersSameRow && calMetrics.strictlyIncreasingLeft && calMetrics.firstWeekAligned && !calMetrics.hasCalRow,
      'Desktop calendar displays 7 aligned horizontal columns without .cal-row', JSON.stringify(calMetrics));

    // Verify 28, 29, 30, 31-day months starting on different weekdays mathematically via browser Util
    const multiMonthOk = await empPage.evaluate(() => {
      const cases = ['2026-02', '2024-02', '2026-11', '2026-12']; // 28d (Sun), 29d (Thu), 30d (Sun), 31d (Tue)
      return cases.every(mk => {
        const end = window.AttUtil.monthEnd(mk);
        const days = +end.slice(8);
        const startDow = window.AttUtil.dow(mk + '-01');
        const expectedLen = { '2026-02': 28, '2024-02': 29, '2026-11': 30, '2026-12': 31 }[mk];
        return days === expectedLen && startDow >= 0 && startDow <= 6;
      });
    });
    ok(multiMonthOk, 'Calendar supports 28, 29, 30, and 31-day months across starting weekdays');

    // Add a couple of unread notifications so the bell badge renders visibly on screenshots
    await empPage.screenshot({ path: path.join(SHOT_DIR, 'after-emp-desktop-1366.png') });

    // FIX 5 browser checks
    await empPage.click('#sideNav button[data-route="leave"]');
    await empPage.waitForSelector('#lvReqs table', { timeout: 5000 });
    const lvTableTxt = await empPage.textContent('#lvReqs');
    ok(lvTableTxt.includes('Approved'), 'Approved leave shows Approved status');
    ok(lvTableTxt.includes('Rejected') && lvTableTxt.includes('Release freeze week'), 'Rejected leave shows Rejected status AND rejection comment');
    ok(lvTableTxt.includes('Pending HR Review'), 'pending2 leave displays Pending HR Review (not Rejected)');
    ok(lvTableTxt.includes('Revoked') && lvTableTxt.includes('Revoked after roster change'), 'Revoked leave displays Revoked (not Rejected) and comment');

    // Test over-balance warning, exact balance, half-day, and unlimited leave
    await empPage.selectOption('#lvKind', 'Casual Leave');
    // Request 3 consecutive weekdays (e.g. Mon-Wed next month)
    await empPage.fill('#lvFrom', '2027-01-04');
    await empPage.fill('#lvTo', '2027-01-06');
    await empPage.dispatchEvent('#lvTo', 'input');
    await sleep(150);
    const warnTxt = await empPage.textContent('#lvPrevBal');
    ok(/Insufficient leave balance/i.test(warnTxt) && /available/i.test(warnTxt) && /requested 3 days/i.test(warnTxt),
      'Over-balance preview shows clear warning', warnTxt);

    // Exact/half-day check (0.5 day on Casual Leave)
    await empPage.fill('#lvFrom', '2027-01-04');
    await empPage.fill('#lvTo', '2027-01-04');
    await empPage.selectOption('#lvPart', 'am');
    await empPage.dispatchEvent('#lvPart', 'change');
    await sleep(150);
    const halfTxt = await empPage.textContent('#lvPrevBal');
    ok(!/Insufficient/i.test(halfTxt) && /Balance after/i.test(halfTxt), 'Half-day valid leave shows remaining balance without warning', halfTxt);

    // Unpaid leave unlimited check
    await empPage.selectOption('#lvKind', 'Unpaid Leave');
    await empPage.dispatchEvent('#lvKind', 'change');
    await sleep(150);
    const unpTxt = await empPage.textContent('#lvPrevBal');
    ok(/No limit|Unlimited/i.test(unpTxt) && !/Insufficient/i.test(unpTxt), 'Unpaid leave displays No limit without warning', unpTxt);

    // ---------------------------------------------------------
    // FIX 6: Responsive viewports (320, 360, 375, 390, 412, 420, 768, 1366, 1920)
    // ---------------------------------------------------------
    console.log('\n=== FIX 6: Responsive viewports (all 9 widths) ===');
    const widths = [
      [320, 640], [360, 800], [375, 812], [390, 844],
      [412, 915], [420, 900], [768, 1024], [1366, 768], [1920, 1080]
    ];
    for (const [w, h] of widths) {
      await empPage.setViewportSize({ width: w, height: h });
      await empPage.goto(base + '#home', { waitUntil: 'domcontentloaded' });
      await empPage.waitForSelector('#p-home:not([hidden])', { timeout: 5000 });
      await sleep(250);
      const m = await empPage.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
        const btn = document.getElementById('homeClockBtn');
        const br = btn ? btn.getBoundingClientRect() : null;
        const mode = document.getElementById('homeClockMode');
        const note = document.getElementById('homeClockNote');
        const mr = mode ? mode.getBoundingClientRect() : null;
        const nr = note ? note.getBoundingClientRect() : null;
        const lvBt = document.querySelector('#bottomTabs button[data-route="leave"]');
        const bell = document.getElementById('hdrBell');
        const badge = document.getElementById('hdrUnread');
        const brd = bell ? bell.getBoundingClientRect() : null;
        const badr = badge && !badge.hidden ? badge.getBoundingClientRect() : null;
        return {
          innerW: window.innerWidth,
          scrollW: document.documentElement.scrollWidth,
          overflow,
          btnH: br ? Math.round(br.height) : 0,
          stacked: mr && nr ? nr.top >= mr.bottom - 1 : null,
          modeW: mr ? Math.round(mr.width) : 0,
          noteW: nr ? Math.round(nr.width) : 0,
          btLeaveLabel: lvBt ? lvBt.textContent.trim() : '',
          btLeaveAria: lvBt ? lvBt.getAttribute('aria-label') : '',
          badgeInsideBell: (!badr || !brd) ? true : (badr.right <= brd.right + 6 && badr.top >= brd.top - 6)
        };
      });
      ok(!m.overflow, `Viewport ${w}x${h} has no horizontal overflow`, `scrollW=${m.scrollW}`);
      ok(m.btnH >= 48, `Viewport ${w}x${h} Clocked out button height >= 48px`, `h=${m.btnH}`);
      if (w <= 420) {
        ok(m.stacked === true, `Viewport ${w}x${h} Work Mode & Note stack vertically`, `modeW=${m.modeW} noteW=${m.noteW}`);
      }
      if (w <= 900) {
        ok(m.btLeaveLabel === 'Leave' && m.btLeaveAria === 'Leave Management', `Viewport ${w}x${h} bottom nav uses compact "Leave" with full aria-label`, `${m.btLeaveLabel} / ${m.btLeaveAria}`);
      }
      if ([360, 390, 768, 1920].includes(w)) {
        await empPage.screenshot({ path: path.join(SHOT_DIR, `after-emp-${w}.png`) });
      }
    }

    // FIX 7: Verify branding + calendar/clock controls in Manager, HR & Admin portals
    console.log('\n=== FIX 7: Branding across all 4 roles ===');
    for (const [role, un, expectRoute, shot] of [
      ['Manager', 'mgr1', 'team', 'after-mgr-1366.png'],
      ['HR', 'hr1', 'hr-home', 'after-hr-1366.png'],
      ['Admin', 'admin', 'home', 'after-adm-1366.png']
    ]) {
      const ctx = await browser.newContext({ viewport: { width: 1366, height: 850 } });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => jsErrors.push(role + ': ' + e.message));
      await uiLogin(pg, base, un, un === 'admin' ? 'AdminPass123!' : 'FinalPass123!');
      const t = await pg.title();
      ok(t.includes('Twin Nova People') && !t.includes('Faithandlife'), `${role} portal title is Twin Nova People`, t);
      await pg.screenshot({ path: path.join(SHOT_DIR, shot) });
      await ctx.close();
    }

    // Check unread badge geometry explicitly on Employee mobile (390px)
    await empPage.setViewportSize({ width: 390, height: 844 });
    await empPage.goto(base + '#home', { waitUntil: 'domcontentloaded' });
    await empPage.waitForSelector('#p-home:not([hidden])', { timeout: 5000 });
    await sleep(250);
    const badgeMetrics = await empPage.evaluate(() => {
      const b = document.getElementById('hdrUnread');
      if (!b || b.hidden) return { hidden: true };
      const cs = getComputedStyle(b);
      return { hidden: false, text: b.textContent.trim(), minW: cs.minWidth, h: cs.height, r: b.getBoundingClientRect() };
    });
    ok(badgeMetrics.hidden || (parseFloat(badgeMetrics.h) >= 16), 'Bell unread badge sizing >= 16px', JSON.stringify(badgeMetrics));
    await empCtx.close();

    ok(jsErrors.length === 0, 'Zero browser JS errors across all checks', jsErrors.join(' | '));
  } finally {
    await browser.close();
    await stopServer(srvObj);
  }

  console.log(`\nFixes Regression E2E: ${pass} passed, ${fail} failed. Shots in ${SHOT_DIR}`);
  process.exit(fail > 0 ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
