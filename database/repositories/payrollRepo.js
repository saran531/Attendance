'use strict';
/* MongoDB repository for payroll_periods, saved_reports, performance_goals, and performance_reviews. */

module.exports = function createPayrollRepo(conn) {
  const sOpt = () => { const s = conn.getActiveSession(); return s ? { session: s } : {}; };
  const col = name => conn.collection(name);

  async function upsertPayroll(mk, p) {
    await col('payroll_periods').updateOne(
      { month: mk },
      {
        $set: {
          month: mk,
          status: p.status || 'open',
          history: p.history || [],
          signoffs: p.signoffs || {},
          preparedBy: p.preparedBy || null,
          preparedAt: p.preparedAt != null ? +p.preparedAt : null,
          checks: p.checks || null,
          verifiedBy: p.verifiedBy || null,
          verifiedAt: p.verifiedAt != null ? +p.verifiedAt : null,
          note: p.note != null ? p.note : null,
          lockedBy: p.lockedBy || null,
          lockedAt: p.lockedAt != null ? +p.lockedAt : null,
          snapshot: p.snapshot || null,
          unlockedBy: p.unlockedBy || null,
          unlockedAt: p.unlockedAt != null ? +p.unlockedAt : null,
          unlockReason: p.unlockReason != null ? p.unlockReason : null
        }
      },
      { upsert: true, ...sOpt() }
    );
  }
  async function replaceAllPayroll(map) {
    const opts = sOpt();
    await col('payroll_periods').deleteMany({}, opts);
    for (const [mk, p] of Object.entries(map || {})) {
      if (p) await upsertPayroll(mk, p);
    }
  }
  async function loadPayroll() {
    const out = {};
    for (const r of await col('payroll_periods').find({}, sOpt()).toArray()) {
      const p = { month: r.month, status: r.status || 'open', history: r.history || [] };
      if (r.signoffs && Object.keys(r.signoffs).length) p.signoffs = r.signoffs;
      if (r.preparedBy) { p.preparedBy = r.preparedBy; p.preparedAt = r.preparedAt; }
      if (r.checks) p.checks = r.checks;
      if (r.verifiedBy) { p.verifiedBy = r.verifiedBy; p.verifiedAt = r.verifiedAt; }
      if (r.note != null) p.note = r.note;
      if (r.lockedBy) { p.lockedBy = r.lockedBy; p.lockedAt = r.lockedAt; }
      if (r.snapshot) p.snapshot = r.snapshot;
      if (r.unlockedBy) { p.unlockedBy = r.unlockedBy; p.unlockedAt = r.unlockedAt; p.unlockReason = r.unlockReason; }
      out[r.month] = p;
    }
    return out;
  }

  async function upsertReport(r) {
    await col('saved_reports').updateOne(
      { id: r.id },
      { $set: { id: r.id, name: r.name, owner_uid: r.owner, spec: r.spec || {}, schedule: r.schedule || { on: false }, created: r.created || Date.now() } },
      { upsert: true, ...sOpt() }
    );
  }
  async function deleteReport(id) {
    await col('saved_reports').deleteOne({ id }, sOpt());
  }
  async function replaceAllReports(map, validUserIds) {
    const opts = sOpt();
    await col('saved_reports').deleteMany({}, opts);
    const docs = Object.values(map || {})
      .filter(r => r && r.id && (!validUserIds || validUserIds.has(r.owner)))
      .map(r => ({ id: r.id, name: r.name, owner_uid: r.owner, spec: r.spec || {}, schedule: r.schedule || { on: false }, created: r.created || Date.now() }));
    if (docs.length) await col('saved_reports').insertMany(docs, opts);
  }
  async function loadReports() {
    const out = {};
    for (const r of await col('saved_reports').find({}, sOpt()).toArray()) {
      out[r.id] = { id: r.id, name: r.name, owner: r.owner_uid, spec: r.spec || {}, schedule: r.schedule || { on: false }, created: r.created };
    }
    return out;
  }

  async function upsertGoal(uid, g) {
    await col('performance_goals').updateOne(
      { id: g.id },
      { $set: { id: g.id, uid, title: g.title, detail: g.detail || '', due: g.due || '', status: g.status || 'open', progress: +g.progress || 0, by_uid: g.by || '', at: g.at || Date.now(), updated_by: g.updatedBy || null, updated_at: g.updatedAt != null ? +g.updatedAt : null } },
      { upsert: true, ...sOpt() }
    );
  }
  async function deleteGoal(uid, id) {
    await col('performance_goals').deleteOne({ uid, id }, sOpt());
  }
  async function upsertReview(uid, rv) {
    await col('performance_reviews').updateOne(
      { id: rv.id },
      { $set: { id: rv.id, uid, period: rv.period, rating: +rv.rating, comment: rv.comment || '', by_uid: rv.by || '', at: rv.at || Date.now() } },
      { upsert: true, ...sOpt() }
    );
  }
  async function replaceAllPerf(perf, validUserIds) {
    const opts = sOpt();
    await col('performance_goals').deleteMany({}, opts);
    await col('performance_reviews').deleteMany({}, opts);
    const goalDocs = [], revDocs = [];
    for (const [uid, list] of Object.entries((perf && perf.goals) || {})) {
      if (validUserIds && !validUserIds.has(uid)) continue;
      for (const g of (list || [])) {
        if (g && g.id) goalDocs.push({ id: g.id, uid, title: g.title, detail: g.detail || '', due: g.due || '', status: g.status || 'open', progress: +g.progress || 0, by_uid: g.by || '', at: g.at || Date.now(), updated_by: g.updatedBy || null, updated_at: g.updatedAt != null ? +g.updatedAt : null });
      }
    }
    for (const [uid, list] of Object.entries((perf && perf.reviews) || {})) {
      if (validUserIds && !validUserIds.has(uid)) continue;
      for (const rv of (list || [])) {
        if (rv && rv.id) revDocs.push({ id: rv.id, uid, period: rv.period, rating: +rv.rating, comment: rv.comment || '', by_uid: rv.by || '', at: rv.at || Date.now() });
      }
    }
    if (goalDocs.length) await col('performance_goals').insertMany(goalDocs, opts);
    if (revDocs.length) await col('performance_reviews').insertMany(revDocs, opts);
  }
  async function loadPerf() {
    const opts = sOpt();
    const [goalRows, revRows] = await Promise.all([
      col('performance_goals').find({}, opts).sort({ at: 1, id: 1 }).toArray(),
      col('performance_reviews').find({}, opts).sort({ at: 1, id: 1 }).toArray()
    ]);
    const goals = {}, reviews = {};
    for (const r of goalRows) {
      const g = { id: r.id, title: r.title, detail: r.detail || '', due: r.due || '', status: r.status || 'open', progress: +r.progress || 0, by: r.by_uid || '', at: r.at };
      if (r.updated_by) { g.updatedBy = r.updated_by; g.updatedAt = r.updated_at; }
      (goals[r.uid] = goals[r.uid] || []).push(g);
    }
    for (const r of revRows) {
      (reviews[r.uid] = reviews[r.uid] || []).push({ id: r.id, period: r.period, rating: r.rating, comment: r.comment || '', by: r.by_uid || '', at: r.at });
    }
    return { goals, reviews };
  }

  return {
    upsertPayroll,
    replaceAllPayroll,
    loadPayroll,
    upsertReport,
    deleteReport,
    replaceAllReports,
    loadReports,
    upsertGoal,
    deleteGoal,
    upsertReview,
    replaceAllPerf,
    loadPerf
  };
};
