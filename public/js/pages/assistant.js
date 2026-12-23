/* pages/assistant.js — in-app assistant chat. */
'use strict';

const App = window.App;
const API = window.API;
const i18n = window.i18n;
const UI = window.UI;
const T = (k, p) => i18n.T(k, p);

function el(id) { return document.getElementById(id); }

let pending = false;

function renderAssistant(D) {
  const pane = el('p-assistant');
  if (!pane.innerHTML) {
    pane.innerHTML = `
<div class="card">
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
    <h3>${T('assistant.title')}</h3>
    <span style="font-size:12px;color:var(--mute)">${D.assistant ? '' : T('assistant.off')}</span>
  </div>
  <p class="note">${T('assistant.subtitle')}</p>
  <div id="asChat" style="border:1px solid var(--line);border-radius:6px;height:300px;overflow-y:auto;background:var(--panel);padding:8px;display:flex;flex-direction:column;gap:8px"></div>
  <div class="row" style="margin-top:8px">
    <div class="f"><input id="asInput" type="text" placeholder="${T('assistant.placeholder')}"></div>
    <button type="button" id="asSend" class="pri">${T('assistant.btn')}</button>
  </div>
  <div id="asMsg" class="msg"></div>
  <div class="note" style="margin-top:6px"><strong>${T('assistant.suggestions')}</strong></div>
  <div style="display:flex;gap:6px;flex-wrap:wrap">
    ${[1, 2, 3, 4, 5, 6, 7].map(n => `<button type="button" class="sec sm" data-act="suggest" data-arg="${esc(T('assistant.suggest' + n))}">${T('assistant.suggest' + n)}</button>`).join('')}
  </div>
</div>`;
    UI.on(el('asSend'), 'click', () => sendMessage());
    UI.on(el('asInput'), 'keydown', (e) => { if (e.key === 'Enter') sendMessage(); });
  }
  if (!D.assistant) {
    el('asChat').innerHTML = '<div class="empty">' + T('assistant.off') + '</div>';
    el('asSend').disabled = true;
    el('asInput').disabled = true;
    return;
  }
  // render existing? we don't store history, just welcome
  if (el('asChat').children.length === 0) addMsg(T('assistant.me'), T('assistant.subtitle'), false);
}

function addMsg(who, text, me) {
  const cont = el('asChat');
  const div = document.createElement('div');
  div.style.padding = '6px 10px';
  div.style.borderRadius = '6px';
  div.style.alignSelf = me ? 'flex-end' : 'flex-start';
  div.style.maxWidth = '75%';
  div.style.background = me ? 'var(--blue)' : 'var(--line)';
  div.style.color = me ? '#fff' : 'var(--ink)';
  div.innerHTML = '<strong style="font-size:12px">' + esc(who) + '</strong><div style="font-size:13.5px">' + esc(text) + '</div>';
  cont.appendChild(div);
  cont.scrollTop = cont.scrollHeight;
}

function esc(s) { return i18n.esc(s); }

async function sendMessage() {
  const inp = el('asInput');
  const text = inp.value.trim();
  if (!text || pending) return;
  pending = true;
  UI.msg('asMsg', '', 'info');
  el('asSend').disabled = true;
  addMsg(T('assistant.you'), text, true);
  inp.value = '';
  try {
    const res = await App.doAct('assistant', { text }, { msgId: 'asMsg' });
    if (res && res.ok) {
      const data = res.data || {};
      addMsg(T('assistant.me'), data.reply || 'Done.', false);
      if (data.confirm) { addMsg(T('assistant.me'), T('assistant.confirms'), false); }
    }
  } catch (e) { UI.msg('asMsg', e.error || e.message, 'err'); }
  finally { pending = false; el('asSend').disabled = false; inp.focus(); }
}

function suggest(text) {
  el('asInput').value = text;
  el('asInput').focus();
}

function render(D, S) {
  if (!D || !D.me) return;
  UI.actions(document.getElementById('p-assistant'), { suggest });
  renderAssistant(D);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { render };
else { window.Pages = window.Pages || {}; window.Pages.assistant = { render }; App.registerRoute('assistant', { render }); }
