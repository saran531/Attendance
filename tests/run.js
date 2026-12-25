// End-to-end test: starts a disposable MongoDB replica set, mail sink, and fresh server, then drives the UI with Playwright.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { startTestMongo } = require('./mongo-helper');

(async () => {
  const mongo = await startTestMongo('twin_nova_browser_test');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-test-'));
  const env = { ...process.env, ...mongo.env, DATA_DIR: path.join(tmp, 'data'), PORT: '3999', SMTP_HOST: '127.0.0.1', SMTP_PORT: '2525', MAIL_FROM: 'att@test.local', APP_URL: 'http://localhost:3999', MAIL_LOG: path.join(tmp, 'mail.log'), OUT: tmp, BASE: 'http://localhost:3999/' };
  const root = path.join(__dirname, '..');
  const procs = [spawn('node', [path.join(__dirname, 'smtp-sink.js')], { env }), spawn('node', [path.join(root, 'server.js')], { env, stdio: 'inherit' })];
  const stop = async code => {
    procs.forEach(p => { try { p.kill(); } catch (e) { } });
    await mongo.stop();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { }
    process.exit(code);
  };
  for (let i = 0; i < 80; i++) { try { if ((await fetch('http://127.0.0.1:3999/healthz')).ok) break; } catch (e) { } await new Promise(r => setTimeout(r, 150)); }
  const t = spawn('node', [path.join(__dirname, 'e2e.js')], { env, stdio: 'inherit' });
  t.on('exit', code => {
    const n = fs.existsSync(env.MAIL_LOG) ? (fs.readFileSync(env.MAIL_LOG, 'utf8').match(/---MSG/g) || []).length : 0;
    console.log(`\nEmails caught: ${n}. Output in ${tmp}`);
    stop(code);
  });
})();
