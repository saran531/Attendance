/* pages/audit.js — audit trail, sign-in history and the email log. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

const D = () => App.D;
const f = { tab: 'audit', q: '', who: '', from: '', to: '' };
const LOGIN = /^(Signed in|Sign-in failed|Two-step code wrong|Single sign-on|Password reset|Password set from a link|First-time password set|Password changed|Signed out)/i;

const day = ms => new Date(ms).toISOString().slice(0, 10);
function auditRows() {
  const q = f.q.trim().toLowerCase();
  return (D().audit || []).filter(a => (f.tab !== 'logins' || LOGIN.test(a.action)) && (!f.who || a.by === f.who) && (!f.from || day(a.at) >= f.from) && (!f.to || day(a.at) <= f.to)
    && (!q || (a.action + ' ' + a.detail + ' ' + (a.by ? Kit.nameOf(a.by) : '')).toLowerCase().includes(q))).slice().reverse();
}
function mailRows() { const q = f.q.trim().toLowerCase(); return (D().mailLog || []).filter(m => !q || (m.to + ' ' + m.subject + ' ' + m.kind).toLowerCase().includes(q)).slice().reverse(); }

function listHtml() {
  if (f.tab === 'mail') {
    const rows = mailRows(); return `<p class="note" style="margin:0 0 8px">${rows.length} email${rows.length === 1 ? '' : 's'} (last 300 kept in view)</p>` + Kit.table([
      { h: 'When', v: m => esc(Kit.when(m.at)) }, { h: 'To', v: m => esc(m.to) }, { h: 'Subject', v: m => esc(m.subject) }, { h: 'Kind', v: m => esc(m.kind || '') },
      { h: 'Result', v: m => Kit.tag(m.status, m.status === 'sent' ? 't-ok' : m.status === 'failed' ? 't-no' : 't-warn') + (m.err ? `<div class="mute" style="font-size:12px">${esc(m.err)}</div>` : '') }], rows.slice(0, 500), { empty: 'No emails yet.' });
  }
  const rows = auditRows();
  return `<p class="note" style="margin:0 0 8px">${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}${rows.length > 500 ? ' (newest 500 shown, download for all)' : ''}</p>` + Kit.table([
    { h: 'When', v: a => esc(Kit.when(a.at)) }, { h: 'Who', v: a => (a.by ? esc(Kit.nameOf(a.by)) : '<span class="mute">System or signed out</span>') },
    { h: 'What', v: a => `<span class="strong">${esc(a.action)}</span>` }, { h: 'Details', v: a => esc(a.detail || '') }], rows.slice(0, 500), { empty: 'Nothing matches.' });
}
function render(d) {
  const pane = document.getElementById('p-audit'), people = Kit.allUsers(true);
  pane.innerHTML = `<div class="card"><div class="toolbar"><div><h2 style="margin:0">Audit trail</h2><p style="margin:2px 0 0">Every important change, sign-in and email, kept for the retention period you set.</p></div><div class="btnrow"><button type="button" class="sec sm" data-act="csv">Download</button></div></div>
    ${Kit.subtabs([['audit', 'Audit trail'], ['logins', 'Sign-in history'], ['mail', 'Email log']], f.tab, 'tab')}
    <div class="filters" style="margin-bottom:10px"><div><label>Search</label><input data-f="q" type="search" value="${esc(f.q)}" placeholder="Action, detail or person"></div>
      ${f.tab !== 'mail' ? `<div><label>Person</label><select data-f="who">${Kit.opts(Kit.peopleOpts(people, 'Anyone'), f.who)}</select></div><div><label>From</label><input data-f="from" type="date" value="${esc(f.from)}"></div><div><label>To</label><input data-f="to" type="date" value="${esc(f.to)}"></div>` : ''}</div>
    <div id="auList">${listHtml()}</div></div>`;
  if (!pane.__b) {
    pane.__b = true;
    const refresh = e => { const k = e.target.getAttribute && e.target.getAttribute('data-f'); if (!k) return; f[k] = e.target.value; document.getElementById('auList').innerHTML = listHtml(); };
    pane.addEventListener('input', refresh); pane.addEventListener('change', refresh);
    UI.actions(pane, {
      tab: t => { f.tab = t; render(D()); },
      csv: () => {
        if (f.tab === 'mail') Kit.download('email-log.csv', Kit.toCsv([['When', 'To', 'Subject', 'Kind', 'Result', 'Error']].concat(mailRows().map(m => [new Date(m.at).toISOString(), m.to, m.subject, m.kind || '', m.status, m.err || '']))), 'text/csv;charset=utf-8');
        else Kit.download(f.tab === 'logins' ? 'sign-in-history.csv' : 'audit-trail.csv', Kit.toCsv([['When', 'Who', 'Action', 'Details']].concat(auditRows().map(a => [new Date(a.at).toISOString(), a.by ? Kit.nameOf(a.by) : '', a.action, a.detail || '']))), 'text/csv;charset=utf-8');
      },
    });
  }
}

App.registerRoute('audit', { render: d => d && d.auth && render(d) });
