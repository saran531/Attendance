/* pages/gate.js — temporary-password / two-step-required gate.
   Explains why actions are blocked and routes the user to My account. */
'use strict';

const App = window.App;
const i18n = window.i18n;
const UI = window.UI;
const T = (k, p) => i18n.T(k, p);
const esc = s => i18n.esc(s);

function el(id) { return document.getElementById(id); }

function renderGate(D) {
  const pane = el('p-gate');
  if (!pane.innerHTML) {
    pane.innerHTML = `<div class="card gate">
      <h2 id="gateTitle"></h2>
      <p id="gateBody" class="note"></p>
      <div style="margin-top:14px"><button type="button" id="gateGoAcct" class="pri"></button></div>
      <div id="gateMsg" class="msg"></div>
    </div>`;
    UI.on(el('gateGoAcct'), 'click', () => {
      const targetTab = (App.D && App.D.mustChange) ? 'password' : (App.D && App.D.need2fa) ? 'tfa' : '';
      App.go('account', targetTab ? { tab: targetTab } : {});
    });
  }
  let title, body, btn;
  if (D.mustChange) {
    title = T('banner.tmpPw.title');
    body = T('banner.tmpPw.body');
    btn = T('account.password');
  } else if (D.need2fa) {
    title = T('banner.need2fa.title');
    body = T('banner.need2fa.body');
    btn = T('account.tfaSetup');
  } else {
    title = T('common.sessionExpired');
    body = T('banner.sessionExpired.body');
    btn = T('btn.signOut');
  }
  el('gateTitle').textContent = esc(title);
  el('gateBody').textContent = esc(body);
  el('gateGoAcct').textContent = esc(btn);
  el('gateMsg').textContent = '';
}

function render(D, S) {
  if (!D) return;
  renderGate(D);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { render };
else { window.Pages = window.Pages || {}; window.Pages.gate = { render }; App.registerRoute('gate', { render }); }
