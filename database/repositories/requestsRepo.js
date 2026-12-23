'use strict';

module.exports = function createRequestsRepo(db) {
  const stmtUpsertLeave = db.prepare(`
    INSERT INTO leaves (id, uid, kind, date_from, date_to, part, reason, created, by_uid, cert_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      uid = excluded.uid, kind = excluded.kind, date_from = excluded.date_from,
      date_to = excluded.date_to, part = excluded.part, reason = excluded.reason,
      created = excluded.created, by_uid = excluded.by_uid, cert_json = excluded.cert_json
  `);
  const stmtDeleteLeave = db.prepare('DELETE FROM leaves WHERE uid = ? AND id = ?');
  const stmtRenameLeaveKind = db.prepare('UPDATE leaves SET kind = ? WHERE kind = ?');
  const stmtClearLeaves = db.prepare('DELETE FROM leaves');
  const stmtGetLeaves = db.prepare('SELECT * FROM leaves');

  const stmtUpsertCorr = db.prepare(`
    INSERT INTO attendance_corrections (id, uid, date, in_time, out_time, reason, created, kind, cert_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      uid = excluded.uid, date = excluded.date, in_time = excluded.in_time,
      out_time = excluded.out_time, reason = excluded.reason, created = excluded.created,
      kind = excluded.kind, cert_json = excluded.cert_json
  `);
  const stmtDeleteCorr = db.prepare('DELETE FROM attendance_corrections WHERE uid = ? AND id = ?');
  const stmtClearCorr = db.prepare('DELETE FROM attendance_corrections');
  const stmtGetCorr = db.prepare('SELECT * FROM attendance_corrections');

  const stmtUpsertReq = db.prepare(`
    INSERT INTO requests (id, uid, kind, date, date_from, date_to, time_from, time_to, reason, created)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      uid = excluded.uid, kind = excluded.kind, date = excluded.date,
      date_from = excluded.date_from, date_to = excluded.date_to,
      time_from = excluded.time_from, time_to = excluded.time_to,
      reason = excluded.reason, created = excluded.created
  `);
  const stmtDeleteReq = db.prepare('DELETE FROM requests WHERE uid = ? AND id = ?');
  const stmtClearReqs = db.prepare('DELETE FROM requests');
  const stmtGetReqs = db.prepare('SELECT * FROM requests');

  const stmtUpsertDec = db.prepare(`
    INSERT INTO decisions (uid, dec_key, status, by_uid, at, comment, stage, revoked, prev_json, chain_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, dec_key) DO UPDATE SET
      status = excluded.status, by_uid = excluded.by_uid, at = excluded.at,
      comment = excluded.comment, stage = excluded.stage, revoked = excluded.revoked,
      prev_json = excluded.prev_json, chain_json = excluded.chain_json
  `);
  const stmtDeleteDec = db.prepare('DELETE FROM decisions WHERE uid = ? AND dec_key = ?');
  const stmtClearDec = db.prepare('DELETE FROM decisions');
  const stmtGetDec = db.prepare('SELECT * FROM decisions');

  function upsertLeave(uid, l) {
    stmtUpsertLeave.run(
      l.id, uid, l.kind, l.from, l.to, l.part || 'full',
      l.reason || '', l.created || Date.now(), l.by || '',
      l.cert ? JSON.stringify(l.cert) : null
    );
  }
  function deleteLeave(uid, id) {
    stmtDeleteLeave.run(uid, id);
  }
  function renameLeaveKind(oldName, newName) {
    stmtRenameLeaveKind.run(newName, oldName);
  }
  function replaceAllLeaves(map, validUserIds) {
    stmtClearLeaves.run();
    Object.entries(map || {}).forEach(([uid, items]) => {
      if (validUserIds && !validUserIds.has(uid)) return;
      Object.values(items || {}).forEach(l => { if (l && l.id) upsertLeave(uid, l); });
    });
  }
  function loadLeaves() {
    const out = {};
    for (const r of stmtGetLeaves.all()) {
      const l = { id: r.id, kind: r.kind, from: r.date_from, to: r.date_to, part: r.part, reason: r.reason, created: r.created };
      if (r.by_uid) l.by = r.by_uid;
      if (r.cert_json) l.cert = JSON.parse(r.cert_json);
      (out[r.uid] = out[r.uid] || {})[r.id] = l;
    }
    return out;
  }

  function upsertCorr(uid, r) {
    stmtUpsertCorr.run(r.id, uid, r.date, r.in, r.out || '', r.reason || '', r.created || Date.now(), r.kind || 'time', r.cert ? JSON.stringify(r.cert) : null);
  }
  function deleteCorr(uid, id) {
    stmtDeleteCorr.run(uid, id);
  }
  function replaceAllCorr(map, validUserIds) {
    stmtClearCorr.run();
    Object.entries(map || {}).forEach(([uid, items]) => {
      if (validUserIds && !validUserIds.has(uid)) return;
      Object.values(items || {}).forEach(r => { if (r && r.id) upsertCorr(uid, r); });
    });
  }
  function loadCorr() {
    const out = {};
    for (const r of stmtGetCorr.all()) {
      const rec = { id: r.id, date: r.date, in: r.in_time, out: r.out_time, reason: r.reason, created: r.created };
      if (r.kind && r.kind !== 'time') rec.kind = r.kind;
      if (r.cert_json) rec.cert = JSON.parse(r.cert_json);
      (out[r.uid] = out[r.uid] || {})[r.id] = rec;
    }
    return out;
  }

  function upsertReq(uid, q) {
    stmtUpsertReq.run(
      q.id, uid, q.kind, q.date || '', q.from || '', q.to || '',
      q.kind === 'permission' ? (q.from || '') : '', q.kind === 'permission' ? (q.to || '') : '',
      q.reason || '', q.created || Date.now()
    );
  }
  function deleteReq(uid, id) {
    stmtDeleteReq.run(uid, id);
  }
  function replaceAllReqs(map, validUserIds) {
    stmtClearReqs.run();
    Object.entries(map || {}).forEach(([uid, items]) => {
      if (validUserIds && !validUserIds.has(uid)) return;
      Object.values(items || {}).forEach(q => { if (q && q.id) upsertReq(uid, q); });
    });
  }
  function loadReqs() {
    const out = {};
    for (const r of stmtGetReqs.all()) {
      const q = { id: r.id, kind: r.kind, reason: r.reason, created: r.created };
      if (r.kind === 'permission') {
        q.date = r.date;
        q.from = r.time_from || r.date_from;
        q.to = r.time_to || r.date_to;
      } else {
        q.from = r.date_from;
        q.to = r.date_to;
      }
      (out[r.uid] = out[r.uid] || {})[r.id] = q;
    }
    return out;
  }

  function upsertDec(uid, decKey, d) {
    stmtUpsertDec.run(
      uid, decKey, d.status, d.by || '', d.at || Date.now(), d.comment || '',
      +d.stage || 1, d.revoked ? 1 : 0,
      d.prev ? JSON.stringify(d.prev) : null,
      d.chain ? JSON.stringify(d.chain) : null
    );
  }
  function deleteDec(uid, decKey) {
    stmtDeleteDec.run(uid, decKey);
  }
  function replaceAllDec(map, validUserIds) {
    stmtClearDec.run();
    Object.entries(map || {}).forEach(([uid, items]) => {
      if (validUserIds && !validUserIds.has(uid)) return;
      Object.entries(items || {}).forEach(([k, d]) => { if (d) upsertDec(uid, k, d); });
    });
  }
  function loadDec() {
    const out = {};
    for (const r of stmtGetDec.all()) {
      const d = { status: r.status, by: r.by_uid, at: r.at, comment: r.comment, stage: r.stage };
      if (r.revoked) d.revoked = true;
      if (r.prev_json) d.prev = JSON.parse(r.prev_json);
      if (r.chain_json) d.chain = JSON.parse(r.chain_json);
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
