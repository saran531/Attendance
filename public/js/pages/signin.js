/* pages/signin.js — signed out pages: sign in, quick clock, reset, setup. */
'use strict';

const App = window.App;
const API = window.API;
const i18n = window.i18n;
const UI = window.UI;
const T = (k, p) => i18n.T(k, p);
const esc = s => i18n.esc(s);

let stage = 'pw'; // pw | code | recovery
let ticket = null;
let prefillUsername = '';
const INVALID_LINK_MSG = 'This password setup link is invalid or has expired. Please contact your HR department or request a new link.';
const RESET_SUCCESS_MSG = 'Your password has been set successfully. You can now sign in with your username and new password.';

function resetTokenFromUrl() {
  const rawHash = location.hash.replace(/^#/, '');
  const m = rawHash.match(/^(?:reset|invite)(?:=([^&]+)|\?([^#]+))$/);
  if (m) {
    if (m[1]) { try { return decodeURIComponent(m[1]).trim(); } catch (e) { return m[1].trim(); } }
    if (m[2]) {
      const hp = new URLSearchParams(m[2]);
      return (hp.get('token') || hp.get('reset') || '').trim();
    }
  }
  const sp = new URLSearchParams(location.search);
  return (sp.get('reset') || sp.get('invite') || '').trim();
}

function wirePwToggle(btnId, inpId) {
  const show = el(btnId), inp = el(inpId);
  if (!show || !inp) return;
  if (UI.enhancePasswordFields) {
    UI.enhancePasswordFields(inp);
    return;
  }
  show.onclick = () => {
    const revealed = inp.type === 'text';
    inp.type = revealed ? 'password' : 'text';
    show.setAttribute('aria-pressed', revealed ? 'false' : 'true');
  };
}

async function goSignIn(username) {
  if (username) prefillUsername = username;
  if (App.D && App.D.auth) {
    try { await API.logout(); } catch (e) { /* ignore */ }
    try { await App.fetchState(); } catch (e) { /* ignore */ }
  }
  history.replaceState(null, '', location.pathname + '#signin');
  document.body.classList.add('auth-mode');
  document.body.classList.remove('signed-in');
  if (App.showRoute) App.showRoute('signin');
}

function el(id) { return document.getElementById(id); }

function msg(id, text, kind) { UI.msg(id, text, kind); }

function renderPane(paneId, html) {
  const p = document.getElementById(paneId);
  if (p) p.innerHTML = html;
  UI.applyI18n ? UI.applyI18n(p) : i18n.applyI18n(p);
}

function bindSignInForm() {
  const form = el('lgForm'); if (!form) return;
  wirePwToggle('lgShow', 'lgPass');
  UI.on(form, 'submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const username = fd.get('username'); const password = fd.get('password');
    msg('lgMsg', '', 'info');
    try {
      const res = await API.login(username, password);
      if (res.need2fa) {
        ticket = res.ticket;
        stage = 'code';
        form.hidden = true;
        const codeBox = el('lg2fa'); if (codeBox) codeBox.hidden = false;
        msg('lgMsg', T('signin.codeTitle'), 'info');
      } else {
        await App.fetchState();
        const me = App.D && App.D.users && App.D.me ? App.D.users[App.D.me] : null;
        const role = me && me.role;
        const go = (r) => { const m = window.Nav && window.Nav.meta(r, App.D); return !!(m && m.item); };
        const firstNav = (window.Nav && window.Nav.forUser(App.D).flatMap(g => g.items)[0]?.route) || 'home';
        location.hash = role === 'hr' ? (go('hr-home') ? '#hr-home' : '#' + firstNav) : role === 'manager' ? (go('team') ? '#team' : '#' + firstNav) : '#home';
      }
    } catch (e) { msg('lgMsg', e.error || e.message, 'err'); }
  });
}

function bind2faForm() {
  const form = el('lg2fa'); if (!form) return;
  UI.on(form, 'submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const code = fd.get('code');
    msg('lgMsg', '', 'info');
    try {
      await API.login2fa(ticket, code);
      ticket = null; stage = 'pw';
      await App.fetchState();
      const me = App.D && App.D.users && App.D.me ? App.D.users[App.D.me] : null;
      const role = me && me.role;
      const go = (r) => { const m = window.Nav && window.Nav.meta(r, App.D); return !!(m && m.item); };
      const firstNav = (window.Nav && window.Nav.forUser(App.D).flatMap(g => g.items)[0]?.route) || 'home';
      location.hash = role === 'hr' ? (go('hr-home') ? '#hr-home' : '#' + firstNav) : role === 'manager' ? (go('team') ? '#team' : '#' + firstNav) : '#home';
    } catch (e) { msg('lgMsg', e.error || e.message, 'err'); }
  });
}

function bindRecoveryForm() {
  const form = el('lgRecForm'); if (!form) return;
  UI.on(form, 'submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const code = fd.get('code');
    msg('lgMsg', '', 'info');
    try {
      await API.login2fa(ticket, code);
      ticket = null; stage = 'pw';
      await App.fetchState();
      const me = App.D && App.D.users && App.D.me ? App.D.users[App.D.me] : null;
      const role = me && me.role;
      const go = (r) => { const m = window.Nav && window.Nav.meta(r, App.D); return !!(m && m.item); };
      const firstNav = (window.Nav && window.Nav.forUser(App.D).flatMap(g => g.items)[0]?.route) || 'home';
      location.hash = role === 'hr' ? (go('hr-home') ? '#hr-home' : '#' + firstNav) : role === 'manager' ? (go('team') ? '#team' : '#' + firstNav) : '#home';
    } catch (e) { msg('lgMsg', e.error || e.message, 'err'); }
  });
}

function renderSignIn(D) {
  const canReset = D.canReset; const sso = D.sso;
  let ssoBtn = '';
  if (sso) ssoBtn = `<button type="button" class="pri sm full" id="lgSso">${T('signin.sso', { name: esc(sso) })}</button>`;
  let forgot = '';
  if (canReset) forgot = `<a href="#reset" class="link sm">${T('signin.forgot')}</a>`;
  const html = `
<div class="card gate">
  <h2>${T('signin.title')}</h2>
  <form id="lgForm">
    <div class="row"><label>${T('signin.username')}</label><input id="lgUser" name="username" type="text" autocapitalize="none" required minlength="2"></div>
    <div class="row"><label>${T('signin.password')}</label><div class="pw-wrap"><input id="lgPass" name="password" type="password" required minlength="6" autocomplete="current-password"><button type="button" id="lgShow" class="pw-toggle" aria-label="${T('signin.showPassword')}" aria-pressed="false"></button></div></div>
    <div class="row" style="margin-top:8px"><button type="submit" class="pri big">${T('signin.btn')}</button></div>
  </form>
  <div style="margin-top:12px">${ssoBtn}</div>
  <div style="margin-top:8px">${forgot}</div>
  ${canReset ? '' : '<div style="margin-top:10px" class="note">' + T('signin.noReset') + '</div>'}
  <div id="lgMsg" class="msg"></div>
  <div id="lgPw">
    <form id="lg2fa" hidden>
      <h3 style="margin-top:14px">${T('signin.codeTitle')}</h3>
      <label>${T('signin.codeLabel')}</label>
      <input id="lg2faCode" name="code" type="text" inputmode="numeric" maxlength="6" required>
      <div style="margin-top:8px"><button type="submit" class="pri">${T('signin.codeBtn')}</button></div>
      <div style="margin-top:8px"><a href="#" id="lgRec" class="link sm">${T('signin.recovery')}</a></div>
    </form>
    <form id="lgRecForm" hidden>
      <h3>${T('signin.codeTitle')}</h3>
      <label>${T('signin.recLabel')}</label>
      <input id="lgRecCode" name="code" type="text" inputmode="numeric" required>
      <div style="margin-top:8px"><button type="submit" class="pri">${T('signin.recBtn')}</button></div>
    </form>
  </div>
</div>`;
  renderPane('p-signin', html);
  bindSignInForm(); bind2faForm(); bindRecoveryForm();
  if (prefillUsername) {
    const uInp = el('lgUser'), pInp = el('lgPass');
    if (uInp) uInp.value = prefillUsername;
    prefillUsername = '';
    if (pInp) setTimeout(() => pInp.focus(), 50);
  }
  el('lgRec').onclick = (e) => { e.preventDefault(); el('lg2fa').hidden = true; el('lgRecForm').hidden = false; };
}

async function renderQuick(D) {
  // probe first
  let next = 'in', geo = 'off', selfie = 'off', needCode = false;
  try {
    const pr = await API.quickProbe();
    next = pr.next; geo = pr.geo; selfie = pr.selfie; needCode = pr.needCode;
  } catch (e) { msg('qMsg', e.error || e.message, 'err'); }
  const geoReq = geo === 'require'; const geoRecord = geo === 'record';
  const selfieReq = selfie === 'require'; const selfieAsk = selfie === 'ask';
  let geoHtml = '', selfieHtml = '';
  if (geoReq || geoRecord) {
    geoHtml = `<div class="row"><label>${T('clock.location')}</label><div id="qGeo" class="note">${geoReq ? T('clock.locationRequire') : T('clock.locationRecord')}</div><button type="button" id="qUseLoc" class="sec sm">${T('clock.location')}...</button><div id="qGeoRes" class="note"></div></div>`;
  }
  if (selfieReq || selfieAsk) {
    selfieHtml = `<div class="row"><label>${T('clock.photo')}</label><div class="note">${selfieReq ? T('clock.photoRequire') : T('clock.photoAsk')}</div><video id="qCam" playsinline hidden></video><canvas id="qCamCanvas" hidden></canvas><div style="display:flex;gap:6px"><button type="button" id="qCamOn" class="sec sm">${T('clock.takePhoto')}</button><button type="button" id="qCamSkip" class="sec sm">${selfieAsk ? T('clock.skipPhoto') : ''}</button></div><div id="qCamMsg" class="note"></div><div id="qThumb" style="margin-top:6px"></div></div>`;
  }
  const html = `
<div class="card gate">
  <h2>${T('signin.quick')}</h2>
  <form id="qForm">
    <div class="row"><label>${T('signin.quickUser')}</label><input id="qUser" name="username" type="text" autocapitalize="none" required></div>
    <div class="row"><label>${T('signin.quickPass')}</label><input id="qPass" name="password" type="password" required></div>
    <div class="row"><label>${T('signin.quickFrom')}</label><select id="qMode" name="mode"><option value="Office">${T('common.office')}</option><option value="Work from home">${T('common.workFromHome')}</option><option value="Client site">${T('common.clientSite')}</option></select></div>
    ${geoHtml}
    ${selfieHtml}
    <div style="margin-top:10px"><button type="submit" class="pri big" id="qBtn">${next === 'in' ? T('home.clockIn') : T('home.clockOut')}</button></div>
  </form>
  <div id="qDone" class="msg ok" hidden></div>
  <div id="qMsg" class="msg"></div>
</div>`;
  renderPane('p-quick', html);
  bindQuick({ next, geo, selfie, geoReq, geoRecord, selfieReq, selfieAsk, needCode });
}

let camStream = null;
let qPhotoData = null;
function bindQuick({ geoReq, geoRecord, selfieReq, selfieAsk }) {
  const form = el('qForm'); if (!form) return;
  let geoData = null;
  const useLoc = el('qUseLoc'); const geoRes = el('qGeoRes');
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
  // camera
  const camOn = el('qCamOn'); const camSkip = el('qCamSkip'); const camVid = el('qCam'); const camCanvas = el('qCamCanvas'); const camMsg = el('qCamMsg'); const thumb = el('qThumb');
  if (camOn) {
    camOn.onclick = async () => {
      try {
        camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 640 } } });
        camVid.srcObject = camStream; camVid.hidden = false;
        camVid.onloadedmetadata = () => camVid.play();
        qPhotoData = null; camMsg.textContent = ''; thumb.innerHTML = '';
        camSkip.hidden = true;
      } catch (e) {
        camMsg.textContent = T('clock.cameraDenied');
        if (selfieAsk) { qPhotoData = null; camSkip.hidden = false; } else qPhotoData = null;
      }
    };
    const snap = () => {
      if (!camVid.videoWidth) return;
      camCanvas.width = camVid.videoWidth; camCanvas.height = camVid.videoHeight;
      const ctx = camCanvas.getContext('2d'); ctx.drawImage(camVid, 0, 0);
      qPhotoData = camCanvas.toDataURL('image/jpeg', 0.85);
      camVid.hidden = true; camCanvas.hidden = false;
      const img = document.createElement('img'); img.src = qPhotoData; img.className = 'thumb'; img.alt = '';
      thumb.innerHTML = ''; thumb.appendChild(img);
      camMsg.textContent = T('clock.toast', { time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
    };
    camVid.addEventListener('click', snap);
    UI.on(camCanvas, 'click', snap);
  }
  if (camSkip) camSkip.onclick = () => { if (camStream) camStream.getTracks().forEach(t => t.stop()); camStream = null; camVid.hidden = true; camCanvas.hidden = true; qPhotoData = selfieAsk ? null : qPhotoData; camMsg.textContent = ''; thumb.innerHTML = ''; camSkip.hidden = true; };

  UI.on(form, 'submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const username = fd.get('username'); const password = fd.get('password'); const mode = fd.get('mode');
    msg('qMsg', '', 'info');
    UI.busy(el('qBtn'), true);
    try {
      const geo = geoReq || geoRecord ? geoData : null;
      const photo = selfieReq || selfieAsk ? qPhotoData : null;
      if (selfieReq && !photo) { msg('qMsg', T('clock.photoRequire'), 'err'); UI.busy(el('qBtn'), false); return; }
      if (geoReq && !geoData) { msg('qMsg', T('clock.locationDenied'), 'err'); UI.busy(el('qBtn'), false); return; }
      const res = await API.quickPunch(username, password, mode, geo, photo);
      if (!res.ok && res.error) { msg('qMsg', res.error, 'err'); UI.busy(el('qBtn'), false); return; }
      const done = el('qDone');
      const action = res.next === 'out' ? T('common.clockOut') : T('common.clockIn');
      done.hidden = false;
      done.textContent = T('signin.quickDone', { name: esc(username || ''), action: action, time: res.msg ? res.msg.split(' at ').pop() : '' });
      if (camStream) camStream.getTracks().forEach(t => t.stop());
      camStream = null;
      setTimeout(() => { form.reset(); qPhotoData = null; geoData = null; done.hidden = true; thumb.innerHTML = ''; camMsg.textContent = ''; geoRes.textContent = ''; }, 5000);
    } catch (e) { msg('qMsg', e.error || e.message, 'err'); }
    finally { UI.busy(el('qBtn'), false); }
  });
}

function renderForgotForm() {
  const html = `
<div class="card gate">
  <div class="gate-brand">Twin Nova People</div>
  <h2>Forgot Password</h2>
  <p class="note" style="margin:0 0 14px">Enter your username or work email address and we will send you a password reset link.</p>
  <form id="fgForm">
    <div class="row"><label for="fgUser">Username or email</label><input id="fgUser" name="username" type="text" autocapitalize="none" required autocomplete="username"></div>
    <div class="row" style="margin-top:8px"><button type="submit" id="fgBtn" class="pri big">Send Reset Link</button></div>
  </form>
  <div id="fgMsg" class="msg"></div>
  <div style="margin-top:12px"><button type="button" id="fgBack" class="link sm">Back to Sign In</button></div>
</div>`;
  renderPane('p-reset', html);
  el('fgBack').onclick = () => goSignIn('');
  UI.on(el('fgForm'), 'submit', async (e) => {
    e.preventDefault();
    const btn = el('fgBtn');
    const val = (el('fgUser').value || '').trim();
    if (!val) { msg('fgMsg', 'Enter your username or email address.', 'err'); return; }
    UI.busy(btn, true);
    msg('fgMsg', '', 'info');
    try {
      const res = await API.forgot(val);
      msg('fgMsg', (res && res.msg) || 'If an account matches, we sent an email with a reset link.', 'ok');
    } catch (err) {
      msg('fgMsg', err.error || err.message || 'Could not send reset email.', 'err');
    } finally {
      UI.busy(btn, false);
    }
  });
}

function renderInvalidReset(errMsg) {
  const html = `
<div class="card gate">
  <div class="gate-brand">Twin Nova People</div>
  <h2>Set Your Password</h2>
  <div class="banner-inline bad" role="alert" style="margin:8px 0 16px">${esc(errMsg || INVALID_LINK_MSG)}</div>
  <button type="button" id="rsBackBtn" class="pri big">Back to Sign In</button>
</div>`;
  renderPane('p-reset', html);
  el('rsBackBtn').onclick = () => goSignIn('');
}

async function renderReset() {
  const token = resetTokenFromUrl();
  if (!token) {
    renderForgotForm();
    return;
  }

  // Always isolate the password setup screen from signed-in navigation chrome.
  document.body.classList.add('auth-mode');
  document.body.classList.remove('signed-in');

  renderPane('p-reset', `
<div class="card gate">
  <div class="gate-brand">Twin Nova People</div>
  <h2>Set Your Password</h2>
  <p class="note" style="margin:8px 0 0">Verifying your secure invitation link\u2026</p>
</div>`);

  let info;
  try {
    info = await API.validateReset(token);
  } catch (err) {
    renderInvalidReset((err && err.error) || INVALID_LINK_MSG);
    return;
  }
  if (!info || !info.ok || !info.username) {
    renderInvalidReset(INVALID_LINK_MSG);
    return;
  }

  const minLen = Math.max(8, (App.D && App.D.settings && +App.D.settings.pwMin) || 8);
  const html = `
<div class="card gate">
  <div class="gate-brand">Twin Nova People</div>
  <h2>Set Your Password</h2>
  <p class="note" style="margin:0 0 14px">Create a password to activate your account.</p>
  <form id="rsForm" novalidate>
    <div class="row">
      <label for="rsUser">Username</label>
      <input id="rsUser" name="username" type="text" value="${esc(info.username)}" readonly aria-readonly="true" autocomplete="username">
    </div>
    <div class="row">
      <label for="rsNew">New Password</label>
      <div class="pw-wrap">
        <input id="rsNew" name="password" type="password" required minlength="${minLen}" autocomplete="new-password">
        <button type="button" id="rsShow1" class="pw-toggle" aria-label="${T('signin.showPassword')}" aria-pressed="false"></button>
      </div>
    </div>
    <div class="row">
      <label for="rsConfirm">Confirm Password</label>
      <div class="pw-wrap">
        <input id="rsConfirm" name="confirm" type="password" required minlength="${minLen}" autocomplete="new-password">
        <button type="button" id="rsShow2" class="pw-toggle" aria-label="${T('signin.showPassword')}" aria-pressed="false"></button>
      </div>
    </div>
    <p class="note" style="margin:0 0 12px">Use at least ${minLen} characters.</p>
    <div class="row" style="margin-top:8px"><button type="submit" id="rsSubmitBtn" class="pri big">Set Password</button></div>
  </form>
  <div id="rsMsg" class="msg" role="alert"></div>
  <div id="rsDone" hidden>
    <div class="banner-inline good" role="status" style="margin:8px 0 16px">${esc(RESET_SUCCESS_MSG)}</div>
    <button type="button" id="rsContinueBtn" class="pri big">Continue to Sign In</button>
  </div>
</div>`;
  renderPane('p-reset', html);
  wirePwToggle('rsShow1', 'rsNew');
  wirePwToggle('rsShow2', 'rsConfirm');
  el('rsContinueBtn').onclick = () => goSignIn(info.username);

  let submitting = false;
  UI.on(el('rsForm'), 'submit', async (e) => {
    e.preventDefault();
    if (submitting) return;
    const pw = el('rsNew').value;
    const confirm = el('rsConfirm').value;
    msg('rsMsg', '', 'info');

    if (!pw || !confirm) {
      msg('rsMsg', 'Please enter and confirm your new password.', 'err');
      return;
    }
    if (pw.length < minLen) {
      msg('rsMsg', `Password needs ${minLen}+ characters.`, 'err');
      return;
    }
    if (pw !== confirm) {
      msg('rsMsg', 'Passwords do not match.', 'err');
      return;
    }

    const btn = el('rsSubmitBtn');
    submitting = true;
    UI.busy(btn, true);
    try {
      await API.reset(token, pw, confirm);
      el('rsForm').hidden = true;
      el('rsMsg').textContent = '';
      el('rsDone').hidden = false;
      const cBtn = el('rsContinueBtn');
      if (cBtn) cBtn.focus();
    } catch (err) {
      msg('rsMsg', (err && err.error) || (err && err.message) || 'Could not save password.', 'err');
      submitting = false;
      UI.busy(btn, false);
    }
  });
}

function renderSetup(D) {
  const needToken = !!(D && D.setupTokenRequired);
  const html = `
<div class="card gate">
  <h2>${T('setup.title')}</h2>
  <form id="suForm">
    <div class="row"><label>${T('setup.org')}</label><input id="suOrg" name="org" type="text" required></div>
    <div class="row"><label>${T('setup.adminName')}</label><input id="suName" name="name" type="text" required></div>
    <div class="row"><label>${T('setup.adminUser')}</label><input id="suUser" name="username" type="text" autocapitalize="none" required></div>
    <div class="row"><label>${T('setup.adminPass')}</label><input id="suPass" name="password" type="password" required minlength="6"></div>
    <div class="row"><label>${T('setup.adminEmail')}</label><input id="suEmail" name="email" type="email"></div>
    <div class="row"><label>${T('setup.location')}</label><input id="suRegion" name="region" type="text" required></div>
    ${needToken ? '<div class="row"><label for="suToken">Setup token</label><input id="suToken" name="setupToken" type="password" autocomplete="off" required placeholder="Provided by deployment operator"></div>' : ''}
    <div style="margin-top:10px"><button type="submit" class="pri big">${T('setup.btn')}</button></div>
  </form>
  <div id="suMsg" class="msg"></div>
</div>`;
  renderPane('p-setup', html);
  UI.on(el('suForm'), 'submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(el('suForm'));
    const b = { org: fd.get('org'), name: fd.get('name'), username: fd.get('username'), password: fd.get('password'), email: fd.get('email') || '', region: fd.get('region') };
    if (needToken) b.setupToken = String(fd.get('setupToken') || '').trim();
    msg('suMsg', '', 'info');
    try {
      await API.setup(b);
      location.hash = '#home';
    } catch (e) { msg('suMsg', e.error || e.message, 'err'); }
  });
}

function render(D, route) {
  if (route === 'signin') renderSignIn(D);
  else if (route === 'quick') renderQuick(D);
  else if (route === 'reset') renderReset();
  else if (route === 'setup') renderSetup(D);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { render };
else {
  window.Pages = window.Pages || {}; window.Pages.signin = { render };
  // App calls render(D, S) for the current route, so give every route its own renderer.
  App.registerRoute('signin', { render: D => D && renderSignIn(D) });
  App.registerRoute('quick', { render: D => D && renderQuick(D) });
  App.registerRoute('reset', { render: () => renderReset() });
  App.registerRoute('setup', { render: D => D && renderSetup(D) });
}
