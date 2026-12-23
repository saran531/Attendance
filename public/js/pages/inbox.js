/* pages/inbox.js — notifications and announcements. */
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

function kindLabel(k) { return T('inbox.kind.' + k, {}) || k; }

function renderInbox(D) {
  const uid = D.me;
  const pane = el('p-inbox');
  if (!pane.innerHTML) {
    pane.innerHTML = `
<div class="card">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
    <h3>${T('inbox.notifications')}</h3>
    <div style="display:flex;gap:6px">
      <button type="button" id="inbMarkAll" class="sec sm">${T('inbox.markAllRead')}</button>
      <button type="button" id="inbClearAll" class="no sm">${T('inbox.clearAll')}</button>
    </div>
  </div>
  <div id="inbList"></div>
</div>
<div class="card">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap">
    <h3>${T('inbox.announcements')}</h3>
    <button type="button" id="inbAnnPostBtn" class="pri sm" hidden>Post announcement</button>
  </div>
  <div id="inbAnn"></div>
</div>`;
    UI.on(el('inbMarkAll'), 'click', () => doNotifRead(D, 'all'));
    UI.on(el('inbClearAll'), 'click', () => doNotifClear(D));
    UI.on(el('inbAnnPostBtn'), 'click', () => openAnnDialog(App.D));
  }
  const canAnn = window.Kit && window.Kit.has('announce.manage');
  if (el('inbAnnPostBtn')) el('inbAnnPostBtn').hidden = !canAnn;
  renderNotifications(D);
  renderAnnouncements(D);
}

function renderNotifications(D) {
  const uid = D.me;
  const cont = el('inbList'); if (!cont) return;
  const raw = Array.isArray(D.notes) ? D.notes : ((D.notes && D.notes[uid]) || []);
  const notes = raw.slice().sort((a, b) => (b.at || b.created || 0) - (a.at || a.created || 0));
  let html = '';
  if (!notes.length) html = '<div class="empty">' + T('inbox.noNotifications') + '</div>';
  else {
    html = '<div>';
    notes.forEach(n => {
      const unread = !n.read;
      const kind = kindLabel(n.kind);
      const at = n.at || n.created;
      const when = at ? esc(C.hmOf(at, uid)) : '';
      html += `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line);align-items:flex-start;background:${unread ? 'color-mix(in srgb,var(--blue) 6%,var(--bg))' : 'transparent'};border-radius:6px;margin-bottom:4px">
        <div class="f" style="flex:1">
          <div style="display:flex;gap:6px;align-items:center"><strong style="font-size:14px">${esc(n.title)}</strong>${unread ? '<span class="dot" style="background:var(--blue)"></span>' : ''}<span style="font-size:12px;color:var(--mute);margin-left:6px">${esc(kind)}</span></div>
          <div style="font-size:13.5px;color:var(--ink)">${esc(n.body || '')}</div>
          <div style="font-size:12px;color:var(--mute);margin-top:2px">${when}</div>
        </div>
        <button type="button" class="sec sm" style="min-height:36px" data-act="notifRead" data-arg="${esc(n.id)}">${T('inbox.markRead')}</button>
      </div>`;
    });
    html += '</div>';
  }
  cont.innerHTML = html;
}

function renderAnnouncements(D) {
  const uid = D.me;
  const cont = el('inbAnn'); if (!cont) return;
  const canAnn = window.Kit && window.Kit.has('announce.manage');
  const list = D.announce || [];
  let html = '';
  if (!list.length) html = '<div class="empty">' + T('inbox.noAnnouncements') + '</div>';
  else {
    html = '<div>';
    list.forEach(a => {
      const until = a.until ? ' \u2013 ' + esc(a.until) : '';
      const del = canAnn ? `<button type="button" class="link sm" data-act="annDel" data-arg="${esc(a.id)}">Delete</button>` : '';
      html += `<div style="padding:8px 0;border-bottom:1px solid var(--line)"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><strong>${esc(a.title)}</strong><span style="display:flex;gap:8px;align-items:center"><span style="font-size:12px;color:var(--mute)">${esc(C.hmOf(a.created, uid))}${until}</span>${del}</span></div><div style="font-size:13.5px;margin-top:4px">${esc(a.body)}</div></div>`;
    });
    html += '</div>';
  }
  cont.innerHTML = html;
}

function openAnnDialog(D) {
  const Kit = window.Kit; if (!Kit) return;
  Kit.modal('Post announcement', `
    ${Kit.input('title', 'Title', '', 'maxlength="100" required')}
    ${Kit.textarea('body', 'Message', '', 'maxlength="1000" required')}
    <div class="form-grid" style="margin-top:8px">
      ${Kit.select('dept', 'Department', [['', 'Everyone']].concat(Kit.depts()), '')}
      ${Kit.select('region', 'Location', [['', 'All locations']].concat(Kit.locs()), '')}
      ${Kit.input('until', 'Show until (optional)', '', 'type="date"')}
    </div>
    ${D.mailReady ? `<div style="margin-top:8px">${Kit.check('email', 'Also email it', false)}</div>` : ''}`,
  { submit: 'Post', onSubmit: v => Kit.send('announcePost', { title: v.title, body: v.body, dept: v.dept, region: v.region, until: v.until, email: !!v.email }) });
}

async function doNotifRead(D, idOrAll) {
  const res = await App.doAct('notifRead', idOrAll === 'all' ? { all: true } : { id: idOrAll }, { msgId: 'inbMsg' });
  if (res && res.ok) { renderNotifications(App.D); App.renderShell(); }
}
async function doNotifClear(D) {
  if (!await UI.confirm(T('inbox.clearAll'), 'Clear all notifications?', T('btn.yes'), T('btn.no'))) return;
  const res = await App.doAct('notifClear', {}, { msgId: 'inbMsg' });
  if (res && res.ok) { renderNotifications(App.D); App.renderShell(); }
}

function render(D, S) {
  if (!D || !D.me) return;
  UI.actions(document.getElementById('p-inbox'), {
    notifRead: id => doNotifRead(App.D, id),
    annDel: async id => { if (window.Kit && await window.Kit.confirm('Delete announcement', 'Delete this announcement?', 'Delete')) window.Kit.act('announceDel', { id }); }
  });
  renderInbox(D);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { render };
else { window.Pages = window.Pages || {}; window.Pages.inbox = { render }; App.registerRoute('inbox', { render }); }
