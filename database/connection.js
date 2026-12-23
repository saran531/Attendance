'use strict';
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { runMigrations } = require('./migrations');

function resolveDbPath(env = process.env, rootDir = path.join(__dirname, '..')) {
  if (env.DB_PATH) return path.resolve(env.DB_PATH);
  if (env.DATA_DIR) return path.join(path.resolve(env.DATA_DIR), 'attendance.db');
  return path.resolve(rootDir, 'database', 'attendance.db');
}

function openDatabase(dbPath, opts = {}) {
  const resolved = path.resolve(dbPath);
  const dir = path.dirname(resolved);
  fs.mkdirSync(dir, { recursive: true });

  const db = new Database(resolved, {
    timeout: opts.timeout || 5000,
    fileMustExist: !!opts.fileMustExist
  });

  try {
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');
    db.pragma('synchronous = NORMAL');
    db.pragma('foreign_keys = ON');
    db.pragma('temp_store = MEMORY');
    if (!opts.skipMigrations) {
      runMigrations(db);
    }
  } catch (err) {
    try { db.close(); } catch (e) { }
    throw new Error(`Failed to initialize SQLite database at ${resolved}: ${err.message}`);
  }

  function tx(fn) {
    const wrapped = db.transaction(fn);
    return wrapped();
  }

  function txImmediate(fn) {
    const wrapped = db.transaction(fn);
    return wrapped.immediate();
  }

  function integrityCheck() {
    const row = db.prepare('PRAGMA integrity_check').get();
    return row && row.integrity_check === 'ok';
  }

  function dbSizeBytes() {
    let total = 0;
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        total += fs.statSync(resolved + suffix).size;
      } catch (e) { }
    }
    return total;
  }

  async function backupTo(destPath) {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    await db.backup(destPath);
    return destPath;
  }

  function close() {
    try {
      db.pragma('wal_checkpoint(PASSIVE)');
    } catch (e) { }
    db.close();
  }

  return {
    db,
    path: resolved,
    tx,
    txImmediate,
    integrityCheck,
    dbSizeBytes,
    backupTo,
    close
  };
}

module.exports = { resolveDbPath, openDatabase };
