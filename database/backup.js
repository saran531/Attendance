'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const { normalise } = require('../public/core.js').util;

const MAGIC = Buffer.from('ATTENC1');
const MIN_PASSPHRASE_LEN = 8;

function resolvePassphrase(envOrPass) {
  if (typeof envOrPass === 'string') return envOrPass.trim();
  if (envOrPass && typeof envOrPass === 'object') return String(envOrPass.BACKUP_PASSPHRASE || '').trim();
  return String(process.env.BACKUP_PASSPHRASE || '').trim();
}

function hasPassphrase(envOrPass) {
  return resolvePassphrase(envOrPass).length >= MIN_PASSPHRASE_LEN;
}

function requireBackupPassphrase(envOrPass) {
  const pass = resolvePassphrase(envOrPass);
  if (!pass || pass.length < MIN_PASSPHRASE_LEN) {
    throw new Error(`BACKUP_PASSPHRASE (minimum ${MIN_PASSPHRASE_LEN} characters) is required; refusing to write unencrypted backups.`);
  }
  return pass;
}

function encryptBuf(buf, pass) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(pass, salt, 32);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), ct]);
}

function decryptBuf(buf, pass) {
  if (!buf.subarray(0, 7).equals(MAGIC)) throw new Error('Not an encrypted backup');
  const salt = buf.subarray(7, 23);
  const iv = buf.subarray(23, 35);
  const tag = buf.subarray(35, 51);
  const key = crypto.scryptSync(pass, salt, 32);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(buf.subarray(51)), d.final()]);
}

function copyDirIfNonEmpty(src, dest) {
  if (!fs.existsSync(src)) return 0;
  let copied = 0;
  const walk = (curSrc, curDest) => {
    const entries = fs.readdirSync(curSrc, { withFileTypes: true });
    for (const ent of entries) {
      const s = path.join(curSrc, ent.name);
      const d = path.join(curDest, ent.name);
      if (ent.isDirectory()) {
        walk(s, d);
      } else if (ent.isFile()) {
        fs.mkdirSync(curDest, { recursive: true });
        fs.copyFileSync(s, d);
        copied++;
      }
    }
  };
  walk(src, dest);
  return copied;
}

function writeFileAtomic(targetPath, bufOrStr) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmp = targetPath + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, bufOrStr);
  fs.renameSync(tmp, targetPath);
}

async function createSqliteSnapshot(conn, destPath, pass) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  if (pass) {
    const tmpPlain = destPath + '.plain-' + Date.now() + '.tmp';
    try {
      await conn.backupTo(tmpPlain);
      const raw = fs.readFileSync(tmpPlain);
      writeFileAtomic(destPath, encryptBuf(raw, pass));
    } finally {
      try { fs.unlinkSync(tmpPlain); } catch (e) { }
    }
  } else {
    const tmp = destPath + '.tmp-' + Date.now();
    try {
      await conn.backupTo(tmp);
      fs.renameSync(tmp, destPath);
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch (x) { }
      throw e;
    }
  }
  return destPath;
}

function pruneBackups(backupsDir) {
  try {
    const all = fs.readdirSync(backupsDir);
    const prunePattern = re => {
      all.filter(f => re.test(f)).sort().reverse().slice(30).forEach(f => {
        try { fs.rmSync(path.join(backupsDir, f), { recursive: true, force: true }); } catch (e) { }
      });
    };
    prunePattern(/^db-\d{4}-\d{2}-\d{2}\.json(\.enc)?$/);
    prunePattern(/^db-\d{4}-\d{2}-\d{2}\.db(\.enc)?$/);
    prunePattern(/^files-\d{4}-\d{2}-\d{2}$/);
  } catch (e) { }
}

async function writeBackup(conn, repos, D, dirs, env, date) {
  const pass = requireBackupPassphrase(env);
  const backupsDir = dirs.backups;
  fs.mkdirSync(backupsDir, { recursive: true });

  // 1. Encrypted JSON snapshot (compatibility with Admin UI JSON restore and decrypt-backup.js)
  const jsonBuf = Buffer.from(JSON.stringify(D));
  const jsonName = `db-${date}.json.enc`;
  const jsonPath = path.join(backupsDir, jsonName);
  writeFileAtomic(jsonPath, encryptBuf(jsonBuf, pass));

  // 2. Encrypted consistent SQLite online backup
  const dbName = `db-${date}.db.enc`;
  const dbBackupPath = path.join(backupsDir, dbName);
  await createSqliteSnapshot(conn, dbBackupPath, pass);

  // 3. Uploaded files backup (photos and certificates)
  const filesDir = path.join(backupsDir, `files-${date}`);
  const photosCopied = copyDirIfNonEmpty(dirs.photos, path.join(filesDir, 'photos'));
  const certsCopied = copyDirIfNonEmpty(dirs.certs, path.join(filesDir, 'certs'));

  // 4. Record backup metadata in SQLite
  const counts = repos.getRecordCounts();
  let dbBytes = 0;
  try { dbBytes = fs.statSync(dbBackupPath).size; } catch (e) { }
  repos.logs.recordBackup({
    filename: dbName,
    kind: 'nightly',
    createdAt: Date.now(),
    sizeBytes: dbBytes,
    encrypted: true,
    recordCounts: { ...counts, photosCopied, certsCopied },
    note: `json=${jsonName}`
  });

  pruneBackups(backupsDir);
  return jsonName;
}

async function createSafetyBackup(conn, D, backupsDir, prefix, envOrPass) {
  const pass = requireBackupPassphrase(envOrPass);
  fs.mkdirSync(backupsDir, { recursive: true });
  const ts = Date.now();
  const jsonFile = path.join(backupsDir, `${prefix}-${ts}.json.enc`);
  const dbFile = path.join(backupsDir, `${prefix}-${ts}.db.enc`);
  writeFileAtomic(jsonFile, encryptBuf(Buffer.from(JSON.stringify(D)), pass));
  await createSqliteSnapshot(conn, dbFile, pass);
  return { jsonFile, dbFile, encrypted: true };
}

function validateBackupDocument(d) {
  if (!d || typeof d !== 'object' || !d.users || !d.settings) {
    throw new Error('That file is not a valid backup.');
  }
  const nd = normalise(d);
  const hasAdmin = Object.values(nd.users).some(u => u.role === 'admin' && u.active !== false && u.hash);
  if (!hasAdmin) {
    throw new Error('The backup has no active admin with a password.');
  }
  return nd;
}

function validateSqliteBackupFile(filePath) {
  if (!fs.existsSync(filePath)) throw new Error('Backup database file does not exist.');
  const bdb = new Database(filePath, { readonly: true, fileMustExist: true });
  try {
    const chk = bdb.prepare('PRAGMA integrity_check').get();
    if (!chk || chk.integrity_check !== 'ok') {
      throw new Error('SQLite backup failed integrity check.');
    }
    const tables = new Set(
      bdb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name)
    );
    for (const req of ['users', 'app_settings', 'attendance_days', 'leaves']) {
      if (!tables.has(req)) throw new Error(`Backup missing required table: ${req}`);
    }
    const admin = bdb.prepare(
      "SELECT id FROM users WHERE role = 'admin' AND active = 1 AND hash != '' LIMIT 1"
    ).get();
    if (!admin) throw new Error('SQLite backup has no active admin with a password.');
    const userCount = bdb.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
    return { ok: true, userCount };
  } finally {
    bdb.close();
  }
}

module.exports = {
  MIN_PASSPHRASE_LEN,
  hasPassphrase,
  requireBackupPassphrase,
  encryptBuf,
  decryptBuf,
  copyDirIfNonEmpty,
  writeBackup,
  createSqliteSnapshot,
  createSafetyBackup,
  validateBackupDocument,
  validateSqliteBackupFile
};
