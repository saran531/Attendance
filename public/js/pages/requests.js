/* pages/requests.js — employee requests: work from home, on-duty, short leave, overtime approval and comp-off, with status, comments and withdraw. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const U = window.AttUtil;
const esc = Kit.esc;

const D = () => App.D;
const C = () => App.C;
const KINDS = { wfh: 'Work from home', onduty: 'On duty', permission: 'Short leave', ot: 'Overtime approval', co: 'Comp-off' };

/* Everything the signed-in person has asked for, newest first. */
function myRequests() {
  const c = C(), me = D().me, st = D().settings || {}, out = [], since = U.kAdd(Kit.today(), -90);
  c.reqsOf(me).forEach(q => out.push({ type: q.kind, id: q.id, key: 'rq_' + q.id, label: KINDS[q.kind], detail: q.kind === 'permission' ? `${Kit.dlong(q.date)} ${q.from}\u2013${q.to}` : q.from === q.to ? Kit.dlong(q.from) : `${Kit.dshort(q.from)} \u2013 ${Kit.dlong(q.to)}`, reason: q.reason, at: q.created, status: c.rqStatus(me, q), cancel: 'reqCancel' }));
  Object.values((D().corr || {})[me] || {}).forEach(r => { const d = c.decOf(me, 'cr_' + r.id); out.push({ type: 'cr', id: r.id, key: 'cr_' + r.id, label: 'Attendance correction', detail: `${Kit.dlong(r.date)} \u00b7 ${r.in}\u2013${r.out || '?'}`, reason: r.reason, at: r.created, status: d ? d.status : 'pending', cancel: 'corrCancel' }); });
  Object.values(c.recs(me)).forEach(r => {
    if (r.date < since || !r.out) return;
    if (c.otRaw(r, me) > 0 && (r.otReq || c.decOf(me, 'ot_' + r.date))) { const d = c.decOf(me, 'ot_' + r.date); out.push({ type: 'ot', key: 'ot_' + r.date, label: KINDS.ot, detail: `${Kit.dlong(r.date)} \u00b7 ${Kit.fmtH(c.otRaw(r, me))} h`, at: r.otReq || d && d.at, status: d ? d.status : 'pending' }); }
    if (st.toil && st.toilApproval && c.toilRaw(r, me) > 0 && (r.coReq || c.decOf(me, 'co_' + r.date))) { const d = c.decOf(me, 'co_' + r.date); out.push({ type: 'co', key: 'co_' + r.date, label: KINDS.co, detail: `${Kit.dlong(r.date)} \u00b7 ${Kit.fmtD(c.toilRaw(r, me))} day`, at: r.coReq || d && d.at, status: d ? d.status : 'pending' }); }
  });
  (D().swaps || []).forEach(s => {
    if (s.from !== me && s.to !== me) return;
    const status = s.status === 'accepted' ? 'pending' : s.status === 'asked' ? 'pending' : s.status;
    out.push({ type: 'swap', id: s.id, key: 'sw_' + s.id, label: 'Shift swap', detail: `${Kit.dlong(s.date)} \u00b7 with ${Kit.nameOf(s.from === me ? s.to : s.from)}`, reason: s.note || '', at: s.created, status });
  });
  return out.sort((a, b) => (b.at || 0) - (a.at || 0));
}
const openOt = () => { const c = C(), me = D().me, since = U.kAdd(Kit.today(), -62); return Object.values(c.recs(me)).filter(r => r.date >= since && r.out && c.otRaw(r, me) > 0 && !c.decOf(me, 'ot_' + r.date)).sort((a, b) => b.date.localeCompare(a.date)); };
const openCo = () => { const c = C(), me = D().me, st = D().settings || {}, since = U.kAdd(Kit.today(), -62); return st.toil ? Object.values(c.recs(me)).filter(r => r.date >= since && r.out && c.toilRaw(r, me) > 0 && !c.decOf(me, 'co_' + r.date)).sort((a, b) => b.date.localeCompare(a.date)) : []; };

function history(it) {
  const d = C().decOf(D().me, it.key); if (!d) return '';
  const chain = (d.chain || []).map(x => `${esc(Kit.nameOf(x.by))} ${esc(x.status)}${x.comment ? ': \u201c' + esc(x.comment) + '\u201d' : ''} <span class="mute">${esc(Kit.when(x.at))}</span>`);
  return chain.length ? chain.join('<br>') : `${esc(Kit.nameOf(d.by))}${d.comment ? ': \u201c' + esc(d.comment) + '\u201d' : ''}`;
}

function render(d, hostPane) {
  const pane = hostPane && hostPane.nodeType ? hostPane : document.getElementById('p-requests');
  if (!pane) return;
  const list = myRequests(), ot = openOt(), co = openCo();
  pane.innerHTML = `
    <div class="card"><div class="toolbar"><div><h2 style="margin:0">Requests</h2><p style="margin:2px 0 0">Ask for work from home, on-duty time, short leave, overtime or comp-off. Leave has its own page.</p></div>
      <div class="btnrow"><button type="button" class="pri" data-act="newReq">New request</button></div></div>
      ${ot.length || co.length ? Kit.banner(`${ot.length ? `You have <b>${ot.length}</b> day${ot.length === 1 ? '' : 's'} with overtime that has no decision yet. ` : ''}${co.length && (d.settings || {}).toilApproval ? `You have <b>${co.length}</b> day${co.length === 1 ? '' : 's'} worked on a day off that can earn comp-off.` : ''}`) : ''}</div>
    <div class="card"><h2>My requests</h2>${Kit.table([
      { h: 'Request', v: it => `<span class="strong">${esc(it.label)}</span><div>${esc(it.detail)}</div>${it.reason ? `<div class="mute" style="font-size:12px">${esc(it.reason)}</div>` : ''}` },
      { h: 'Sent', v: it => esc(it.at ? Kit.when(it.at) : '\u2013') },
      { h: 'Status', v: it => Kit.statusTag(it.status) },
      { h: 'Decision', v: it => `<span style="font-size:13px">${history(it) || '<span class="mute">Waiting</span>'}</span>` },
      { h: '', v: it => ((it.status === 'pending' || it.status === 'pending2') && it.cancel ? `<button type="button" class="link sm" data-act="withdraw" data-arg="${esc(it.cancel + '|' + it.id)}">Withdraw</button>` : '') },
    ], list, { empty: 'You have not made any requests yet.' })}</div>`;
  if (!pane.__b) {
    pane.__b = true;
    UI.actions(pane, {
      newReq: openNew,
      withdraw: async v => { const [type, id] = v.split('|'); if (await Kit.confirm('Withdraw request', 'Withdraw this request? It stays in your history as withdrawn.', 'Withdraw')) Kit.act(type, { id }); },
    });
  }
}

function openNew() {
  const ot = openOt(), co = openCo(), c = C(), me = D().me, st = D().settings || {};
  const kinds = [['wfh', KINDS.wfh], ['onduty', KINDS.onduty], ['permission', KINDS.permission], ['ot', KINDS.ot]].concat(st.toil ? [['co', KINDS.co]] : []);
  const days = list => list.map(r => [r.date, Kit.dlong(r.date) + (list === ot ? ' \u00b7 ' + Kit.fmtH(c.otRaw(r, me)) + ' h' : ' \u00b7 ' + Kit.fmtD(c.toilRaw(r, me)) + ' day')]);
  const tdy = Kit.today();
  Kit.modal('New request', `
    ${Kit.select('kind', 'What do you need?', kinds, 'wfh')}
    <div data-for="wfh onduty" class="form-grid">${Kit.input('from', 'From', tdy, 'type="date"')}${Kit.input('to', 'To', tdy, 'type="date"')}</div>
    <div data-for="permission" class="form-grid" hidden>${Kit.input('date', 'Date', tdy, 'type="date"')}${Kit.input('pfrom', 'From', '', 'type="time"')}${Kit.input('pto', 'To', '', 'type="time"')}</div>
    <div data-for="ot" hidden>${ot.length ? Kit.select('otDate', 'Which day?', days(ot), ot[0].date) : '<p class="note" style="margin:0">No overtime without a decision in the last two months.</p>'}</div>
    <div data-for="co" hidden>${co.length ? Kit.select('coDate', 'Which day?', days(co), co[0].date) : '<p class="note" style="margin:0">Comp-off is earned by working on a holiday or weekly off. None found in the last two months.</p>'}</div>
    <div data-for="wfh onduty permission">${Kit.textarea('reason', 'Reason', '', '')}</div>`,
  { submit: 'Send request',
    onOpen: (dlg, form) => {
      const sync = () => { const k = form.elements.kind.value; dlg.querySelectorAll('[data-for]').forEach(el => { el.hidden = !el.getAttribute('data-for').split(' ').includes(k); }); };
      form.elements.kind.addEventListener('change', sync); sync();
    },
    onSubmit: v => {
      if (v.kind === 'ot') return v.otDate ? Kit.send('otReq', { date: v.otDate }) : (UI.msg('kitMsg', 'There is no overtime to ask about.', 'err'), false);
      if (v.kind === 'co') return v.coDate ? Kit.send('compReq', { date: v.coDate }) : (UI.msg('kitMsg', 'There is no day to ask about.', 'err'), false);
      if (v.kind === 'permission') return Kit.send('reqNew', { kind: 'permission', date: v.date, from: v.pfrom, to: v.pto, reason: v.reason });
      return Kit.send('reqNew', { kind: v.kind, from: v.from, to: v.to, reason: v.reason });
    } });
}

window.Pages = window.Pages || {};
window.Pages.requests = { render };
App.registerRoute('requests', { render: d => d && d.auth && render(d) });
