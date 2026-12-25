'use strict';
/**
 * Complete E2E verification for Welcome Email & First-Time Password Setup workflow:
 *  - Isolated temp SQLite DB + isolated local SMTP sink (ZERO real emails sent!)
 *  - Verifies welcome email template ("Set Your Password" button, no "Open attendance", no temp password, fallback link)
 *  - Verifies #reset=<token> opens dedicated Set Your Password screen (never Sign In)
 *  - Verifies read-only username, Show/Hide toggles, validation, SQLite persistence, token invalidation, audit log safety
 *  - Verifies Continue to Sign In pre-fills username, Employee lands on dashboard with NO second pw prompt, survives restart
 *  - Verifies HR/Manager/Employee invitations, resent token invalidates old token, expired link, used link
 *  - Verifies active Admin session opening Employee invite link still sets Employee password (never touches Admin)
 *  - Verifies Forgot Password flow + mobile responsive layout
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
const SHOT_DIR = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'att-inv-shots-'));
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

function decodeQuotedPrintable(s) {
  return s.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function readCapturedMails(mailLog) {
  if (!fs.existsSync(mailLog)) return [];
  const raw = fs.readFileSync(mailLog, 'utf8');
  return raw.split(/---MSG[^\n]*\n/).filter(s => s.trim()).map(m => decodeQuotedPrintable(m));
}

function extractInviteUrl(mailText) {
  const m = mailText.match(/https?:\/\/[^\s"'<>]+#reset=[a-f0-9]{48}/);
  return m ? m[0] : '';
}

function extractToken(url) {
  const m = String(url || '').match(/reset=([a-f0-9]{48})/);
  return m ? m[1] : '';
}

async function startServer(port, dataDir, mongoEnv, smtpPort, mailLog) {
  const base = `http://127.0.0.1:${port}/`;
  const srv = spawn('node', ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      ...mongoEnv,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      APP_URL: `http://127.0.0.1:${port}`,
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtpPort),
      SMTP_SECURE: '0',
      SMTP_USER: '',
      SMTP_PASS: '',
      MAIL_FROM: 'noreply@test.local',
      MAIL_LOG: mailLog,
      BACKUP_PASSPHRASE: 'invite-test-passphrase-32chars!!!'
    },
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

(async () => {
  const mongo = await startTestMongo('twin_nova_inv_e2e');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-inv-e2e-'));
  const dataDir = path.join(tmp, 'data');
  const mailLog = path.join(tmp, 'mail.log');
  const smtpPort = 2529;
  const port = 3979;

  const sink = spawn('node', [path.join(__dirname, 'smtp-sink.js')], {
    env: { ...process.env, SINK_PORT: String(smtpPort), MAIL_LOG: mailLog },
    stdio: 'ignore'
  });
  await sleep(300);

  let srvObj = await startServer(port, dataDir, mongo.env, smtpPort, mailLog);
  let browser = await launchBrowser();
  const jsErrors = [];

  try {
    const base = srvObj.base;
    const adm = apiClient(base);
    await adm.post('/api/setup', { org: 'Twin Nova People', name: 'Admin Root', username: 'admin', password: 'AdminPassword123!', region: 'HQ', tz: 'Asia/Kolkata', email: 'admin@test.local' });
    await adm.act('shiftAdd', { name: 'Day Shift', start: '09:00', end: '17:30', grace: 15, hours: 8 });
    const st0 = (await adm.get('/api/state')).json;
    const shiftId = st0.settings.shifts[0].id;
    ok(st0.mailReady === true, 'Isolated server sees local SMTP sink (mailReady=true)');

    // 1. Admin creates Employee "amaran" with email and NO manual password (pure invitation flow)
    console.log('\n=== 1. Admin Creates Employee & Welcome Email Verification ===');
    const addEmp = await adm.act('addUser', {
      name: 'Amaran Test', username: 'amaran', empId: 'EMP-101', role: 'staff',
      dept: '', region: 'HQ', shift: shiftId, email: 'amaran@test.local', employmentType: 'Full-time'
    });
    ok(addEmp.json?.ok, 'Admin created employee amaran');
    await sleep(600);

    const mails1 = readCapturedMails(mailLog);
    const welcomeMail = mails1.find(m => /amaran@test\.local/i.test(m) && /Welcome/i.test(m));
    ok(!!welcomeMail, 'Welcome email captured by local SMTP sink');
    ok(welcomeMail && welcomeMail.includes('Set Your Password'), 'Welcome email contains "Set Your Password" button');
    ok(welcomeMail && !welcomeMail.includes('Open attendance'), 'Welcome email does NOT contain "Open attendance" button');
    ok(welcomeMail && welcomeMail.includes('amaran') && welcomeMail.includes('72 hours'), 'Welcome email contains username and 72-hour expiry');
    ok(welcomeMail && !/temporary password/i.test(welcomeMail), 'Welcome email contains NO temporary password');
    const invUrl1 = extractInviteUrl(welcomeMail || '');
    const tok1 = extractToken(invUrl1);
    ok(invUrl1.startsWith(`http://127.0.0.1:${port}/#reset=`) && tok1.length === 48, 'Welcome email contains valid APP_URL/#reset=<token> link');

    // 2. Fresh browser session opens invitation link -> dedicated Set Your Password screen
    console.log('\n=== 2. Dedicated Password Setup Screen & Validation ===');
    const empCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const empPage = await empCtx.newPage();
    empPage.on('pageerror', e => jsErrors.push('emp: ' + e.message));

    await empPage.goto(invUrl1, { waitUntil: 'domcontentloaded' });
    await empPage.waitForSelector('#rsForm', { state: 'visible', timeout: 8000 });
    ok(!(await empPage.isVisible('#lgForm')), 'Normal Sign In form is NOT shown on invitation link');
    ok((await empPage.inputValue('#rsUser')) === 'amaran', 'Read-only Username automatically populated with "amaran"');
    ok(await empPage.getAttribute('#rsUser', 'readonly') !== null, 'Username field is strictly readonly');
    const setupText = await empPage.textContent('#p-reset');
    ok(setupText.includes('Twin Nova People') && setupText.includes('Set Your Password'), 'Branding & heading visible on setup screen');

    // Refresh while token is valid -> still displays setup form
    await empPage.reload({ waitUntil: 'domcontentloaded' });
    await empPage.waitForSelector('#rsForm', { state: 'visible', timeout: 8000 });
    ok((await empPage.inputValue('#rsUser')) === 'amaran', 'Refreshing setup page keeps valid form & username');

    // Show/Hide password toggles
    await empPage.click('#rsShow1');
    ok((await empPage.getAttribute('#rsNew', 'type')) === 'text', 'Show toggle reveals New Password');
    await empPage.click('#rsShow1');
    ok((await empPage.getAttribute('#rsNew', 'type')) === 'password', 'Hide toggle masks New Password');
    await empPage.click('#rsShow2');
    ok((await empPage.getAttribute('#rsConfirm', 'type')) === 'text', 'Show toggle reveals Confirm Password');
    await empPage.click('#rsShow2');

    // Capture desktop & mobile screenshots (fields empty — zero passwords or tokens shown in UI!)
    await empPage.screenshot({ path: path.join(SHOT_DIR, 'set-password-desktop.png') });
    await empPage.setViewportSize({ width: 390, height: 844 });
    await sleep(200);
    const mobOverflow = await empPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    ok(!mobOverflow, 'Mobile 390px password setup page has no horizontal overflow');
    await empPage.screenshot({ path: path.join(SHOT_DIR, 'set-password-mobile.png') });
    await empPage.setViewportSize({ width: 1280, height: 800 });

    // Empty / short / mismatched validation
    await empPage.click('#rsSubmitBtn');
    ok(/enter and confirm/i.test(await empPage.textContent('#rsMsg')), 'Empty password validation displayed');
    await empPage.fill('#rsNew', 'short');
    await empPage.fill('#rsConfirm', 'short');
    await empPage.click('#rsSubmitBtn');
    ok(/8\+ characters/i.test(await empPage.textContent('#rsMsg')), 'Short password validation displayed');
    await empPage.fill('#rsNew', 'Amaran#Pass123');
    await empPage.fill('#rsConfirm', 'Different#123');
    await empPage.click('#rsSubmitBtn');
    ok(/do not match/i.test(await empPage.textContent('#rsMsg')), 'Mismatched password validation displayed');

    // Valid password submission
    await empPage.fill('#rsNew', 'Amaran#Pass123');
    await empPage.fill('#rsConfirm', 'Amaran#Pass123');
    await empPage.click('#rsSubmitBtn');
    await empPage.waitForSelector('#rsDone:not([hidden])', { timeout: 8000 });
    const doneTxt = await empPage.textContent('#rsDone');
    ok(doneTxt.includes('Your password has been set successfully') && doneTxt.includes('sign in with your username and new password'), 'Success message displayed');

    // Verify SQLite state directly
    const mc = new MongoClient(mongo.uri); await mc.connect();
    const mdb = mc.db(mongo.dbName);
    const amaranRow = await mdb.collection('users').findOne({ username: 'amaran' });
    const resetsLeft = await mdb.collection('password_resets').countDocuments({ uid: amaranRow.id });
    const auditRow = await mdb.collection('audit_logs').find({ by_uid: amaranRow.id }).sort({ at: -1, _id: -1 }).limit(1).next();
    await mc.close();
    ok(amaranRow && amaranRow.algo === 'scrypt' && amaranRow.hash.length === 64 && amaranRow.mustChange === false, 'MongoDB updated hash & cleared mustChange');
    ok(resetsLeft === 0, 'Invitation token invalidated/removed from MongoDB password_resets');
    ok(auditRow && /invitation/i.test(auditRow.action) && !auditRow.detail.includes('Amaran#Pass123') && !auditRow.detail.includes(tok1), 'Audit log records event without password or token');

    // 3. Continue to Sign In -> username pre-filled -> Employee Dashboard (no 2nd pw prompt)
    console.log('\n=== 3. Continue to Sign In, Login & Server Restart ===');
    await empPage.click('#rsContinueBtn');
    await empPage.waitForSelector('#lgForm', { state: 'visible', timeout: 8000 });
    ok((await empPage.inputValue('#lgUser')) === 'amaran', 'Continue to Sign In pre-fills username "amaran"');
    await empPage.fill('#lgPass', 'Amaran#Pass123');
    await empPage.click('#lgForm button[type=submit]');
    await empPage.waitForSelector('#p-home:not([hidden])', { timeout: 8000 });
    ok(await empPage.isVisible('#p-home:not([hidden])'), 'Employee lands directly on Dashboard without second password prompt');
    await empCtx.close();

    // 4. Re-use already-used token -> clear invalid/expired message
    const usedCtx = await browser.newContext();
    const usedPage = await usedCtx.newPage();
    await usedPage.goto(invUrl1, { waitUntil: 'domcontentloaded' });
    await usedPage.waitForSelector('.banner-inline.bad', { timeout: 8000 });
    const usedTxt = await usedPage.textContent('#p-reset');
    ok(usedTxt.includes('This password setup link is invalid or has expired'), 'Previously used link shows clear invalid/expired message');
    ok(await usedPage.isVisible('#rsBackBtn'), 'Back to Sign In button shown on invalid link');
    await usedPage.screenshot({ path: path.join(SHOT_DIR, 'set-password-invalid.png') });
    await usedCtx.close();

    // 5. Server restart -> new password still works
    await stopProc(srvObj.srv);
    srvObj = await startServer(port, dataDir, mongo.env, smtpPort, mailLog);
    const empAfter = apiClient(base);
    const loginAfter = await empAfter.login('amaran', 'Amaran#Pass123');
    ok(loginAfter.status === 200 && loginAfter.json?.ok, 'New password still works after server restart');

    // 6. Resend invitation invalidates old token; Expired link rejected; HR/Manager invitations work
    console.log('\n=== 4. HR/Manager Invites, Resend Invalidation, Expiry & Active Session ===');
    await adm.login('admin', 'AdminPassword123!');
    await adm.act('addUser', { name: 'HR Invite', username: 'hrinv', empId: 'HR-101', role: 'hr', dept: '', region: 'HQ', shift: shiftId, email: 'hrinv@test.local', employmentType: 'Full-time' });
    await adm.act('addUser', { name: 'Mgr Invite', username: 'mgrinv', empId: 'MGR-101', role: 'manager', dept: '', region: 'HQ', shift: shiftId, email: 'mgrinv@test.local', employmentType: 'Full-time' });
    await sleep(600);
    const hrMail = readCapturedMails(mailLog).find(m => /hrinv@test\.local/i.test(m));
    const mgrMail = readCapturedMails(mailLog).find(m => /mgrinv@test\.local/i.test(m));
    const hrOldUrl = extractInviteUrl(hrMail || '');
    const mgrUrl = extractInviteUrl(mgrMail || '');
    ok(!!hrOldUrl && !!mgrUrl, 'HR & Manager invitations generated valid #reset=<token> URLs');

    // Resend HR invitation -> old token MUST become invalid, new token MUST validate
    const hrUid = Object.values((await adm.get('/api/state')).json.users).find(u => u.username === 'hrinv').id;
    await adm.act('inviteResend', { id: hrUid });
    await sleep(600);
    const hrMails = readCapturedMails(mailLog).filter(m => /hrinv@test\.local/i.test(m));
    const hrNewUrl = extractInviteUrl(hrMails[hrMails.length - 1] || '');
    ok(hrNewUrl && hrNewUrl !== hrOldUrl, 'Resent invitation generates a fresh token');
    const oldCheck = await apiClient(base).post('/api/reset/validate', { token: extractToken(hrOldUrl) });
    const newCheck = await apiClient(base).post('/api/reset/validate', { token: extractToken(hrNewUrl) });
    ok(oldCheck.status === 400, 'Resend invalidated previous invitation token');
    ok(newCheck.status === 200 && newCheck.json?.username === 'hrinv', 'New resent invitation token is valid');

    // Expired invitation test
    const mc2 = new MongoClient(mongo.uri); await mc2.connect();
    await mc2.db(mongo.dbName).collection('password_resets').updateOne({ uid: hrUid }, { $set: { exp: Date.now() - 1000, expiresAt: new Date(Date.now() - 1000) } });
    await mc2.close();
    await stopProc(srvObj.srv);
    srvObj = await startServer(port, dataDir, mongo.env, smtpPort, mailLog);
    const expCheck = await apiClient(base).post('/api/reset/validate', { token: extractToken(hrNewUrl) });
    ok(expCheck.status === 400 && /expired/i.test(expCheck.json?.error || ''), 'Expired invitation token rejected with clear message');

    // Active Admin session opening Manager invitation link STILL displays Set Your Password for mgrinv (never Admin!)
    const admCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const admPage = await admCtx.newPage();
    admPage.on('pageerror', e => jsErrors.push('adm: ' + e.message));
    await admPage.goto(base + '#signin', { waitUntil: 'domcontentloaded' });
    await admPage.waitForSelector('#lgForm', { state: 'visible' });
    await admPage.fill('#lgUser', 'admin');
    await admPage.fill('#lgPass', 'AdminPassword123!');
    await admPage.click('#lgForm button[type=submit]');
    await admPage.waitForSelector('#p-home:not([hidden])', { timeout: 8000 });
    await admPage.goto(mgrUrl, { waitUntil: 'domcontentloaded' });
    await admPage.waitForSelector('#rsForm', { state: 'visible', timeout: 8000 });
    ok((await admPage.inputValue('#rsUser')) === 'mgrinv', 'Active Admin session opening invite link shows invited username "mgrinv" (not admin)');
    await admPage.fill('#rsNew', 'MgrInvite#123');
    await admPage.fill('#rsConfirm', 'MgrInvite#123');
    await admPage.click('#rsSubmitBtn');
    await admPage.waitForSelector('#rsDone:not([hidden])', { timeout: 8000 });
    const admStillWorks = await apiClient(base).login('admin', 'AdminPassword123!');
    ok(admStillWorks.status === 200 && admStillWorks.json?.ok, 'Admin password was NOT affected by Manager invite reset');
    const mgrWorks = await apiClient(base).login('mgrinv', 'MgrInvite#123');
    ok(mgrWorks.status === 200 && mgrWorks.json?.ok, 'Manager new password works immediately');
    await admCtx.close();

    // Forgot Password flow (no token -> #reset shows Forgot Password form)
    const fgCtx = await browser.newContext();
    const fgPage = await fgCtx.newPage();
    await fgPage.goto(base + '#reset', { waitUntil: 'domcontentloaded' });
    await fgPage.waitForSelector('#fgForm', { state: 'visible', timeout: 8000 });
    await fgPage.fill('#fgUser', 'amaran');
    await fgPage.click('#fgBtn');
    await sleep(600);
    const fgMail = readCapturedMails(mailLog).find(m => /amaran@test\.local/i.test(m) && /Reset your password/i.test(m));
    ok(!!fgMail && fgMail.includes('Set Your Password') && !!extractInviteUrl(fgMail), 'Forgot Password form sends reset email with Set Your Password button');
    await fgCtx.close();

    // Confirm HR creating an employee also sends invite
    const hrRes = await apiClient(base).login('admin', 'AdminPassword123!');
    void hrRes;
    const hrApi = apiClient(base);
    await hrApi.login('admin', 'AdminPassword123!');
    await hrApi.act('addUser', { name: 'Manual Pw Emp', username: 'manualemp', empId: 'EMP-102', role: 'staff', dept: '', region: 'HQ', shift: shiftId, email: 'manual@test.local', password: 'TempPassword123!', employmentType: 'Full-time' });
    await sleep(500);
    const manualMail = readCapturedMails(mailLog).find(m => /manual@test\.local/i.test(m));
    ok(!!manualMail && !manualMail.includes('TempPassword123!'), 'Employee created with manual temp password sends welcome email WITHOUT exposing temp password');

    ok(jsErrors.length === 0, 'Zero browser JS errors across all invite & setup flows', jsErrors.join(' | '));
  } finally {
    await browser.close();
    await stopProc(srvObj.srv);
    await stopProc(sink);
    await mongo.stop();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  }

  console.log(`\nInvite & Setup E2E: ${pass} passed, ${fail} failed. Shots in ${SHOT_DIR}`);
  process.exit(fail > 0 ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
