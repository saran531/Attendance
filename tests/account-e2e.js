'use strict';
/**
 * Browser E2E test for My Account (all 9 tabs) and temporary password enforcement.
 * Uses Playwright with local Chrome or Playwright's Chromium binary.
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
  if (cond) { pass++; console.log('  ✓ ' + msg); }
  else { fail++; failures.push(msg); console.log('  ✗ ' + msg); }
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

(async () => {
  const mongo = await startTestMongo('twin_nova_acct_e2e');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-acct-e2e-'));
  const port = 3983;
  const base = 'http://127.0.0.1:' + port + '/';
  const env = {
    ...process.env,
    ...mongo.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    DATA_DIR: path.join(tmp, 'data')
  };
  const srv = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base + 'healthz')).ok) break; } catch (e) { }
    await sleep(150);
  }

  const br = await launchBrowser();
  const errs = [];
  try {
    // 1. Setup admin & create an employee with a temporary password (mustChange: true)
    const adminCtx = await br.newContext();
    const a = await adminCtx.newPage();
    a.on('pageerror', e => errs.push('admin pageerror: ' + e.message));
    await a.goto(base);
    await a.waitForSelector('#suOrg');
    await a.fill('#suOrg', 'Account Test Co');
    await a.fill('#suName', 'Ada Admin');
    await a.fill('#suUser', 'ada');
    await a.fill('#suPass', 'AdminPass1!');
    await a.fill('#suEmail', 'ada@test.local');
    await a.fill('#suRegion', 'HQ');
    await a.click('#suForm button.pri');
    await a.waitForSelector('#p-home:not([hidden])');

    const addRes = await a.evaluate(async () => {
      const r = await fetch('/api/act', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Att': '1' },
        body: JSON.stringify({
          type: 'addUser',
          p: {
            name: 'Ravi Employee',
            username: 'ravi',
            password: 'TempPass1!',
            email: 'ravi@test.local',
            role: 'staff',
            region: 'HQ',
            dept: 'Engineering',
            empId: 'EMP-42'
          }
        })
      });
      return r.json();
    });
    ok(addRes.ok === true, 'Employee created with temporary password');
    await adminCtx.close();

    // 2. Employee logs in with temporary password
    const empCtx = await br.newContext({ acceptDownloads: true });
    const p = await empCtx.newPage();
    p.on('pageerror', e => errs.push('emp pageerror: ' + e.message));
    p.on('console', m => {
      if (m.type() === 'error' && !/Failed to load resource: .*(400|401|403)/.test(m.text())) {
        errs.push('emp console error: ' + m.text());
      }
    });
    p.on('dialog', d => d.accept());

    await p.goto(base);
    await p.waitForSelector('#lgForm');
    await p.fill('#lgUser', 'ravi');
    await p.fill('#lgPass', 'TempPass1!');
    await p.click('#lgForm button[type="submit"]');

    // Temporary password gate & banner must appear
    await p.waitForSelector('#p-gate:not([hidden])');
    ok(await p.isVisible('.banner-tmp'), 'Temporary password warning banner visible');
    ok((await p.textContent('#gateTitle')).includes('Temporary password'), 'Gate shows temporary password warning');

    // Verify Time Clock is blocked while temporary password is active
    await p.goto(base + '#clock');
    await p.waitForTimeout(200);
    ok(await p.isVisible('#p-gate') && !(await p.isVisible('#p-clock')), 'Time Clock blocked by temporary password gate');

    // Navigate via gate button to My Account (should open on Password tab automatically)
    await p.click('#gateGoAcct');
    await p.waitForSelector('#p-account:not([hidden])');
    await p.waitForSelector('#acSubPassword:not([hidden])');
    ok(await p.isVisible('#acPwForm'), 'Change Password tab opens automatically from temporary password gate');

    // 3. Test EVERY ONE of the 9 My Account tabs individually
    const tabExpectations = [
      ['profile', 'acSubProfile', '#acProfForm'],
      ['password', 'acSubPassword', '#acPwForm'],
      ['tfa', 'acSubTfa', '#acTfaSetup'],
      ['sessions', 'acSubSessions', '#acSessRevokeOthers'],
      ['devices', 'acSubDevices', '.empty, table.stack'],
      ['appearance', 'acSubAppearance', '#acAppLang'],
      ['mydata', 'acSubMydata', '#acMyData'],
      ['notifications', 'acSubNotifications', '#acNotifForm'],
      ['docs', 'acSubDocs', '#acDocForm']
    ];

    for (const [key, divId, innerSel] of tabExpectations) {
      await p.click(`#p-account .subtab[data-s="${key}"]`);
      await p.waitForSelector(`#${divId}:not([hidden])`, { timeout: 3000 });
      const vis = await p.evaluate(({ divId, innerSel }) => {
        const div = document.getElementById(divId);
        const allSubs = Array.from(document.querySelectorAll('#p-account .sub'));
        const visibleSubs = allSubs.filter(x => !x.hidden).map(x => x.id);
        const selectedTab = document.querySelector('#p-account .subtab[aria-selected="true"]')?.getAttribute('data-s');
        const inner = div ? div.querySelector(innerSel) : null;
        const rect = div ? div.getBoundingClientRect() : { width: 0, height: 0 };
        return {
          visibleSubs,
          selectedTab,
          hasInner: !!inner,
          width: rect.width,
          height: rect.height
        };
      }, { divId, innerSel });

      ok(
        vis.visibleSubs.length === 1 && vis.visibleSubs[0] === divId && vis.selectedTab === key && vis.hasInner && vis.width > 0 && vis.height > 0,
        `Tab "${key}" displays #${divId} with ${innerSel} (visible=${JSON.stringify(vis.visibleSubs)}, ${Math.round(vis.width)}x${Math.round(vis.height)})`
      );
    }

    // Verify Appearance language dropdown is populated (was broken by duplicate #acLang ID)
    await p.click('#p-account .subtab[data-s="appearance"]');
    await p.waitForSelector('#acSubAppearance:not([hidden])');
    const langOpts = await p.$$eval('#acAppLang option', opts => opts.map(o => o.value));
    ok(langOpts.length >= 4 && langOpts.includes('en'), `Appearance language dropdown has options: ${langOpts.join(',')}`);

    // Verify 2FA setup renders QR code & secret when clicked
    await p.click('#p-account .subtab[data-s="tfa"]');
    await p.waitForSelector('#acTfaSetup');
    await p.click('#acTfaSetup');
    await p.waitForSelector('#acTfaSetupBox:not([hidden])');
    const secretTxt = (await p.textContent('#acTfaSecret')).trim();
    ok(/^[A-Z2-7]{32}$/.test(secretTxt), 'Two-step setup displays secret key and QR box');

    // Verify Notification preferences and HR Docs are still blocked by server while temporary password is active
    await p.click('#p-account .subtab[data-s="notifications"]');
    await p.waitForSelector('#acNotifForm');
    await p.click('#acNotifForm button[type="submit"]');
    await p.waitForTimeout(300);
    ok((await p.textContent('#acNotifMsg')).includes('Change your temporary password'), 'Notifications save blocked until temporary password changed');

    // 4. Test Change Password workflow with temporary password
    await p.click('#p-account .subtab[data-s="password"]');
    await p.waitForSelector('#acSubPassword:not([hidden])');

    // Mismatch check
    await p.fill('#acPwOld', 'TempPass1!');
    await p.fill('#acPwNew', 'NewStrong1!');
    await p.fill('#acPwConfirm', 'Mismatch1!');
    await p.click('#acPwForm button[type="submit"]');
    ok((await p.textContent('#acPwMsg')).includes('do not match'), 'Password mismatch validation works');

    // Valid password change
    await p.fill('#acPwOld', 'TempPass1!');
    await p.fill('#acPwNew', 'NewStrong1!');
    await p.fill('#acPwConfirm', 'NewStrong1!');
    await p.click('#acPwForm button[type="submit"]');
    await p.waitForTimeout(500);
    const pwMsg = (await p.textContent('#acPwMsg')).trim();
    ok(/updated/i.test(pwMsg), `Password changed successfully ("${pwMsg}")`);
    ok((await p.locator('.banner-tmp').count()) === 0, 'Temporary password warning banner disappears after password change');

    // 5. After password change, test Notifications, HR Documents, Profile, Appearance, and Time Clock
    await p.click('#p-account .subtab[data-s="notifications"]');
    await p.waitForSelector('#acNotifForm');
    await p.click('#acNotifForm button[type="submit"]');
    await p.waitForTimeout(300);
    const notifMsg = (await p.textContent('#acNotifMsg')).trim();
    ok(notifMsg === 'Saved.', `Notifications saved after password change ("${notifMsg}")`);

    await p.click('#p-account .subtab[data-s="docs"]');
    await p.waitForSelector('#acDocForm');
    await p.fill('#acDocName', 'ID Card');
    await p.fill('#acDocUrl', 'https://files.example.com/id.pdf');
    await p.click('#acDocForm button[type="submit"]');
    await p.waitForSelector('#acSubDocs table.stack');
    ok((await p.textContent('#acSubDocs')).includes('ID Card'), 'HR Documents link added and shown');
    await p.click('#acSubDocs button[data-act="docDelSelf"]');
    await p.waitForSelector('#acSubDocs .empty');
    ok((await p.textContent('#acSubDocs')).includes('No documents'), 'HR Documents link removed');

    await p.click('#p-account .subtab[data-s="profile"]');
    await p.waitForSelector('#acProfForm');
    await p.fill('#acPhone', '+91 98765 00001');
    await p.click('#acProfForm button[type="submit"]');
    await p.waitForTimeout(300);
    ok((await p.textContent('#acProfMsg')).includes('Saved'), 'Profile saved after password change');

    await p.click('#p-account .subtab[data-s="appearance"]');
    await p.waitForSelector('#acApplyAppearance');
    await p.click('#acApplyAppearance');
    await p.waitForTimeout(300);
    ok((await p.textContent('#acAppMsg')).includes('Saved'), 'Appearance saved with visible #acAppMsg confirmation');

    // 6. Verify employee can now access Dashboard Time Clock and clock in
    await p.click('.side-link[data-route="home"]');
    await p.waitForSelector('#p-home:not([hidden])');
    await p.waitForSelector('#homeClockBtn:not([disabled])');
    await p.click('#homeClockBtn');
    await p.waitForTimeout(400);
    const clockMsg = (await p.textContent('#homeClockMsg')).trim();
    ok(/clocked in/i.test(clockMsg), `Employee clocked in after password change ("${clockMsg}")`);

    ok(errs.length === 0, `No JS errors occurred (${errs.length ? errs.join('; ') : 'none'})`);
    await empCtx.close();
  } finally {
    await br.close();
    srv.kill();
    await mongo.stop();
    await sleep(400);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { }
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { console.log(failures.join('\n')); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
