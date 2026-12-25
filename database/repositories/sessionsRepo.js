'use strict';
/* MongoDB repository for sessions with TTL index support on expiresAt. */

module.exports = function createSessionsRepo(conn) {
  const sOpt = () => { const s = conn.getActiveSession(); return s ? { session: s } : {}; };
  const col = () => conn.collection('sessions');

  async function create(tokenHash, uid, createdAt, lastSeen, ip, ua, maxAgeMs = 168 * 3600e3) {
    const expiresAt = new Date(createdAt + Math.max(3600e3, +maxAgeMs || 168 * 3600e3));
    await col().updateOne(
      { token_hash: tokenHash },
      { $set: { token_hash: tokenHash, uid, created_at: createdAt, last_seen: lastSeen, ip: ip || '', ua: ua || '', expiresAt } },
      { upsert: true, ...sOpt() }
    );
  }

  async function get(tokenHash) {
    const r = await col().findOne({ token_hash: tokenHash }, sOpt());
    if (!r) return null;
    return { key: r.token_hash, uid: r.uid, at: r.created_at, last: r.last_seen, ip: r.ip || '', ua: r.ua || '' };
  }

  async function touch(tokenHash, lastSeen) {
    await col().updateOne({ token_hash: tokenHash }, { $set: { last_seen: lastSeen } }, sOpt());
  }

  async function remove(tokenHash) {
    await col().deleteOne({ token_hash: tokenHash }, sOpt());
  }

  async function removeByUser(uid, exceptKey) {
    const q = exceptKey ? { uid, token_hash: { $ne: exceptKey } } : { uid };
    await col().deleteMany(q, sOpt());
  }

  async function listByUser(uid, currentKey) {
    const rows = await col().find({ uid }, sOpt()).sort({ last_seen: -1 }).toArray();
    return rows.map(r => ({
      id: r.token_hash.slice(0, 16),
      ip: r.ip || '',
      ua: r.ua || '',
      at: r.created_at,
      last: r.last_seen,
      current: r.token_hash === currentKey
    }));
  }

  async function removeByPrefix(uid, prefix) {
    const safePrefix = String(prefix || '').replace(/[^a-f0-9]/gi, '');
    if (!safePrefix) return false;
    const row = await col().findOne({ uid, token_hash: { $regex: '^' + safePrefix } }, sOpt());
    if (!row) return false;
    await col().deleteOne({ token_hash: row.token_hash }, sOpt());
    return true;
  }

  async function clear() {
    await col().deleteMany({}, sOpt());
  }

  async function pruneOlderThan(cutoffAt) {
    return (await col().deleteMany({ created_at: { $lt: cutoffAt } }, sOpt())).deletedCount;
  }

  async function count() {
    return col().countDocuments({}, sOpt());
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
