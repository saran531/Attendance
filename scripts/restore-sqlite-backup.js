#!/usr/bin/env node
'use strict';
/**
 * Validates and restores a SQLite backup file (.db or .db.enc) into the configured SQLite database.
 * Takes a safety backup of the current database before restoring.
 *
 * Usage:
 *   node scripts/restore-sqlite-backup.js <backup-file.db|.db.enc> [--db ./database/attendance.db]
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { openDatabase, resolveDbPath } = require('../database/connection');
const createRepositories = require('../database/repositories');
const backup = require('../database/backup');

function loadEnvFile(rootDir) {
  try {
    fs.readFileSync(path.join(rootDir, '.env'), 'utf8').split('\n').forEach(l => {
      const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] == null) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    });
  } catch (e) { }
}

async function restoreSqliteBackup(backupFile, opts = {}) {
  const rootDir = path.join(__dirname, '..');
  if (!opts.skipEnv) loadEnvFile(rootDir);
  const dbPath = path.resolve(opts.dbPath || resolveDbPath(process.env, rootDir));
  const dataDir = path.resolve(opts.dataDir || process.env.DATA_DIR || path.join(rootDir, 'data'));
  const backupsDir = path.join(dataDir, 'backups');

  if (!backupFile || !fs.existsSync(backupFile)) {
    throw new Error(`Backup file not found: ${backupFile}`);
  }

  let plainPath = path.resolve(backupFile);
  let tempDecrypted = '';
  if (plainPath.endsWith('.enc')) {
    const pass = opts.passphrase || process.env.BACKUP_PASSPHRASE;
    if (!pass) throw new Error('BACKUP_PASSPHRASE is required to decrypt .db.enc backup.');
    const dec = backup.decryptBuf(fs.readFileSync(plainPath), pass);
    tempDecrypted = path.join(os.tmpdir(), `att-restore-${Date.now()}-${process.pid}.db`);
    fs.writeFileSync(tempDecrypted, dec);
    plainPath = tempDecrypted;
  }

  try {
    const check = backup.validateSqliteBackupFile(plainPath);
    const srcConn = openDatabase(plainPath, { fileMustExist: true, skipMigrations: true });
    let srcState, srcFiles = [];
    try {
      const srcRepos = createRepositories(srcConn);
      srcState = srcRepos.loadFullState();
      srcFiles = srcRepos.files.listAll();
    } finally {
      srcConn.close();
    }

    const targetConn = openDatabase(dbPath);
    try {
      const targetRepos = createRepositories(targetConn);
      const curState = targetRepos.loadFullState();
      const safetyEnv = opts.passphrase ? { BACKUP_PASSPHRASE: opts.passphrase } : process.env;
      const safety = await backup.createSafetyBackup(targetConn, curState, backupsDir, 'before-sqlite-restore', safetyEnv);
      targetConn.txImmediate(() => {
        targetRepos.replaceFullState(srcState);
        for (const f of srcFiles) {
          targetRepos.files.upsert({
            id: f.id, uid: f.uid, kind: f.kind, refId: f.ref_id, date: f.date,
            relPath: f.rel_path, origName: f.orig_name, mimeType: f.mime_type,
            sizeBytes: f.size_bytes, created: f.created
          });
        }
        targetRepos.sessions.clear();
        targetRepos.logs.addAudit({
          at: Date.now(),
          by: '',
          action: 'SQLite backup restored',
          detail: `${path.basename(backupFile)} (${check.userCount} users)`
        });
      });

      // Restore paired uploaded photos/certs directory if present alongside db-YYYY-MM-DD.db[.enc]
      let filesRestored = 0;
      const mDate = path.basename(backupFile).match(/^db-(\d{4}-\d{2}-\d{2})\.db/);
      if (mDate) {
        const pairedFilesDir = path.join(path.dirname(path.resolve(backupFile)), `files-${mDate[1]}`);
        if (fs.existsSync(pairedFilesDir)) {
          filesRestored += backup.copyDirIfNonEmpty(path.join(pairedFilesDir, 'photos'), path.join(dataDir, 'photos'));
          filesRestored += backup.copyDirIfNonEmpty(path.join(pairedFilesDir, 'certs'), path.join(dataDir, 'certs'));
        }
      }
      return {
        ok: true,
        dbPath,
        userCount: check.userCount,
        filesRestored,
        safetyBackup: safety.dbFile
      };
    } finally {
      targetConn.close();
    }
  } finally {
    if (tempDecrypted) {
      try { fs.unlinkSync(tempDecrypted); } catch (e) { }
    }
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const file = args.find(a => !a.startsWith('--'));
  const dbIdx = args.indexOf('--db');
  const dbPath = dbIdx >= 0 ? args[dbIdx + 1] : undefined;
  if (!file) {
    console.error('Usage: node scripts/restore-sqlite-backup.js <backup.db|backup.db.enc> [--db path]');
    process.exit(1);
  }
  restoreSqliteBackup(file, { dbPath })
    .then(res => {
      console.log('SQLite restore succeeded:', JSON.stringify(res));
      process.exit(0);
    })
    .catch(err => {
      console.error('SQLite restore failed:', err.message);
      process.exit(1);
    });
}

module.exports = { restoreSqliteBackup };
