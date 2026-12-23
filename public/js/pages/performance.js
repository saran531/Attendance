/* pages/performance.js — manager/HR performance view: a person's goals, reviews and attendance trend.
   Backed by lib/perf.js (perfList, perfGoalSave, perfGoalUpdate, perfGoalDel, perfReviewSave). */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

const D = () => App.D;
const C = () => App.C;
let personId = '', perfData = null, loading = false;

async function loadPerf() {
  if (loading || !personId) return;
  loading = true;
  try { const res = await window.API.act('perfList', { id: personId }); if (res && res.data) { perfData = res.data; render(D()); } }
  catch (e) { perfData = null; }
  finally { loading = false; }
}

function goalDialog(goal) {
  const editing = !!goal;
  Kit.modal(editing ? 'Update goal' : 'Add goal', `<div class="form-grid">
      ${Kit.input('title', 'Goal', editing ? goal.title : '', 'required maxlength="120"')}
      ${Kit.input('due', 'Due date (optional)', editing ? goal.due || '' : '', 'type="date"')}
      ${editing ? '' : Kit.input('progress', 'Progress to start (%)', 0, 'type="number" min="0" max="100"')}
      ${Kit.textarea('detail', 'Details (optional)', editing ? goal.detail || '' : '', 'maxlength="500" span2')}
      ${editing ? Kit.select('status', 'Status', [['open', 'Open'], ['done', 'Done'], ['dropped', 'Dropped']], goal.status) + Kit.input('progress', 'Progress (%)', goal.progress || 0, 'type="number" min="0" max="100"') : ''}
    </div>`,
  { submit: editing ? 'Save goal' : 'Add goal', onSubmit: v => editing
    ? Kit.send('perfGoalUpdate', { id: personId, goal: goal.id, title: v.title, due: v.due, progress: +v.progress || 0, status: v.status })
    : Kit.send('perfGoalSave', { id: personId, title: v.title, detail: v.detail, due: v.due, progress: +v.progress || 0 }) });
}

function reviewDialog() {
  Kit.modal('Add performance review', `<div class="form-grid">
      ${Kit.input('period', 'Period', Kit.today().slice(0, 7), 'required maxlength="30" placeholder="2026-Q1 or 2026-01"')}
      ${Kit.select('rating', 'Rating', [[1, '1 — Needs improvement'], [2, '2 — Developing'], [3, '3 — Meets expectations'], [4, '4 — Exceeds expectations'], [5, '5 — Outstanding']], 3)}
      ${Kit.textarea('comment', 'Comment', '', 'required maxlength="1000" span2')}
    </div><p class="note" style="margin:0">The person can see this review. Be specific and fair.</p>`,
  { submit: 'Save review', onSubmit: v => Kit.send('perfReviewSave', { id: personId, period: v.period, rating: +v.rating, comment: v.comment }) });
}

function render(d) {
  const pane = document.getElementById('p-performance');
  if (!pane) return;
  const people = Kit.scopeUsers();
  if (!people.length) { pane.innerHTML = '<div class="card"><h2>Performance</h2><p class="note" style="margin:0">Nobody is in your scope yet. Goals and reviews appear for the people you manage.</p></div>'; return; }
  if (!people.some(u => u.id === personId)) personId = people[0].id;
  const u = people.find(x => x.id === personId), c = C();
  const data = perfData && perfData.id === personId ? perfData : null;
  const goals = data ? data.goals : [], reviews = data ? data.reviews : [];
  const months = [];
  let mk = Kit.today().slice(0, 7);
  for (let i = 0; i < 6; i++) { months.unshift(mk); mk = window.AttUtil.kAdd(mk + '-01', -1).slice(0, 7); }
  const trend = months.map(m => { const p = c.personMonth(u.id, m); return { m, rate: p.rate == null ? null : Math.round(p.rate * 100), late: p.late, hours: p.hours, ot: p.ot }; });
  const tagFor = g => g.status === 'done' ? Kit.tag('Done', 't-ok') : g.status === 'dropped' ? Kit.tag('Dropped', 't-mute') : Kit.tag('Open', 't-warn');
  pane.innerHTML = `
    <div class="card"><div class="toolbar"><div><h2 style="margin:0">Performance</h2><p style="margin:2px 0 0">Goals, reviews and attendance trends for your people.</p></div>
      <div><label>Person</label><select id="perfPerson">${Kit.opts(Kit.peopleOpts(people, null), personId)}</select></div></div></div>
    <div class=\"grid\">
      <div class=\"card\"><div class=\"sec-head\"><h2>Goals</h2><button type=\"button\" class=\"pri sm\" data-act=\"goalAdd\">Add goal</button></div>
        ${goals.length ? Kit.table([
          { h: 'Goal', v: g => `<span class=\"strong\">${esc(g.title)}</span>${g.detail ? `<div class=\"mute\" style=\"font-size:12px\">${esc(g.detail)}</div>` : ''}` },
          { h: 'Due', v: g => esc(g.due || '–') },
          { h: 'Progress', cls: 'n', v: g => esc((g.progress || 0) + '%') },
          { h: 'Status', v: g => tagFor(g) },
          { h: '', v: g => `<span class=\"stack-btn\"><button type=\"button\" class=\"link sm\" data-act=\"goalEdit\" data-arg=\"${esc(g.id)}\">Update</button><button type=\"button\" class=\"link sm\" data-act=\"goalDel\" data-arg=\"${esc(g.id)}\">Remove</button></span>` }
        ], goals) : Kit.empty('No goals yet. Add the first goal for ' + esc(u.name.split(' ')[0]) + '.')}</div>
      <div class=\"card\"><div class=\"sec-head\"><h2>Reviews</h2><button type=\"button\" class=\"pri sm\" data-act=\"reviewAdd\">Add review</button></div>
        ${reviews.length ? Kit.table([
          { h: 'Period', v: r => `<span class=\"strong\">${esc(r.period)}</span>` },
          { h: 'Rating', cls: 'n', v: r => Kit.tag(r.rating + ' / 5', r.rating >= 4 ? 't-ok' : r.rating <= 2 ? 't-no' : 't-warn') },
          { h: 'Comment', v: r => esc(r.comment || '') },
          { h: 'By', v: r => esc(Kit.nameOf(r.by)) }
        ], reviews) : Kit.empty('No reviews yet.')}</div>
    </div>
    <div class=\"card\"><h2>Attendance trend — last 6 months</h2>
      ${Kit.table([
        { h: 'Month', v: t => esc(Kit.monthName(t.m)) },
        { h: 'Attendance %', cls: 'n', v: t => t.rate == null ? '–' : t.rate + '%' },
        { h: 'Late arrivals', cls: 'n', v: t => esc(t.late) },
        { h: 'Hours', cls: 'n', v: t => Kit.fmtH(t.hours) },
        { h: 'Overtime hours', cls: 'n', v: t => Kit.fmtH(t.ot) }
      ], trend)}</div>`;
  bind(pane);
  if (!data) loadPerf();
}

function bind(pane) {
  const sel = pane.querySelector('#perfPerson');
  if (sel && !sel.__b) { sel.__b = true; sel.addEventListener('change', () => { personId = sel.value; perfData = null; render(D()); }); }
  UI.actions(pane, {
    goalAdd: () => goalDialog(null),
    goalEdit: id => { const g = perfData && (perfData.goals || []).find(x => x.id === id); if (g) goalDialog(g); },
    goalDel: async id => { if (await Kit.confirm('Remove goal', 'Remove this goal?', 'Remove')) Kit.act('perfGoalDel', { id: personId, goal: id }); },
    reviewAdd: () => reviewDialog()
  });
}

App.registerRoute('performance', { render: d => d && d.auth && render(d) });
