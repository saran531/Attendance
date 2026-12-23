'use strict';

module.exports = function createPayrollRepo(db) {
  const stmtUpsertPayroll = db.prepare(`
    INSERT INTO payroll_periods (
      month, status, history_json, signoffs_json, prepared_by, prepared_at, checks_json,
      verified_by, verified_at, note, locked_by, locked_at, snapshot_json,
      unlocked_by, unlocked_at, unlock_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(month) DO UPDATE SET
      status = excluded.status, history_json = excluded.history_json, signoffs_json = excluded.signoffs_json,
      prepared_by = excluded.prepared_by, prepared_at = excluded.prepared_at, checks_json = excluded.checks_json,
      verified_by = excluded.verified_by, verified_at = excluded.verified_at, note = excluded.note,
      locked_by = excluded.locked_by, locked_at = excluded.locked_at, snapshot_json = excluded.snapshot_json,
      unlocked_by = excluded.unlocked_by, unlocked_at = excluded.unlocked_at, unlock_reason = excluded.unlock_reason
  `);
  const stmtClearPayroll = db.prepare('DELETE FROM payroll_periods');
  const stmtGetPayroll = db.prepare('SELECT * FROM payroll_periods');

  const stmtUpsertReport = db.prepare(`
    INSERT INTO saved_reports (id, name, owner_uid, spec_json, schedule_json, created)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name, owner_uid = excluded.owner_uid,
      spec_json = excluded.spec_json, schedule_json = excluded.schedule_json, created = excluded.created
  `);
  const stmtDeleteReport = db.prepare('DELETE FROM saved_reports WHERE id = ?');
  const stmtClearReports = db.prepare('DELETE FROM saved_reports');
  const stmtGetReports = db.prepare('SELECT * FROM saved_reports');

  const stmtUpsertGoal = db.prepare(`
    INSERT INTO performance_goals (id, uid, title, detail, due, status, progress, by_uid, at, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      uid = excluded.uid, title = excluded.title, detail = excluded.detail, due = excluded.due,
      status = excluded.status, progress = excluded.progress, by_uid = excluded.by_uid,
      at = excluded.at, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `);
  const stmtDeleteGoal = db.prepare('DELETE FROM performance_goals WHERE uid = ? AND id = ?');
  const stmtClearGoals = db.prepare('DELETE FROM performance_goals');
  const stmtGetGoals = db.prepare('SELECT * FROM performance_goals ORDER BY at, id');

  const stmtUpsertReview = db.prepare(`
    INSERT INTO performance_reviews (id, uid, period, rating, comment, by_uid, at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      uid = excluded.uid, period = excluded.period, rating = excluded.rating,
      comment = excluded.comment, by_uid = excluded.by_uid, at = excluded.at
  `);
  const stmtClearReviews = db.prepare('DELETE FROM performance_reviews');
  const stmtGetReviews = db.prepare('SELECT * FROM performance_reviews ORDER BY at, id');

  function upsertPayroll(mk, p) {
    stmtUpsertPayroll.run(
      mk,
      p.status || 'open',
      JSON.stringify(p.history || []),
      JSON.stringify(p.signoffs || {}),
      p.preparedBy || null,
      p.preparedAt != null ? +p.preparedAt : null,
      p.checks ? JSON.stringify(p.checks) : null,
      p.verifiedBy || null,
      p.verifiedAt != null ? +p.verifiedAt : null,
      p.note != null ? p.note : null,
      p.lockedBy || null,
      p.lockedAt != null ? +p.lockedAt : null,
      p.snapshot ? JSON.stringify(p.snapshot) : null,
      p.unlockedBy || null,
      p.unlockedAt != null ? +p.unlockedAt : null,
      p.unlockReason != null ? p.unlockReason : null
    );
  }
  function replaceAllPayroll(map) {
    stmtClearPayroll.run();
    Object.entries(map || {}).forEach(([mk, p]) => { if (p) upsertPayroll(mk, p); });
  }
  function loadPayroll() {
    const out = {};
    for (const r of stmtGetPayroll.all()) {
      const p = { month: r.month, status: r.status, history: JSON.parse(r.history_json) };
      const so = JSON.parse(r.signoffs_json || '{}');
      if (Object.keys(so).length) p.signoffs = so;
      if (r.prepared_by) { p.preparedBy = r.prepared_by; p.preparedAt = r.prepared_at; }
      if (r.checks_json) p.checks = JSON.parse(r.checks_json);
      if (r.verified_by) { p.verifiedBy = r.verified_by; p.verifiedAt = r.verified_at; }
      if (r.note != null) p.note = r.note;
      if (r.locked_by) { p.lockedBy = r.locked_by; p.lockedAt = r.locked_at; }
      if (r.snapshot_json) p.snapshot = JSON.parse(r.snapshot_json);
      if (r.unlocked_by) { p.unlockedBy = r.unlocked_by; p.unlockedAt = r.unlocked_at; p.unlockReason = r.unlock_reason; }
      out[r.month] = p;
    }
    return out;
  }

  function upsertReport(r) {
    stmtUpsertReport.run(
      r.id, r.name, r.owner, JSON.stringify(r.spec || {}), JSON.stringify(r.schedule || { on: false }), r.created || Date.now()
    );
  }
  function deleteReport(id) {
    stmtDeleteReport.run(id);
  }
  function replaceAllReports(map, validUserIds) {
    stmtClearReports.run();
    Object.values(map || {}).forEach(r => {
      if (!r || !r.id) return;
      if (validUserIds && !validUserIds.has(r.owner)) return;
      upsertReport(r);
    });
  }
  function loadReports() {
    const out = {};
    for (const r of stmtGetReports.all()) {
      out[r.id] = {
        id: r.id, name: r.name, owner: r.owner_uid,
        spec: JSON.parse(r.spec_json), schedule: JSON.parse(r.schedule_json), created: r.created
      };
    }
    return out;
  }

  function upsertGoal(uid, g) {
    stmtUpsertGoal.run(
      g.id, uid, g.title, g.detail || '', g.due || '', g.status || 'open',
      +g.progress || 0, g.by || '', g.at || Date.now(), g.updatedBy || null, g.updatedAt != null ? +g.updatedAt : null
    );
  }
  function deleteGoal(uid, id) {
    stmtDeleteGoal.run(uid, id);
  }
  function upsertReview(uid, rv) {
    stmtUpsertReview.run(rv.id, uid, rv.period, +rv.rating, rv.comment || '', rv.by || '', rv.at || Date.now());
  }
  function replaceAllPerf(perf, validUserIds) {
    stmtClearGoals.run();
    stmtClearReviews.run();
    Object.entries((perf && perf.goals) || {}).forEach(([uid, list]) => {
      if (validUserIds && !validUserIds.has(uid)) return;
      (list || []).forEach(g => { if (g && g.id) upsertGoal(uid, g); });
    });
    Object.entries((perf && perf.reviews) || {}).forEach(([uid, list]) => {
      if (validUserIds && !validUserIds.has(uid)) return;
      (list || []).forEach(rv => { if (rv && rv.id) upsertReview(uid, rv); });
    });
  }
  function loadPerf() {
    const goals = {}, reviews = {};
    for (const r of stmtGetGoals.all()) {
      const g = { id: r.id, title: r.title, detail: r.detail, due: r.due, status: r.status, progress: r.progress, by: r.by_uid, at: r.at };
      if (r.updated_by) { g.updatedBy = r.updated_by; g.updatedAt = r.updated_at; }
      (goals[r.uid] = goals[r.uid] || []).push(g);
    }
    for (const r of stmtGetReviews.all()) {
      (reviews[r.uid] = reviews[r.uid] || []).push({ id: r.id, period: r.period, rating: r.rating, comment: r.comment, by: r.by_uid, at: r.at });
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
