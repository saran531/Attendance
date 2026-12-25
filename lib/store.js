'use strict';
/* MongoDB database store, serialized AsyncLocalStorage transactions, audit trail
   and backup/restore orchestration. No SQLite, JSON or in-memory fallback is allowed. */
const { createMongoConnection } = require('../database/connection');
const { initializeDatabase } = require('../database/initialize');
const createRepositories = require('../database/repositories');
const backup = require('../database/backup');

module.exports = function (X) {
  let conn = null;
  let repos = null;
  let D = null;
  let queue = Promise.resolve();

  Object.defineProperty(X, 'D', {
    get: () => D,
    set: v => { D = v; },
    enumerable: true
  });

  async function initStore() {
    conn = createMongoConnection(X.ENV);
    await initializeDatabase(conn);
    repos = createRepositories(conn);
    D = await repos.loadFullState();
    X.conn = conn;
    X.repos = repos;
    return { conn, repos, D };
  }

  function runSafeTx(fn) {
    // Nested tx inside an already-active MongoDB transaction reuses the session directly (avoids mutex deadlock).
    if (conn.getActiveSession()) {
      return Promise.resolve().then(fn);
    }

    const execute = async () => {
      const snapshot = structuredClone(D);
      try {
        return await conn.withTransaction(() => Promise.resolve().then(fn));
      } catch (err) {
        D = snapshot;
        throw err;
      }
    };

    const run = queue.then(execute, execute);
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  const tx = fn => runSafeTx(fn);
  const txImmediate = fn => runSafeTx(fn);

  function save() {
    // All domain writes persist immediately via awaited MongoDB repositories and transactions.
  }

  function saveSoon() {
    // Immediate MongoDB persistence makes debounced file rewrites unnecessary.
  }

  async function audit(by, action, detail) {
    const entry = {
      at: Date.now(),
      by: by || '',
      action: String(action || ''),
      detail: String(detail || '').slice(0, 300)
    };
    D.audit.push(entry);
    if (D.audit.length > 20000) D.audit.splice(0, D.audit.length - 20000);
    await repos.logs.addAudit(entry);
  }

  async function flush() {
    // Writes commit immediately to MongoDB; nothing buffered to flush.
  }

  async function closeDb() {
    if (conn) {
      try { await conn.close(); } catch (e) { }
    }
  }

  async function writeBackup(date) {
    return backup.writeBackup(conn, repos, D, X.DIRS, X.ENV, date);
  }

  Object.assign(X, {
    initStore,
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
