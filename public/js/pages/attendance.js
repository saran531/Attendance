/* pages/attendance.js — my attendance history, corrections, overtime. */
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

let attMonth = null;
let viewTable = true;
let attRange = null; // custom {from,to} date range, overrides the month when set
let attStatus = '';
let corrCertFile = null;

function el(id) { return document.getElementById(id); }

function monthRange(mk) { return { from: mk + '-01', to: U.monthEnd(mk) }; }

function renderAttendance(D, hostPane) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const mk = attMonth || today.slice(0, 7);
  const { from, to } = attRange || monthRange(mk);
  const pane = hostPane || el('p-attendance');
  if (!pane) return;
  if (pane.id !== 'p-attendance' && el('p-attendance')) el('p-attendance').innerHTML = '';
  if (!pane.innerHTML) {
    pane.innerHTML = `
<div class="row" style="margin-bottom:10px">
  <div class="f"><label>${T('attendance.month')}</label><input id="attMonth" type="month"></div>
  <button type="button" id="attPrev" class="sec sm">${T('attendance.prev')}</button>
  <button type="button" id="attNext" class="sec sm">${T('attendance.next')}</button>
  <button type="button" id="attToggle" class="sec sm">${viewTable ? T('attendance.calendar') : T('attendance.table')}</button>
  <button type="button" id="attPrint" class="sec sm">${T('attendance.print')}</button>
  <div class="f"><label>Status</label><select id="attStatusFilter"><option value="">All statuses</option><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option><option value="leave">On leave</option><option value="holiday">Holiday</option><option value="off">Day off</option></select></div>
  <div class="f"><label>From</label><input id="attFrom" type="date"></div>
  <div class="f"><label>To</label><input id="attTo" type="date"></div>
  <button type="button" id="attRangeBtn" class="sec sm">Custom range</button>
  <button type="button" id="attRangeClear" class="sec sm" hidden>Clear range</button>
  <button type="button" id="attExpCsv" class="sec sm">Export CSV</button>
  <button type="button" id="attExpXlsx" class="sec sm">Export Excel</button>
  <button type="button" id="attExpPdf" class="sec sm">Export PDF</button>
  <span id="attRangeMsg" class="note"></span>
</div>
<div id="attCalWrap" class="card"><h3>${T('home.calendar.title')}</h3><div id="attCal"></div></div>
<div id="attTableWrap" class="card"><h3>${T('attendance.summary')}</h3><div id="attSum"></div><table class="stack" id="attTable"><thead><tr><th>${T('attendance.corrDate')}</th><th>${T('common.status')}</th><th class="n">${T('common.in')}</th><th class="n">${T('common.out')}</th><th class="n">${T('common.breaks')}</th><th class="n">${T('common.hours')}</th><th class="n">${T('common.overtime')}</th><th>${T('common.mode')}</th><th>${T('common.note')}</th></tr></thead><tbody id="attBody"></tbody></table></div>
<div class="card"><h3>${T('attendance.corr.title')}</h3>
  <div class="row">
    <div class="f"><label>${T('attendance.corr.date')}</label><input id="crDate" type="date"></div>
    <div class="f"><label>Correction type</label><select id="crKind"><option value="time">Incorrect time</option><option value="missed_in">Missed clock-in</option><option value="missed_out">Missed clock-out</option><option value="status">Attendance status</option></select></div>
  </div>
  <div id="crExisting" class="note" style="margin:4px 0 8px"></div>
  <div class="row"><div class="f"><label>${T('attendance.corr.in')}</label><input id="crIn" type="time"></div><div class="f"><label>${T('attendance.corr.out')}</label><input id="crOut" type="time"></div></div>
  <div class="row"><div class="f"><label>${T('attendance.corr.reason')}</label><textarea id="crWhy" maxlength="160" placeholder="${T('attendance.corr.reason')}"></textarea></div></div>
  <div class="row"><div class="f"><label>Supporting document (optional, PDF/PNG/JPG)</label><input id="crCert" type="file" accept=".pdf,.png,.jpg,.jpeg"><div class="note" id="crCertNote"></div></div></div>
  <div style="margin-top:8px"><button type="button" id="crBtn" class="pri">${T('attendance.corr.btn')}</button></div>
  <div class="note">${T('attendance.corr.note')}</div>
  <div id="crMsg" class="msg"></div>
</div>
<div class="card"><h3>${T('attendance.myCorr')}</h3><div id="attMyCorr"></div></div>
<div class="card"><h3>${T('attendance.overtime.title')}</h3><div id="attOt"></div></div>`;
    el('attMonth').value = mk;
    UI.on(el('attMonth'), 'change', () => { attMonth = el('attMonth').value.slice(0, 7); renderAttendance(App.D); });
    UI.on(el('attPrev'), 'click', () => { attMonth = U.kAdd(attMonth || today.slice(0, 7), -1).slice(0, 7); el('attMonth').value = attMonth; renderAttendance(App.D); });
    UI.on(el('attNext'), 'click', () => { attMonth = U.kAdd(attMonth || today.slice(0, 7), 1).slice(0, 7); el('attMonth').value = attMonth; renderAttendance(App.D); });
    UI.on(el('attToggle'), 'click', () => { viewTable = !viewTable; el('attToggle').textContent = viewTable ? T('attendance.calendar') : T('attendance.table'); el('attCalWrap').hidden = viewTable; el('attTableWrap').hidden = !viewTable; renderAttendance(App.D); });
    UI.on(el('attPrint'), 'click', () => { window.print(); });
    UI.on(el('attStatusFilter'), 'change', () => { attStatus = el('attStatusFilter').value; renderAttendance(App.D); });
    UI.on(el('crDate'), 'change', () => updateCorrExisting(App.D));
    UI.on(el('crCert'), 'change', e => {
      corrCertFile = e.target.files[0] || null;
      const n = el('crCertNote');
      if (n) n.textContent = corrCertFile ? `${corrCertFile.name} (${Math.round(corrCertFile.size / 1024)} KB)` : '';
    });
    UI.on(el('attRangeBtn'), 'click', () => {
      const f = el('attFrom').value, t = el('attTo').value;
      if (!f || !t || t < f) { el('attRangeMsg').textContent = 'Pick a valid from/to range.'; return; }
      if ((Date.parse(t) - Date.parse(f)) / 864e5 > 93) { el('attRangeMsg').textContent = 'Custom range can cover at most 93 days.'; return; }
      attRange = { from: f, to: t }; el('attRangeMsg').textContent = '';
      renderAttendance(App.D);
    });
    UI.on(el('attRangeClear'), 'click', () => { attRange = null; renderAttendance(App.D); });
    const doExport = fmt => {
      const r = attRange || monthRange(attMonth || C.todayOf(D.me).slice(0, 7));
      location.href = '/api/export?' + Object.entries({ source: 'daily', period: 'custom', from: r.from, to: r.to, fmt, uid: D.me }).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
    };
    UI.on(el('attExpCsv'), 'click', () => doExport('csv'));
    UI.on(el('attExpXlsx'), 'click', () => doExport('xlsx'));
    UI.on(el('attExpPdf'), 'click', () => doExport('pdf'));
    UI.on(el('crBtn'), 'click', () => doCorrReq(D));
  }
  el('attMonth').value = mk;
  if (el('attStatusFilter')) el('attStatusFilter').value = attStatus;
  el('attRangeClear').hidden = !attRange;
  el('attCalWrap').hidden = attRange ? true : viewTable;
  el('attTableWrap').hidden = attRange ? false : !viewTable;
  renderMonth(D, mk, from, to);
  renderCorrections(D);
  updateCorrExisting(D);
  renderOvertime(D, mk, from, to);
}

function updateCorrExisting(D) {
  const box = el('crExisting'), d = el('crDate') && el('crDate').value;
  if (!box) return;
  if (!d) { box.textContent = 'Select a date to view existing recorded times.'; return; }
  const uid = D.me, rec = (D.days[uid] || {})[d], st = C.dayStatus(uid, d);
  if (rec && rec.in) {
    box.textContent = `Recorded on ${d}: Status ${UI.statusLabel(st, T)} · In ${C.hmOf(rec.in, uid)} · Out ${rec.out ? C.hmOf(rec.out, uid) : 'missing'} (${UI.fmtHours(C.hoursOf(rec, uid))} h)`;
  } else {
    box.textContent = `Recorded on ${d}: ${UI.statusLabel(st, T)} (no clock-in on record).`;
  }
}

function renderMonth(D, mk, from, to) {
  const uid = D.me;
  const sumWrap = el('attSum'); const body = el('attBody');
  let present = 0, late = 0, absent = 0, leave = 0, hol = 0, off = 0, hours = 0, ot = 0;
  const rows = [];
  let d = from;
  while (d <= to) {
    const st = C.dayStatus(uid, d);
    const rec = D.days[uid] && D.days[uid][d];
    let h = 0, otH = 0, inT = '', outT = '', brk = '', mode = '', note = '';
    if (rec && rec.in) {
      h = C.hoursOf(rec, uid); otH = C.otCounted(rec, uid);
      inT = C.hmOf(rec.in, uid); outT = rec.out ? C.hmOf(rec.out, uid) : '\u2013';
      const bt = UI.fmtBreaks(rec, uid, C);
      brk = bt ? bt + ' (' + Math.round(C.breakMin(rec, uid)) + ' min)' : UI.fmtDays(C.breakMin(rec, uid));
      mode = rec.mode || ''; note = rec.note || '';
    }
    if (st === 'present') present++; else if (st === 'late') { late++; present++; } else if (st === 'absent') absent++;
    else if (st === 'leave') leave++; else if (st === 'holiday') hol++; else if (st === 'off') off++;
    hours += h; ot += otH;
    if (!attStatus || st === attStatus) rows.push({ date: d, st, inT, outT, brk, h, otH, mode, note, rec });
    d = U.kAdd(d, 1);
  }
  sumWrap.innerHTML = `<div class="row"><div class="f"><strong>${T('attendance.summaryPresent')}</strong>: ${present}</div><div class="f"><strong>${T('attendance.summaryLate')}</strong>: ${late}</div><div class="f"><strong>${T('attendance.summaryAbsent')}</strong>: ${absent}</div><div class="f"><strong>${T('attendance.summaryLeave')}</strong>: ${leave}</div><div class="f"><strong>${T('attendance.summaryHoliday')}</strong>: ${hol}</div><div class="f"><strong>${T('attendance.summaryOff')}</strong>: ${off}</div><div class="f"><strong>${T('attendance.summaryHours')}</strong>: ${UI.fmtHours(hours)}</div><div class="f"><strong>${T('attendance.summaryOvertime')}</strong>: ${UI.fmtHours(ot)}</div></div>`;
  body.innerHTML = rows.map(r => {
    const cls = 'c-' + r.st;
    return `<tr><td data-l="${T('attendance.corrDate')}"><span class="tag ${cls}">${esc(UI.statusLabel(r.st, T))}</span> ${esc(r.date)}</td>
      <td data-l="${T('common.status')}">${esc(UI.statusLabel(r.st, T))}</td>
      <td data-l="${T('common.in')}">${esc(r.inT)}</td>
      <td data-l="${T('common.out')}">${esc(r.outT)}</td>
      <td data-l="${T('common.breaks')}">${esc(r.brk)}</td>
      <td class="n" data-l="${T('common.hours')}">${UI.fmtHours(r.h)}</td>
      <td class="n" data-l="${T('common.overtime')}">${UI.fmtHours(r.otH)}</td>
      <td data-l="${T('common.mode')}">${esc(r.mode)}</td>
      <td data-l="${T('common.note')}">${esc(r.note)}</td></tr>`;
  }).join('') || '<tr><td colspan="9" class="empty">' + T('attendance.noRows') + '</td></tr>';
  // calendar (month view only; a custom range has no calendar grid)
  if (!attRange) renderCalGrid(D, mk); else { const c = el('attCal'); if (c) c.innerHTML = ''; }
}

function renderCalGrid(D, mk) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const first = mk + '-01';
  const end = U.monthEnd(mk);
  const startDow = U.dow(first);
  const dates = [];
  for (let i = 0; i < startDow; i++) dates.push(null);
  let d = first;
  while (d <= end) { dates.push(d); d = U.kAdd(d, 1); }
  const dow = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  let html = '<div class="cal"><div class="cal-row">';
  dow.forEach(dn => { html += '<div class="h">' + esc(dn) + '</div>'; });
  dates.forEach(date => {
    if (!date) { html += '<div class="cell"></div>'; return; }
    const st = C.dayStatus(uid, date);
    html += '<div class="cell c-' + st + '" data-date="' + esc(date) + '" data-act="pickDay" data-arg="' + esc(date) + '">' + esc(date.slice(8, 10)) + '</div>';
  });
  html += '</div></div>';
  el('attCal').innerHTML = html;
}

function renderCorrections(D) {
  const uid = D.me;
  const cont = el('attMyCorr'); if (!cont) return;
  const corr = D.corr[uid] || {};
  const items = Object.values(corr).sort((a, b) => b.date.localeCompare(a.date));
  let html = '';
  if (!items.length) html = '<div class="empty">' + T('attendance.noCorr') + '</div>';
  else {
    html = '<table class="stack"><thead><tr><th>' + T('attendance.corrDate') + '</th><th>' + T('attendance.corrInOut') + '</th><th>' + T('attendance.corrStatus') + '</th><th>' + T('attendance.corrDecided') + '</th><th></th></tr></thead><tbody>';
    items.forEach(r => {
      const dec = D.dec[uid] && D.dec[uid]['cr_' + r.id];
      const st = dec ? (dec.status === 'approved' ? T('common.approved') : T('common.rejected')) : T('common.pending');
      const cls = dec ? (dec.status === 'approved' ? 't-ok' : 't-no') : 't-mute';
      let decided = '\u2013';
      if (dec) decided = esc(UI.person(D, dec.by).name || '?') + ' ' + esc(C.hmOf(dec.at, uid)) + (dec.comment ? `<div class="mute" style="font-size:12px">\u201c${esc(dec.comment)}\u201d</div>` : '');
      const kindTxt = { missed_in: 'Missed in', missed_out: 'Missed out', status: 'Status', time: 'Time' }[r.kind || 'time'] || 'Time';
      const certLink = r.cert ? ` <a href="/api/cert?u=${encodeURIComponent(uid)}&id=${encodeURIComponent(r.id)}" target="_blank" rel="noopener">Attachment</a>` : '';
      let cancelBtn = '';
      if (!dec) cancelBtn = '<button type="button" class="sec sm" data-act="corrCancel" data-arg="' + esc(r.id) + '">' + T('attendance.corrBtnCancel') + '</button>';
      html += `<tr><td data-l="${T('attendance.corrDate')}">${esc(r.date)} <span class="mute">(${esc(kindTxt)})</span>${certLink}</td><td data-l="${T('attendance.corrInOut')}">${esc(r.in)} \u2013 ${esc(r.out || '?')}</td><td data-l="${T('attendance.corrStatus')}"><span class="tag ${cls}">${esc(st)}</span></td><td data-l="${T('attendance.corrDecided')}">${decided}</td><td>${cancelBtn}</td></tr>`;
    });
    html += '</tbody></table>';
  }
  cont.innerHTML = html;
}

function renderOvertime(D, mk, rFrom, rTo) {
  const uid = D.me;
  const cont = el('attOt'); if (!cont) return;
  const { from, to } = (rFrom && rTo) ? { from: rFrom, to: rTo } : monthRange(mk);
  let html = '';
  let any = false;
  let d = from;
  while (d <= to) {
    const rec = D.days[uid] && D.days[uid][d];
    if (rec && rec.in && rec.out) {
      const ot = C.otCounted(rec, uid);
      const dec = D.dec[uid] && D.dec[uid]['ot_' + d];
      const st = dec ? (dec.status === 'approved' ? T('common.approved') : dec.status === 'rejected' ? T('common.rejected') : T('common.pending')) : (ot > 0 ? T('common.pending') : '\u2013');
      if (ot > 0) {
        any = true;
        const cls = dec ? (dec.status === 'approved' ? 't-ok' : 't-no') : 't-mute';
        html += `<div class="row"><div class="f"><span>${esc(d)}</span><span style="font-size:13px;color:var(--mute)">${esc(C.shiftFor(uid, d).name)}</span></div><div class="n" style="font-variant-numeric:tabular-nums">${UI.fmtHours(ot)}</div><div><span class="tag ${cls}">${esc(st)}</span></div></div>`;
      }
    }
    d = U.kAdd(d, 1);
  }
  cont.innerHTML = '<h4 style="margin:0 0 6px;font-size:13px">' + (any ? '' : '') + '</h4>' + (any ? html : '<div class="empty">No overtime this month.</div>');
}

function readFileAsDataUrl(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(new Error('Could not read file.'));
    r.readAsDataURL(file);
  });
}

async function doCorrReq(D) {
  const uid = D.me;
  const date = el('crDate').value;
  const kind = el('crKind') ? el('crKind').value : 'time';
  const inT = el('crIn').value;
  const outT = el('crOut').value || undefined;
  const reason = el('crWhy').value;
  const today = C.todayOf(uid);
  if (!date || !inT || !reason) { UI.msg('crMsg', T('common.required'), 'err'); return; }
  if (date > today || date < U.kAdd(today, -31)) { UI.msg('crMsg', T('attendance.corr.note'), 'err'); return; }
  if (outT && outT <= inT) { UI.msg('crMsg', T('common.invalidTime'), 'err'); return; }
  let cert;
  if (corrCertFile) {
    if (corrCertFile.size > 3e6) { UI.msg('crMsg', 'Attachment must be under 3 MB.', 'err'); return; }
    try { cert = { name: corrCertFile.name, data: await readFileAsDataUrl(corrCertFile) }; }
    catch (e) { UI.msg('crMsg', e.message, 'err'); return; }
  }
  const res = await App.doAct('corrReq', { date, kind, in: inT, out: outT, reason, cert }, { button: el('crBtn'), msgId: 'crMsg' });
  if (res && res.ok) {
    el('crDate').value = ''; el('crIn').value = ''; el('crOut').value = ''; el('crWhy').value = '';
    if (el('crCert')) el('crCert').value = '';
    if (el('crCertNote')) el('crCertNote').textContent = '';
    corrCertFile = null;
    renderCorrections(App.D);
    updateCorrExisting(App.D);
  }
}

async function doCorrCancel(id) {
  if (!await UI.confirm(T('attendance.corrBtnCancel'), 'Cancel this correction request?', T('btn.yes'), T('btn.no'))) return;
  const res = await App.doAct('corrCancel', { id }, { msgId: 'crMsg' });
  if (res && res.ok) renderCorrections(App.D);
}

function pickDay(date) {
  el('crDate').value = date;
  updateCorrExisting(App.D);
}

function render(D, hostPane) {
  if (!D || !D.me) return;
  const pane = hostPane && hostPane.nodeType ? hostPane : document.getElementById('p-attendance');
  if (!pane) return;
  UI.actions(pane, { pickDay, corrCancel: doCorrCancel });
  attMonth = attMonth || C.todayOf(D.me).slice(0, 7);
  renderAttendance(D, pane);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { render, pickDay };
else { window.Pages = window.Pages || {}; window.Pages.attendance = { render, pickDay }; App.registerRoute('attendance', { render, pickDay }); }
