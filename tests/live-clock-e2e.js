'use strict';
/**
 * Complete Runtime & Accuracy E2E Suite for Live Clock, Working Hours Counter & Break Timer.
 * Uses an isolated temp SQLite database, synthetic accounts, and real Chrome browser via Playwright.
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
const SHOT_DIR = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'att-lc-shots-'));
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
    login: (u, pw) => req('POST', '/api/login', { username: u, password: pw })
  };
}

function durToSec(s) {
  const m = String(s || '').trim().match(/^(\d+):(\d{2}):(\d{2})$/);
  return m ? (+m[1] * 3600 + +m[2] * 60 + +m[3]) : -1;
}

async function startServer(port, dataDir, mongoEnv) {
  const base = `http://127.0.0.1:${port}/`;
  const srv = spawn('node', ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, ...mongoEnv, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, SMTP_HOST: '', BACKUP_PASSPHRASE: 'liveclock-test-passphrase-32chars!' },
    stdio: 'ignore'
  });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base + 'healthz')).ok) return { srv, base }; } catch (_) {}
    await sleep(150);
  }
  try { srv.kill(); } catch (_) {}
  throw new Error('Server failed to start');
}

async function stopProc(p) {
  if (!p) return;
  try { p.kill('SIGTERM'); } catch (_) {}
  await new Promise(resolve => {
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch (_) {} resolve(); }, 3000);
    p.once('exit', () => { clearTimeout(t); resolve(); });
  });
  await sleep(200);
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

(async () => {
  const mongo = await startTestMongo('twin_nova_lc_e2e');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-lc-e2e-'));
  const dataDir = path.join(tmp, 'data');
  const port = 3975;
  let srvObj = await startServer(port, dataDir, mongo.env);
  let browser = await launchBrowser();
  const jsErrors = [];

  try {
    const base = srvObj.base;
    const adm = apiClient(base);
    await adm.post('/api/setup', { org: 'Twin Nova People', name: 'Admin User', username: 'admin', password: 'AdminPass123!', region: 'Chennai HQ', tz: 'Asia/Kolkata', email: 'admin@test.local' });
    await adm.act('locSave', { name: 'New York Office', tz: 'America/New_York', start: '09:00', grace: 15 });
    await adm.act('shiftAdd', { name: 'Day Shift', start: '09:00', end: '17:30', grace: 15, hours: 8 });
    await adm.act('settings', { patch: { defBreak: 60, multiPunch: false } });
    const shiftId = (await adm.get('/api/state')).json.settings.shifts[0].id;

    await adm.act('addUser', { name: 'Arun Staff', username: 'arun', empId: 'EMP-001', role: 'staff', region: 'Chennai HQ', shift: shiftId, password: 'ArunPassword123!', employmentType: 'Full-time' });
    await adm.act('addUser', { name: 'Maya NY', username: 'maya', empId: 'EMP-002', role: 'staff', region: 'New York Office', shift: shiftId, password: 'MayaPassword123!', employmentType: 'Full-time' });
    await adm.act('addUser', { name: 'Karthik Mgr', username: 'mgr1', empId: 'MGR-001', role: 'manager', region: 'Chennai HQ', shift: shiftId, password: 'MgrPassword123!', employmentType: 'Full-time' });
    await adm.act('addUser', { name: 'Priya HR', username: 'hr1', empId: 'HR-001', role: 'hr', region: 'Chennai HQ', shift: shiftId, password: 'HrPassword123!', employmentType: 'Full-time' });

    for (const [un, pw] of [['arun', 'ArunPassword123!'], ['maya', 'MayaPassword123!'], ['mgr1', 'MgrPassword123!'], ['hr1', 'HrPassword123!']]) {
      const c = apiClient(base);
      await c.login(un, pw);
      await c.act('pw', { old: pw, new: 'FinalPass123!' });
    }

    const st = (await adm.get('/api/state')).json;
    const arunId = Object.values(st.users).find(u => u.username === 'arun').id;

    // ---------------------------------------------------------
    // 1. CONTROLLED CALCULATION UNIT TESTS (in browser UI.liveClock)
    // ---------------------------------------------------------
    console.log('\n=== 1. Exact Timestamp Math & Edge Cases ===');
    const ctx1 = await browser.newContext({ viewport: { width: 1366, height: 850 } });
    const p = await ctx1.newPage();
    p.on('pageerror', e => jsErrors.push('emp: ' + e.message));
    let apiCalls = 0;
    p.on('request', r => { if (r.url().includes('/api/')) apiCalls++; });

    await uiLogin(p, base, 'arun', 'FinalPass123!');
    await p.waitForSelector('#homeLiveClock [data-lc="time"]', { timeout: 5000 });

    const calcCheck = await p.evaluate(() => {
      const lc = window.UI.liveClock;
      // Exact prompt scenario:
      // Clock In: 09:00:00 AM, Start Break: 10:30:00 AM, End Break: 10:45:00 AM, Clock Out: 11:45:00 AM
      const base = Date.parse('2026-12-22T09:00:00Z');
      const r1 = { in: base, out: base + 165 * 60000, breaks: [{ s: base + 90 * 60000, e: base + 105 * 60000 }] };
      const c1 = lc.compute(r1, base + 200 * 60000);
      // Multiple breaks (15m + 10m = 25m) over 2h shift -> active work 1h35m
      const r2 = { in: base, out: base + 120 * 60000, breaks: [{ s: base + 30 * 60000, e: base + 45 * 60000 }, { s: base + 70 * 60000, e: base + 80 * 60000 }] };
      const c2 = lc.compute(r2, base + 150 * 60000);
      // >24h overnight shift: 26h active - 45m break = 25:15:00
      const r3 = { in: base, out: null, breaks: [{ s: base + 10 * 3600000, e: base + 10 * 3600000 + 45 * 60000 }] };
      const c3 = lc.compute(r3, base + 26 * 3600000);
      // Live shift with NO breaks yet -> must NOT subtract defBreak (60m)
      const r4 = { in: base, out: null, breaks: [] };
      const c4 = lc.compute(r4, base + 90 * 60000);
      return {
        prompt: { elapsed: lc.fmtDur(c1.grossMs), brk: lc.fmtDur(c1.breakMs), work: lc.fmtDur(c1.workMs), phase: c1.phase },
        multiBreak: { elapsed: lc.fmtDur(c2.grossMs), brk: lc.fmtDur(c2.breakMs), work: lc.fmtDur(c2.workMs) },
        overnight24: { work: lc.fmtDur(c3.workMs), brk: lc.fmtDur(c3.breakMs) },
        noDefBreak: { work: lc.fmtDur(c4.workMs), brk: lc.fmtDur(c4.breakMs) }
      };
    });
    ok(calcCheck.prompt.elapsed === '02:45:00' && calcCheck.prompt.brk === '00:15:00' && calcCheck.prompt.work === '02:30:00',
      'Prompt scenario exact match (02:45:00 elapsed / 00:15:00 break / 02:30:00 work)', JSON.stringify(calcCheck.prompt));
    ok(calcCheck.multiBreak.brk === '00:25:00' && calcCheck.multiBreak.work === '01:35:00',
      'Multiple cumulative breaks accurate (00:25:00 break / 01:35:00 work)', JSON.stringify(calcCheck.multiBreak));
    ok(calcCheck.overnight24.work === '25:15:00' && calcCheck.overnight24.brk === '00:45:00',
      'Overnight >24h shift formatted cleanly (25:15:00)', JSON.stringify(calcCheck.overnight24));
    ok(calcCheck.noDefBreak.work === '01:30:00' && calcCheck.noDefBreak.brk === '00:00:00',
      'Live counter does NOT deduct default 60m break before break occurs', JSON.stringify(calcCheck.noDefBreak));

    // ---------------------------------------------------------
    // 2. LIVE CURRENT TIME BEFORE CLOCK IN + NO 1-SECOND API POLLING
    // ---------------------------------------------------------
    console.log('\n=== 2. Before Clock In, Working, Break & Clock Out ===');
    const t0 = await p.textContent('#homeLiveClock [data-lc="time"]');
    const d0 = await p.textContent('#homeLiveClock [data-lc="date"]');
    const callsBefore = apiCalls;
    await sleep(2200);
    const t1 = await p.textContent('#homeLiveClock [data-lc="time"]');
    const callsAfter = apiCalls;
    ok(/^\d{2}:\d{2}:\d{2}\s(AM|PM)$/.test(t0) && t0 !== t1, 'Live current time ticks every second in HH:MM:SS AM/PM', `${t0} -> ${t1}`);
    ok(/^[A-Za-z]+,\s\d+\s[A-Za-z]+\s\d{4}$/.test(d0), 'Full weekday & date displayed', d0);
    ok(callsAfter === callsBefore, 'Zero API calls made while live clock ticks', `delta=${callsAfter - callsBefore}`);
    await p.screenshot({ path: path.join(SHOT_DIR, 'lc-1-before-clockin.png') });

    // Clock In -> live working hours counter starts & increases
    await p.click('#homeClockBtn');
    await p.waitForSelector('#homeLiveClock [data-lc="work"]', { timeout: 5000 });
    const w0 = durToSec(await p.textContent('#homeLiveClock [data-lc="work"]'));
    await sleep(2300);
    const w1 = durToSec(await p.textContent('#homeLiveClock [data-lc="work"]'));
    ok(w1 > w0, 'Working hours counter increases every second after Clock In', `${w0}s -> ${w1}s`);
    await p.screenshot({ path: path.join(SHOT_DIR, 'lc-2-working.png') });

    // Start Break -> Working counter PAUSES, Break timer increases
    await p.click('#homeBreakBtn');
    await p.waitForSelector('#homeLiveClock [data-lc="break"]', { timeout: 5000 });
    const wp0 = durToSec(await p.textContent('#homeLiveClock [data-lc="work"]'));
    const br0 = durToSec(await p.textContent('#homeLiveClock [data-lc="break"]'));
    await sleep(2300);
    const wp1 = durToSec(await p.textContent('#homeLiveClock [data-lc="work"]'));
    const br1 = durToSec(await p.textContent('#homeLiveClock [data-lc="break"]'));
    ok(Math.abs(wp1 - wp0) <= 1, 'Working hours counter paused during active break', `${wp0}s -> ${wp1}s`);
    ok(br1 > br0, 'Break timer increases every second while On Break', `${br0}s -> ${br1}s`);
    await p.screenshot({ path: path.join(SHOT_DIR, 'lc-3-on-break.png') });

    // Mobile screenshot during break
    await p.setViewportSize({ width: 390, height: 844 });
    await sleep(200);
    const mobOverflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    ok(!mobOverflow, 'Mobile 390px live clock + break timer has no horizontal overflow');
    await p.screenshot({ path: path.join(SHOT_DIR, 'lc-5-mobile-break.png') });
    await p.setViewportSize({ width: 1366, height: 850 });

    // Dark theme screenshot while On Break / Working
    await p.evaluate(() => { document.documentElement.setAttribute('data-theme', 'dark'); });
    await sleep(200);
    await p.screenshot({ path: path.join(SHOT_DIR, 'lc-6-dark-break.png') });
    await p.evaluate(() => { document.documentElement.setAttribute('data-theme', 'light'); });

    // End Break -> Working counter resumes & cumulative break shown
    await p.click('#homeBreakBtn');
    await p.waitForSelector('#homeLiveClock [data-lc="break-total"]', { timeout: 5000 });
    const wr0 = durToSec(await p.textContent('#homeLiveClock [data-lc="work"]'));
    await sleep(2200);
    const wr1 = durToSec(await p.textContent('#homeLiveClock [data-lc="work"]'));
    ok(wr1 > wr0, 'Working hours counter resumes after End Break', `${wr0}s -> ${wr1}s`);

    // ---------------------------------------------------------
    // 3. REFRESH, LOGOUT/LOGIN, SECOND BROWSER & SERVER RESTART PERSISTENCE
    // ---------------------------------------------------------
    console.log('\n=== 3. Refresh, Second Browser & Server Restart Accuracy ===');
    // Backdate arun's attendance record by 1h30m in isolated temp SQLite to test realistic multi-hour accuracy
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const mc = new MongoClient(mongo.uri); await mc.connect();
    const mdb = mc.db(mongo.dbName);
    const origRow = await mdb.collection('attendance_days').findOne({ uid: arunId, date: today });
    const fakeIn = Date.now() - 90 * 60000;
    await mdb.collection('attendance_days').updateOne({ uid: arunId, date: today }, { $set: { in_ms: fakeIn } });
    await mdb.collection('attendance_breaks').deleteMany({ uid: arunId, date: today });
    await mdb.collection('attendance_breaks').insertOne({ uid: arunId, date: today, start_ms: fakeIn + 30 * 60000, end_ms: fakeIn + 40 * 60000, sort_order: 0 });
    await mc.close();

    // Restart server completely so it reloads from MongoDB
    await stopProc(srvObj.srv);
    srvObj = await startServer(port, dataDir, mongo.env);

    // Refresh browser -> should display ~01:20:00 (90m elapsed - 10m break)
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#homeLiveClock [data-lc="work"]', { timeout: 8000 });
    const postRestartWork = durToSec(await p.textContent('#homeLiveClock [data-lc="work"]'));
    const postRestartBrk = await p.textContent('#homeLiveClock [data-lc="break-total"]');
    ok(postRestartWork >= 4795 && postRestartWork <= 4830, 'After server restart + refresh, working timer shows ~01:20:00 from SQLite', `${postRestartWork}s`);
    ok(postRestartBrk === '00:10:00', 'After restart, cumulative break shows 00:10:00', postRestartBrk);

    // Second browser context (fresh login) shows identical accurate duration
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const p2 = await ctx2.newPage();
    await uiLogin(p2, base, 'arun', 'FinalPass123!');
    await p2.waitForSelector('#homeLiveClock [data-lc="work"]', { timeout: 8000 });
    const ctx2Work = durToSec(await p2.textContent('#homeLiveClock [data-lc="work"]'));
    ok(Math.abs(ctx2Work - postRestartWork) <= 5, 'Second browser displays accurate synchronized working duration', `${ctx2Work}s vs ${postRestartWork}s`);
    await ctx2.close();

    // Clock Out -> timer freezes, shows Clock In / Out / Total Break / Status: Clocked Out; Current Time keeps ticking
    await p.click('#homeClockBtn');
    await p.waitForSelector('#homeLiveClock [data-phase="out"]', { timeout: 5000 });
    const finalWork0 = await p.textContent('#homeLiveClock [data-lc="work"]');
    const ctOut0 = await p.textContent('#homeLiveClock [data-lc="time"]');
    await sleep(2200);
    const finalWork1 = await p.textContent('#homeLiveClock [data-lc="work"]');
    const ctOut1 = await p.textContent('#homeLiveClock [data-lc="time"]');
    const metaTxt = await p.textContent('#homeLiveClock .lc-meta');
    ok(finalWork0 === finalWork1, 'Final working duration frozen after Clock Out', `${finalWork0} === ${finalWork1}`);
    ok(ctOut0 !== ctOut1, 'Current Time continues ticking after Clock Out', `${ctOut0} -> ${ctOut1}`);
    ok(metaTxt.includes('Clock In:') && metaTxt.includes('Clock Out:') && metaTxt.includes('Total Break: 00:10:00') && metaTxt.includes('Clocked Out'),
      'Clock Out summary displays Clock In, Clock Out, Total Break & Status', metaTxt);
    await p.screenshot({ path: path.join(SHOT_DIR, 'lc-4-clocked-out.png') });
    await ctx1.close();

    // ---------------------------------------------------------
    // 4. TIMEZONE, MANAGER, HR & ADMIN PERSONAL TIMERS
    // ---------------------------------------------------------
    console.log('\n=== 4. Timezone & Role Personal Timers ===');
    const nyCtx = await browser.newContext();
    const nyPage = await nyCtx.newPage();
    await uiLogin(nyPage, base, 'maya', 'FinalPass123!');
    await nyPage.waitForSelector('#homeLiveClock .lc-tz', { timeout: 5000 });
    const nyTz = await nyPage.textContent('#homeLiveClock .lc-tz');
    ok(nyTz.includes('America/New York'), 'Workplace timezone displayed for NY employee', nyTz);
    await nyCtx.close();

    for (const [role, un, expectSel] of [
      ['Manager', 'mgr1', '#p-team [data-liveclock]'],
      ['HR', 'hr1', '#p-hr-home [data-liveclock]'],
      ['Admin', 'admin', '#p-home [data-liveclock]']
    ]) {
      const rCtx = await browser.newContext({ viewport: { width: 1366, height: 850 } });
      const rPage = await rCtx.newPage();
      rPage.on('pageerror', e => jsErrors.push(role + ': ' + e.message));
      await uiLogin(rPage, base, un, un === 'admin' ? 'AdminPass123!' : 'FinalPass123!');
      await rPage.waitForSelector(expectSel, { timeout: 6000 });
      const hasWork = await rPage.$(`${expectSel} [data-lc="work"]`);
      ok(!hasWork, `${role} personal timer is idle (does NOT show Arun's attendance timer)`);
      await rCtx.close();
    }

    ok(jsErrors.length === 0, 'Zero browser JS errors across all live clock flows', jsErrors.join(' | '));
    void origRow;
  } finally {
    await browser.close();
    await stopProc(srvObj.srv);
    await mongo.stop();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  }

  console.log(`\nLive Clock E2E: ${pass} passed, ${fail} failed. Shots in ${SHOT_DIR}`);
  process.exit(fail > 0 ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
