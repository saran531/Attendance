/* pages/data.js — backups, restore, seed templates and the erase operation. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

const D = () => App.D;
const S = () => D().settings || {};
let tab = 'backup';
let restoreDoc = null, restoreName = '', restoreMeta = null;
let seeds = null, seedsBusy = false;

const backupCard = () => `<div class="card"><div class="sec-head"><h2>Download a backup</h2><div class="btnrow"><button type="button" class="pri sm" data-act="downloadSqlite">Download SQLite (.db)</button><button type="button" class="sec sm" data-act="downloadBackup">Download JSON</button></div></div>
  <p class="note" style="margin:0 0 8px">The file contains every person, attendance record, request, policy and log. Treat it as confidential. The server also writes an encrypted nightly backup and one before every restore or erase.</p>
  <div class="kv"><dt>Organisation</dt><dd>${esc(S().org || '')}</dd><dt>People</dt><dd>${esc(String(Kit.allUsers(true).length))}</dd><dt>Time zone</dt><dd>${esc(S().tz || '')}</dd></div>
  <p class="note" style="margin:10px 0 0">On-server backups are stored in the configured backup directory (<span class="code">DATA_DIR/backups</span>) encrypted with <span class="code">BACKUP_PASSPHRASE</span>. Local backups alone are <b>not</b> off-server backups — copy them to external/off-site storage regularly and store the passphrase separately.</p></div>`;

function restoreCard() {
  return `<div class="card" style="margin-top:16px"><h2>Restore from a file</h2>
    <div class="banner-inline bad"><b>Restore replaces the live database.</b> Everyone is signed out. The server keeps a copy of the current data before restoring.</div>
    <div class="form-grid" style="margin-top:12px"><div class="span2"><label>Backup file</label><input type="file" id="restoreFile" accept="application/json,.json"></div></div>
    ${restoreDoc ? `<div class="banner-inline" style="margin-top:10px"><b>${esc(restoreName)}</b><br>${esc(restoreMeta)}</div>
      <div class="form-grid" style="margin-top:10px"><div class="span2"><label>Type RESTORE to confirm</label><input id="restoreConfirm" autocomplete="off" placeholder="RESTORE"></div></div>
      <div class="btnrow" style="margin-top:10px"><button type="button" class="no" data-act="restoreGo">Restore this backup</button><button type="button" class="sec" data-act="restoreClear">Choose another</button></div>` : '<p class="note" style="margin:10px 0 0">Choose a JSON backup exported from this product.</p>'}
  </div>`;
}

function templatesCard() {
  let body;
  if (seeds === null) body = `<p class="note" style="margin:0">Ready-made lists for leave types and holidays. You can edit everything after loading.</p><div class="btnrow" style="margin-top:10px"><button type="button" class="pri" data-act="loadSeeds"${seedsBusy ? ' disabled' : ''}>${seedsBusy ? 'Loading…' : 'Browse templates'}</button></div>`;
  else if (!seeds.length) body = Kit.empty('No templates are installed on this server.');
  else body = Kit.table([
    { h: 'Template', v: s => `<span class="strong">${esc(s.title || s.name)}</span><div class="note">${esc(s.name)}</div>` },
    { h: 'Type', v: s => esc(s.type || '') },
    { h: 'Notes', v: s => esc(s.note || '') },
    { h: '', v: s => `<button type="button" class="link sm" data-act="seedApply" data-arg="${esc(s.name)}">Apply</button>` }
  ], seeds, { empty: 'No templates are installed on this server.' });
  return `<div class="card"><div class="sec-head"><h2>Ready-made templates</h2>${seeds !== null ? '<button type="button" class="link sm" data-act="loadSeeds">Refresh</button>' : ''}</div>${body}</div>`;
}

function eraseCard() {
  return `<div class="card"><h2>Erase all data</h2>
    <div class="banner-inline bad"><b>This cannot be undone from the browser.</b> Every person, record and setting is removed. Download a backup first. The server writes a safety copy before erasing.</div>
    <div class="form-grid" style="margin-top:12px"><div class="span2"><label>Type ERASE to confirm</label><input id="eraseConfirm" autocomplete="off" placeholder="ERASE"></div></div>
    <div class="btnrow" style="margin-top:10px"><button type="button" class="no" data-act="eraseGo">Erase everything</button></div></div>`;
}

let healthData = null, healthBusy = false;
const hBytes = n => { n = +n || 0; return n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B'; };
function healthCard() {
  const inner = !healthData ? '<p class="note" style="margin:0">Reading system health…</p>' : (() => {
    const x = healthData, m = x.mail || {}, jobs = x.lastJobs || [];
    return `<div class="stats" style="margin-bottom:10px">
      <div class="tile"><b>${esc(x.version || '')}</b><span>Version</span><small>Node ${esc(x.node || '')}</small></div>
      <div class="tile"><b>${esc((x.uptimeHours || 0) + ' h')}</b><span>Uptime</span></div>
      <div class="tile"><b>${esc((x.memoryMB || 0) + ' MB')}</b><span>Memory</span></div>
      <div class="tile"><b>${esc(hBytes((x.dbMB || 0) * 1048576))}</b><span>Database</span><small>${esc((x.people || 0) + ' people · ' + (x.records || 0) + ' records')}</small></div>
      <div class="tile"><b>${esc(m.sent24h || 0)}</b><span>Mail sent (24 h)</span><small>${esc((m.failed24h || 0) + ' failed · ' + (m.notSent24h || 0) + ' not sent')}</small></div>
      <div class="tile"><b>${esc(String((x.backups || []).length))}</b><span>Backups</span><small>${x.encryptedBackups ? 'Encrypted at rest' : 'Passphrase missing'}</small></div></div>
      ${jobs.length ? `<p class="note" style="margin:0">Last jobs: ${jobs.slice(0, 5).map(j => esc(j.job) + ' (' + esc(Kit.when(j.at)) + ')').join(' · ')}</p>` : '<p class="note" style="margin:0">No scheduled jobs have run in this process yet.</p>'}`;
  })();
  return `<div class="card" style="margin-top:16px"><div class="sec-head"><h2>System health</h2><button type="button" class="sec sm" data-act="healthRefresh">Refresh</button></div>${inner}</div>`;
}
async function loadHealth() {
  if (healthBusy) return; healthBusy = true;
  try { const res = await Kit.act('health'); if (Kit.ok(res)) healthData = res.data || null; } catch (e) { /* card keeps its loading note */ }
  healthBusy = false; render(D());
}
function render(d) {
  const pane = document.getElementById('p-data');
  if (!pane) return;
  const tabs = [['backup', 'Backup & restore'], ['templates', 'Templates'], ['erase', 'Erase']];
  if (!tabs.some(t => t[0] === tab)) tab = 'backup';
  const body = tab === 'templates' ? templatesCard() : tab === 'erase' ? eraseCard() : backupCard() + restoreCard();
  pane.innerHTML = `<div class="card" style="padding-bottom:6px"><div class="sec-head"><h2>Backup and system health</h2><span class="note">Only full administrators can restore or erase.</span></div>${Kit.subtabs(tabs, tab, 'tab')}</div>${body}${tab === 'backup' ? healthCard() : ''}`;
  bind(pane);
  if (tab === 'backup' && !healthData && !healthBusy) loadHealth();
}

async function pickRestore(file) {
  if (!file) return;
  try {
    const text = await Kit.readFile(file);
    const doc = JSON.parse(text);
    if (!doc || typeof doc !== 'object' || !doc.users || !doc.settings) throw new Error('That file is not a valid backup. It needs users and settings.');
    const people = Array.isArray(doc.users) ? doc.users.length : Object.keys(doc.users).length;
    restoreDoc = doc; restoreName = file.name; restoreMeta = `${people} people · ${doc.settings.org || 'no organisation'} · schema ${doc.v || '?'}`;
    render(D());
  } catch (e) {
    restoreDoc = null; restoreMeta = null; render(D());
    UI.msg('pageMsg', e.message || 'That file is not a valid JSON backup.', 'err');
  }
}

async function loadSeeds() {
  if (seedsBusy) return;
  seedsBusy = true; render(D());
  try {
    const res = await Kit.act('seedList');
    if (Kit.ok(res)) { seeds = res.data || []; }
  } finally { seedsBusy = false; render(D()); }
}

async function restoreGo() {
  if (!restoreDoc) return;
  const typed = (document.getElementById('restoreConfirm') || {}).value || '';
  if (typed !== 'RESTORE') { UI.msg('pageMsg', 'Type RESTORE to confirm.', 'err'); return; }
  if (!(await Kit.confirm('Restore backup', `Replace all live data with ${restoreName}? Everyone will be signed out.`, 'Restore'))) return;
  const res = await Kit.act('restore', { data: restoreDoc });
  if (Kit.ok(res) && res.signout) { UI.msg('pageMsg', 'Restored. Reloading to sign in again.', 'ok'); setTimeout(() => { location.hash = '#signin'; location.reload(); }, 500); }
}

async function eraseGo() {
  const typed = (document.getElementById('eraseConfirm') || {}).value || '';
  if (typed !== 'ERASE') { UI.msg('pageMsg', 'Type ERASE to confirm.', 'err'); return; }
  if (!(await Kit.confirm('Erase all data', 'This removes everyone and everything. A safety copy is written on the server. Continue?', 'Erase'))) return;
  const res = await Kit.act('wipe', { confirm: 'ERASE' });
  if (Kit.ok(res) && res.signout) { UI.msg('pageMsg', 'Data erased. Reloading.', 'ok'); setTimeout(() => { location.hash = '#signin'; location.reload(); }, 500); }
}

async function applySeed(name) {
  const s = (seeds || []).find(x => x.name === name); if (!s) return;
  let replace = false;
  if (s.type === 'leaveTypes' && App.C.ltypes().length) {
    replace = await Kit.confirm('Replace leave types', 'Leave types already exist. Replace them with the template? Balances and existing requests will use the new names.', 'Replace');
    if (!replace) return;
  }
  const res = await Kit.act('seedApply', { name, replace });
  if (Kit.ok(res) && s.type === 'leaveTypes') seeds = null;
}

function bind(pane) {
  if (!pane.__b) {
    pane.__b = true;
    pane.addEventListener('change', e => { if (e.target.id === 'restoreFile') pickRestore(e.target.files[0]); });
    UI.actions(pane, {
      tab: t => { tab = t; render(D()); },
      downloadBackup: () => { location.href = '/api/backup'; },
      downloadSqlite: () => { location.href = '/api/backup?format=sqlite'; },
    healthRefresh: () => { healthData = null; loadHealth(); },
      restoreGo, restoreClear: () => { restoreDoc = null; restoreMeta = null; restoreName = ''; render(D()); },
      loadSeeds,
      seedApply: name => applySeed(name),
      eraseGo
    });
  }
}

App.registerRoute('data', { render: d => d && d.auth && render(d) });
