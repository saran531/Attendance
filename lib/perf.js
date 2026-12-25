'use strict';
/* Performance: goals and reviews per person (Manager → Performance).
   Data lives in D().perf = { goals: {uid: [goal]}, reviews: {uid: [review]} }.
   - Writing a review or a goal for someone needs performance.manage and that person must be in your scope.
   - A person can always see their own goals/reviews and update the progress of their own goals. */
const { need, isDate, str, uidNew, num } = require('./util');

module.exports = function (X) {
  const reg = X.reg, D = () => X.D;
  const perf = () => (D().perf = D().perf && typeof D().perf === 'object' ? D().perf : { goals: {}, reviews: {} });
  const goalsOf = uid => (perf().goals[uid] = perf().goals[uid] || []);
  const reviewsOf = uid => (perf().reviews[uid] = perf().reviews[uid] || []);
  const canWrite = (c, tid) => X.has(c.uid, 'performance.manage') && (tid === c.uid || X.canManage(c.uid, tid));
  const canView = (c, tid) => tid === c.uid || (X.has(c.uid, 'performance.manage') && X.canManage(c.uid, tid)) || (X.has(c.uid, 'people.view') && X.canManage(c.uid, tid));

  reg('perfList', null, async c => {
    const tid = String((c.p && c.p.id) || c.uid); need(D().users[tid], 'Not found.'); need(canView(c, tid), 'Not allowed.');
    return { data: { id: tid, goals: goalsOf(tid).slice(), reviews: reviewsOf(tid).slice().reverse() } };
  });
  reg('perfGoalSave', 'performance.manage', async c => {
    const tid = String(c.p.id || ''); need(D().users[tid] && canWrite(c, tid), 'You can only set goals for people in your scope.');
    const title = str(c.p.title, 120); need(title, 'Give the goal a title.'); need(!c.p.due || isDate(c.p.due), 'Pick a valid due date.');
    const g = { id: uidNew('G'), title, detail: str(c.p.detail, 500), due: c.p.due || '', status: 'open', progress: num(c.p.progress, 0, 100, 0), by: c.uid, at: Date.now() };
    await X.tx(async () => { goalsOf(tid).push(g); await X.repos.payroll.upsertGoal(tid, g); await X.audit(c.uid, 'Performance goal set', `${D().users[tid].name}: ${title}`); });
    if (tid !== c.uid) await X.notify(tid, { kind: 'info', title: 'A goal was set for you', body: title });
    return { msg: 'Goal saved.' };
  });
  reg('perfGoalUpdate', null, async c => {
    const tid = String(c.p.id || c.uid), g = goalsOf(tid).find(x => x.id === c.p.goal);
    need(g, 'Goal not found.'); need(tid === c.uid || canWrite(c, tid), 'Not allowed.');
    if (c.p.progress !== undefined) g.progress = num(c.p.progress, 0, 100, g.progress);
    if (c.p.status !== undefined) { need(['open', 'done', 'dropped'].includes(c.p.status), 'Bad status.'); g.status = c.p.status; }
    if (g.progress >= 100 && g.status === 'open') g.status = 'done';
    if (c.p.title !== undefined) g.title = str(c.p.title, 120) || g.title;
    if (c.p.due !== undefined) { need(!c.p.due || isDate(c.p.due), 'Pick a valid due date.'); g.due = c.p.due || ''; }
    g.updatedBy = c.uid; g.updatedAt = Date.now();
    await X.tx(async () => { await X.repos.payroll.upsertGoal(tid, g); await X.audit(c.uid, 'Performance goal updated', `${D().users[tid] ? D().users[tid].name : tid}: ${g.title}`); });
    return { msg: 'Goal updated.' };
  });
  reg('perfGoalDel', 'performance.manage', async c => {
    const tid = String(c.p.id || ''); need(D().users[tid] && canWrite(c, tid), 'Not allowed.');
    const before = goalsOf(tid).length; perf().goals[tid] = goalsOf(tid).filter(x => x.id !== c.p.goal);
    need(perf().goals[tid].length < before, 'Goal not found.');
    await X.tx(async () => { await X.repos.payroll.deleteGoal(tid, c.p.goal); await X.audit(c.uid, 'Performance goal removed', D().users[tid].name); });
    return { msg: 'Goal removed.' };
  });
  reg('perfReviewSave', 'performance.manage', async c => {
    const tid = String(c.p.id || ''); need(D().users[tid] && canWrite(c, tid), 'You can only review people in your scope.');
    const rating = Math.round(num(c.p.rating, 1, 5, 0)); need(rating >= 1 && rating <= 5, 'Pick a rating from 1 to 5.');
    const period = str(c.p.period, 30) || new Date().toISOString().slice(0, 7);
    const r = { id: uidNew('R'), period, rating, comment: str(c.p.comment, 1000), by: c.uid, at: Date.now() };
    await X.tx(async () => { reviewsOf(tid).push(r); await X.repos.payroll.upsertReview(tid, r); await X.audit(c.uid, 'Performance review saved', `${D().users[tid].name}: ${period}, ${rating}/5`); });
    if (tid !== c.uid) await X.notify(tid, { kind: 'info', title: `Performance review (${period})`, body: `${rating}/5 — ${r.comment}`.slice(0, 300) });
    return { msg: 'Review saved.' };
  });
};
