/* pages/account.js — my account: profile, password, 2-step, sessions, data. */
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

let sub = 'profile';
const BASE_SUBS = {
  profile: 'acSubProfile',
  password: 'acSubPassword',
  tfa: 'acSubTfa',
  sessions: 'acSubSessions',
  devices: 'acSubDevices',
  appearance: 'acSubAppearance',
  mydata: 'acSubMydata',
  notifications: 'acSubNotifications',
  docs: 'acSubDocs'
};
const WORK_SUBS = {
  myatt: 'acSubMyatt',
  myshifts: 'acSubMyshifts',
  myleave: 'acSubMyleave',
  myreqs: 'acSubMyreqs'
};
const subIdsFor = me => (me && (me.role === 'manager' || me.role === 'hr')) ? { ...BASE_SUBS, ...WORK_SUBS } : BASE_SUBS;

function el(id) { return document.getElementById(id); }

function renderAccount(D) {
  const uid = D.me;
  const me = D.users[uid];
  const pane = el('p-account');
  if (!pane) return;
  const subs = subIdsFor(me);
  const workKey = me && (me.role === 'manager' || me.role === 'hr') ? 'work' : 'base';
  const firstMount = !pane.innerHTML || pane.__workKey !== workKey;
  if (firstMount) {
    pane.__workKey = workKey;
    pane.innerHTML = `
<div class="card">
  <h2>${T('account.title')}</h2>
  <div class="subtabs" role="tablist">
    <button type="button" data-s="profile" class="subtab">${T('account.profile')}</button>
    <button type="button" data-s="password" class="subtab">${T('account.password')}</button>
    <button type="button" data-s="tfa" class="subtab">${T('account.tfa')}</button>
    <button type="button" data-s="sessions" class="subtab">${T('account.sessions')}</button>
    <button type="button" data-s="devices" class="subtab">${T('account.devices')}</button>
    <button type="button" data-s="appearance" class="subtab">${T('account.appearance')}</button>
    <button type="button" data-s="mydata" class="subtab">${T('account.myData')}</button>
    <button type="button" data-s="notifications" class="subtab">Notifications</button>
    <button type="button" data-s="docs" class="subtab">${T('account.docs')}</button>
    ${workKey === 'work' ? `
    <button type="button" data-s="myatt" class="subtab">My Attendance</button>
    <button type="button" data-s="myshifts" class="subtab">My Schedule</button>
    <button type="button" data-s="myleave" class="subtab">My Leave</button>
    <button type="button" data-s="myreqs" class="subtab">My Requests</button>` : ''}
  </div>
  <div id="acSubProfile" class="sub"></div>
  <div id="acSubPassword" class="sub" hidden></div>
  <div id="acSubTfa" class="sub" hidden></div>
  <div id="acSubSessions" class="sub" hidden></div>
  <div id="acSubDevices" class="sub" hidden></div>
  <div id="acSubAppearance" class="sub" hidden></div>
  <div id="acSubMydata" class="sub" hidden></div>
  <div id="acSubNotifications" class="sub" hidden></div>
  <div id="acSubDocs" class="sub" hidden></div>
  ${workKey === 'work' ? `
  <div id="acSubMyatt" class="sub" hidden></div>
  <div id="acSubMyshifts" class="sub" hidden></div>
  <div id="acSubMyleave" class="sub" hidden></div>
  <div id="acSubMyreqs" class="sub" hidden></div>` : ''}
</div>`;
    UI.on(pane.querySelector('.subtabs'), 'click', (e) => {
      const b = e.target.closest('.subtab');
      if (!b) return;
      const s = b.getAttribute('data-s');
      const curSubs = subIdsFor((App.D || D).users[(App.D || D).me]);
      if (!curSubs[s]) return;
      sub = s;
      UI.$$('.subtab', pane).forEach(x => x.setAttribute('aria-selected', x === b ? 'true' : 'false'));
      UI.$$('.sub', pane).forEach(x => { x.hidden = x.id !== curSubs[s]; });
      renderSub(App.D || D, s);
    });
  }
  const reqTab = App.S && App.S.params && App.S.params.tab;
  if (reqTab && subs[reqTab]) {
    sub = reqTab;
    delete App.S.params.tab;
  } else if (firstMount) {
    if (D.mustChange) sub = 'password';
    else if (D.need2fa) sub = 'tfa';
    else sub = 'profile';
  }
  if (!subs[sub]) sub = 'profile';
  UI.$$('.subtab', pane).forEach(x => x.setAttribute('aria-selected', x.getAttribute('data-s') === sub ? 'true' : 'false'));
  UI.$$('.sub', pane).forEach(x => { x.hidden = x.id !== subs[sub]; });
  renderSub(D, sub);
  App.renderShell();
}

function renderSub(D, s) {
  Object.entries(WORK_SUBS).forEach(([k, id]) => { if (k !== s) { const w = el(id); if (w && w.innerHTML) w.innerHTML = ''; } });
  if (s === 'profile') renderProfile(D);
  else if (s === 'password') renderPassword(D);
  else if (s === 'tfa') renderTfa(D);
  else if (s === 'sessions') renderSessions(D);
  else if (s === 'devices') renderDevices(D);
  else if (s === 'appearance') renderAppearance(D);
  else if (s === 'mydata') renderMyData(D);
  else if (s === 'notifications') renderNotifPrefs(D);
  else if (s === 'docs') renderDocs(D);
  else if (s === 'myatt' && window.Pages && window.Pages.attendance) window.Pages.attendance.render(D, el('acSubMyatt'));
  else if (s === 'myshifts' && window.Pages && window.Pages.shifts) window.Pages.shifts.render(D, el('acSubMyshifts'));
  else if (s === 'myleave' && window.Pages && window.Pages.leave) window.Pages.leave.render(D, el('acSubMyleave'));
  else if (s === 'myreqs' && window.Pages && window.Pages.requests) window.Pages.requests.render(D, el('acSubMyreqs'));
}

function renderProfile(D) {
  const uid = D.me;
  const me = D.users[uid];
  const cont = el('acSubProfile'); if (!cont) return;
  const shiftObj = me.shift && C.shiftById ? C.shiftById(me.shift) : null;
  const shiftName = shiftObj ? shiftObj.name : (me.shift || '\u2014');
  const mgrObj = me.manager ? UI.person(D, me.manager) : null;
  const mgrName = (mgrObj && mgrObj.name) || me.manager || '\u2014';
  cont.innerHTML = `
<div class="row"><div class="f"><label>${T('account.name')}</label><div style="font-size:15px">${esc(me.name)}</div></div><div class="f"><label>${T('account.username')}</label><div style="font-size:15px">${esc(me.username)}</div></div></div>
<div class="row"><div class="f"><label>${T('account.empId')}</label><div style="font-size:15px">${esc(me.empId || '\u2014')}</div></div><div class="f"><label>${T('account.dept')}</label><div style="font-size:15px">${esc(me.dept || '\u2014')}</div></div></div>
<div class="row"><div class="f"><label>${T('account.titleLbl')}</label><div style="font-size:15px">${esc(me.title || '\u2014')}</div></div><div class="f"><label>${T('account.location')}</label><div style="font-size:15px">${esc(me.region || '\u2014')}</div></div></div>
<div class="row"><div class="f"><label>${T('account.shift')}</label><div style="font-size:15px">${esc(shiftName)}</div></div><div class="f"><label>${T('account.manager')}</label><div style="font-size:15px">${esc(mgrName)}</div></div></div>
<div class="row"><div class="f"><label>${T('account.joinDate')}</label><div style="font-size:15px">${esc(me.joinDate || '\u2014')}</div></div></div>
<hr style="margin:12px 0;border:none;border-top:1px solid var(--line)">
<form id="acProfForm">
  <div class="row"><div class="f"><label>${T('account.email')}</label><input id="acEmail" name="email" type="email" value="${esc(me.email || '')}"></div></div>
  <div class="row"><div class="f"><label>${T('account.phone')}</label><input id="acPhone" name="phone" type="tel" value="${esc(me.phone || '')}"></div></div>
  <div class="row"><div class="f"><label>${T('account.emergency')}</label><input id="acEmergency" name="emergency" type="text" value="${esc(me.emergency || '')}"></div></div>
  <div class="row"><div class="f"><label>${T('account.lang')}</label><select id="acProfLang" name="lang"></select></div></div>
  <div style="margin-top:8px"><button type="submit" class="pri">${T('btn.save')}</button></div>
  <div id="acProfMsg" class="msg"></div>
</form>
<div class="note">${T('account.readOnly')}</div>`;
  const langSel = el('acProfLang');
  i18n.LANG_KEYS.forEach(k => { const o = document.createElement('option'); o.value = k; o.textContent = i18n.T('lang.' + k); langSel.appendChild(o); });
  langSel.value = me.lang || 'en';
  UI.on(el('acProfForm'), 'submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(el('acProfForm'));
    const res = await App.doAct('me', { email: fd.get('email'), phone: fd.get('phone'), emergency: fd.get('emergency'), lang: fd.get('lang') }, { button: el('acProfForm').querySelector('button[type=submit]'), msgId: 'acProfMsg' });
    if (res && res.ok) { App.renderShell(); UI.msg('acProfMsg', res.msg || 'Saved.', 'ok'); }
  });
}

function renderPassword(D) {
  const cont = el('acSubPassword'); if (!cont) return;
  cont.innerHTML = `<form id="acPwForm">
  <div class="row"><div class="f"><label>${T('account.pwOld')}</label><input id="acPwOld" name="old" type="password" required></div></div>
  <div class="row"><div class="f"><label>${T('account.pwNew')}</label><input id="acPwNew" name="new" type="password" required minlength="${D.settings.pwMin || 8}"><div class="note">${T('account.pwRule', { min: D.settings.pwMin || 8 })}</div></div></div>
  <div class="row"><div class="f"><label>${T('account.pwConfirm')}</label><input id="acPwConfirm" name="confirm" type="password" required></div></div>
  <div style="margin-top:8px"><button type="submit" class="pri">${T('account.pwBtn')}</button></div>
  <div id="acPwMsg" class="msg"></div>
</form>`;
  UI.on(el('acPwForm'), 'submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(el('acPwForm'));
    if (fd.get('new') !== fd.get('confirm')) { UI.msg('acPwMsg', 'Passwords do not match.', 'err'); return; }
    const res = await App.doAct('pw', { old: fd.get('old'), new: fd.get('new') }, { button: el('acPwForm').querySelector('button[type=submit]'), msgId: 'acPwMsg' });
    if (res && res.ok) { el('acPwForm').reset(); UI.msg('acPwMsg', T('account.pwDone'), 'ok'); }
  });
}

let lastRecoveryCodes = null;
function renderTfa(D) {
  const uid = D.me;
  const me = D.users[uid];
  const on = !!((D.tfa && D.tfa.on) || me.tfaOn);
  const cont = el('acSubTfa'); if (!cont) return;
  const codesHtml = on && lastRecoveryCodes ? `<div class="card" style="margin-top:12px"><h4>${T('account.tfaDone')}</h4><div style="font-family:monospace;letter-spacing:2px;margin:8px 0">${lastRecoveryCodes.map(c => esc(c)).join('  ')}</div><p class="note">${T('account.tfaEach')}</p><button type="button" class="sec sm" data-act="downloadCodes" data-arg="${esc(lastRecoveryCodes.join(','))}">${T('account.tfaDownload')}</button></div>` : '';
  cont.innerHTML = `
<div class="row"><div class="f"><label>${T('account.tfa')}</label><span style="font-weight:700">${on ? T('account.tfaOn') : T('account.tfaOff')}</span></div></div>
${on ? `
<div style="margin-top:10px"><button type="button" id="acTfaDisable" class="no">${T('account.tfaDisable')}</button></div>
<div id="acTfaMsg" class="msg"></div>
${codesHtml}` : `
<div style="margin-top:10px"><button type="button" id="acTfaSetup" class="pri">${T('account.tfaSetup')}</button></div>
<div id="acTfaMsg" class="msg"></div>
<div id="acTfaSetupBox" hidden>
  <div class="card">
    <h4>${T('account.tfaSecret')}</h4>
    <div id="acTfaSecret" style="font-family:monospace;letter-spacing:2px;word-break:break-all;margin:6px 0"></div>
    <canvas id="acTfaQr" width="260" height="260"></canvas>
    <div class="note">${T('account.tfaScan')}</div>
    <div class="row"><div class="f"><label>${T('account.tfaCode')}</label><input id="acTfaCode" type="text" inputmode="numeric" maxlength="6"></div></div>
    <div style="margin-top:8px"><button type="button" id="acTfaEnable" class="pri">${T('account.tfaBtn')}</button></div>
    <div id="acTfaSetupMsg" class="msg"></div>
  </div>
</div>`}`;
  if (on) {
    UI.on(el('acTfaDisable'), 'click', async () => {
      if (!await UI.confirm(T('account.tfaDisable'), T('account.tfaPwdLabel'), T('btn.yes'), T('btn.no'))) return;
      const pw = await new Promise(resolve => {
        const dlg = document.createElement('dialog');
        dlg.className = 'confirm';
        dlg.setAttribute('aria-label', T('account.tfaDisable'));
        dlg.innerHTML = `<form method="dialog" style="min-width:260px">
          <div class="row"><div class="f"><label>${UI.esc(T('account.tfaPassword'))}</label><input type="password" name="password" autocomplete="current-password" required></div></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">
            <button type="button" class="sec sm" data-cancel>${UI.esc(T('btn.cancel') || 'Cancel')}</button>
            <button type="submit" class="no sm">${UI.esc(T('account.tfaDisable'))}</button>
          </div>
        </form>`;
        document.body.appendChild(dlg);
        const inp = dlg.querySelector('input[type="password"]');
        const cleanup = () => { try { dlg.close(); } catch (e) {} dlg.remove(); };
        dlg.querySelector('form').onsubmit = e => { e.preventDefault(); const v = inp.value; cleanup(); resolve(v); };
        dlg.querySelector('[data-cancel]').onclick = () => { cleanup(); resolve(null); };
        dlg.onclick = e => { if (e.target === dlg) { cleanup(); resolve(null); } };
        dlg.addEventListener('cancel', () => { cleanup(); resolve(null); }, { once: true });
        dlg.showModal();
        if (UI.enhancePasswordFields) UI.enhancePasswordFields(dlg);
        inp.focus();
      });
      if (pw === null) return;
      const res = await App.doAct('tfaDisable', { password: pw }, { msgId: 'acTfaMsg' });
      if (res && res.ok) { lastRecoveryCodes = null; renderTfa(App.D); UI.msg('acTfaMsg', T('account.tfaOffDone'), 'ok'); }
    });
  } else {
    UI.on(el('acTfaSetup'), 'click', async () => {
      const res = await App.doAct('tfaSetup', {}, { msgId: 'acTfaMsg' });
      if (res && res.ok) {
        const data = res.data;
        el('acTfaSecret').textContent = data.secret;
        const canvas = el('acTfaQr');
        const result = window.QR.encodeText(data.uri, 'M');
        window.QR.renderCanvas(canvas, result.modules, result.size, 6, 2);
        el('acTfaSetupBox').hidden = false;
      }
    });
    UI.on(el('acTfaEnable'), 'click', async () => {
      const code = el('acTfaCode').value;
      const res = await App.doAct('tfaEnable', { code }, { button: el('acTfaEnable'), msgId: 'acTfaSetupMsg' });
      if (res && res.ok) {
        lastRecoveryCodes = (res.data && res.data.codes) || [];
        renderTfa(App.D);
        UI.msg('acTfaMsg', T('account.tfaDone'), 'ok');
      }
    });
  }
}

function downloadCodes(codes) {
  const blob = new Blob([codes.split(',').join('\n')], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'recovery-codes.txt';
  a.click();
  URL.revokeObjectURL(url);
}

function renderSessions(D) {
  const uid = D.me;
  const curKey = null;
  const cont = el('acSubSessions'); if (!cont) return;
  const sessions = D.sessions || [];
  let html = '';
  if (!sessions.length) html = '<div class="empty">' + T('account.sessionsNone') + '</div>';
  else {
    html = '<table class="stack"><thead><tr><th>' + T('account.sessionBrowser') + '</th><th>' + T('common.from') + '</th><th>' + T('account.sessionLastSeen') + '</th><th></th></tr></thead><tbody>';
    sessions.forEach(s => {
      const isCur = s.current;
      const ua = s.ua || '';
      const browser = ua.includes('Mobile') ? 'Mobile' : (ua.includes('Chrome') ? 'Chrome' : (ua.includes('Firefox') ? 'Firefox' : 'Browser'));
      html += `<tr><td data-l="${T('account.sessionBrowser')}">${esc(browser)}${isCur ? ' <span style="font-size:12px;color:var(--green)">(' + T('account.sessionThis') + ')</span>' : ''}</td><td data-l="${T('common.from')}">${esc(s.ip || '\u2014')}</td><td data-l="${T('account.sessionLastSeen')}">${esc(C.hmOf(s.last, uid))}</td><td>${isCur ? '' : '<button type="button" class="sec sm" data-act="revokeSession" data-arg="' + esc(s.id) + '">' + T('account.sessionRevoke') + '</button>'}</td></tr>`;
    });
    html += '</tbody></table>';
    html += `<div style="margin-top:8px"><button type="button" id="acSessRevokeOthers" class="no">${T('account.sessionRevokeOthers')}</button></div>`;
  }
  html += '<div id="acSessMsg" class="msg"></div>';
  cont.innerHTML = html;
  UI.on(el('acSessRevokeOthers'), 'click', async () => {
    if (!await UI.confirm(T('account.sessionRevokeOthers'), 'Sign out of all other devices?', T('btn.yes'), T('btn.no'))) return;
    const res = await App.doAct('sessionRevokeOthers', {}, { msgId: 'acSessMsg' });
    if (res && res.ok) { renderSessions(App.D); UI.msg('acSessMsg', T('account.sessionRevokedOthers'), 'ok'); }
  });
}

function revokeSession(id) {
  App.doAct('sessionRevoke', { id }, { msgId: 'acSessMsg' }).then(res => {
    if (res && res.ok) { renderSessions(App.D); UI.msg('acSessMsg', T('account.sessionRevoked'), 'ok'); }
  });
}

function renderDevices(D) {
  const uid = D.me;
  const cont = el('acSubDevices'); if (!cont) return;
  const devices = Object.values(App.D.devices || {}).filter(d => d.uid === uid);
  let html = '';
  if (!devices.length) html = '<div class="empty">No registered devices.</div>';
  else {
    html = '<table class="stack"><thead><tr><th>' + T('account.sessionBrowser') + '</th><th>' + T('account.deviceStatus') + '</th><th>' + T('account.sessionLastSeen') + '</th></tr></thead><tbody>';
    devices.forEach(d => {
      const cls = d.status === 'approved' ? 't-ok' : d.status === 'pending' ? 't-mute' : 't-no';
      html += `<tr><td data-l="${T('account.sessionBrowser')}">${esc(d.label)}</td><td data-l="${T('account.deviceStatus')}"><span class="tag ${cls}">${esc(d.status)}</span></td><td data-l="${T('account.sessionLastSeen')}">${esc(C.hmOf(d.last, uid))}</td></tr>`;
    });
    html += '</tbody></table>';
  }
  cont.innerHTML = html;
}

function renderAppearance(D) {
  const me = D.users[D.me];
  const cont = el('acSubAppearance'); if (!cont) return;
  cont.innerHTML = `
<div class="row"><div class="f"><label>${T('account.appearanceTheme')}</label><select id="acTheme"><option value="auto">${T('theme.auto')}</option><option value="light">${T('theme.light')}</option><option value="dark">${T('theme.dark')}</option></select></div></div>
<div class="row"><div class="f"><label>${T('account.appearanceLang')}</label><select id="acAppLang"></select></div></div>
<div style="margin-top:8px"><button type="button" id="acApplyAppearance" class="pri">${T('btn.save')}</button></div>
<div id="acAppMsg" class="msg"></div>`;
  el('acTheme').value = UI.theme.load();
  const langSel = el('acAppLang');
  i18n.LANG_KEYS.forEach(k => { const o = document.createElement('option'); o.value = k; o.textContent = i18n.T('lang.' + k); langSel.appendChild(o); });
  langSel.value = me.lang || 'en';
  UI.on(el('acApplyAppearance'), 'click', async () => {
    const langVal = el('acAppLang').value;
    UI.theme.apply(el('acTheme').value);
    UI.theme.save(el('acTheme').value);
    i18n.setLang(langVal);
    UI.lang.save(langVal);
    const curMe = (App.D || D).users[(App.D || D).me];
    const res = await App.doAct('me', { email: curMe.email, phone: curMe.phone, emergency: curMe.emergency, lang: langVal }, { msgId: 'acAppMsg' });
    App.renderShell(); App.applyI18n();
    if (res && res.ok) UI.msg('acAppMsg', res.msg || 'Saved.', 'ok');
  });
}

function renderMyData(D) {
  const cont = el('acSubMydata'); if (!cont) return;
  cont.innerHTML = `
<div class="note">${T('account.myDataBody')}</div>
<div style="margin-top:10px"><button type="button" id="acMyData" class="pri">${T('account.myDataBtn')}</button></div>
<div id="acMyDataMsg" class="msg"></div>`;
  UI.on(el('acMyData'), 'click', async () => {
    const res = await App.doAct('myData', {}, { msgId: 'acMyDataMsg' });
    if (res && res.ok) {
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'my-data.json';
      a.click();
      URL.revokeObjectURL(url);
      UI.msg('acMyDataMsg', T('account.myDataDone'), 'ok');
    }
  });
}

function renderNotifPrefs(D) {
  const me = D.users[D.me];
  const prefs = (me.prefs && me.prefs.mail) || {};
  const on = k => prefs[k] !== false;
  const cont = el('acSubNotifications'); if (!cont) return;
  cont.innerHTML = `<form id="acNotifForm">
  <p class="note" style="margin:0 0 8px">Choose which notification emails you want. In-app notifications in your inbox always arrive.</p>
  <label class="ck" style="display:block;margin:4px 0"><input type="checkbox" name="decisions"${on('decisions') ? ' checked' : ''}> Email me when a request of mine is approved or rejected</label>
  <label class="ck" style="display:block;margin:4px 0"><input type="checkbox" name="reminders"${on('reminders') ? ' checked' : ''}> Email me reminders (no clock-in, forgot to clock out)</label>
  <label class="ck" style="display:block;margin:4px 0"><input type="checkbox" name="announcements"${on('announcements') ? ' checked' : ''}> Email me announcements</label>
  <div style="margin-top:10px"><button type="submit" class="pri">${T('btn.save')}</button></div>
  <div id="acNotifMsg" class="msg"></div></form>`;
  UI.on(el('acNotifForm'), 'submit', async e => {
    e.preventDefault();
    const fd = new FormData(el('acNotifForm'));
    const res = await App.doAct('prefs', { decisions: fd.get('decisions') === 'on', reminders: fd.get('reminders') === 'on', announcements: fd.get('announcements') === 'on' }, { msgId: 'acNotifMsg' });
    if (res && res.ok) UI.msg('acNotifMsg', res.msg || 'Saved.', 'ok');
  });
}

function renderDocs(D) {
  const uid = D.me;
  const me = D.users[uid];
  const docs = (me.docs || []).slice();
  const cont = el('acSubDocs'); if (!cont) return;
  let html = '';
  if (!docs.length) html = '<div class="empty">' + T('account.docsNone') + '</div>';
  else {
    html = '<table class="stack"><thead><tr><th>' + T('account.docName') + '</th><th>' + T('account.docUrl') + '</th><th></th></tr></thead><tbody>';
    docs.forEach((doc, i) => { html += `<tr><td data-l="${T('account.docName')}">${esc(doc.name)}</td><td data-l="${T('account.docUrl')}">${doc.url ? `<a href="${esc(doc.url)}" target="_blank" rel="noopener">${esc(doc.url)}</a>` : '—'}</td><td><button type="button" class="sec sm" data-act="docDelSelf" data-arg="${i}">Remove</button></td></tr>`; });
    html += '</tbody></table>';
  }
  html += `<form id="acDocForm" style="margin-top:12px"><div class="row"><div class="f"><label>Name</label><input id="acDocName" maxlength="60" required></div><div class="f"><label>Link (https://…)</label><input id="acDocUrl" type="url" maxlength="400" placeholder="https://…"></div></div><div style="margin-top:8px"><button type="submit" class="pri">Add document</button></div><div class="note">Link a file you keep in your own storage (for example your document drive). HR adds links the same way.</div><div id="acDocMsg" class="msg"></div></form>`;
  cont.innerHTML = html;
  UI.on(el('acDocForm'), 'submit', async e => {
    e.preventDefault();
    const res = await App.doAct('docAddSelf', { name: el('acDocName').value, url: el('acDocUrl').value }, { msgId: 'acDocMsg' });
    if (res && res.ok) { renderDocs(App.D); UI.msg('acDocMsg', res.msg || 'Document added.', 'ok'); }
  });
}

async function docDelSelf(i) {
  const res = await App.doAct('docDelSelf', { i: +i }, { msgId: 'acDocMsg' });
  if (res && res.ok) { renderDocs(App.D); UI.msg('acDocMsg', 'Removed.', 'ok'); }
}

function render(D, S) {
  if (!D || !D.me) return;
  UI.actions(document.getElementById('p-account'), { downloadCodes, revokeSession, docDelSelf });
  renderAccount(D);
}

window.Pages = window.Pages || {};
window.Pages.account = { render, revokeSession };
App.registerRoute('account', { render, revokeSession });
