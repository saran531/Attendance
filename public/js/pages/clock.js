/* pages/clock.js — clock in / out for today. */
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

let camStream = null;
let photoData = null;
let geoData = null;
let clockTimer = null;

function el(id) { return document.getElementById(id); }

function serverNow(D) {
  return Date.now() + (D.now - (D._fetchAt || 0));
}

function renderClock(D) {
  const uid = D.me;
  const me = D.users[uid];
  const tz = C.tzOf(uid);
  const today = C.todayOf(uid);
  const now = serverNow(D);
  const parts = U.parts(now, tz);
  el('clockTime').textContent = String(parts.hour).padStart(2, '0') + ':' + String(parts.minute).padStart(2, '0') + ':' + String(parts.second).padStart(2, '0');
  el('clockDate').textContent = parts.date + ' ' + (Intl.DateTimeFormat(undefined, { timeZone: tz, timeZoneName: 'short' }).format(now)).split(', ').pop() || '';

  const state = C.todayState(uid);
  const sh = C.shiftFor(uid, today);
  const open = C.openRec(uid);
  const rec = D.days[uid] && D.days[uid][today];
  const stateTxt = el('clockStateTxt');
  const stateMap = {
    none: T('clock.stateNone'),
    in: T('clock.stateIn', { time: rec && rec.in ? C.hmOf(rec.in, uid) : '\u2013' }),
    out: T('clock.stateOut'),
    leave: T('clock.stateLeave'),
    holiday: T('clock.stateHoliday'),
    off: T('clock.stateOff'),
  };
  stateTxt.textContent = stateMap[state] || T('clock.stateNone');
  const dot = el('clockStateDot');
  if (dot) dot.className = 'dot ' + (state === 'in' ? 'in' : state === 'out' ? 'out' : state === 'leave' ? 'leave' : 'out');

  // controls
  const isIn = state === 'in';
  const isBrk = open && open.breaks && open.breaks.some(b => !b.e);
  if (isBrk && stateTxt) stateTxt.textContent += ' \u00b7 On Break';
  const btn = el('clockMainBtn');
  const brkBtn = el('clockBrkBtn');
  if (btn) {
    btn.textContent = isIn ? T('clock.btnClockOut') : T('clock.btnClockIn');
    btn.className = isIn ? 'big outb' : 'big';
    btn.disabled = !!(D.mustChange || D.need2fa);
    btn.onclick = () => doPunch(D, isIn ? 'out' : 'in');
  }
  if (brkBtn) {
    brkBtn.textContent = isBrk ? T('clock.btnEndBreak') : T('clock.btnStartBreak');
    brkBtn.disabled = !isIn || !!(D.mustChange || D.need2fa);
    brkBtn.onclick = () => doBreak(D);
  }

  // mode / note / break minutes
  const modeSel = el('clockMode'); if (modeSel) modeSel.value = (rec && rec.mode) || 'Office';
  const noteInp = el('clockNote'); if (noteInp) { noteInp.value = rec && rec.note ? rec.note : ''; }
  const brkInp = el('clockBrkMin'); if (brkInp) brkInp.value = (rec && rec.brk != null) ? rec.brk : (D.settings.defBreak || 60);

  // checks UI
  renderChecks(D);
  renderTodayPanel(D);
  renderWeek(D);
  renderSessions(D);

  // live clock tick
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = setInterval(() => { renderTimeOnly(D); }, 1000);
}

function renderTimeOnly(D) {
  const tz = C.tzOf(App.D.me);
  const now = serverNow(App.D);
  const parts = U.parts(now, tz);
  el('clockTime').textContent = String(parts.hour).padStart(2, '0') + ':' + String(parts.minute).padStart(2, '0') + ':' + String(parts.second).padStart(2, '0');
}

function renderChecks(D) {
  const uid = D.me;
  const s = D.settings;
  const cont = el('clockChecks'); if (!cont) return;
  let html = '';
  // location
  if (s.geo !== 'off') {
    const label = s.geo === 'require' ? T('clock.locationRequire') : T('clock.locationRecord');
    html += `<div class="row"><label>${T('clock.location')}</label><div class="note">${label}</div><button type="button" id="clUseLoc" class="sec sm">Use location</button><div id="clGeoRes" class="note"></div></div>`;
  }
  // office network
  if (s.ipAllow && s.ipAllow.length && s.ipMode === 'require') {
    html += `<div class="row"><label>${T('clock.officeNetwork')}</label><div class="note" id="clIpNote">Office network check applies when mode is Office.</div></div>`;
  }
  // device
  if (s.deviceMode === 'require') {
    html += `<div class="row"><label>${T('clock.approvedDevice')}</label><div class="note" id="clDevNote">Device approval may apply.</div></div>`;
  }
  // photo
  if (s.selfie && s.selfie !== 'off') {
    const label = s.selfie === 'require' ? T('clock.photoRequire') : T('clock.photoAsk');
    html += `<div class="row"><label>${T('clock.photo')}</label><div class="note">${label}</div><video id="clCam" playsinline hidden></video><canvas id="clCamCanvas" hidden></canvas><div style="display:flex;gap:6px"><button type="button" id="clCamOn" class="sec sm">${T('clock.takePhoto')}</button><button type="button" id="clCamSkip" class="sec sm">${s.selfie === 'ask' ? T('clock.skipPhoto') : ''}</button></div><div id="clCamMsg" class="note"></div><div id="clThumb" style="margin-top:6px"></div></div>`;
  }
  cont.innerHTML = html;
  bindChecks(D);
}

function bindChecks(D) {
  const s = D.settings;
  const useLoc = el('clUseLoc'); const geoRes = el('clGeoRes');
  if (useLoc) {
    useLoc.onclick = async () => {
      if (!navigator.geolocation) { geoRes.textContent = T('clock.locationDenied'); return; }
      UI.busy(useLoc, true);
      try {
        const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 10000 }));
        geoData = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy || 0, err: '' };
        geoRes.textContent = 'Lat ' + pos.coords.latitude.toFixed(4) + ', Lng ' + pos.coords.longitude.toFixed(4) + ' (' + pos.coords.accuracy.toFixed(0) + ' m)';
      } catch (e) { geoData = { err: e.message }; geoRes.textContent = T('clock.locationDenied'); }
      UI.busy(useLoc, false);
    };
  }
  const camOn = el('clCamOn'); const camSkip = el('clCamSkip'); const camVid = el('clCam'); const camCanvas = el('clCamCanvas'); const camMsg = el('clCamMsg'); const thumb = el('clThumb');
  if (camOn) {
    camOn.onclick = async () => {
      try {
        camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 640 } } });
        camVid.srcObject = camStream; camVid.hidden = false;
        camVid.onloadedmetadata = () => camVid.play();
        photoData = null; camMsg.textContent = ''; thumb.innerHTML = '';
        camSkip.hidden = true;
      } catch (e) {
        camMsg.textContent = T('clock.cameraDenied');
        if (s.selfie === 'ask') { photoData = null; camSkip.hidden = false; } else photoData = null;
      }
    };
    const snap = () => {
      if (!camVid.videoWidth) return;
      camCanvas.width = camVid.videoWidth; camCanvas.height = camVid.videoHeight;
      const ctx = camCanvas.getContext('2d'); ctx.drawImage(camVid, 0, 0);
      photoData = camCanvas.toDataURL('image/jpeg', 0.85);
      camVid.hidden = true; camCanvas.hidden = false;
      const img = document.createElement('img'); img.src = photoData; img.className = 'thumb'; img.alt = '';
      thumb.innerHTML = ''; thumb.appendChild(img);
      camMsg.textContent = 'Photo captured';
    };
    camVid.addEventListener('click', snap);
    UI.on(camCanvas, 'click', snap);
  }
  if (camSkip) camSkip.onclick = () => { if (camStream) camStream.getTracks().forEach(t => t.stop()); camStream = null; camVid.hidden = true; camCanvas.hidden = true; photoData = null; camMsg.textContent = ''; thumb.innerHTML = ''; camSkip.hidden = true; };
}

async function doPunch(D, direction) {
  const uid = D.me;
  const s = D.settings;
  const mode = el('clockMode').value;
  const note = el('clockNote').value;
  const brk = el('clockBrkMin').value;
  const geo = (s.geo !== 'off') ? geoData : null;
  const photo = (s.selfie && s.selfie !== 'off') ? photoData : null;
  if (s.selfie === 'require' && !photo) { UI.msg('clockMsg', T('clock.photoRequire'), 'err'); return; }
  if (s.geo === 'require' && !geoData) { UI.msg('clockMsg', T('clock.locationDenied'), 'err'); return; }
  UI.msg('clockMsg', '', 'info');
  const res = await App.doAct('punch', { mode, note, brk: brk || undefined, geo, photo }, { button: el('clockMainBtn'), msgId: 'clockMsg' });
  if (res && res.ok) {
    UI.msg('clockMsg', res.msg, 'ok');
    // refresh state
    try { await App.fetchState(); } catch (e) {}
    renderClock(App.D);
  }
}

async function doBreak(D) {
  const res = await App.doAct('break', {}, { button: el('clockBrkBtn'), msgId: 'clockMsg' });
  if (res && res.ok) { UI.msg('clockMsg', res.msg, 'ok'); try { await App.fetchState(); } catch (e) {} renderClock(App.D); }
}

function renderTodayPanel(D) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const rec = D.days[uid] && D.days[uid][today];
  const cont = el('clockToday'); if (!cont) return;
  let html = '';
  if (rec && rec.in) {
    const hours = C.hoursOf(rec, uid);
    const late = C.lateMin(rec, uid);
    html += `<div class="row"><div class="f"><label>${T('common.hours')}</label><div style="font-size:17px;font-weight:700">${UI.fmtHours(hours)}</div></div>`;
    html += `<div class="f"><label>Late</label><div style="font-size:17px;font-weight:700">${late > 0 ? late + ' min' : '0'}</div></div></div>`;
    if (rec.mode) html += `<div class="row"><div class="f"><label>Mode</label><div style="font-size:15px">${esc(rec.mode)}</div></div></div>`;
    const bt = UI.fmtBreaks(rec, uid, C);
    if (bt) html += `<div class="row"><div class="f"><label>Breaks</label><div style="font-size:15px">${esc(bt)}</div></div></div>`;
    if (rec.geo) html += `<div class="row"><div class="f"><label>Location</label><div style="font-size:13px">${rec.geo.office || ''} ${rec.geo.dist != null ? '(' + esc(fmtDist(rec.geo.dist)) + ')' : ''}</div></div></div>`;
    if (rec.photo) html += `<div style="margin-top:8px"><img src="${API.photoUrl(uid, today)}" class="thumb"></div>`;
  } else {
    html = '<div class="empty">' + T('clock.stateNone') + '</div>';
  }
  cont.innerHTML = html;
}

function fmtDist(m) { return U.fmtDist ? U.fmtDist(m) : m + ' m'; }

function renderWeek(D) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const start = U.kAdd(today, -((U.dow(today) + 6) % 7));
  const cont = el('clockWeek'); if (!cont) return;
  const dowNames = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  let html = '<div class="week">';
  for (let i = 0; i < 7; i++) {
    const d = U.kAdd(start, i);
    const rec = D.days[uid] && D.days[uid][d];
    let hours = 0;
    if (rec && rec.in) hours = C.hoursOf(rec, uid);
    const st = C.dayStatus(uid, d);
    const isToday = d === today;
    html += `<div class="day"><div class="bar ${isToday ? 'today' : ''} ${st === 'leave' ? 'lv' : st === 'none' ? 'none' : ''}" style="height:${Math.min(100, hours * 12)}%"></div><div>${dowNames[U.dow(d)]}</div><div>${d.slice(8,10)}</div><div style="font-size:11px;color:var(--mute)">${UI.fmtHours(hours)}</div></div>`;
  }
  html += '</div>';
  cont.innerHTML = html;
}

function renderSessions(D) {
  const uid = D.me;
  const today = C.todayOf(uid);
  const cont = el('clockSessions'); if (!cont) return;
  const rec = D.days[uid] && D.days[uid][today];
  let html = '';
  if (rec && rec.segs && rec.segs.length) {
    let total = 0;
    rec.segs.forEach((s, i) => {
      const out = s.out || Date.now() + (App.D.now - (App.D._fetchAt || 0));
      const h = (out - s.in) / 36e5;
      total += h;
      html += `<div class="row"><div class="f"><span>Session ${i + 1}</span><span style="font-size:13px;color:var(--mute)">${C.hmOf(s.in, uid)} \u2013 ${C.hmOf(out, uid)}</span></div><div style="font-size:14px;font-variant-numeric:tabular-nums">${UI.fmtHours(h)}</div></div>`;
    });
    html += `<div class="row"><div class="f"><strong>${T('clock.sessionTotal', { n: rec.segs.length, s: rec.segs.length === 1 ? '' : 's', h: UI.fmtHours(total) })}</strong></div></div>`;
  } else {
    html = '<div class="empty">No sessions today.</div>';
  }
  cont.innerHTML = html;
}

function render(D, S) {
  const uid = D && D.me ? D.me : null;
  if (!uid) return;
  const pane = document.getElementById('p-clock');
  if (!pane) return;
  if (!pane.innerHTML) {
    pane.innerHTML = `
<div class="card clock-card">
  <div class="time" id="clockTime">--:--:--</div>
  <div class="date" id="clockDate"></div>
  <div id="clockState" class="state"><span class="dot" id="clockStateDot"></span><span id="clockStateTxt"></span></div>
</div>
<div class="card">
  <div class="clock-actions">
    <button type="button" id="clockMainBtn" class="big"></button>
    <button type="button" id="clockBrkBtn" class="sec big"></button>
  </div>
  <div class="row"><div class="f"><label>${T('common.mode')}</label><select id="clockMode"><option value="Office">${T('common.office')}</option><option value="Work from home">${T('common.workFromHome')}</option><option value="Client site">${T('common.clientSite')}</option></select></div></div>
  <div class="row"><div class="f"><label>${T('common.note')}</label><textarea id="clockNote" maxlength="120" placeholder="${T('clock.notePlaceholder')}"></textarea></div></div>
  <div class="row"><div class="f"><label>${T('clock.minutes')}</label><input id="clockBrkMin" type="number" min="0" max="240" value="60" style="width:7em"></div></div>
  <div id="clockChecks"></div>
  <div id="clockMsg" class="msg"></div>
</div>
<div class="card"><h3>${T('clock.today.title')}</h3><div id="clockToday"></div></div>
<div class="card"><h3>${T('clock.week.title')}</h3><div id="clockWeek"></div></div>
<div class="card"><h3>${T('clock.sessions')}</h3><div id="clockSessions"></div></div>`;
  }
  renderClock(D);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { render };
else { window.Pages = window.Pages || {}; window.Pages.clock = { render }; App.registerRoute('clock', { render }); }
