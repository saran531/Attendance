'use strict';
/* MongoDB repository for attendance_days, attendance_breaks, attendance_segments,
   attendance_history, roster, shift_swaps, open_shifts, and absence_acks. */

module.exports = function createAttendanceRepo(conn) {
  const sOpt = () => { const s = conn.getActiveSession(); return s ? { session: s } : {}; };
  const col = name => conn.collection(name);

  async function upsertDay(uid, date, r) {
    const opts = sOpt();
    const doc = {
      uid, date,
      in_ms: r.in != null ? +r.in : null,
      in_min: r.inMin != null ? +r.inMin : null,
      out_ms: r.out != null ? +r.out : null,
      mode: r.mode || 'Office',
      note: r.note || '',
      brk: r.brk != null ? +r.brk : null,
      geo: r.geo || null,
      photo: !!r.photo,
      photo_fail: !!r.photoFail,
      ip: r.ip || '',
      ip_ok: r.ipOk === undefined || r.ipOk === null ? null : !!r.ipOk,
      late_min: +r.lateMin || 0,
      late: !!r.late,
      fixed_by: r.fixedBy || null,
      fixed_at: r.fixedAt != null ? +r.fixedAt : null,
      manual: !!r.manual,
      ot_req: r.otReq != null ? +r.otReq : null,
      co_req: r.coReq != null ? +r.coReq : null,
      break_over: r.breakOver != null ? +r.breakOver : null
    };
    await col('attendance_days').updateOne({ uid, date }, { $set: doc }, { upsert: true, ...opts });

    await col('attendance_breaks').deleteMany({ uid, date }, opts);
    if (Array.isArray(r.breaks) && r.breaks.length) {
      await col('attendance_breaks').insertMany(r.breaks.map((b, i) => ({
        uid, date, start_ms: +b.s, end_ms: b.e != null ? +b.e : null, sort_order: i
      })), opts);
    }

    await col('attendance_segments').deleteMany({ uid, date }, opts);
    if (Array.isArray(r.segs) && r.segs.length) {
      await col('attendance_segments').insertMany(r.segs.map((sg, i) => ({
        uid, date, in_ms: +sg.in, out_ms: sg.out != null ? +sg.out : null, seq: i
      })), opts);
    }

    await col('attendance_history').deleteMany({ uid, date }, opts);
    if (Array.isArray(r.hist) && r.hist.length) {
      await col('attendance_history').insertMany(r.hist.map(h => ({
        uid, date, at: h.at || Date.now(), by_uid: h.by || '', why: h.why || '', snapshot: h
      })), opts);
    }
  }

  async function deleteDaysBefore(cutoffDate) {
    const opts = sOpt();
    const res = await col('attendance_days').deleteMany({ date: { $lt: cutoffDate } }, opts);
    await Promise.all([
      col('attendance_breaks').deleteMany({ date: { $lt: cutoffDate } }, opts),
      col('attendance_segments').deleteMany({ date: { $lt: cutoffDate } }, opts),
      col('attendance_history').deleteMany({ date: { $lt: cutoffDate } }, opts)
    ]);
    return res.deletedCount;
  }

  async function replaceAllDays(daysMap, validUserIds) {
    const opts = sOpt();
    await Promise.all([
      col('attendance_breaks').deleteMany({}, opts),
      col('attendance_segments').deleteMany({}, opts),
      col('attendance_history').deleteMany({}, opts),
      col('attendance_days').deleteMany({}, opts)
    ]);
    for (const [uid, map] of Object.entries(daysMap || {})) {
      if (validUserIds && !validUserIds.has(uid)) continue;
      for (const [date, r] of Object.entries(map || {})) {
        if (r) await upsertDay(uid, r.date || date, r);
      }
    }
  }

  async function loadDays(optsFilter = {}) {
    const opts = sOpt();
    const query = {};
    if (optsFilter.since) query.date = { $gte: optsFilter.since };
    if (optsFilter.uid) query.uid = optsFilter.uid;

    const [dayRows, brkRows, segRows, histRows] = await Promise.all([
      col('attendance_days').find(query, opts).toArray(),
      col('attendance_breaks').find(query, opts).sort({ uid: 1, date: 1, sort_order: 1 }).toArray(),
      col('attendance_segments').find(query, opts).sort({ uid: 1, date: 1, seq: 1 }).toArray(),
      col('attendance_history').find(query, opts).sort({ uid: 1, date: 1, at: 1 }).toArray()
    ]);

    const brks = {}, segs = {}, hists = {};
    const k = (u, d) => u + '\0' + d;
    for (const b of brkRows) {
      const o = { s: b.start_ms };
      if (b.end_ms != null) o.e = b.end_ms;
      (brks[k(b.uid, b.date)] = brks[k(b.uid, b.date)] || []).push(o);
    }
    for (const s of segRows) {
      const o = { in: s.in_ms, out: s.out_ms != null ? s.out_ms : null };
      (segs[k(s.uid, s.date)] = segs[k(s.uid, s.date)] || []).push(o);
    }
    for (const h of histRows) {
      (hists[k(h.uid, h.date)] = hists[k(h.uid, h.date)] || []).push(h.snapshot || { at: h.at, by: h.by_uid, why: h.why });
    }

    const out = {};
    for (const r of dayRows) {
      const rec = {
        date: r.date,
        in: r.in_ms != null ? r.in_ms : null,
        inMin: r.in_min != null ? r.in_min : null,
        out: r.out_ms != null ? r.out_ms : null,
        mode: r.mode || 'Office',
        note: r.note || '',
        breaks: brks[k(r.uid, r.date)] || [],
        photo: !!r.photo,
        photoFail: !!r.photo_fail,
        ip: r.ip || '',
        lateMin: +r.late_min || 0,
        late: !!r.late
      };
      if (r.brk != null) rec.brk = r.brk;
      if (r.geo) rec.geo = r.geo;
      if (r.ip_ok !== null && r.ip_ok !== undefined) rec.ipOk = !!r.ip_ok;
      if (r.fixed_by) { rec.fixedBy = r.fixed_by; rec.fixedAt = r.fixed_at; }
      if (r.manual) rec.manual = true;
      if (r.ot_req != null) rec.otReq = r.ot_req;
      if (r.co_req != null) rec.coReq = r.co_req;
      if (r.break_over != null) rec.breakOver = r.break_over;
      if (segs[k(r.uid, r.date)]) rec.segs = segs[k(r.uid, r.date)];
      if (hists[k(r.uid, r.date)]) rec.hist = hists[k(r.uid, r.date)];
      (out[r.uid] = out[r.uid] || {})[r.date] = rec;
    }
    return out;
  }

  async function setRoster(uid, date, val) {
    const opts = sOpt();
    if (!val) await col('roster').deleteOne({ uid, date }, opts);
    else await col('roster').updateOne({ uid, date }, { $set: { uid, date, shift_val: val } }, { upsert: true, ...opts });
  }
  async function deleteRosterByShift(shiftId) {
    await col('roster').deleteMany({ shift_val: shiftId }, sOpt());
  }
  async function replaceAllRoster(rosterMap, validUserIds) {
    const opts = sOpt();
    await col('roster').deleteMany({}, opts);
    const docs = [];
    for (const [uid, map] of Object.entries(rosterMap || {})) {
      if (validUserIds && !validUserIds.has(uid)) continue;
      for (const [date, val] of Object.entries(map || {})) {
        if (val) docs.push({ uid, date, shift_val: val });
      }
    }
    if (docs.length) await col('roster').insertMany(docs, opts);
  }
  async function loadRoster() {
    const out = {};
    for (const r of await col('roster').find({}, sOpt()).toArray()) {
      (out[r.uid] = out[r.uid] || {})[r.date] = r.shift_val;
    }
    return out;
  }

  async function upsertSwap(s) {
    await col('shift_swaps').updateOne(
      { id: s.id },
      { $set: { id: s.id, date: s.date, from_uid: s.from, to_uid: s.to, from_val: s.fromVal, to_val: s.toVal, note: s.note || '', status: s.status, created: s.created || Date.now(), answered: s.answered != null ? +s.answered : null, by_uid: s.by || '', at: s.at != null ? +s.at : null, comment: s.comment || '', chain: s.chain || [] } },
      { upsert: true, ...sOpt() }
    );
  }
  async function replaceAllSwaps(swapsMap, validUserIds) {
    const opts = sOpt();
    await col('shift_swaps').deleteMany({}, opts);
    const docs = Object.values(swapsMap || {})
      .filter(s => s && s.id && (!validUserIds || (validUserIds.has(s.from) && validUserIds.has(s.to))))
      .map(s => ({ id: s.id, date: s.date, from_uid: s.from, to_uid: s.to, from_val: s.fromVal, to_val: s.toVal, note: s.note || '', status: s.status, created: s.created || Date.now(), answered: s.answered != null ? +s.answered : null, by_uid: s.by || '', at: s.at != null ? +s.at : null, comment: s.comment || '', chain: s.chain || [] }));
    if (docs.length) await col('shift_swaps').insertMany(docs, opts);
  }
  async function loadSwaps() {
    const out = {};
    for (const r of await col('shift_swaps').find({}, sOpt()).toArray()) {
      const s = { id: r.id, date: r.date, from: r.from_uid, to: r.to_uid, fromVal: r.from_val, toVal: r.to_val, note: r.note || '', status: r.status, created: r.created, chain: r.chain || [] };
      if (r.answered != null) s.answered = r.answered;
      if (r.by_uid) s.by = r.by_uid;
      if (r.at != null) s.at = r.at;
      if (r.comment) s.comment = r.comment;
      out[r.id] = s;
    }
    return out;
  }

  async function upsertOpenShift(o) {
    await col('open_shifts').updateOne(
      { id: o.id },
      { $set: { id: o.id, date: o.date, shift_id: o.shift, region: o.region, slots: +o.slots || 1, note: o.note || '', by_uid: o.by || '', claims: o.claims || [], assigned: o.assigned || [], status: o.status || 'open', created: o.created || Date.now() } },
      { upsert: true, ...sOpt() }
    );
  }
  async function replaceAllOpenShifts(map) {
    const opts = sOpt();
    await col('open_shifts').deleteMany({}, opts);
    const docs = Object.values(map || {}).filter(Boolean).map(o => ({
      id: o.id, date: o.date, shift_id: o.shift, region: o.region, slots: +o.slots || 1, note: o.note || '', by_uid: o.by || '', claims: o.claims || [], assigned: o.assigned || [], status: o.status || 'open', created: o.created || Date.now()
    }));
    if (docs.length) await col('open_shifts').insertMany(docs, opts);
  }
  async function loadOpenShifts() {
    const out = {};
    for (const r of await col('open_shifts').find({}, sOpt()).toArray()) {
      out[r.id] = { id: r.id, date: r.date, shift: r.shift_id, region: r.region, slots: r.slots, note: r.note || '', by: r.by_uid || '', claims: r.claims || [], assigned: r.assigned || [], status: r.status || 'open', created: r.created };
    }
    return out;
  }

  async function upsertAbsAck(uid, date, ack) {
    await col('absence_acks').updateOne(
      { uid, date },
      { $set: { uid, date, by_uid: ack.by || '', at: ack.at || Date.now() } },
      { upsert: true, ...sOpt() }
    );
  }
  async function replaceAllAbsAck(map, validUserIds) {
    const opts = sOpt();
    await col('absence_acks').deleteMany({}, opts);
    const docs = [];
    for (const [uid, items] of Object.entries(map || {})) {
      if (validUserIds && !validUserIds.has(uid)) continue;
      for (const [date, ack] of Object.entries(items || {})) {
        if (ack) docs.push({ uid, date, by_uid: ack.by || '', at: ack.at || Date.now() });
      }
    }
    if (docs.length) await col('absence_acks').insertMany(docs, opts);
  }
  async function loadAbsAck() {
    const out = {};
    for (const r of await col('absence_acks').find({}, sOpt()).toArray()) {
      (out[r.uid] = out[r.uid] || {})[r.date] = { by: r.by_uid || '', at: r.at };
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
