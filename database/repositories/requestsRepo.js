'use strict';
/* MongoDB repository for leaves, attendance_corrections, requests, and decisions. */

module.exports = function createRequestsRepo(conn) {
  const sOpt = () => { const s = conn.getActiveSession(); return s ? { session: s } : {}; };
  const col = name => conn.collection(name);

  async function upsertLeave(uid, l) {
    await col('leaves').updateOne(
      { id: l.id },
      { $set: { id: l.id, uid, kind: l.kind, date_from: l.from, date_to: l.to, part: l.part || 'full', reason: l.reason || '', created: l.created || Date.now(), by_uid: l.by || '', cert: l.cert || null } },
      { upsert: true, ...sOpt() }
    );
  }
  async function deleteLeave(uid, id) {
    await col('leaves').deleteOne({ uid, id }, sOpt());
  }
  async function renameLeaveKind(oldName, newName) {
    await col('leaves').updateMany({ kind: oldName }, { $set: { kind: newName } }, sOpt());
  }
  async function replaceAllLeaves(map, validUserIds) {
    const opts = sOpt();
    await col('leaves').deleteMany({}, opts);
    const docs = [];
    for (const [uid, items] of Object.entries(map || {})) {
      if (validUserIds && !validUserIds.has(uid)) continue;
      for (const l of Object.values(items || {})) {
        if (l && l.id) docs.push({ id: l.id, uid, kind: l.kind, date_from: l.from, date_to: l.to, part: l.part || 'full', reason: l.reason || '', created: l.created || Date.now(), by_uid: l.by || '', cert: l.cert || null });
      }
    }
    if (docs.length) await col('leaves').insertMany(docs, opts);
  }
  async function loadLeaves() {
    const out = {};
    for (const r of await col('leaves').find({}, sOpt()).toArray()) {
      const l = { id: r.id, kind: r.kind, from: r.date_from, to: r.date_to, part: r.part || 'full', reason: r.reason || '', created: r.created };
      if (r.by_uid) l.by = r.by_uid;
      if (r.cert) l.cert = r.cert;
      (out[r.uid] = out[r.uid] || {})[r.id] = l;
    }
    return out;
  }

  async function upsertCorr(uid, r) {
    await col('attendance_corrections').updateOne(
      { id: r.id },
      { $set: { id: r.id, uid, date: r.date, in_time: r.in, out_time: r.out || '', reason: r.reason || '', created: r.created || Date.now(), kind: r.kind || 'time', cert: r.cert || null } },
      { upsert: true, ...sOpt() }
    );
  }
  async function deleteCorr(uid, id) {
    await col('attendance_corrections').deleteOne({ uid, id }, sOpt());
  }
  async function replaceAllCorr(map, validUserIds) {
    const opts = sOpt();
    await col('attendance_corrections').deleteMany({}, opts);
    const docs = [];
    for (const [uid, items] of Object.entries(map || {})) {
      if (validUserIds && !validUserIds.has(uid)) continue;
      for (const r of Object.values(items || {})) {
        if (r && r.id) docs.push({ id: r.id, uid, date: r.date, in_time: r.in, out_time: r.out || '', reason: r.reason || '', created: r.created || Date.now(), kind: r.kind || 'time', cert: r.cert || null });
      }
    }
    if (docs.length) await col('attendance_corrections').insertMany(docs, opts);
  }
  async function loadCorr() {
    const out = {};
    for (const r of await col('attendance_corrections').find({}, sOpt()).toArray()) {
      const rec = { id: r.id, date: r.date, in: r.in_time, out: r.out_time || '', reason: r.reason || '', created: r.created };
      if (r.kind && r.kind !== 'time') rec.kind = r.kind;
      if (r.cert) rec.cert = r.cert;
      (out[r.uid] = out[r.uid] || {})[r.id] = rec;
    }
    return out;
  }

  async function upsertReq(uid, q) {
    await col('requests').updateOne(
      { id: q.id },
      { $set: { id: q.id, uid, kind: q.kind, date: q.date || '', date_from: q.from || '', date_to: q.to || '', time_from: q.kind === 'permission' ? (q.from || '') : '', time_to: q.kind === 'permission' ? (q.to || '') : '', reason: q.reason || '', created: q.created || Date.now() } },
      { upsert: true, ...sOpt() }
    );
  }
  async function deleteReq(uid, id) {
    await col('requests').deleteOne({ uid, id }, sOpt());
  }
  async function replaceAllReqs(map, validUserIds) {
    const opts = sOpt();
    await col('requests').deleteMany({}, opts);
    const docs = [];
    for (const [uid, items] of Object.entries(map || {})) {
      if (validUserIds && !validUserIds.has(uid)) continue;
      for (const q of Object.values(items || {})) {
        if (q && q.id) docs.push({ id: q.id, uid, kind: q.kind, date: q.date || '', date_from: q.from || '', date_to: q.to || '', time_from: q.kind === 'permission' ? (q.from || '') : '', time_to: q.kind === 'permission' ? (q.to || '') : '', reason: q.reason || '', created: q.created || Date.now() });
      }
    }
    if (docs.length) await col('requests').insertMany(docs, opts);
  }
  async function loadReqs() {
    const out = {};
    for (const r of await col('requests').find({}, sOpt()).toArray()) {
      const q = { id: r.id, kind: r.kind, reason: r.reason || '', created: r.created };
      if (r.kind === 'permission') { q.date = r.date; q.from = r.time_from || r.date_from; q.to = r.time_to || r.date_to; }
      else { q.from = r.date_from; q.to = r.date_to; }
      (out[r.uid] = out[r.uid] || {})[r.id] = q;
    }
    return out;
  }

  async function upsertDec(uid, decKey, d) {
    await col('decisions').updateOne(
      { uid, dec_key: decKey },
      { $set: { uid, dec_key: decKey, status: d.status, by_uid: d.by || '', at: d.at || Date.now(), comment: d.comment || '', stage: +d.stage || 1, revoked: !!d.revoked, prev: d.prev || null, chain: d.chain || null } },
      { upsert: true, ...sOpt() }
    );
  }
  async function deleteDec(uid, decKey) {
    await col('decisions').deleteOne({ uid, dec_key: decKey }, sOpt());
  }
  async function replaceAllDec(map, validUserIds) {
    const opts = sOpt();
    await col('decisions').deleteMany({}, opts);
    const docs = [];
    for (const [uid, items] of Object.entries(map || {})) {
      if (validUserIds && !validUserIds.has(uid)) continue;
      for (const [k, d] of Object.entries(items || {})) {
        if (d) docs.push({ uid, dec_key: k, status: d.status, by_uid: d.by || '', at: d.at || Date.now(), comment: d.comment || '', stage: +d.stage || 1, revoked: !!d.revoked, prev: d.prev || null, chain: d.chain || null });
      }
    }
    if (docs.length) await col('decisions').insertMany(docs, opts);
  }
  async function loadDec() {
    const out = {};
    for (const r of await col('decisions').find({}, sOpt()).toArray()) {
      const d = { status: r.status, by: r.by_uid || '', at: r.at, comment: r.comment || '', stage: +r.stage || 1 };
      if (r.revoked) d.revoked = true;
      if (r.prev) d.prev = r.prev;
      if (r.chain) d.chain = r.chain;
      (out[r.uid] = out[r.uid] || {})[r.dec_key] = d;
    }
    return out;
  }

  return {
    upsertLeave,
    deleteLeave,
    renameLeaveKind,
    replaceAllLeaves,
    loadLeaves,
    upsertCorr,
    deleteCorr,
    replaceAllCorr,
    loadCorr,
    upsertReq,
    deleteReq,
    replaceAllReqs,
    loadReqs,
    upsertDec,
    deleteDec,
    replaceAllDec,
    loadDec
  };
};
