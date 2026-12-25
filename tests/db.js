'use strict';
/*
 * Comprehensive MongoDB Atlas architecture test suite (runs against an isolated MongoMemoryReplSet).
 * Verifies: URI validation, credential redaction, all 50 collections, validators & indexes,
 * partial unique empIdLower, TTL indexes, real ACID transaction rollback, concurrent first-admin
 * setup guard, SETUP_TOKEN enforcement, full server restart persistence, encrypted MongoDB archive
 * backup & restore into a separate database, and zero SQLite fallback.
 */
const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { startTestMongo } = require('./mongo-helper');
const { createMongoConnection, validateMongoUri, redactMongoUri } = require(path.join(ROOT, 'database/connection'));
const { ALL_COLLECTIONS } = require(path.join(ROOT, 'database/indexes'));
const { initializeDatabase } = require(path.join(ROOT, 'database/initialize'));
const createRepositories = require(path.join(ROOT, 'database/repositories'));
const backup = require(path.join(ROOT, 'database/backup'));
const { restoreMongoBackup } = require(path.join(ROOT, 'scripts/restore-mongo-backup'));
const makeStore = require(path.join(ROOT, 'lib/store'));

let pass = 0, fail = 0;
const failures = [];
const ok = (cond, msg) => { if (cond) pass++; else { fail++; failures.push(msg); console.log('  ✗ ' + msg); } };
const eq = (a, b, msg) => ok(a === b, `${msg} (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitUp(base, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(base + '/healthz'); if (r.ok) return true; } catch (e) { }
    await sleep(150);
  }
  throw new Error('Server failed to start on ' + base);
}

function stopChild(child) {
  return new Promise(resolve => {
    if (!child || child.exitCode != null) return resolve();
    child.once('exit', resolve);
    try { child.kill('SIGTERM'); } catch (e) { resolve(); }
    setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { } resolve(); }, 2000);
  });
}

function client(base) {
  const jar = {};
  const call = async (method, url, body, extra = {}) => {
    const h = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...extra };
    if (body !== undefined) { h['Content-Type'] = 'application/json'; h['x-att'] = '1'; }
    const r = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach(c => {
      const [kv] = c.split(';'), i = kv.indexOf('='), k = kv.slice(0, i), v = kv.slice(i + 1);
      if (/Max-Age=0/i.test(c) || !v) delete jar[k]; else jar[k] = v;
    });
    let json = null;
    try { json = await r.json(); } catch (e) { }
    return { status: r.status, json, headers: r.headers };
  };
  return {
    get: (u, x) => call('GET', u, undefined, x),
    post: (u, b, x) => call('POST', u, b, x),
    act: (type, p) => call('POST', '/api/act', { type, p: p || {} })
  };
}

async function run() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tnp-mongo-dbtest-'));
  const mongo = await startTestMongo('twin_nova_db_test');

  try {
    console.log('• URI validation, credential redaction & zero-fallback startup');
    let missingErr = '';
    try { validateMongoUri(''); } catch (e) { missingErr = e.message; }
    ok(missingErr.includes('MONGODB_URI'), 'Missing MONGODB_URI throws clear configuration error');

    let insecureErr = '';
    try { validateMongoUri('mongodb://user:pass@remote.example.com:27017/mydb'); } catch (e) { insecureErr = e.message; }
    ok(insecureErr.includes('TLS') || insecureErr.includes('mongodb+srv'), 'Non-local insecure MongoDB URI is rejected');

    const redacted = redactMongoUri('Error connecting to mongodb+srv://alice:SuperSecret99@cluster0.mongodb.net/twin_nova');
    ok(!redacted.includes('SuperSecret99') && !redacted.includes('alice:'), 'Credential redaction masks username/password in URIs');

    // Verify server refuses to start without MONGODB_URI (no SQLite/JSON fallback)
    const noUriExit = await new Promise(resolve => {
      let stderr = '';
      const p = spawn(process.execPath, ['server.js'], {
        cwd: ROOT,
        env: { ...process.env, MONGODB_URI: '', PORT: '3981', DATA_DIR: path.join(tmpRoot, 'no-uri') },
        stdio: ['ignore', 'pipe', 'pipe']
      });
      p.stderr.on('data', d => stderr += d.toString());
      p.on('exit', code => resolve({ code, stderr }));
    });
    ok(noUriExit.code !== 0 && noUriExit.stderr.includes('MONGODB_URI'), 'server.js exits non-zero with clear error when MONGODB_URI is empty');

    console.log('• MongoDB connection, 50 collections, validators, partial unique & TTL indexes');
    const conn = createMongoConnection(mongo.env);
    const db = await initializeDatabase(conn);
    ok(conn.isConnected(), 'MongoDB connection established and ping succeeded');
    ok(conn.supportsTransactions(), 'Replica set supports multi-document ACID transactions');

    const cols = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name));
    eq(ALL_COLLECTIONS.length, 50, 'All 50 logical collections defined');
    const missingCols = ALL_COLLECTIONS.filter(c => !cols.has(c));
    eq(missingCols.length, 0, 'All 50 collections initialized in MongoDB (missing: ' + missingCols.join(',') + ')');

    const mig = await db.collection('schema_migrations').findOne({ version: 1 });
    ok(!!mig && mig.name === 'mongodb_atlas_baseline', 'schema_migrations version 1 recorded');

    const userIdx = await db.collection('users').indexes();
    ok(userIdx.some(i => i.name === 'ux_users_username' && i.unique), 'Unique index on users.usernameLower');
    ok(userIdx.some(i => i.name === 'ux_users_emp_id_partial' && i.unique && i.partialFilterExpression), 'Partial unique index on non-empty users.empIdLower');

    const sessIdx = await db.collection('sessions').indexes();
    ok(sessIdx.some(i => i.name === 'ttl_sessions_expires' && i.expireAfterSeconds === 0), 'TTL index configured on sessions.expiresAt');

    const rstIdx = await db.collection('password_resets').indexes();
    ok(rstIdx.some(i => i.name === 'ttl_resets_expires' && i.expireAfterSeconds === 0), 'TTL index configured on password_resets.expiresAt');

    // Partial unique empIdLower test
    const repos = createRepositories(conn);
    await repos.users.upsertUser({ id: 'u1', username: 'Alice', name: 'Alice', empId: '', role: 'staff', active: true, created: Date.now() });
    await repos.users.upsertUser({ id: 'u2', username: 'Bob', name: 'Bob', empId: '', role: 'staff', active: true, created: Date.now() });
    await repos.users.upsertUser({ id: 'u3', username: 'Cara', name: 'Cara', empId: 'EMP-01', role: 'staff', active: true, created: Date.now() });
    let dupEmpBlocked = false;
    try {
      await repos.users.upsertUser({ id: 'u4', username: 'Dan', name: 'Dan', empId: 'emp-01', role: 'staff', active: true, created: Date.now() });
    } catch (e) { dupEmpBlocked = e && e.code === 11000; }
    ok(dupEmpBlocked, 'Partial unique index rejects duplicate case-insensitive non-empty empId while allowing empty empId');

    // Real duplicate username blocked
    let dupUserBlocked = false;
    try {
      await repos.users.upsertUser({ id: 'u5', username: 'alice', name: 'Fake Alice', empId: '', role: 'staff', active: true, created: Date.now() });
    } catch (e) { dupUserBlocked = e && e.code === 11000; }
    ok(dupUserBlocked, 'Unique index rejects duplicate case-insensitive username');
    await conn.close();

    console.log('• ACID transaction rollback in lib/store');
    const X = { ENV: { ...mongo.env }, DIRS: { backups: path.join(tmpRoot, 'tx-bak') } };
    makeStore(X);
    await X.initStore();
    let txErr = false;
    try {
      await X.tx(async () => {
        await X.audit('u1', 'ShouldRollback', 'test');
        X.D.settings.org = 'SHOULD_NOT_PERSIST';
        throw new Error('simulated failure');
      });
    } catch (e) { txErr = true; }
    ok(txErr, 'X.tx rethrows on error');
    eq(await X.conn.collection('audit_logs').countDocuments({ action: 'ShouldRollback' }), 0, 'MongoDB audit_logs rolled back atomically');
    ok(X.D.settings.org !== 'SHOULD_NOT_PERSIST', 'In-memory snapshot rolled back on failed X.tx');
    await X.closeDb();

    console.log('• Concurrent first-admin setup, SETUP_TOKEN, restart persistence & encrypted backup/restore');
    const srvData = path.join(tmpRoot, 'srv-data');
    const srvPort = 3982;
    const srvBase = `http://127.0.0.1:${srvPort}`;
    const appDbName = 'twin_nova_srv_test';
    const appUri = mongo.replSet.getUri(appDbName);
    const srvEnv = {
      ...process.env,
      MONGODB_URI: appUri,
      MONGODB_DB_NAME: appDbName,
      MONGODB_ALLOW_INSECURE_LOCAL: '1',
      PORT: String(srvPort),
      HOST: '127.0.0.1',
      DATA_DIR: srvData,
      SMTP_HOST: '',
      BACKUP_PASSPHRASE: 'StrongTestBackupPassphrase!2026',
      SETUP_TOKEN: 'secret-bootstrap-2026'
    };
    let srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: srvEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    await waitUp(srvBase);

    const c = client(srvBase);
    const st0 = await c.get('/api/state');
    eq(st0.json.setup, true, 'Empty MongoDB triggers first-time setup');
    eq(st0.json.setupTokenRequired, true, 'setupTokenRequired exposed accurately when SETUP_TOKEN is set');

    const payload = { org: 'Nova Mongo Org', name: 'Owner One', username: 'owner', password: 'StrongPassword!99', email: 'owner@test.local', region: 'HQ', tz: 'Asia/Kolkata' };
    eq((await c.post('/api/setup', payload)).status, 403, 'Missing SETUP_TOKEN rejected with 403');
    eq((await c.post('/api/setup', { ...payload, setupToken: 'wrong' })).status, 403, 'Wrong SETUP_TOKEN rejected with 403');

    const [r1, r2] = await Promise.all([
      c.post('/api/setup', { ...payload, setupToken: 'secret-bootstrap-2026' }),
      c.post('/api/setup', { ...payload, username: 'owner2', setupToken: 'secret-bootstrap-2026' })
    ]);
    eq([r1.status, r2.status].sort().join(','), '200,409', 'Simultaneous first-admin setup allows strictly one 200 and one 409');
    eq((await c.post('/api/setup', { ...payload, username: 'owner3', setupToken: 'secret-bootstrap-2026' })).status, 409, 'Repeat setup after init returns 409');

    // Add employee, clock in, start break, check health & backup download
    const addEmp = await c.act('addUser', { name: 'Rina Emp', username: 'rina', empId: 'TN-501', password: 'EmpPassword!1', email: 'rina@test.local', region: 'HQ', role: 'staff' });
    eq(addEmp.status, 200, 'Employee created via MongoDB backend');
    const punchRes = await c.act('punch', { mode: 'Office', note: 'Morning shift' });
    eq(punchRes.status, 200, 'Admin personal clock-in persisted in MongoDB');
    const brkRes = await c.act('break', {});
    eq(brkRes.status, 200, 'Break start persisted in MongoDB');

    const health = await c.act('health', {});
    eq(health.json.data.dbEngine, 'MongoDB', 'Health reports MongoDB engine');
    eq(health.json.data.dbOk, true, 'Health ping reports dbOk = true');
    eq(health.json.data.dbTransactions, true, 'Health reports transactions enabled');

    const dl = await c.get('/api/backup?format=mongo');
    eq(dl.status, 200, 'MongoDB archive backup download returns 200');
    eq(dl.json.format, 'twin-nova-mongo-backup', 'Downloaded archive has valid MongoDB backup format');

    const maint = await c.act('runMaintenance', {});
    eq(maint.status, 200, 'Encrypted nightly MongoDB backup succeeded');
    ok(String(maint.json.data.backup).endsWith('.mongo.enc'), 'Encrypted .mongo.enc archive written');

    // Full server restart against SAME MongoDB URI
    await stopChild(srv);
    srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: srvEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    await waitUp(srvBase);
    const stAfter = await c.get('/api/state');
    eq(stAfter.json.auth, true, 'Session survives full server restart via MongoDB');
    eq(Object.values(stAfter.json.users).some(u => u.username === 'rina' && u.empId === 'TN-501'), true, 'Employee persisted across server restart');
    const meDays = stAfter.json.days[stAfter.json.me] || {};
    const openDay = Object.values(meDays)[0];
    ok(!!openDay && openDay.breaks && openDay.breaks.length === 1, 'Attendance and break persisted across server restart');

    // Restore encrypted .mongo.enc into a SEPARATE disposable MongoDB database
    const encBackupPath = path.join(srvData, 'backups', maint.json.data.backup);
    const restoreDbName = 'twin_nova_restore_verify';
    const restoreUri = mongo.replSet.getUri(restoreDbName);
    const resCheck = await restoreMongoBackup(encBackupPath, { uri: restoreUri, dbName: restoreDbName, passphrase: 'StrongTestBackupPassphrase!2026' });
    eq(resCheck.ok, true, 'Encrypted MongoDB backup restored cleanly into separate DB');
    eq(resCheck.userCount, 2, 'Restored DB contains expected 2 users');

    await stopChild(srv);

    // Ensure better-sqlite3 was NOT loaded at runtime
    ok(!Object.keys(require.cache).some(k => k.includes('better-sqlite3')), 'better-sqlite3 is not loaded anywhere in MongoDB runtime');
  } finally {
    await mongo.stop();
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { }
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { console.log(failures.join('\n')); process.exit(1); }
}

run().catch(e => { console.error(e); process.exit(1); });
