'use strict';

module.exports = function createAttendanceRepo(db) {
  const stmtUpsertDay = db.prepare(`
    INSERT INTO attendance_days (
      uid, date, in_ms, in_min, out_ms, mode, note, brk, geo_json, photo, photo_fail,
      ip, ip_ok, late_min, late, fixed_by, fixed_at, manual, ot_req, co_req, break_over
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, date) DO UPDATE SET
      in_ms = excluded.in_ms,
      in_min = excluded.in_min,
      out_ms = excluded.out_ms,
      mode = excluded.mode,
      note = excluded.note,
      brk = excluded.brk,
      geo_json = excluded.geo_json,
      photo = excluded.photo,
      photo_fail = excluded.photo_fail,
      ip = excluded.ip,
      ip_ok = excluded.ip_ok,
      late_min = excluded.late_min,
      late = excluded.late,
      fixed_by = excluded.fixed_by,
      fixed_at = excluded.fixed_at,
      manual = excluded.manual,
      ot_req = excluded.ot_req,
      co_req = excluded.co_req,
      break_over = excluded.break_over
  `);
  const stmtDeleteDaysBefore = db.prepare('DELETE FROM attendance_days WHERE date < ?');
  const stmtClearDays = db.prepare('DELETE FROM attendance_days');
  const stmtGetDays = db.prepare('SELECT * FROM attendance_days');

  const stmtClearBreaksForDay = db.prepare('DELETE FROM attendance_breaks WHERE uid = ? AND date = ?');
  const stmtInsertBreak = db.prepare(
    'INSERT INTO attendance_breaks (uid, date, start_ms, end_ms, sort_order) VALUES (?, ?, ?, ?, ?)'
  );
  const stmtGetBreaks = db.prepare('SELECT * FROM attendance_breaks ORDER BY uid, date, sort_order, id');

  const stmtClearSegsForDay = db.prepare('DELETE FROM attendance_segments WHERE uid = ? AND date = ?');
  const stmtInsertSeg = db.prepare(
    'INSERT INTO attendance_segments (uid, date, in_ms, out_ms, seq) VALUES (?, ?, ?, ?, ?)'
  );
  const stmtGetSegs = db.prepare('SELECT * FROM attendance_segments ORDER BY uid, date, seq, id');

  const stmtClearHistForDay = db.prepare('DELETE FROM attendance_history WHERE uid = ? AND date = ?');
  const stmtInsertHist = db.prepare(
    'INSERT INTO attendance_history (uid, date, at, by_uid, why, snapshot_json) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const stmtGetHist = db.prepare('SELECT * FROM attendance_history ORDER BY uid, date, id');

  const stmtUpsertRoster = db.prepare(
    'INSERT INTO roster (uid, date, shift_val) VALUES (?, ?, ?) ON CONFLICT(uid, date) DO UPDATE SET shift_val = excluded.shift_val'
  );
  const stmtDeleteRoster = db.prepare('DELETE FROM roster WHERE uid = ? AND date = ?');
  const stmtDeleteRosterByShift = db.prepare('DELETE FROM roster WHERE shift_val = ?');
  const stmtClearRoster = db.prepare('DELETE FROM roster');
  const stmtGetRoster = db.prepare('SELECT * FROM roster');

  const stmtUpsertSwap = db.prepare(`
    INSERT INTO shift_swaps (id, date, from_uid, to_uid, from_val, to_val, note, status, created, answered, by_uid, at, comment, chain_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      date = excluded.date, from_uid = excluded.from_uid, to_uid = excluded.to_uid,
      from_val = excluded.from_val, to_val = excluded.to_val, note = excluded.note,
      status = excluded.status, created = excluded.created, answered = excluded.answered,
      by_uid = excluded.by_uid, at = excluded.at, comment = excluded.comment, chain_json = excluded.chain_json
  `);
  const stmtClearSwaps = db.prepare('DELETE FROM shift_swaps');
  const stmtGetSwaps = db.prepare('SELECT * FROM shift_swaps');

  const stmtUpsertOpenShift = db.prepare(`
    INSERT INTO open_shifts (id, date, shift_id, region, slots, note, by_uid, claims_json, assigned_json, status, created)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      date = excluded.date, shift_id = excluded.shift_id, region = excluded.region,
      slots = excluded.slots, note = excluded.note, by_uid = excluded.by_uid,
      claims_json = excluded.claims_json, assigned_json = excluded.assigned_json,
      status = excluded.status, created = excluded.created
  `);
  const stmtClearOpenShifts = db.prepare('DELETE FROM open_shifts');
  const stmtGetOpenShifts = db.prepare('SELECT * FROM open_shifts');

  const stmtUpsertAbsAck = db.prepare(
    'INSERT INTO absence_acks (uid, date, by_uid, at) VALUES (?, ?, ?, ?) ON CONFLICT(uid, date) DO UPDATE SET by_uid = excluded.by_uid, at = excluded.at'
  );
  const stmtClearAbsAck = db.prepare('DELETE FROM absence_acks');
  const stmtGetAbsAck = db.prepare('SELECT * FROM absence_acks');

  function upsertDayRecordInternal(uid, date, r) {
    stmtUpsertDay.run(
      uid,
      date,
      r.in != null ? +r.in : null,
      r.inMin != null ? +r.inMin : null,
      r.out != null ? +r.out : null,
      r.mode || 'Office',
      r.note || '',
      r.brk != null ? +r.brk : null,
      r.geo ? JSON.stringify(r.geo) : null,
      r.photo ? 1 : 0,
      r.photoFail ? 1 : 0,
      r.ip || '',
      r.ipOk != null ? (r.ipOk ? 1 : 0) : null,
      +r.lateMin || 0,
      r.late ? 1 : 0,
      r.fixedBy || null,
      r.fixedAt != null ? +r.fixedAt : null,
      r.manual ? 1 : 0,
      r.otReq != null ? +r.otReq : null,
      r.coReq != null ? +r.coReq : null,
      r.breakOver != null ? +r.breakOver : null
    );

    stmtClearBreaksForDay.run(uid, date);
    if (Array.isArray(r.breaks)) {
      r.breaks.forEach((b, idx) => {
        if (b && b.s != null) stmtInsertBreak.run(uid, date, +b.s, b.e != null ? +b.e : null, idx);
      });
    }

    stmtClearSegsForDay.run(uid, date);
    if (Array.isArray(r.segs)) {
      r.segs.forEach((s, idx) => {
        if (s && s.in != null) stmtInsertSeg.run(uid, date, +s.in, s.out != null ? +s.out : null, idx);
      });
    }

    stmtClearHistForDay.run(uid, date);
    if (Array.isArray(r.hist)) {
      r.hist.forEach(h => {
        if (h) stmtInsertHist.run(uid, date, +h.at || Date.now(), h.by || '', h.why || '', JSON.stringify(h));
      });
    }
  }

  function upsertDay(uid, date, r) {
    const run = db.transaction(() => upsertDayRecordInternal(uid, date, r));
    run();
  }

  function deleteDaysBefore(cutoffDate) {
    return stmtDeleteDaysBefore.run(cutoffDate).changes;
  }

  function replaceAllDays(daysMap, validUserIds) {
    stmtClearDays.run();
    Object.entries(daysMap || {}).forEach(([uid, recs]) => {
      if (validUserIds && !validUserIds.has(uid)) return;
      Object.entries(recs || {}).forEach(([date, r]) => {
        if (r) upsertDayRecordInternal(uid, r.date || date, r);
      });
    });
  }

  function loadDays() {
    const breaksByDay = {};
    for (const b of stmtGetBreaks.all()) {
      const k = b.uid + '|' + b.date;
      const obj = { s: b.start_ms };
      if (b.end_ms != null) obj.e = b.end_ms;
      (breaksByDay[k] = breaksByDay[k] || []).push(obj);
    }
    const segsByDay = {};
    for (const s of stmtGetSegs.all()) {
      const k = s.uid + '|' + s.date;
      (segsByDay[k] = segsByDay[k] || []).push({ in: s.in_ms, out: s.out_ms != null ? s.out_ms : null });
    }
    const histByDay = {};
    for (const h of stmtGetHist.all()) {
      const k = h.uid + '|' + h.date;
      try { (histByDay[k] = histByDay[k] || []).push(JSON.parse(h.snapshot_json)); } catch (e) { }
    }

    const out = {};
    for (const r of stmtGetDays.all()) {
      const k = r.uid + '|' + r.date;
      const rec = {
        date: r.date,
        in: r.in_ms,
        inMin: r.in_min,
        out: r.out_ms != null ? r.out_ms : null,
        mode: r.mode,
        note: r.note,
        breaks: breaksByDay[k] || [],
        geo: r.geo_json ? JSON.parse(r.geo_json) : null,
        photo: !!r.photo,
        ip: r.ip,
        lateMin: r.late_min,
        late: !!r.late
      };
      if (r.brk != null) rec.brk = r.brk;
      if (r.photo_fail) rec.photoFail = true;
      if (r.ip_ok != null) rec.ipOk = !!r.ip_ok;
      if (segsByDay[k]) rec.segs = segsByDay[k];
      if (r.fixed_by) { rec.fixedBy = r.fixed_by; rec.fixedAt = r.fixed_at; }
      if (r.manual) rec.manual = true;
      if (histByDay[k]) rec.hist = histByDay[k];
      if (r.ot_req != null) rec.otReq = r.ot_req;
      if (r.co_req != null) rec.coReq = r.co_req;
      if (r.break_over != null) rec.breakOver = r.break_over;
      (out[r.uid] = out[r.uid] || {})[r.date] = rec;
    }
    return out;
  }

  function setRoster(uid, date, val) {
    if (val) stmtUpsertRoster.run(uid, date, val);
    else stmtDeleteRoster.run(uid, date);
  }
  function deleteRosterByShift(shiftId) {
    stmtDeleteRosterByShift.run(shiftId);
  }
  function replaceAllRoster(rosterMap, validUserIds) {
    stmtClearRoster.run();
    Object.entries(rosterMap || {}).forEach(([uid, dates]) => {
      if (validUserIds && !validUserIds.has(uid)) return;
      Object.entries(dates || {}).forEach(([date, val]) => {
        if (val) stmtUpsertRoster.run(uid, date, val);
      });
    });
  }
  function loadRoster() {
    const out = {};
    for (const r of stmtGetRoster.all()) {
      (out[r.uid] = out[r.uid] || {})[r.date] = r.shift_val;
    }
    return out;
  }

  function upsertSwap(s) {
    stmtUpsertSwap.run(
      s.id, s.date, s.from, s.to, s.fromVal, s.toVal, s.note || '',
      s.status, s.created || Date.now(), s.answered != null ? +s.answered : null,
      s.by || '', s.at != null ? +s.at : null, s.comment || '', JSON.stringify(s.chain || [])
    );
  }
  function replaceAllSwaps(swapsMap, validUserIds) {
    stmtClearSwaps.run();
    Object.values(swapsMap || {}).forEach(s => {
      if (!s || !s.id) return;
      if (validUserIds && (!validUserIds.has(s.from) || !validUserIds.has(s.to))) return;
      upsertSwap(s);
    });
  }
  function loadSwaps() {
    const out = {};
    for (const r of stmtGetSwaps.all()) {
      const s = {
        id: r.id, date: r.date, from: r.from_uid, to: r.to_uid,
        fromVal: r.from_val, toVal: r.to_val, note: r.note,
        status: r.status, created: r.created, chain: JSON.parse(r.chain_json)
      };
      if (r.answered != null) s.answered = r.answered;
      if (r.by_uid) s.by = r.by_uid;
      if (r.at != null) s.at = r.at;
      if (r.comment) s.comment = r.comment;
      out[r.id] = s;
    }
    return out;
  }

  function upsertOpenShift(o) {
    stmtUpsertOpenShift.run(
      o.id, o.date, o.shift, o.region, +o.slots || 1, o.note || '', o.by || '',
      JSON.stringify(o.claims || []), JSON.stringify(o.assigned || []), o.status || 'open', o.created || Date.now()
    );
  }
  function replaceAllOpenShifts(map) {
    stmtClearOpenShifts.run();
    Object.values(map || {}).forEach(o => { if (o && o.id) upsertOpenShift(o); });
  }
  function loadOpenShifts() {
    const out = {};
    for (const r of stmtGetOpenShifts.all()) {
      out[r.id] = {
        id: r.id, date: r.date, shift: r.shift_id, region: r.region,
        slots: r.slots, note: r.note, by: r.by_uid,
        claims: JSON.parse(r.claims_json), assigned: JSON.parse(r.assigned_json),
        status: r.status, created: r.created
      };
    }
    return out;
  }

  function upsertAbsAck(uid, date, ack) {
    stmtUpsertAbsAck.run(uid, date, ack.by || '', ack.at || Date.now());
  }
  function replaceAllAbsAck(map, validUserIds) {
    stmtClearAbsAck.run();
    Object.entries(map || {}).forEach(([uid, dates]) => {
      if (validUserIds && !validUserIds.has(uid)) return;
      Object.entries(dates || {}).forEach(([date, ack]) => {
        if (ack) upsertAbsAck(uid, date, ack);
      });
    });
  }
  function loadAbsAck() {
    const out = {};
    for (const r of stmtGetAbsAck.all()) {
      (out[r.uid] = out[r.uid] || {})[r.date] = { by: r.by_uid, at: r.at };
    }
    return out;
  }

  return {
    upsertDay,
    deleteDaysBefore,
    replaceAllDays,
    loadDays,
    setRoster,
    deleteRosterByShift,
    replaceAllRoster,
    loadRoster,
    upsertSwap,
    replaceAllSwaps,
    loadSwaps,
    upsertOpenShift,
    replaceAllOpenShifts,
    loadOpenShifts,
    upsertAbsAck,
    replaceAllAbsAck,
    loadAbsAck
  };
};
