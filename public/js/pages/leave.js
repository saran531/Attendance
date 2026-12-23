/* pages/leave.js — leave balances, apply, requests, calendar, holidays. */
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

let certFile = null;
let teamCal = null, teamCalMonth = '', teamCalLoading = false;

function el(id) { return document.getElementById(id); }

function renderLeave(D, hostPane) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const y = today.slice(0, 4);
  const pane = hostPane || el('p-leave');
  if (!pane) return;
  if (pane.id !== 'p-leave' && el('p-leave')) el('p-leave').innerHTML = '';
  if (!pane.innerHTML) {
    pane.innerHTML = `
<div class="card"><h3>${T('leave.balance')}</h3><div id="lvBal"></div></div>
<div class="card"><h3>${T('leave.applyTitle')}</h3>
  <div class="row"><div class="f"><label>${T('leave.kind')}</label><select id="lvKind"></select></div><div class="f"><label>${T('leave.part')}</label><select id="lvPart"><option value="full">${T('common.partFull')}</option><option value="am">${T('common.partAm')}</option><option value="pm">${T('common.partPm')}</option></select></div></div>
  <div class="row"><div class="f"><label>${T('leave.from')}</label><input id="lvFrom" type="date"></div><div class="f"><label>${T('leave.to')}</label><input id="lvTo" type="date"></div></div>
  <div class="row"><div class="f"><label>${T('leave.reason')}</label><textarea id="lvWhy" maxlength="200" placeholder="${T('leave.reason')}"></textarea></div></div>
  <div class="row"><div class="f"><label>${T('leave.cert')}</label><input id="lvCert" type="file" accept=".pdf,.jpeg,.jpg,.png"><div class="note" id="lvCertNote"></div></div></div>
  <div class="row" id="lvPreview" style="padding:8px;border:1px dashed var(--line);border-radius:4px;background:color-mix(in srgb,var(--blue) 6%,var(--bg))"><strong>${T('leave.preview')}</strong>: <span id="lvPrevDays">--</span> <span id="lvPrevBal">--</span></div>
  <div style="margin-top:8px"><button type="button" id="lvBtn" class="pri">${T('leave.btnApply')}</button></div>
  <div id="lvMsg" class="msg"></div>
</div>
<div class="card"><h3>Team leave calendar</h3><p class="note" style="margin:0 0 8px">Approved and pending leave of the people you work with (dates only).</p><div class="row"><div class="f"><label>Month</label><input id="lvTeamMonth" type="month"></div></div><div id="lvTeamCal"><div class="note">Loading…</div></div></div>
<div class="card"><h3>${T('leave.myRequests')}</h3><div id="lvReqs"></div></div>
<div class="card"><h3>${T('leave.holidays')}</h3><select id="lvHolYear" aria-label="${T('leave.holidays')}"></select><div id="lvHols"></div></div>
<div class="card"><h3>${T('leave.toil.title')}</h3><p>${T('leave.toil.body')}</p><div id="lvToil"></div></div>`;
    const yearSel = el('lvHolYear');
    const cy = +today.slice(0, 4);
    for (let yy = cy - 1; yy <= cy + 1; yy++) { const o = document.createElement('option'); o.value = yy; o.textContent = String(yy); yearSel.appendChild(o); }
    yearSel.value = cy;
    UI.on(yearSel, 'change', () => renderHolidays(D));
    UI.on(el('lvBtn'), 'click', () => doLeaveReq(D));
    UI.on(el('lvTeamMonth'), 'change', () => { teamCalMonth = el('lvTeamMonth').value; teamCal = null; renderTeamCal(D); });
    // live preview
    const previewFields = ['lvKind', 'lvFrom', 'lvTo', 'lvPart', 'lvWhy'];
    previewFields.forEach(id => { UI.on(el(id), 'input', () => updatePreview(D)); UI.on(el(id), 'change', () => updatePreview(D)); });
    UI.on(el('lvCert'), 'change', (e) => { certFile = e.target.files[0] || null; el('lvCertNote').textContent = certFile ? certFile.name + ' (' + Math.round(certFile.size / 1024) + ' KB)' : ''; updatePreview(D); });
  }
  renderBalances(D);
  renderApply(D);
  renderRequests(D);
  renderHolidays(D);
  renderToil(D);
  renderTeamCal(D);
  updatePreview(D);
}

async function loadTeamCal(D) {
  if (teamCalLoading) return; teamCalLoading = true;
  const mk = teamCalMonth || C.todayOf(D.me).slice(0, 7);
  try { const res = await API.act('teamCalendar', { month: mk }); if (res && res.data) { teamCal = res.data; teamCalMonth = res.data.month; } else teamCal = null; }
  catch (e) { teamCal = null; }
  finally { teamCalLoading = false; if (document.getElementById('lvTeamCal')) renderTeamCal(App.D, true); }
}
function renderTeamCal(D, fromLoad) {
  const cont = el('lvTeamCal'); if (!cont) return;
  const inp = el('lvTeamMonth');
  if (inp && teamCal && inp.value !== teamCal.month) inp.value = teamCal.month;
  if (!teamCal || teamCal.month !== (teamCalMonth || C.todayOf(D.me).slice(0, 7))) { if (!fromLoad) loadTeamCal(D); return; }
  const fmtRange = l => esc(l.from) + (l.to !== l.from ? ' – ' + esc(l.to) : '') + (l.part && l.part !== 'full' ? ' (' + (l.part === 'am' ? T('common.partAm') : T('common.partPm')) + ')' : '');
  let html = '';
  (teamCal.people || []).forEach(p => {
    html += `<div class="row" style="padding:4px 0"><div class="f"><strong>${esc(p.name)}</strong></div><div class="f">${(p.leaves || []).length ? p.leaves.map(l => fmtRange(l) + ' ' + (l.status === 'approved' ? '<span class="tag t-ok">' + T('common.approved') + '</span>' : '<span class="tag t-mute">' + T('common.pending') + '</span>')).join('<br>') : '<span class="note">No leave this month</span>'}</div></div>`;
  });
  if (!(teamCal.people || []).length) html = '<div class="empty">No colleagues found.</div>';
  if ((teamCal.holidays || []).length) html += `<p class="note" style="margin:8px 0 0">Holidays: ${(teamCal.holidays).map(h => esc(h.date) + ' ' + esc(h.name)).join(' · ')}</p>`;
  cont.innerHTML = html;
}

function renderBalances(D) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const y = today.slice(0, 4);
  const cont = el('lvBal'); if (!cont) return;
  let html = '';
  (D.settings.leaveTypes || []).forEach(t => {
    const b = C.balance(uid, t, y, true);
    const left = b.unlimited ? T('common.unlimited') : UI.fmtDays(Math.max(0, b.left));
    const usedCls = b.unlimited ? '' : (Math.max(0, b.left) <= 0 ? 'bad' : '');
    html += `<div class="tile ${usedCls}"><b>${esc(t.name)}</b><span>${T('common.remaining')}: ${esc(left)}</span><small>${T('common.entitlement') || 'Entitlement'}: ${b.unlimited ? T('common.unlimited') : UI.fmtDays(b.ent + b.carry)} \u00b7 ${T('common.used')}: ${UI.fmtDays(b.used)} ${b.carry ? '\u00b7 carry: ' + UI.fmtDays(b.carry) : ''}</small></div>`;
  });
  if (!html) html = '<div class="empty">' + T('empty.leave') + '</div>';
  cont.innerHTML = html;
}

function renderApply(D) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const kindSel = el('lvKind'); if (!kindSel) return;
  kindSel.innerHTML = '';
  (D.settings.leaveTypes || []).forEach(t => {
    const o = document.createElement('option'); o.value = t.name; o.textContent = esc(t.name);
    kindSel.appendChild(o);
  });
  el('lvFrom').value = today;
  el('lvTo').value = today;
  el('lvPart').value = 'full';
}

function updatePreview(D) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const y = today.slice(0, 4);
  const kind = el('lvKind').value;
  const from = el('lvFrom').value;
  const to = el('lvTo').value;
  const part = el('lvPart').value;
  const prevDays = el('lvPrevDays'); const prevBal = el('lvPrevBal');
  if (!kind || !from || !to) { prevDays.textContent = '--'; prevBal.textContent = '--'; return; }
  const t = C.ltOf(kind);
  const l = { id: 'x', kind, from, to, part };
  const n = C.leaveDays(uid, l, from, to);
  prevDays.textContent = n <= 0 ? '0' : T('leave.previewDays', { n: UI.fmtDays(n), s: n === 1 ? '' : 's' });
  const b = C.balance(uid, t, y, true);
  let balTxt = '';
  if (b.unlimited) {
    balTxt = T('common.unlimited');
    prevBal.style.color = '';
    prevBal.style.fontWeight = '';
  } else {
    const rawLeft = b.left - n;
    if (n > 0 && rawLeft < 0) {
      const avail = Math.max(0, b.left);
      const availWord = avail === 1 ? 'day' : 'days';
      const reqWord = n === 1 ? 'day' : 'days';
      balTxt = `Insufficient leave balance. You have ${UI.fmtDays(avail)} ${availWord} available, but you requested ${UI.fmtDays(n)} ${reqWord}.`;
      prevBal.style.color = 'var(--red)';
      prevBal.style.fontWeight = '600';
    } else {
      balTxt = T('leave.balanceAfter', { n: UI.fmtDays(rawLeft) });
      prevBal.style.color = '';
      prevBal.style.fontWeight = '';
    }
  }
  prevBal.textContent = balTxt;
}

async function doLeaveReq(D) {
  const uid = D.me;
  const kind = el('lvKind').value;
  const from = el('lvFrom').value;
  const to = el('lvTo').value || from;
  const part = from === to && ['am', 'pm'].includes(el('lvPart').value) ? el('lvPart').value : 'full';
  const reason = el('lvWhy').value;
  const today = C.todayOf(uid);
  if (!kind || !from || !reason) { UI.msg('lvMsg', T('common.required'), 'err'); return; }
  // cert
  let cert = null;
  if (certFile) {
    cert = await readFileAsDataUrl(certFile);
  }
  const res = await App.doAct('leaveReq', { kind, from, to, part, reason, cert }, { button: el('lvBtn'), msgId: 'lvMsg' });
  if (res && res.ok) { el('lvFrom').value = ''; el('lvTo').value = ''; el('lvWhy').value = ''; el('lvCert').value = ''; certFile = null; renderRequests(App.D); renderBalances(App.D); updatePreview(D); }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

function renderRequests(D) {
  const uid = D.me;
  const cont = el('lvReqs'); if (!cont) return;
  const leaves = D.leaves[uid] || {};
  const items = Object.values(leaves).sort((a, b) => b.created - a.created);
  let html = '';
  if (!items.length) html = '<div class="empty">' + T('leave.noRequests') + '</div>';
  else {
    html = '<table class="stack"><thead><tr><th>' + T('leave.reqType') + '</th><th>' + T('leave.reqDates') + '</th><th class="n">' + T('leave.reqDays') + '</th><th>' + T('leave.reqStatus') + '</th><th>' + T('leave.reqDecided') + '</th><th></th></tr></thead><tbody>';
    items.forEach(l => {
      const dec = D.dec[uid] && D.dec[uid]['lv_' + l.id];
      let st = T('common.pending');
      let cls = 't-mute';
      if (dec) {
        if (dec.revoked) { st = 'Revoked'; cls = 't-no'; }
        else if (dec.status === 'approved') { st = T('common.approved'); cls = 't-ok'; }
        else if (dec.status === 'rejected') { st = T('common.rejected'); cls = 't-no'; }
        else if (dec.status === 'pending2') { st = 'Pending HR Review'; cls = 't-warn'; }
        else if (dec.status === 'withdrawn') { st = 'Withdrawn'; cls = 't-mute'; }
        else if (dec.status === 'cancelled') { st = 'Cancelled'; cls = 't-mute'; }
        else if (dec.status === 'pending') { st = T('common.pending'); cls = 't-mute'; }
        else { st = String(dec.status || T('common.pending')); cls = 't-mute'; }
      }
      const dates = esc(l.from) + (l.to !== l.from ? ' \u2013 ' + esc(l.to) : '') + (l.part && l.part !== 'full' ? ' (' + (l.part === 'am' ? T('common.partAm') : T('common.partPm')) + ')' : '');
      let decidedHtml = '\u2013';
      if (dec) {
        const who = esc(UI.person(D, dec.by).name || '?');
        const when = dec.at ? ' ' + esc(C.hmOf(dec.at, uid)) : '';
        const comment = dec.comment ? `<div class="note" style="margin:2px 0 0">${esc(dec.comment)}</div>` : '';
        decidedHtml = who + when + comment;
      }
      let cancelBtn = '';
      if (!dec || dec.status === 'pending') cancelBtn = '<button type="button" class="sec sm" data-act="leaveCancel" data-arg="' + esc(l.id) + '">' + T('leave.reqBtnCancel') + '</button>';
      html += `<tr><td data-l="${T('leave.reqType')}">${esc(l.kind)}</td><td data-l="${T('leave.reqDates')}">${dates}</td><td class="n" data-l="${T('leave.reqDays')}">${UI.fmtDays(C.leaveDays(uid, l, l.from, l.to))}</td><td data-l="${T('leave.reqStatus')}"><span class="tag ${cls}">${esc(st)}</span></td><td data-l="${T('leave.reqDecided')}">${decidedHtml}</td><td>${cancelBtn}</td></tr>`;
    });
    html += '</tbody></table>';
  }
  cont.innerHTML = html;
}

async function doLeaveCancel(id) {
  if (!await UI.confirm(T('leave.reqBtnCancel'), 'Cancel this leave request?', T('btn.yes'), T('btn.no'))) return;
  const res = await App.doAct('leaveCancel', { id }, { msgId: 'lvMsg' });
  if (res && res.ok) renderRequests(App.D);
}

function renderHolidays(D) {
  const uid = D.me;
  const region = (D.users[uid] || {}).region;
  const year = el('lvHolYear').value;
  const cont = el('lvHols'); if (!cont) return;
  const list = Object.values(D.holidays || {}).filter(h => h.region === region && h.date.slice(0, 4) === year).sort((a, b) => a.date.localeCompare(b.date));
  let html = '';
  if (!list.length) html = '<div class="empty">' + T('leave.holiday.none') + '</div>';
  else {
    html = '<table class="stack"><thead><tr><th>' + T('common.date') + '</th><th>' + T('common.holiday') + '</th></tr></thead><tbody>';
    list.forEach(h => { html += `<tr><td data-l="${T('common.date')}">${esc(h.date)}</td><td data-l="${T('common.holiday')}">${esc(h.name)}</td></tr>`; });
    html += '</tbody></table>';
  }
  cont.innerHTML = html;
}

function renderToil(D) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const y = today.slice(0, 4);
  const cont = el('lvToil'); if (!cont) return;
  const earned = C.toilEarned(uid, y);
  // used: toil leave taken
  let used = 0;
  Object.values(D.leaves[uid] || {}).forEach(l => { if (l.kind && l.kind.toLowerCase().includes('toil')) used += C.leaveDays(uid, l, l.from, l.to); });
  cont.innerHTML = `<div class="row"><div class="f"><strong>${T('leave.toil.earned', { n: UI.fmtDays(earned) })}</strong></div><div class="f"><strong>${T('leave.toil.used', { n: UI.fmtDays(used) })}</strong></div><div class="f"><strong>${T('leave.toil.left', { n: UI.fmtDays(Math.max(0, earned - used)) })}</strong></div></div>`;
}

function render(D, hostPane) {
  if (!D || !D.me) return;
  const pane = hostPane && hostPane.nodeType ? hostPane : document.getElementById('p-leave');
  if (!pane) return;
  UI.actions(pane, { leaveCancel: doLeaveCancel });
  renderLeave(D, pane);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { render };
else { window.Pages = window.Pages || {}; window.Pages.leave = { render }; App.registerRoute('leave', { render }); }
