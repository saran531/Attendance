/* pages/org.js — organisation details, companies, locations (time zones), departments and the reporting structure. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

/* The main Organisation page has every tab. Locations and Departments are the same screens opened on one tab. */
const CTX = {};
const ONLY = { 'p-adm-locations': 'locations', 'p-adm-departments': 'departments' };
const ctxOf = id => (CTX[id] = CTX[id] || { tab: 'locations' });
const D = () => App.D;
const S = () => D().settings || {};

const zones = () => { try { return Intl.supportedValuesOf('timeZone'); } catch (e) { return ['UTC', 'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Australia/Sydney']; } };
const companyName = id => { const c = (S().companies || []).find(x => x.id === id); return c ? c.name : ''; };
const branchName = id => { const b = (S().branches || []).find(x => x.id === id); return b ? b.name : ''; };
const canOrg = () => Kit.has('org.manage');
const canDept = () => Kit.has('departments.manage') || Kit.has('org.manage');

/* ---------- tabs */
function locationsCard() {
  const locs = S().locs || {}, names = Object.keys(locs), people = Kit.allUsers(true);
  return `<div class="card"><div class="sec-head"><h2>Locations and time zones</h2>${canOrg() ? '<button type="button" class="pri sm" data-act="locAdd">Add location</button>' : ''}</div>
    <p class="note" style="margin:0 0 8px">Shifts and attendance times follow the time zone of each person's location.</p>
    ${Kit.table([
      { h: 'Location', v: n => `<span class="strong">${esc(n)}</span>` }, { h: 'Time zone', v: n => esc(locs[n].tz) },
      { h: 'Company', v: n => esc(companyName(locs[n].company) || '\u2013') }, { h: 'Branch', v: n => esc(branchName(locs[n].branch) || '\u2013') }, { h: 'Start time', v: n => esc(locs[n].start || 'Org default') },
      { h: 'Grace (min)', cls: 'n', v: n => (locs[n].grace == null ? 'Org default' : esc(locs[n].grace)) }, { h: 'People', cls: 'n', v: n => people.filter(u => u.region === n && u.active !== false).length },
      { h: '', v: n => (canOrg() ? `<span class="stack-btn"><button type="button" class="link sm" data-act="locEdit" data-arg="${esc(n)}">Edit</button><button type="button" class="link sm" data-act="locDel" data-arg="${esc(n)}">Remove</button></span>` : '') },
    ], names, { empty: 'No locations yet.' })}</div>`;
}
function companiesCard() {
  const list = S().companies || [], locs = S().locs || {};
  return `<div class="card"><div class="sec-head"><h2>Companies and branches</h2>${canOrg() ? '<button type="button" class="sec sm" data-act="coAdd">Add company</button>' : ''}</div>
    <p class="note" style="margin:0 0 8px">Group locations under a company. HR in one company only sees that company's people.</p>
    ${Kit.table([{ h: 'Company', v: c => `<span class="strong">${esc(c.name)}</span>` }, { h: 'Locations', v: c => esc(Object.keys(locs).filter(n => locs[n].company === c.id).join(', ') || '\u2013') },
      { h: '', v: c => (canOrg() ? `<span class="stack-btn"><button type="button" class="link sm" data-act="coEdit" data-arg="${esc(c.id)}">Rename</button><button type="button" class="link sm" data-act="coDel" data-arg="${esc(c.id)}">Remove</button></span>` : '') }], list, { empty: 'No companies. Add one if you run more than one legal entity.' })}</div>`;
}
function branchesCard() {
  const list = S().branches || [], locs = S().locs || {};
  return `<div class="card" style="margin-top:16px"><div class="sec-head"><h2>Branches</h2>${canOrg() ? '<button type="button" class="sec sm" data-act="branchAdd">Add branch</button>' : ''}</div>
    <p class="note" style="margin:0 0 8px">A branch groups locations within a company (for example a city or campus). Assign each location to a branch when you edit it.</p>
    ${Kit.table([{ h: 'Branch', v: b => `<span class="strong">${esc(b.name)}</span>` }, { h: 'Company', v: b => esc(companyName(b.company) || '\u2013') }, { h: 'Locations', v: b => esc(Object.keys(locs).filter(n => locs[n].branch === b.id).join(', ') || '\u2013') },
      { h: '', v: b => (canOrg() ? `<span class="stack-btn"><button type="button" class="link sm" data-act="branchEdit" data-arg="${esc(b.id)}">Edit</button><button type="button" class="link sm" data-act="branchDel" data-arg="${esc(b.id)}">Remove</button></span>` : '') }], list, { empty: 'No branches. Add one if you group locations by city or campus.' })}</div>`;
}
function branchDialog(old) {
  const b = old || { name: '', company: '' };
  Kit.modal(old ? 'Edit branch' : 'Add branch', `<div class="form-grid">
    ${Kit.input('name', 'Branch name', b.name, 'required maxlength="60"')}
    ${Kit.select('company', 'Company', [['', 'None']].concat((S().companies || []).map(c => [c.id, c.name])), b.company)}
  </div>`, { submit: old ? 'Save branch' : 'Add branch', onSubmit: v => Kit.send('branchSave', { id: old ? old.id : '', name: v.name, company: v.company }) });
}
function orgCard() {
  const s = S();
  return `<form class="card" id="orgForm" novalidate><h2>Organisation</h2><div class="form-grid">
    ${Kit.input('org', 'Organisation name', s.org, canOrg() ? '' : 'disabled')}${Kit.select('tz', 'Default time zone', zones(), s.tz, canOrg() ? '' : 'disabled')}
    ${Kit.field('Logo (PNG or JPEG, small)', `<input type="file" id="orgLogo" accept="image/png,image/jpeg" ${canOrg() ? '' : 'disabled'}>`)}
    <div>${s.logo ? `<label>Current logo</label><img src="${esc(s.logo)}" alt="" style="max-height:44px"> <button type="button" class="link sm" data-act="logoClear">Remove</button>` : ''}</div></div>
    ${canOrg() ? '<div class="btnrow" style="margin-top:12px"><button type="submit" class="pri">Save</button></div>' : ''}<div id="orgMsg" class="msg" hidden></div></form>`;
}
function deptCard() {
  const info = S().deptInfo || {}, people = Kit.allUsers();
  return `<div class="card"><div class="sec-head"><h2>Departments</h2>${canDept() ? '<button type="button" class="pri sm" data-act="deptAdd">Add department</button>' : ''}</div>
    ${Kit.table([
      { h: 'Department', v: n => `<span class="strong">${esc(n)}</span>` },
      { h: 'Head', v: n => esc(info[n] && info[n].head ? Kit.nameOf(info[n].head) : '\u2013') },
      { h: 'Part of', v: n => esc((info[n] && info[n].parent) || '\u2013') },
      { h: 'People', cls: 'n', v: n => people.filter(u => u.dept === n).length },
      { h: '', v: n => (canDept() ? `<span class="stack-btn"><button type="button" class="link sm" data-act="deptEdit" data-arg="${esc(n)}">Edit</button><button type="button" class="link sm" data-act="deptDel" data-arg="${esc(n)}">Remove</button></span>` : '') },
    ], Kit.depts(), { empty: 'No departments yet.' })}</div>`;
}
function chartCard() {
  const people = Kit.allUsers(), byMgr = {}; people.forEach(u => { (byMgr[u.manager || ''] = byMgr[u.manager || ''] || []).push(u); });
  const ids = new Set(people.map(u => u.id)), roots = people.filter(u => !u.manager || !ids.has(u.manager));
  const node = (u, depth) => `<li><div><button type="button" class="link" data-act="open" data-arg="${esc(u.id)}">${esc(u.name)}</button><span class="mute">${esc([u.title, u.dept].filter(Boolean).join(' \u00b7 '))}</span>${(byMgr[u.id] || []).length ? Kit.tag((byMgr[u.id] || []).length + ' report' + ((byMgr[u.id] || []).length === 1 ? '' : 's'), 't-blue') : ''}</div>${depth < 8 && (byMgr[u.id] || []).length ? `<ul>${byMgr[u.id].map(c => node(c, depth + 1)).join('')}</ul>` : ''}</li>`;
  const info = S().deptInfo || {}, kids = {}; Kit.depts().forEach(d => { const p = (info[d] || {}).parent || ''; (kids[p] = kids[p] || []).push(d); });
  const dnode = (d, depth) => `<li><div><span class="strong">${esc(d)}</span><span class="mute">${esc((info[d] || {}).head ? 'Head: ' + Kit.nameOf(info[d].head) : '')}</span></div>${depth < 8 && (kids[d] || []).length ? `<ul>${kids[d].map(k => dnode(k, depth + 1)).join('')}</ul>` : ''}</li>`;
  const droots = Kit.depts().filter(d => !(info[d] || {}).parent || !Kit.depts().includes(info[d].parent));
  return `<div class="grid"><div class="card"><h2>Reporting structure</h2>${roots.length ? `<ul class="tree">${roots.map(u => node(u, 0)).join('')}</ul>` : Kit.empty('No people yet.')}</div>
    <div class="card"><h2>Department hierarchy</h2>${droots.length ? `<ul class="tree">${droots.map(d => dnode(d, 0)).join('')}</ul>` : Kit.empty('No departments yet.')}</div></div>`;
}

function render(d, id) {
  id = id || 'p-org';
  const pane = document.getElementById(id), cx = ctxOf(id), only = ONLY[id];
  if (!pane) return;
  const tabs = [['locations', 'Locations'], ['company', 'Organisation']].concat(canDept() ? [['departments', 'Departments']] : []).concat([['chart', 'Org chart']]);
  if (only) cx.tab = only;
  if (!tabs.some(t => t[0] === cx.tab)) cx.tab = tabs[0][0];
  const tab = cx.tab;
  const body = tab === 'locations' ? locationsCard() : tab === 'company' ? orgCard() + companiesCard() + branchesCard() : tab === 'departments' ? deptCard() : chartCard();
  const heading = only ? `<div class="card" style="padding-bottom:6px"><h2 style="margin-bottom:4px">${esc((tabs.find(t => t[0] === tab) || [0, 'Organisation'])[1])}</h2></div>`
    : `<div class="card" style="padding-bottom:6px"><h2 style="margin-bottom:4px">Organisation</h2>${Kit.subtabs(tabs, tab, 'tab')}</div>`;
  pane.innerHTML = heading + body;
  bind(pane);
}

/* ---------- dialogs */
function locDialog(oldName) {
  const l = oldName ? S().locs[oldName] : { tz: S().tz, start: '', grace: null, company: '' };
  Kit.modal(oldName ? 'Edit location' : 'Add location', `<div class="form-grid">
    ${Kit.input('name', 'Name', oldName || '', 'required')}${Kit.select('tz', 'Time zone', zones(), l.tz)}
    ${Kit.select('company', 'Company', [['', 'None']].concat((S().companies || []).map(c => [c.id, c.name])), l.company)}
    ${Kit.select('branch', 'Branch', [['', 'None']].concat((S().branches || []).map(b => [b.id, b.name])), l.branch || '')}
    ${Kit.input('start', 'Start time (optional)', l.start, 'type="time"')}${Kit.input('grace', 'Grace minutes (optional)', l.grace == null ? '' : l.grace, 'type="number" min="0" max="120"')}</div>
    <p class="note" style="margin:0">Leave start time and grace empty to use the organisation defaults.</p>`,
  { onSubmit: v => Kit.send('locSave', { name: v.name, oldName: oldName || '', tz: v.tz, company: v.company, branch: v.branch, start: v.start, grace: v.grace }) });
}
function deptDialog(old) {
  const info = old ? (S().deptInfo || {})[old] || {} : {}, others = Kit.depts().filter(x => x !== old);
  Kit.modal(old ? 'Edit department' : 'Add department', `<div class="form-grid">${Kit.input('name', 'Name', old || '', 'required')}
    ${Kit.select('head', 'Department head', Kit.peopleOpts(Kit.allUsers(), 'None'), info.head || '')}
    ${Kit.select('parent', 'Part of', [['', 'Top level']].concat(others), info.parent || '')}</div>`,
  { onSubmit: v => Kit.send('deptSave', { name: v.name, old: old || '', head: v.head, parent: v.parent }) });
}

function bind(pane) {
  if (pane.__b) return; pane.__b = true;
  pane.addEventListener('submit', async e => {
    e.preventDefault(); if (e.target.id !== 'orgForm') return; const v = Kit.read(e.target);
    await Kit.act('settings', { patch: { org: v.org, tz: v.tz } }, { msgId: 'orgMsg' });
  });
  pane.addEventListener('change', e => {
    if (e.target.id !== 'orgLogo') return; const f = e.target.files[0]; if (!f) return;
    if (f.size > 80000) { UI.msg('orgMsg', 'Pick an image under 80 KB.', 'err'); return; }
    const r = new FileReader(); r.onload = () => Kit.act('settings', { patch: { logo: String(r.result) } }, { msgId: 'orgMsg' }); r.readAsDataURL(f);
  });
  UI.actions(pane, {
    tab: t => { ctxOf(pane.id).tab = t; render(D(), pane.id); },
    open: id => App.go('person', { id }),
    logoClear: () => Kit.act('settings', { patch: { logo: '' } }),
    locAdd: () => locDialog(''), locEdit: n => locDialog(n),
    locDel: async n => { if (await Kit.confirm('Remove location', `Remove ${n}? This only works when nobody is assigned to it.`, 'Remove')) Kit.act('locDel', { name: n }); },
    coAdd: () => Kit.modal('Add company', Kit.input('name', 'Company name', '', 'required'), { onSubmit: v => Kit.send('companySave', { name: v.name }) }),
    coEdit: id => { const c = (S().companies || []).find(x => x.id === id); Kit.modal('Rename company', Kit.input('name', 'Company name', c.name, 'required'), { onSubmit: v => Kit.send('companySave', { id, name: v.name }) }); },
    coDel: async id => { if (await Kit.confirm('Remove company', 'Remove this company? Its locations must be moved first.', 'Remove')) Kit.act('companyDel', { id }); },
    branchAdd: () => branchDialog(null),
    branchEdit: id => { const b = (S().branches || []).find(x => x.id === id); if (b) branchDialog(b); },
    branchDel: async id => { const b = (S().branches || []).find(x => x.id === id); if (await Kit.confirm('Remove branch', `Remove ${b ? b.name : 'this branch'}? Its locations must be moved first.`, 'Remove')) Kit.act('branchDel', { id }); },
    deptAdd: () => deptDialog(''), deptEdit: n => deptDialog(n),
    deptDel: async n => { if (await Kit.confirm('Remove department', `Remove ${n}? Nobody can be assigned to it.`, 'Remove')) Kit.act('deptDel', { name: n }); },
  });
}

window.Pages = window.Pages || {};
window.Pages.renderOrg = render;

App.registerRoute('org', { render: d => d && d.auth && render(d, 'p-org') });
App.registerRoute('adm-locations', { render: d => d && d.auth && render(d, 'p-adm-locations') });
App.registerRoute('adm-departments', { render: d => d && d.auth && render(d, 'p-adm-departments') });
