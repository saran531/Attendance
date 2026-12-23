'use strict';

module.exports = function createSessionsRepo(db) {
  const stmtCreate = db.prepare(
    'INSERT INTO sessions (token_hash, uid, created_at, last_seen, ip, ua) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(token_hash) DO UPDATE SET uid = excluded.uid, created_at = excluded.created_at, last_seen = excluded.last_seen, ip = excluded.ip, ua = excluded.ua'
  );
  const stmtGet = db.prepare('SELECT token_hash, uid, created_at, last_seen, ip, ua FROM sessions WHERE token_hash = ?');
  const stmtTouch = db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?');
  const stmtDelete = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const stmtDeleteUserAll = db.prepare('DELETE FROM sessions WHERE uid = ?');
  const stmtDeleteUserExcept = db.prepare('DELETE FROM sessions WHERE uid = ? AND token_hash != ?');
  const stmtListUser = db.prepare('SELECT token_hash, uid, created_at, last_seen, ip, ua FROM sessions WHERE uid = ? ORDER BY last_seen DESC');
  const stmtFindPrefix = db.prepare('SELECT token_hash FROM sessions WHERE uid = ? AND token_hash LIKE ? LIMIT 1');
  const stmtClear = db.prepare('DELETE FROM sessions');
  const stmtPrune = db.prepare('DELETE FROM sessions WHERE created_at < ?');
  const stmtCount = db.prepare('SELECT COUNT(*) AS cnt FROM sessions');

  function create(tokenHash, uid, createdAt, lastSeen, ip, ua) {
    stmtCreate.run(tokenHash, uid, createdAt, lastSeen, ip || '', ua || '');
  }

  function get(tokenHash) {
    const r = stmtGet.get(tokenHash);
    if (!r) return null;
    return { key: r.token_hash, uid: r.uid, at: r.created_at, last: r.last_seen, ip: r.ip, ua: r.ua };
  }

  function touch(tokenHash, lastSeen) {
    stmtTouch.run(lastSeen, tokenHash);
  }

  function remove(tokenHash) {
    stmtDelete.run(tokenHash);
  }

  function removeByUser(uid, exceptKey) {
    if (exceptKey) stmtDeleteUserExcept.run(uid, exceptKey);
    else stmtDeleteUserAll.run(uid);
  }

  function listByUser(uid, currentKey) {
    return stmtListUser.all(uid).map(r => ({
      id: r.token_hash.slice(0, 16),
      ip: r.ip,
      ua: r.ua,
      at: r.created_at,
      last: r.last_seen,
      current: r.token_hash === currentKey
    }));
  }

  function removeByPrefix(uid, prefix) {
    const safePrefix = String(prefix || '').replace(/[^a-f0-9]/gi, '');
    if (!safePrefix) return false;
    const row = stmtFindPrefix.get(uid, safePrefix + '%');
    if (!row) return false;
    stmtDelete.run(row.token_hash);
    return true;
  }

  function clear() {
    stmtClear.run();
  }

  function pruneOlderThan(cutoffAt) {
    return stmtPrune.run(cutoffAt).changes;
  }

  function count() {
    return stmtCount.get().cnt;
  }

  return {
    create,
    get,
    touch,
    remove,
    removeByUser,
    listByUser,
    removeByPrefix,
    clear,
    pruneOlderThan,
    count
  };
};
