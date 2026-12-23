/* pages/admin.js — administrator home: system overview, built-in role matrix and the custom role builder. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

const D = () => App.D;
/* The main Admin page has an overview and a roles tab. Roles & permissions is the same screen opened on the roles tab. */
const CTX = {};
const ONLY = { 'p-adm-roles': 'roles' };
const ctxOf = id => (CTX[id] = CTX[id] || { tab: 'overview' });

const S = () => D().settings || {};
const MODE = {
  twoFactor: { off: 'Off', admins: 'Administrators only', all: 'Everyone' },
  ipMode: { off: 'Not checked', record: 'Record only', require: 'Required' },
  deviceMode: { off: 'Not checked', record: 'Record only', require: 'Approval required' },
  geo: { off: 'Not checked', record: 'Record only', require: 'Required' },
  selfie: { off: 'Off', ask: 'Optional', require: 'Required' },
  kioskRestrict: { off: 'Open', ip: 'Office network only', device: 'Enrolled kiosk only' }
};
const mode = (key, val) => (MODE[key] || {})[val] || val || '\u2013';
const people = () => Kit.allUsers(true);
const activePeople = () => people().filter(u => u.active !== false);
const customRoles = () => Object.values(D().roles || {}).sort((a, b) => a.name.localeCompare(b.name));
const builtin = () => D().builtinRoles || {};
const perms = () => Object.entries(D().allPerms || {}).sort((a, b) => a[1].localeCompare(b[1]));
const rolePeople = id => activePeople().filter(u => u.roleId === id).length;

function stat(label, value, note, route) {
  const inner = `<b>${esc(value)}</b><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ''}`;
  return route ? `<button type="button" class="tile link-tile" data-act="go" data-arg="${esc(route)}">${inner}</button>` : `<div class="tile">${inner}</div>`;
}

function overview(d) {
  const s = S(), users = people(), active = users.filter(u => u.active !== false);
  const admins = active.filter(u => u.role === 'admin');
  const keys = (d.apiKeys || []).length, hooks = (s.webhooks || []).length;
  const roles = customRoles().length;
  const warnings = [];
  if (s.twoFactor === 'off') warnings.push(['Two-step sign-in is off', 'Administrators can turn it on for themselves or for everyone.', 'security']);
  if (!s.pwComplex || +s.pwMin < 8) warnings.push(['Password policy can be stronger', 'Require at least 8 characters and a mix of letters and numbers.', 'security']);
  if (s.deviceMode === 'off' && s.ipMode === 'off' && s.geo === 'off') warnings.push(['Attendance checks are off', 'Device, IP and location checks are not recorded or required.', 'security']);
  if (!keys && !hooks) warnings.push(['No integrations configured', 'Create an API key or webhook when another system needs attendance data.', 'integrations']);
  const statusRows = [
    ['Two-step sign-in', mode('twoFactor', s.twoFactor), s.twoFactor === 'off' ? 'warn' : 'ok'],
    ['Password policy', `${s.pwMin || 8}+ characters${s.pwComplex ? ', letters and numbers' : ''}`, (+s.pwMin >= 8 && s.pwComplex) ? 'ok' : 'warn'],
    ['Device checks', mode('deviceMode', s.deviceMode), s.deviceMode === 'off' ? 'warn' : 'ok'],
    ['IP checks', mode('ipMode', s.ipMode), s.ipMode === 'off' ? 'warn' : 'ok'],
    ['Location checks', mode('geo', s.geo), s.geo === 'off' ? 'warn' : 'ok'],
    ['Selfie checks', mode('selfie', s.selfie), s.selfie === 'off' ? 'warn' : 'ok'],
    ['Single sign-on', d.ssoOn ? 'Connected' : 'Not configured', d.ssoOn ? 'ok' : ''],
    ['API keys', String(keys), keys ? 'ok' : ''],
    ['Webhooks', String(hooks), hooks ? 'ok' : '']
  ];
  return `<div class="stats" style="margin-bottom:16px">
      ${stat('Active people', String(active.length), users.length - active.length ? `${users.length - active.length} inactive` : 'All active', 'people')}
      ${stat('Locations', String(Object.keys(s.locs || {}).length), `${(s.companies || []).length} companies`, 'org')}
      ${stat('Departments', String((s.depts || []).length), 'Organisation structure', 'org')}
      ${stat('Custom roles', String(roles), `${Object.keys(builtin()).length} built-in roles`, 'admin')}
      ${stat('API keys', String(keys), 'Read-only integration API', 'integrations')}
      ${stat('Webhooks', String(hooks), 'Outbound events', 'integrations')}
    </div>
    <div class="grid">
      <div class="card"><div class="sec-head"><h2>System posture</h2><button type="button" class="link sm" data-act="go" data-arg="security">Open security</button></div>
        <div class="kv" style="margin-top:8px">${statusRows.map(r => `<dt>${esc(r[0])}</dt><dd><span class="dot-status ${r[2]}"></span>${esc(r[1])}</dd>`).join('')}</div>
        <p class="note" style="margin:12px 0 0">Checks are evaluated when someone clocks in. Review the audit trail for what happened.</p>
      </div>
      <div class="card"><div class="sec-head"><h2>Administrators</h2><button type="button" class="link sm" data-act="go" data-arg="people">Add person</button></div>
        ${Kit.table([
          { h: 'Name', v: u => `<button type="button" class="link" data-act="open" data-arg="${esc(u.id)}">${esc(u.name)}</button>` },
          { h: 'Username', v: u => esc(u.username) },
          { h: 'Two-step', v: u => u.tfaOn ? Kit.tag('On', 't-ok') : Kit.tag('Off', 't-warn') },
          { h: 'Status', v: u => u.active === false ? Kit.tag('Inactive', 't-mute') : Kit.tag('Active', 't-ok') }
        ], admins, { empty: 'No active administrators. This should not happen.' })}
        <p class="note" style="margin:10px 0 0">Only full administrators can change other administrator accounts.</p>
      </div>
    </div>
    <div class="card" style="margin-top:16px"><div class="sec-head"><h2>Administration</h2><span class="note">Set up the organisation, security and data policies.</span></div>
      <div class="grid">
        ${[['Organisation', 'Companies, locations, departments and reporting lines.', 'org', 'building'],
          ['People', 'Add people, assign roles, reset access and offboard.', 'people', 'team'],
          ['Security', 'Password, sign-in, IP, device, location and retention rules.', 'security', 'shield'],
          ['Integrations', 'API keys, webhooks, kiosks, email and single sign-on.', 'integrations', 'plug'],
          ['Data and backups', 'Download a backup, restore, load templates or erase.', 'data', 'database'],
          ['System health', 'Version, memory, database size, jobs and deliveries.', 'health', 'activity'],
          ['Audit trail', 'Every approval, change and security event.', 'audit', 'shield'],
          ['Month-end payroll', 'Prepare, review, lock and export a period.', 'payroll', 'money']]
          .map(x => `<button type="button" class="tile link-tile" data-act="go" data-arg="${x[2]}"><span>${esc(x[0])}</span><small>${esc(x[1])}</small></button>`).join('')}
      </div>
    </div>
    ${warnings.length ? `<div class="card" style="margin-top:16px"><h2>Needs attention</h2>${warnings.map(w => `<div class="alert-row"><div><b>${esc(w[0])}</b><div class="note">${esc(w[1])}</div></div><button type="button" class="sec sm" data-act="go" data-arg="${esc(w[2])}">Review</button></div>`).join('')}</div>` : ''}`;
}

function matrix(d) {
  const all = perms(), custom = customRoles().slice(0, 4), roles = builtin();
  const cols = ['staff', 'manager', 'hr', 'admin'];
  const label = { staff: 'Employee', manager: 'Manager', hr: 'HR', admin: 'Admin' };
  const head = `<tr><th>Permission</th>${cols.map(c => `<th>${label[c]}</th>`).join('')}${custom.map(r => `<th>${esc(r.name)}</th>`).join('')}</tr>`;
  const body = all.map(([k, text]) => `<tr><td>${esc(text)}<div class="note">${esc(k)}</div></td>${cols.map(c => `<td>${(roles[c] || []).includes('*') || (roles[c] || []).includes(k) ? '\u2713' : ''}</td>`).join('')}${custom.map(r => `<td>${r.perms.includes(k) ? '\u2713' : ''}</td>`).join('')}</tr>`).join('');
  return `<div class="perm-matrix"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>${custom.length > 4 ? '<p class="note">Showing the first four custom roles. Edit a role to see all of its rights.</p>' : ''}`;
}

function rolesTab(d) {
  const custom = customRoles(), b = builtin(), s = S();
  return `<div class="card"><div class="sec-head"><h2>Custom roles</h2>${Kit.has('roles.manage') ? '<button type="button" class="pri sm" data-act="roleAdd">New role</button>' : ''}</div>
    <p class="note" style="margin:0 0 8px">A role combines a screen layout, a scope and individual permissions. Built-in roles always remain available.</p>
    ${Kit.table([
      { h: 'Role', v: r => `<span class="strong">${esc(r.name)}</span>` },
      { h: 'Layout', v: r => esc(Kit.ROLE[r.base] || r.base) },
      { h: 'Scope', v: r => esc({ self: 'Only themselves', team: 'Their team', company: 'Their company', all: 'Everyone' }[r.scope] || r.scope) },
      { h: 'Rights', cls: 'n', v: r => esc(String(r.perms.length)) },
      { h: 'People', cls: 'n', v: r => esc(String(rolePeople(r.id))) },
      { h: '', v: r => `<span class="stack-btn">${Kit.has('roles.manage') ? `<button type="button" class="link sm" data-act="roleEdit" data-arg="${esc(r.id)}">Edit</button><button type="button" class="link sm" data-act="roleDel" data-arg="${esc(r.id)}">Delete</button>` : ''}</span>` }
    ], custom, { empty: 'No custom roles yet. Create one when a team needs a narrower set of rights than a built-in role.' })}</div>
    <div class="card" style="margin-top:16px"><h2>Built-in roles</h2>
      ${Kit.table([
        { h: 'Role', v: k => `<span class="strong">${esc(Kit.ROLE[k] || k)}</span>` },
        { h: 'Scope', v: k => esc({ staff: 'Only themselves', manager: 'Their team', hr: 'Their company', admin: 'Everyone' }[k] || '') },
        { h: 'Rights', v: k => esc((b[k] || []).includes('*') ? 'Everything' : String((b[k] || []).length)) },
        { h: 'People', cls: 'n', v: k => esc(String(activePeople().filter(u => !u.roleId && (u.role || 'staff') === k).length)) }
      ], Object.keys(b), { empty: 'Built-in roles are not available for this account.' })}
      <p class="note" style="margin:10px 0 0">HR can run people, attendance and payroll preparation, but cannot change security, create administrators or restore backups.</p>
    </div>
    <div class="card" style="margin-top:16px"><div class="sec-head"><h2>Permission matrix</h2><span class="note">A tick means the role has the right.</span></div>${matrix(d)}</div>
    <div class="card" style="margin-top:16px"><h2>Security defaults</h2><div class="kv">
      <dt>Two-step sign-in</dt><dd>${esc(mode('twoFactor', s.twoFactor))}</dd>
      <dt>Password policy</dt><dd>${esc(`${s.pwMin || 8}+ characters${s.pwComplex ? ', letters and numbers' : ''}`)}</dd>
      <dt>Session lock</dt><dd>${esc(`${s.lockAfter || 5} failed attempts, ${s.lockMinutes || 5} minute lock`)}</dd>
      <dt>Attendance checks</dt><dd>${esc(`Device ${mode('deviceMode', s.deviceMode).toLowerCase()} · IP ${mode('ipMode', s.ipMode).toLowerCase()} · Location ${mode('geo', s.geo).toLowerCase()}`)}</dd>
    </div><div class="btnrow" style="margin-top:12px"><button type="button" class="sec" data-act="go" data-arg="security">Edit security settings</button><button type="button" class="sec" data-act="go" data-arg="data">Backups and data</button></div></div>`;
}

function render(d, id) {
  id = id || 'p-admin';
  const pane = document.getElementById(id), cx = ctxOf(id), only = ONLY[id];
  if (!pane) return;
  const tabs = [['overview', 'Overview'], ['roles', 'Roles & permissions']];
  if (only) cx.tab = only;
  if (!tabs.some(t => t[0] === cx.tab)) cx.tab = 'overview';
  const tab = cx.tab;
  pane.innerHTML = `<div class="card" style="padding-bottom:6px"><div class="sec-head"><h2>${tab === 'roles' ? 'Roles and permissions' : 'System overview'}</h2>
    <span class="note">${esc(S().org || '')} · ${esc(S().tz || '')}</span></div>${only ? '' : Kit.subtabs(tabs, tab, 'tab')}</div>
    ${tab === 'roles' ? rolesTab(d) : overview(d)}`;
  bind(pane);
}

function permChecks(selected) {
  return perms().map(([k, text]) => `<label class="ck"><input type="checkbox" name="perms[]" value="${esc(k)}"${selected.includes(k) ? ' checked' : ''}> ${esc(text)}</label>`).join('');
}

function roleDialog(role) {
  const editing = !!role;
  Kit.modal(editing ? 'Edit role' : 'New role', `<div class="form-grid">
      ${Kit.input('name', 'Role name', editing ? role.name : '', 'required maxlength="40"')}
      ${Kit.select('base', 'Screen layout', [['staff', 'Employee'], ['manager', 'Manager'], ['hr', 'HR'], ['admin', 'Administrator']], editing ? role.base : 'staff')}
      ${Kit.select('scope', 'Scope', [['self', 'Only themselves'], ['team', 'Their team'], ['company', 'Their company'], ['all', 'Everyone']], editing ? role.scope : 'self')}
    </div><p class="note" style="margin:0">Scope controls whose records this role can see. Rights below control what they can do.</p>
    <div class="perm-grid">${permChecks(editing ? role.perms : [])}</div>`,
  { wide: true, submit: editing ? 'Save role' : 'Create role', onSubmit: v => Kit.send('roleSave', { id: editing ? role.id : '', name: v.name, base: v.base, scope: v.scope, perms: v.perms || [] }) });
}

function bind(pane) {
  if (pane.__b) return;
  pane.__b = true;
  UI.actions(pane, {
    tab: t => { ctxOf(pane.id).tab = t; render(D(), pane.id); },
    go: r => App.go(r),
    open: id => App.go('person', { id }),
    roleAdd: () => roleDialog(null),
    roleEdit: id => { const r = (D().roles || {})[id]; if (r) roleDialog(r); },
    roleDel: async id => {
      const r = (D().roles || {})[id]; if (!r) return;
      if (await Kit.confirm('Delete role', `Delete ${r.name}? People must be moved to another role first.`, 'Delete')) Kit.act('roleDel', { id });
    }
  });
}

App.registerRoute('admin', { render: d => d && d.auth && render(d, 'p-admin') });
App.registerRoute('adm-roles', { render: d => d && d.auth && render(d, 'p-adm-roles') });
