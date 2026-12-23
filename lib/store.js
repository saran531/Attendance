'use strict';
/* SQLite database store, transactions, audit trail and backup/restore orchestration. */
const { resolveDbPath, openDatabase } = require('../database/connection');
const createRepositories = require('../database/repositories');
const backup = require('../database/backup');

module.exports = function (X) {
  const dbPath = X.DB_PATH || resolveDbPath(X.ENV);
  X.DB_PATH = dbPath;

  const conn = openDatabase(dbPath);
  const repos = createRepositories(conn);

  let D = repos.loadFullState();
  let txDepth = 0;
  Object.defineProperty(X, 'D', {
    get: () => D,
    set: v => { D = v; },
    enumerable: true
  });

  function runSafeTx(runner, fn) {
    if (txDepth > 0) return runner(fn);
    const snapshot = structuredClone(D);
    txDepth++;
    try {
      return runner(fn);
    } catch (err) {
      D = snapshot;
      throw err;
    } finally {
      txDepth--;
    }
  }

  const tx = fn => runSafeTx(conn.tx, fn);
  const txImmediate = fn => runSafeTx(conn.txImmediate, fn);

  function save() {
    // All domain writes persist immediately via SQLite repositories and transactions.
  }

  function saveSoon() {
    // Immediate SQLite persistence makes debounced file rewrites unnecessary.
  }

  function audit(by, action, detail) {
    const entry = {
      at: Date.now(),
      by: by || '',
      action: String(action || ''),
      detail: String(detail || '').slice(0, 300)
    };
    D.audit.push(entry);
    if (D.audit.length > 20000) D.audit.splice(0, D.audit.length - 20000);
    repos.logs.addAudit(entry);
  }

  function flush() {
    try {
      conn.db.pragma('wal_checkpoint(PASSIVE)');
    } catch (e) { }
  }

  function closeDb() {
    try {
      conn.close();
    } catch (e) { }
  }

  async function writeBackup(date) {
    return backup.writeBackup(conn, repos, D, X.DIRS, X.ENV, date);
  }

  Object.assign(X, {
    conn,
    db: conn.db,
    repos,
    tx,
    txImmediate,
    save,
    saveSoon,
    audit,
    flush,
    closeDb,
    encryptBuf: backup.encryptBuf,
    decryptBuf: backup.decryptBuf,
    writeBackup,
    backup
  });
};
