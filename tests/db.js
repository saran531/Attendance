'use strict';
/**
 * Comprehensive SQLite database, migration, persistence-across-restart,
 * file metadata, backup/restore, and concurrent-write tests.
 *
 * Run with: node tests/db.js
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const { openDatabase } = require(path.join(ROOT, 'database/connection'));
const createRepositories = require(path.join(ROOT, 'database/repositories'));
const backupMod = require(path.join(ROOT, 'database/backup'));
const { migrateJsonToSqlite } = require(path.join(ROOT, 'scripts/migrate-json-to-sqlite'));
const { restoreSqliteBackup } = require(path.join(ROOT, 'scripts/restore-sqlite-backup'));

let pass = 0, fail = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) pass++;
  else { fail++; failures.push(msg); console.log('  ✗ ' + msg); }
}
function eq(a, b, msg) {
  ok(a === b, `${msg} (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function httpClient(base) {
  const jar = {};
  const call = async (method, url, body, extra = {}) => {
    const h = { Cookie: Object.entries(jar).map(([k, v]) => k + '=' + v).join('; '), ...extra };
    if (body !== undefined) { h['Content-Type'] = 'application/json'; h['x-att'] = '1'; }
    const r = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach(c => {
      const [kv] = c.split(';'), i = kv.indexOf('='), k = kv.slice(0, i), v = kv.slice(i + 1);
      if (/Max-Age=0/i.test(c) || !v) delete jar[k]; else jar[k] = v;
    });
    const ct = r.headers.get('content-type') || '';
    const raw = Buffer.from(await r.arrayBuffer());
    let json = null;
    if (/json/.test(ct)) { try { json = JSON.parse(raw.toString()); } catch (e) { } }
    return { status: r.status, json, raw, headers: r.headers };
  };
  return {
    jar, call,
    get: (u, x) => call('GET', u, undefined, x),
    post: (u, b, x) => call('POST', u, b, x),
    act: (type, p) => call('POST', '/api/act', { type, p: p || {} }),
    login: (u, p) => call('POST', '/api/login', { username: u, password: p })
  };
}

async function waitUp(base) {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base + '/healthz')).ok) return; } catch (e) { }
    await sleep(100);
  }
  throw new Error('Server failed to start on ' + base);
}

async function run() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'att-db-test-'));

  console.log('• SQLite connection, WAL mode, schema, indexes & transactions');
  {
    const dbFile = path.join(tmpRoot, 'sub', 'test.db');
    const conn = openDatabase(dbFile);
    ok(fs.existsSync(dbFile), 'SQLite database file created automatically in nested dir');
    const jm = conn.db.pragma('journal_mode', { simple: true });
    eq(String(jm).toLowerCase(), 'wal', 'WAL mode enabled');
    const bt = conn.db.pragma('busy_timeout', { simple: true });
    ok(bt >= 5000, 'busy_timeout configured (>= 5000 ms)');
    const fk = conn.db.pragma('foreign_keys', { simple: true });
    eq(fk, 1, 'foreign_keys enabled');
    ok(conn.integrityCheck(), 'PRAGMA integrity_check passes');

    const tables = new Set(conn.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name));
    for (const t of ['users', 'sessions', 'attendance_days', 'attendance_breaks', 'leaves', 'decisions', 'payroll_periods', 'audit_logs', 'files', 'backup_metadata', 'schema_migrations']) {
      ok(tables.has(t), `table "${t}" exists`);
    }
    const idxs = conn.db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map(r => r.name);
    ok(idxs.includes('idx_attendance_date') && idxs.includes('idx_sessions_uid') && idxs.includes('idx_audit_at'), 'expected indexes created');

    // Transaction rollback test (SQLite + simulated store in-memory rollback)
    const repos = createRepositories(conn);
    repos.loadFullState();
    let rolledBack = false;
    try {
      conn.txImmediate(() => {
        repos.logs.addAudit({ at: Date.now(), by: 'u1', action: 'BeforeFail', detail: 'x' });
        throw new Error('simulated failure');
      });
    } catch (e) {
      rolledBack = true;
    }
    ok(rolledBack, 'failed transaction throws');
    eq(conn.db.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action='BeforeFail'").get().c, 0, 'failed transaction rolled back cleanly');

    // Duplicate Employee ID DB constraint test (empty allowed multiple times, non-empty must be unique)
    ok(idxs.includes('idx_users_emp_id_unique'), 'unique emp_id partial index created');
    const nowMs = Date.now();
    const insUser = conn.db.prepare("INSERT INTO users (id, username, name, emp_id, created) VALUES (?, ?, ?, ?, ?)");
    insUser.run('ue1', 'emp1', 'Emp One', '', nowMs);
    insUser.run('ue2', 'emp2', 'Emp Two', '', nowMs);
    insUser.run('ue3', 'emp3', 'Emp Three', 'EMP-100', nowMs);
    let dupEmpBlocked = false;
    try { insUser.run('ue4', 'emp4', 'Emp Four', 'emp-100', nowMs); } catch (e) { dupEmpBlocked = true; }
    ok(dupEmpBlocked, 'SQLite unique index blocks duplicate case-insensitive non-empty emp_id while allowing empty emp_id');

    // Simulated store rollback test using lib/store.js tx()
    const X = { DB_PATH: dbFile, ENV: {}, DIRS: { backups: path.join(tmpRoot, 'tx-bak') } };
    require(path.join(ROOT, 'lib/store'))(X);
    const beforeOrg = X.D.settings.org;
    const beforeAuditLen = X.D.audit.length;
    let storeTxFailed = false;
    try {
      X.tx(() => {
        X.D.settings.org = 'Corrupted Org';
        X.audit('u1', 'ShouldRollback', 'simulated write failure');
        throw new Error('simulated sqlite disk failure');
      });
    } catch (e) { storeTxFailed = true; }
    ok(storeTxFailed, 'lib/store X.tx rethrows on SQLite failure');
    eq(X.D.settings.org, beforeOrg, 'in-memory X.D.settings.org rolled back on failed X.tx');
    eq(X.D.audit.length, beforeAuditLen, 'in-memory X.D.audit rolled back on failed X.tx');
    eq(X.conn.db.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action='ShouldRollback'").get().c, 0, 'SQLite audit_logs rolled back on failed X.tx');
    X.closeDb();
    conn.close();
  }

  console.log('• JSON-to-SQLite migration validation, --force guard, counts & idempotency');
  {
    const migDb = path.join(tmpRoot, 'migrated.db');
    const migBakDir = path.join(tmpRoot, 'mig-backups');
    const srcJson = path.join(ROOT, 'data', 'db.json');
    const sessJson = path.join(ROOT, 'data', 'sessions.json');
    const dataDir = path.join(ROOT, 'data');

    if (fs.existsSync(srcJson)) {
      const r1 = await migrateJsonToSqlite({ sourceJson: srcJson, sessionsJson: sessJson, dbPath: migDb, dataDir, backupsDir: migBakDir, quiet: true, skipEnv: true });
      ok(r1.ok, 'first migration run succeeds on fresh DB');
      ok(r1.verification.integrityOk && r1.verification.hashesPreserved && r1.verification.relationshipsValid, 'migration verification passes');
      ok(r1.duplicates.length > 0, 'duplicate notifications in source JSON detected and reported');

      let blockedOverwrite = false;
      try {
        await migrateJsonToSqlite({ sourceJson: srcJson, sessionsJson: sessJson, dbPath: migDb, dataDir, backupsDir: migBakDir, quiet: true, skipEnv: true });
      } catch (e) {
        blockedOverwrite = /--force/.test(e.message);
      }
      ok(blockedOverwrite, 'migration refuses to overwrite initialized DB without --force');

      const r2 = await migrateJsonToSqlite({ sourceJson: srcJson, sessionsJson: sessJson, dbPath: migDb, dataDir, backupsDir: migBakDir, force: true, passphrase: 'mig-test-passphrase', quiet: true, skipEnv: true });
      ok(r2.ok, 'forced migration (--force) succeeds');
      ok(r2.safetyBackup && fs.existsSync(r2.safetyBackup.dbFile) && r2.safetyBackup.dbFile.endsWith('.db.enc'), 'forced migration created & verified encrypted safety backup');
      eq(r2.dbCounts.users, r1.dbCounts.users, 'idempotent: user count unchanged');
      eq(r2.dbCounts.attendance_days, r1.dbCounts.attendance_days, 'idempotent: attendance count unchanged');
      eq(r2.dbCounts.audit_logs, r1.dbCounts.audit_logs, 'idempotent: audit log count unchanged');
      eq(r2.dbCounts.notifications, r1.dbCounts.notifications, 'idempotent: notification count unchanged');
      eq(r2.dbCounts.sessions, r1.dbCounts.sessions, 'idempotent: session count unchanged');
    } else {
      ok(false, 'data/db.json exists for migration test');
    }

    // Invalid JSON rejected
    const badJson = path.join(tmpRoot, 'bad.json');
    fs.writeFileSync(badJson, '{bad json');
    let caught = false;
    try { await migrateJsonToSqlite({ sourceJson: badJson, dbPath: path.join(tmpRoot, 'bad.db'), quiet: true, skipEnv: true }); } catch (e) { caught = true; }
    ok(caught, 'invalid JSON source rejected before writing');
  }

  console.log('• Server persistence across restart, files, breaks, SQLite backup & restore, concurrency');
  {
    const PORT = 3977;
    const BASE = 'http://127.0.0.1:' + PORT;
    const DATA = path.join(tmpRoot, 'srv-data');
    const DB_PATH = path.join(tmpRoot, 'srv-db', 'attendance.db');
    const env = { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: DATA, DB_PATH, BACKUP_PASSPHRASE: 'db-test-secret' };

    let srv = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
    await waitUp(BASE);

    const admin = httpClient(BASE);
    let r = await admin.post('/api/setup', { org: 'SQLite Co', name: 'Ada', username: 'ada', password: 'Admin#1234', region: 'HQ', tz: 'Asia/Kolkata' });
    eq(r.status, 200, 'setup via HTTP succeeds');
    await admin.act('settings', { patch: { selfie: 'ask' } });
    await admin.act('addUser', { name: 'Bob', username: 'bob', empId: 'EMP-1', password: 'Bob#123456', region: 'HQ', role: 'staff', joinDate: '2026-01-01' });
    const dupEmpAdd = await admin.act('addUser', { name: 'Dup', username: 'dupemp', empId: 'emp-1', password: 'Dup#123456', region: 'HQ', role: 'staff', joinDate: '2026-01-01' });
    eq(dupEmpAdd.status, 400, 'application rejects duplicate Employee ID');
    await admin.act('addUser', { name: 'Cara', username: 'cara', empId: 'EMP-2', password: 'Cara#12345', region: 'HQ', role: 'staff', joinDate: '2026-01-01' });
    await admin.act('addUser', { name: 'Dan', username: 'dan', empId: 'EMP-3', password: 'Dan#123456', region: 'HQ', role: 'staff', joinDate: '2026-01-01' });

    const bobC = httpClient(BASE), caraC = httpClient(BASE), danC = httpClient(BASE);
    await bobC.login('bob', 'Bob#123456'); await bobC.act('pw', { old: 'Bob#123456', new: 'Bob#Changed9' });
    await caraC.login('cara', 'Cara#12345'); await caraC.act('pw', { old: 'Cara#12345', new: 'Cara#Changed9' });
    await danC.login('dan', 'Dan#123456'); await danC.act('pw', { old: 'Dan#123456', new: 'Dan#Changed9' });

    // Clock in with selfie photo + break management
    const fakeJpg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]).toString('base64');
    const [p1, p2, p3] = await Promise.all([
      bobC.act('punch', { mode: 'Office', photo: fakeJpg }),
      caraC.act('punch', { mode: 'Work from home' }),
      danC.act('punch', { mode: 'Office' })
    ]);
    eq(p1.json.res, 'in', 'concurrent punch 1 succeeds');
    eq(p2.json.res, 'in', 'concurrent punch 2 succeeds');
    eq(p3.json.res, 'in', 'concurrent punch 3 succeeds');

    // Break start/end + clock out for bob
    eq((await bobC.act('break')).json.msg, 'Break started.', 'break started');
    await sleep(50);
    eq((await bobC.act('break')).json.msg, 'Break ended.', 'break ended');
    eq((await bobC.act('punch')).json.res, 'out', 'bob clocked out');

    // Leave request with PDF certificate
    const stBob = (await bobC.get('/api/state')).json;
    const bobId = stBob.me;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    let lvDate = new Date(Date.parse(today) + 14 * 864e5);
    while ([0, 6].includes(lvDate.getUTCDay())) lvDate = new Date(lvDate.getTime() + 864e5);
    const lvIso = lvDate.toISOString().slice(0, 10);
    const cert = { name: 'med.pdf', data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 cert').toString('base64') };
    eq((await bobC.act('leaveReq', { kind: 'Medical leave', from: lvIso, to: lvIso, cert })).status, 200, 'leave with cert saved');

    // Download SQLite binary backup + runMaintenance
    const sqlDl = await admin.get('/api/backup?format=sqlite');
    eq(sqlDl.status, 200, 'GET /api/backup?format=sqlite returns 200');
    ok(sqlDl.raw.slice(0, 15).toString('utf8').startsWith('SQLite format 3'), 'downloaded SQLite backup has valid SQLite header');
    const dlBackupPath = path.join(tmpRoot, 'downloaded.db');
    fs.writeFileSync(dlBackupPath, sqlDl.raw);
    const chk = backupMod.validateSqliteBackupFile(dlBackupPath);
    ok(chk.ok && chk.userCount === 4, 'downloaded SQLite backup passes integrity & admin validation');

    const maint = await admin.act('runMaintenance');
    eq(maint.status, 200, 'runMaintenance succeeds');
    const dbEnc = fs.readdirSync(path.join(DATA, 'backups')).find(f => /^db-.*\.db\.enc$/.test(f));
    ok(!!dbEnc, 'encrypted SQLite .db.enc backup created');

    const h = (await admin.act('health')).json.data;
    eq(h.dbEngine, 'SQLite', 'health reports SQLite engine');
    eq(h.dbOk, true, 'health reports integrity ok');

    // Stop server completely and restart on the exact same DB_PATH
    srv.kill();
    await sleep(500);

    srv = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
    await waitUp(BASE);

    // Verify existing session cookie STILL works after restart!
    const bobAfter = (await bobC.get('/api/state')).json;
    eq(bobAfter.auth, true, 'SQLite session survives server restart');
    eq(bobAfter.days[bobId][today].breaks.length, 1, 'break record survives server restart');
    ok(!!bobAfter.days[bobId][today].out, 'clock-out survives server restart');
    const photoRes = await bobC.get(`/api/photo?u=${bobId}&d=${today}`);
    eq(photoRes.status, 200, 'clock-in photo survives restart and downloads');
    const lvId = Object.keys(bobAfter.leaves[bobId])[0];
    const certRes = await bobC.get(`/api/cert?u=${bobId}&id=${lvId}`);
    eq(certRes.status, 200, 'leave certificate survives restart and downloads');

    // Verify audit log persisted in SQLite
    const adminAfter = (await admin.get('/api/state')).json;
    ok(adminAfter.audit.some(a => a.action === 'App set up') && adminAfter.audit.some(a => a.action === 'Person added'), 'audit logs survive restart');

    // Mutate DB after snapshot (add another user), then test SQLite restore back to 4 users!
    await admin.act('addUser', { name: 'Extra', username: 'extra', password: 'Extra#1234', region: 'HQ', role: 'staff' });
    eq(Object.keys((await admin.get('/api/state')).json.users).length, 5, '5th user added');

    srv.kill();
    await sleep(500);

    // Test restore-sqlite-backup.js with encrypted .db.enc backup
    const encBackupFull = path.join(DATA, 'backups', dbEnc);
    const rstRes = await restoreSqliteBackup(encBackupFull, { dbPath: DB_PATH, dataDir: DATA, passphrase: 'db-test-secret', skipEnv: true });
    ok(rstRes.ok && rstRes.userCount === 4, 'restoreSqliteBackup restored encrypted .db.enc backup (4 users)');
    ok(fs.existsSync(rstRes.safetyBackup) && rstRes.safetyBackup.endsWith('.db.enc'), 'encrypted safety backup created before restore');
    ok(rstRes.filesRestored >= 2, 'photos and leave certificates restored from paired files directory');

    // Verify missing BACKUP_PASSPHRASE blocks plaintext backup creation
    let blockedPlaintext = false;
    try {
      await backupMod.writeBackup({ tx: () => {}, backupTo: async () => {} }, { getRecordCounts: () => ({}) }, {}, { backups: path.join(tmpRoot, 'no-pass-bkp'), photos: path.join(tmpRoot, 'p'), certs: path.join(tmpRoot, 'c') }, {}, '2026-12-19');
    } catch (e) {
      blockedPlaintext = /BACKUP_PASSPHRASE/.test(e.message);
    }
    ok(blockedPlaintext, 'writeBackup refuses to write unencrypted backup when BACKUP_PASSPHRASE is missing');

    // Restart server after restore and verify state
    srv = spawn('node', ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
    await waitUp(BASE);
    const afterRestoreLogin = await admin.login('ada', 'Admin#1234');
    eq(afterRestoreLogin.status, 200, 'admin login works after SQLite restore');
    const stRestored = (await admin.get('/api/state')).json;
    eq(Object.keys(stRestored.users).length, 4, 'restored database has 4 users (5th user rolled back)');

    // Also test JSON restore via /api/act rejects invalid backup without destroying active DB
    const badRestore = await admin.act('restore', { data: { users: {}, settings: {} } });
    eq(badRestore.status, 400, 'invalid restore rejected');
    eq(Object.keys((await admin.get('/api/state')).json.users).length, 4, 'active database untouched after rejected restore');

    srv.kill();
    await sleep(300);
  }

  // Isolated backup/restore verification without touching live workspace DB
  console.log('• Strict isolation check (workspace DB untouched)');
  {
    const badEnvSrv = spawn('node', ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: '3978', HOST: '127.0.0.1', DATA_DIR: path.join(tmpRoot, 'bad-env-data'), DB_PATH: path.join(tmpRoot, 'bad-env-db', 'a.db'), BACKUP_PASSPHRASE: '' }, stdio: 'ignore' });
    await waitUp('http://127.0.0.1:3978');
    const c = httpClient('http://127.0.0.1:3978');
    await c.post('/api/setup', { org: 'NoPass Co', name: 'Ada', username: 'ada', password: 'Admin#1234', region: 'HQ', tz: 'Asia/Kolkata' });
    const m = await c.act('runMaintenance');
    eq(m.status, 400, 'runMaintenance refuses without BACKUP_PASSPHRASE');
    badEnvSrv.kill();
    await sleep(300);
  }

  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { }
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { console.log(failures.join('\n')); process.exit(1); }
}

run().catch(err => { console.error(err); process.exit(1); });
