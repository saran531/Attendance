/* pages/health.js — runtime, database, mail, backup and delivery health for administrators. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

const D = () => App.D;
let data = null, busy = false, lastError = '';

const bytes = n => {
  n = +n || 0;
  if (n >= 1048576) return (n / 1048576).toFixed(2) + ' MB';
  if (n >= 1024) return Math.round(n / 1024) + ' KB';
  return n + ' B';
};

async function load() {
  if (busy) return;
  busy = true; lastError = '';
  try {
    const res = await Kit.act('health');
    if (Kit.ok(res)) data = res.data || null; else lastError = res.error || 'Could not read system health.';
  } catch (e) { lastError = e.error || e.message || 'Could not read system health.'; }
  finally { busy = false; render(D()); }
}

function stat(label, value, note) {
  return `<div class="tile"><b>${esc(value)}</b><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ''}</div>`;
}

function render(d) {
  const pane = document.getElementById('p-health');
  if (!pane) return;
  if (!data) {
    pane.innerHTML = `<div class="card"><div class="sec-head"><h2>System health</h2><button type="button" class="pri sm" data-act="refresh"${busy ? ' disabled' : ''}>${busy ? 'Checking…' : 'Run checks'}</button></div>
      ${lastError ? `<div class="banner-inline bad">${esc(lastError)}</div>` : '<p class="note" style="margin:0">Reading version, storage, mail and scheduled jobs from the server…</p>'}
      <div class="spinner-row"${busy ? '' : ' hidden'}><span class="spinner"></span> Checking</div></div>`;
    bind(pane);
    if (!busy && !lastError && !data) load();
    return;
  }
  const m = data.mail || {}, backups = data.backups || [], jobs = data.lastJobs || [], hooks = data.webhooks || [];
  pane.innerHTML = `<div class="sec-head"><h2>System health</h2><button type="button" class="sec sm" data-act="refresh">Refresh</button></div>
    <div class="stats">
      ${stat('Version', data.version || '', `Node ${data.node || ''}`)}
      ${stat('Uptime', (data.uptimeHours || 0) + ' h', 'Since last restart')}
      ${stat('Memory', (data.memoryMB || 0) + ' MB', 'Server process')}
      ${stat('Database', bytes((data.dbMB || 0) * 1048576), `${data.people || 0} people · ${data.records || 0} records`)}
      ${stat('Mail (24 h)', String((m.sent24h || 0)), `${m.failed24h || 0} failed · ${m.notSent24h || 0} not sent`)}
      ${stat('Backups', String(backups.length), data.encryptedBackups ? 'Encrypted at rest' : 'Plain JSON')}
    </div>
    <div class="grid" style="margin-top:16px">
      <div class="card"><h2>Runtime</h2><div class="kv">
        <dt>Product version</dt><dd>${esc(data.version || '')}</dd>
        <dt>Node.js</dt><dd>${esc(data.node || '')}</dd>
        <dt>Database engine</dt><dd>${esc(data.dbEngine || 'MongoDB')}${data.dbName ? ` (${esc(data.dbName)})` : ''}</dd>
        <dt>Database status</dt><dd>${data.dbOk === false ? Kit.tag('Disconnected', 't-no') : Kit.tag('Connected', 't-ok')}</dd>
        <dt>Transactions</dt><dd>${data.dbTransactions ? 'Enabled (Replica Set / Atlas)' : 'Standalone'}</dd>
        <dt>Uptime</dt><dd>${esc(String(data.uptimeHours || 0))} hours</dd>
        <dt>Memory</dt><dd>${esc(String(data.memoryMB || 0))} MB</dd>
        <dt>Database size</dt><dd>${esc(bytes((data.dbMB || 0) * 1048576))}</dd>
        <dt>People</dt><dd>${esc(String(data.people || 0))}</dd>
        <dt>Attendance records</dt><dd>${esc(String(data.records || 0))}</dd>
        <dt>Encrypted backups</dt><dd>${data.encryptedBackups ? 'Yes' : 'No'}</dd>
      </div></div>
      <div class="card"><h2>Mail</h2><div class="kv">
        <dt>Status</dt><dd>${m.ready ? Kit.tag('Ready', 't-ok') : Kit.tag('Not configured', 't-warn')}</dd>
        <dt>Sent (24 h)</dt><dd>${esc(String(m.sent24h || 0))}</dd>
        <dt>Failed (24 h)</dt><dd>${esc(String(m.failed24h || 0))}</dd>
        <dt>Not sent (24 h)</dt><dd>${esc(String(m.notSent24h || 0))}</dd>
      </div><p class="note" style="margin:10px 0 0">If mail is not configured, in-app notifications and the inbox still work.</p></div>
    </div>
    <div class="card" style="margin-top:16px"><h2>Recent backups</h2>
      ${Kit.table([
        { h: 'File', v: b => `<span class="code">${esc(b.name)}</span>` },
        { h: 'Size', cls: 'n', v: b => esc(bytes(b.size)) }
      ], backups, { empty: 'No backups found yet. The nightly job creates the first one.' })}
      <p class="note" style="margin:10px 0 0">Backups are written by the server. Use Data & backups to download or restore.</p></div>
    <div class="grid" style="margin-top:16px">
      <div class="card"><h2>Scheduled jobs</h2>
        ${Kit.table([
          { h: 'Job', v: j => `<span class="strong">${esc(j.job)}</span>` },
          { h: 'Last ran', v: j => esc(Kit.when(j.at)) }
        ], jobs, { empty: 'No jobs have run in this process yet.' })}</div>
      <div class="card"><h2>Webhook deliveries</h2>
        ${Kit.table([
          { h: 'When', v: h => esc(Kit.when(h.at)) },
          { h: 'Event', v: h => esc(h.event || '') },
          { h: 'Result', v: h => h.err ? Kit.tag(h.err, 't-no') : Kit.tag('HTTP ' + (h.status || '?'), 't-ok') }
        ], hooks.slice().reverse(), { empty: 'No webhook deliveries yet.' })}</div>
    </div>`;
  bind(pane);
}

function bind(pane) {
  if (pane.__b) return;
  pane.__b = true;
  UI.actions(pane, { refresh: () => load() });
}

App.registerRoute('health', { render: d => d && d.auth && render(d) });
