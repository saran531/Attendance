// End-to-end test: starts a mail sink and a fresh server on temp data, drives the UI with Playwright.
// Usage: npm test   (needs Playwright + Chromium installed: npm i -D playwright && npx playwright install chromium)
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-test-')), env = { ...process.env, DATA_DIR: path.join(tmp, 'data'), PORT: '3999', SMTP_HOST: '127.0.0.1', SMTP_PORT: '2525', MAIL_FROM: 'att@test.local', APP_URL: 'http://localhost:3999', MAIL_LOG: path.join(tmp, 'mail.log'), OUT: tmp, BASE: 'http://localhost:3999/' };
const root = path.join(__dirname, '..'), procs = [spawn('node', [path.join(__dirname, 'smtp-sink.js')], { env }), spawn('node', [path.join(root, 'server.js')], { env, stdio: 'inherit' })];
const stop = code => { procs.forEach(p => p.kill()); process.exit(code); };
setTimeout(() => {
  const t = spawn('node', [path.join(__dirname, 'e2e.js')], { env, stdio: 'inherit' });
  t.on('exit', code => { const n = fs.existsSync(env.MAIL_LOG) ? (fs.readFileSync(env.MAIL_LOG, 'utf8').match(/---MSG/g) || []).length : 0; console.log(`\nEmails caught: ${n}. Output in ${tmp}`); stop(code); });
}, 1500);
