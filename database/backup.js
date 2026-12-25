'use strict';
/* MongoDB backup, encryption, validation and safe restore utilities.
   Uses AES-256-GCM encryption (same ATTENC1 envelope format compatible with scripts/decrypt-backup.js). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ALL_COLLECTIONS } = require('./indexes');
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
      if (ent.isDirectory()) walk(s, d);
      else if (ent.isFile()) {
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

async function createMongoArchive(conn) {
  const collections = {};
  const counts = {};
  await conn.withTransaction(async () => {
    const sOpt = conn.getActiveSession() ? { session: conn.getActiveSession() } : {};
    for (const name of ALL_COLLECTIONS) {
      const docs = await conn.collection(name).find({}, { projection: { _id: 0 }, ...sOpt }).toArray();
      collections[name] = docs;
      counts[name] = docs.length;
    }
  });
  const payload = {
    format: 'twin-nova-mongo-backup',
    version: 1,
    dbName: conn.dbName,
    createdAt: new Date().toISOString(),
    counts,
    collections
  };
  return { payload, jsonBuf: Buffer.from(JSON.stringify(payload)), counts };
}

function validateMongoArchive(archive) {
  if (!archive || typeof archive !== 'object' || archive.format !== 'twin-nova-mongo-backup' || !archive.collections || typeof archive.collections !== 'object') {
    throw new Error('Not a valid MongoDB backup archive.');
  }
  for (const req of ['users', 'app_settings', 'attendance_days', 'leaves']) {
    if (!Array.isArray(archive.collections[req])) {
      throw new Error(`MongoDB backup archive missing required collection: ${req}`);
    }
  }
  const hasAdmin = archive.collections.users.some(u => u && u.role === 'admin' && u.active !== false && u.hash);
  if (!hasAdmin) {
    throw new Error('MongoDB backup archive has no active admin with a password.');
  }
  return { ok: true, userCount: archive.collections.users.length, collections: Object.keys(archive.collections).length };
}

async function restoreMongoArchiveToConn(targetConn, archive) {
  validateMongoArchive(archive);
  await targetConn.withTransaction(async () => {
    const sOpt = targetConn.getActiveSession() ? { session: targetConn.getActiveSession() } : {};
    for (const name of ALL_COLLECTIONS) {
      const col = targetConn.collection(name);
      await col.deleteMany({}, sOpt);
      const docs = archive.collections[name];
      if (Array.isArray(docs) && docs.length) {
        // Reconstruct Date objects for TTL fields if serialized as ISO strings
        const hydrated = docs.map(doc => {
          const copy = { ...doc };
          if ((name === 'sessions' || name === 'password_resets') && copy.expiresAt && typeof copy.expiresAt === 'string') {
            copy.expiresAt = new Date(copy.expiresAt);
          }
          return copy;
        });
        await col.insertMany(hydrated, sOpt);
      }
    }
  });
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
    prunePattern(/^db-\d{4}-\d{2}-\d{2}\.mongo(\.enc)?$/);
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
  writeFileAtomic(path.join(backupsDir, jsonName), encryptBuf(jsonBuf, pass));

  // 2. Encrypted consistent MongoDB collection archive
  const archiveName = `db-${date}.mongo.enc`;
  const archivePath = path.join(backupsDir, archiveName);
  const { jsonBuf: archBuf, counts } = await createMongoArchive(conn);
  const encArch = encryptBuf(archBuf, pass);
  writeFileAtomic(archivePath, encArch);

  // 3. Uploaded files backup (photos and certificates)
  const filesDir = path.join(backupsDir, `files-${date}`);
  const photosCopied = copyDirIfNonEmpty(dirs.photos, path.join(filesDir, 'photos'));
  const certsCopied = copyDirIfNonEmpty(dirs.certs, path.join(filesDir, 'certs'));

  // 4. Record backup metadata in MongoDB
  await repos.logs.recordBackup({
    filename: archiveName,
    kind: 'nightly',
    createdAt: Date.now(),
    sizeBytes: encArch.length,
    encrypted: true,
    recordCounts: { ...counts, photosCopied, certsCopied },
    note: `json=${jsonName}`
  });

  pruneBackups(backupsDir);
  return archiveName;
}

async function createSafetyBackup(conn, D, backupsDir, prefix, envOrPass) {
  const pass = requireBackupPassphrase(envOrPass);
  fs.mkdirSync(backupsDir, { recursive: true });
  const ts = Date.now();
  const jsonFile = path.join(backupsDir, `${prefix}-${ts}.json.enc`);
  const mongoFile = path.join(backupsDir, `${prefix}-${ts}.mongo.enc`);
  writeFileAtomic(jsonFile, encryptBuf(Buffer.from(JSON.stringify(D)), pass));
  const { jsonBuf: archBuf } = await createMongoArchive(conn);
  writeFileAtomic(mongoFile, encryptBuf(archBuf, pass));
  return { jsonFile, mongoFile, encrypted: true };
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

module.exports = {
  MIN_PASSPHRASE_LEN,
  hasPassphrase,
  requireBackupPassphrase,
  encryptBuf,
  decryptBuf,
  copyDirIfNonEmpty,
  writeBackup,
  createMongoArchive,
  validateMongoArchive,
  restoreMongoArchiveToConn,
  createSafetyBackup,
  validateBackupDocument
};
