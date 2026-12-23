/* pages/shifts.js — roster, swaps, open shifts. */
'use strict';

const App = window.App;
const API = window.API;
const i18n = window.i18n;
const UI = window.UI;
const U = window.AttUtil || window.util;
const T = (k, p) => i18n.T(k, p);
const esc = s => i18n.esc(s);
// App.C is rebuilt after every state refresh, so look it up on each use instead of once at load.
const C = new Proxy({}, { get: (_, k) => App.C[k] });

function el(id) { return document.getElementById(id); }

function renderShifts(D, hostPane) {
  const uid = D.me;
  const me = D.users[uid];
  const region = me.region;
  const today = C.todayOf(uid);
  const pane = hostPane || el('p-shifts');
  if (!pane) return;
  if (pane.id !== 'p-shifts' && el('p-shifts')) el('p-shifts').innerHTML = '';
  if (!pane.innerHTML) {
    pane.innerHTML = `
<div class="card"><h3>${T('shifts.roster')}</h3><div id="shRoster"></div></div>
<div class="card"><h3>${T('shifts.swap.title')}</h3>
  <div class="row"><div class="f"><label>${T('shifts.swapDate')}</label><input id="swDate" type="date"></div><div class="f"><label>${T('shifts.swapWith')}</label><select id="swWith"></select></div></div>
  <div class="row"><div class="f"><label>${T('shifts.swapNote')}</label><textarea id="swNote" maxlength="120"></textarea></div></div>
  <div style="margin-top:8px"><button type="button" id="swBtn" class="pri">${T('shifts.swapBtn')}</button></div>
  <div id="swMsg" class="msg"></div>
</div>
<div class="card"><h3>${T('shifts.incoming')}</h3><div id="shIncoming"></div></div>
<div class="card"><h3>${T('shifts.outgoing')}</h3><div id="shOutgoing"></div></div>
<div class="card"><h3>${T('shifts.open.title')}</h3><div id="shOpen"></div></div>
<div class="card"><h3>${T('shifts.claims.title')}</h3><div id="shClaims"></div></div>`;
    UI.on(el('swBtn'), 'click', () => doSwapReq(D));
    // colleagues (team records plus the same-location directory)
    const withSel = el('swWith');
    const peers = new Map();
    Object.values(D.users || {}).forEach(u => peers.set(u.id, u));
    (D.colleagues || []).forEach(u => { if (!peers.has(u.id)) peers.set(u.id, u); });
    peers.forEach(u => {
      if (u.id !== uid && u.active !== false && u.region === region) {
        const o = document.createElement('option'); o.value = u.id; o.textContent = esc(u.name);
        withSel.appendChild(o);
      }
    });
  }
  renderRoster(D, today);
  renderIncoming(D);
  renderOutgoing(D);
  renderOpen(D);
  renderClaims(D);
}

function rosterWeeks(today) {
  // next 4 weeks from today
  const days = [];
  let d = today;
  for (let i = 0; i < 28; i++) { days.push(d); d = U.kAdd(d, 1); }
  return days;
}

function renderRoster(D, today) {
  const uid = D.me;
  const region = (D.users[uid] || {}).region;
  const cont = el('shRoster'); if (!cont) return;
  const days = rosterWeeks(today);
  let html = '<table class="stack"><thead><tr><th>' + T('shifts.day') + '</th><th>' + T('shifts.shift') + '</th><th>' + T('shifts.time') + '</th></tr></thead><tbody>';
  days.forEach(d => {
    const sh = C.shiftFor(uid, d);
    const st = C.dayStatus(uid, d);
    let label = '', time = '';
    if (sh.off) label = T('shifts.dayOff');
    else if (st === 'holiday') label = T('shifts.holiday');
    else if (st === 'leave') label = T('shifts.leave');
    else { label = esc(sh.name); time = sh.start ? (sh.start + (sh.end ? '\u2013' + sh.end : '')) : ''; }
    html += `<tr><td data-l="${T('shifts.day')}">${esc(d)}</td><td data-l="${T('shifts.shift')}">${esc(label)}</td><td data-l="${T('shifts.time')}">${esc(time)}</td></tr>`;
  });
  html += '</tbody></table>';
  cont.innerHTML = html;
}

function renderIncoming(D) {
  const uid = D.me;
  const cont = el('shIncoming'); if (!cont) return;
  const items = Object.values(D.swaps || {}).filter(s => s.to === uid && s.status === 'asked');
  let html = '';
  if (!items.length) html = '<div class="empty">' + T('shifts.incomingNone') + '</div>';
  else {
    html = '<table class="stack"><thead><tr><th>' + T('common.date') + '</th><th>' + T('common.from') + '</th><th>' + T('common.note') + '</th><th></th></tr></thead><tbody>';
    items.forEach(s => {
      const fromUser = UI.person(D, s.from);
      html += `<tr><td data-l="${T('common.date')}">${esc(s.date)}</td><td data-l="${T('common.from')}">${esc(fromUser.name || '?')}</td><td data-l="${T('common.note')}">${esc(s.note)}</td><td>
        <button type="button" class="ok sm" data-act="swapAccept" data-arg="${esc(s.id)}">${T('shifts.accept')}</button>
        <button type="button" class="no sm" data-act="swapDecline" data-arg="${esc(s.id)}">${T('shifts.decline')}</button>
      </td></tr>`;
    });
    html += '</tbody></table>';
  }
  cont.innerHTML = html;
}

async function doSwapAnswer(id, accept) {
  const res = await App.doAct('swapAnswer', { id, accept }, { msgId: 'swMsg' });
  if (res && res.ok) { renderIncoming(App.D); renderOutgoing(App.D); }
}

function renderOutgoing(D) {
  const uid = D.me;
  const cont = el('shOutgoing'); if (!cont) return;
  const items = Object.values(D.swaps || {}).filter(s => s.from === uid && s.status !== 'cancelled');
  let html = '';
  if (!items.length) html = '<div class="empty">' + T('shifts.outgoingNone') + '</div>';
  else {
    const stLabel = { asked: T('common.pending'), accepted: T('common.approved'), declined: T('common.rejected'), cancelled: T('common.cancelled') };
    html = '<table class="stack"><thead><tr><th>' + T('common.date') + '</th><th>' + T('common.from') + '</th><th>' + T('shifts.outgoingStatus') + '</th><th></th></tr></thead><tbody>';
    items.forEach(s => {
      const toUser = UI.person(D, s.to);
      const cls = s.status === 'accepted' ? 't-ok' : s.status === 'declined' || s.status === 'cancelled' ? 't-no' : 't-mute';
      html += `<tr><td data-l="${T('common.date')}">${esc(s.date)}</td><td data-l="${T('common.from')}">${esc(toUser.name || '?')}</td><td data-l="${T('shifts.outgoingStatus')}"><span class="tag ${cls}">${esc(stLabel[s.status] || s.status)}</span></td><td>
        ${s.status === 'asked' || s.status === 'accepted' ? '<button type="button" class="sec sm" data-act="swapCancel" data-arg="' + esc(s.id) + '">' + T('shifts.outgoingBtnCancel') + '</button>' : ''}
      </td></tr>`;
    });
    html += '</tbody></table>';
  }
  cont.innerHTML = html;
}

async function doSwapCancel(id) {
  const res = await App.doAct('swapCancel', { id }, { msgId: 'swMsg' });
  if (res && res.ok) renderOutgoing(App.D);
}

async function doSwapReq(D) {
  const uid = D.me;
  const date = el('swDate').value;
  const withId = el('swWith').value;
  const note = el('swNote').value;
  const today = C.todayOf(uid);
  if (!date || !withId) { UI.msg('swMsg', T('common.required'), 'err'); return; }
  if (date < today || date > U.kAdd(today, 60)) { UI.msg('swMsg', 'Pick a date in the next 60 days.', 'err'); return; }
  const res = await App.doAct('swapReq', { date, with: withId, note }, { button: el('swBtn'), msgId: 'swMsg' });
  if (res && res.ok) { el('swDate').value = ''; el('swNote').value = ''; renderIncoming(App.D); renderOutgoing(App.D); }
}

function renderOpen(D) {
  const uid = D.me;
  const region = (D.users[uid] || {}).region;
  const cont = el('shOpen'); if (!cont) return;
  const today = C.todayOf(uid);
  const items = Object.values(D.openShifts || {}).filter(o => o.region === region && o.date >= today && o.status === 'open');
  const myClaims = new Set((Object.values(D.openShifts || {}).flatMap(o => (o.claims || []).filter(c => c.uid === uid).map(c => o.id))));
  let html = '';
  if (!items.length) html = '<div class="empty">' + T('shifts.openNone') + '</div>';
  else {
    html = '<table class="stack"><thead><tr><th>' + T('shifts.openDate') + '</th><th>' + T('shifts.openShift') + '</th><th>' + T('shifts.openSlots') + '</th><th></th></tr></thead><tbody>';
    items.forEach(o => {
      const sh = C.shiftById(o.shift);
      const claimed = myClaims.has(o.id);
      html += `<tr><td data-l="${T('shifts.openDate')}">${esc(o.date)}</td><td data-l="${T('shifts.openShift')}">${esc(sh ? sh.name : o.shift)}</td><td class="n" data-l="${T('shifts.openSlots')}">${Math.max(0, o.slots - (o.assigned || []).length)}</td><td>
        ${claimed ? '<button type="button" class="sec sm" data-act="openWithdraw" data-arg="' + esc(o.id) + '">' + T('shifts.openWithdraw') + '</button>' : '<button type="button" class="ok sm" data-act="openClaim" data-arg="' + esc(o.id) + '">' + T('shifts.openClaim') + '</button>'}
      </td></tr>`;
    });
    html += '</tbody></table>';
  }
  cont.innerHTML = html;
}

async function doOpenClaim(id) {
  const res = await App.doAct('openClaim', { id }, { msgId: 'swMsg' });
  if (res && res.ok) renderOpen(App.D);
}
async function doOpenWithdraw(id) {
  const res = await App.doAct('openWithdraw', { id }, { msgId: 'swMsg' });
  if (res && res.ok) renderOpen(App.D);
}

function renderClaims(D) {
  const uid = D.me;
  const cont = el('shClaims'); if (!cont) return;
  const today = C.todayOf(uid);
  const items = Object.values(D.openShifts || {}).flatMap(o => (o.claims || []).filter(c => c.uid === uid).map(c => ({ ...c, shiftId: o.id, date: o.date, shift: o.shift, status: o.status })));
  let html = '';
  if (!items.length) html = '<div class="empty">' + T('shifts.claimsNone') + '</div>';
  else {
    const stLabel = { open: T('shifts.claimWaiting'), filled: T('shifts.claimAssigned'), closed: T('common.cancelled') };
    html = '<table class="stack"><thead><tr><th>' + T('common.date') + '</th><th>' + T('shifts.openShift') + '</th><th>' + T('shifts.claimStatus') + '</th></tr></thead><tbody>';
    items.forEach(c => {
      const cls = c.status === 'filled' ? 't-ok' : c.status === 'closed' ? 't-no' : 't-mute';
      html += `<tr><td data-l="${T('common.date')}">${esc(c.date)}</td><td data-l="${T('shifts.openShift')}">${esc(C.shiftById(c.shift) ? C.shiftById(c.shift).name : c.shift)}</td><td data-l="${T('shifts.claimStatus')}"><span class="tag ${cls}">${esc(stLabel[c.status] || c.status)}</span></td></tr>`;
    });
    html += '</tbody></table>';
  }
  cont.innerHTML = html;
}

function render(D, hostPane) {
  if (!D || !D.me) return;
  const pane = hostPane && hostPane.nodeType ? hostPane : document.getElementById('p-shifts');
  if (!pane) return;
  UI.actions(pane, {
    swapAccept: id => doSwapAnswer(id, true),
    swapDecline: id => doSwapAnswer(id, false),
    swapCancel: doSwapCancel,
    openClaim: doOpenClaim,
    openWithdraw: doOpenWithdraw
  });
  renderShifts(D, pane);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { render };
else { window.Pages = window.Pages || {}; window.Pages.shifts = { render }; App.registerRoute('shifts', { render }); }
