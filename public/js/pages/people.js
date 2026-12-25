/* pages/people.js — people directory, dynamic role-based add person, CSV import and the person profile. */
'use strict';

const App = window.App;
const UI = window.UI;
const Kit = window.Kit;
const esc = Kit.esc;

const st = { q: '', dept: '', region: '', role: '', status: 'active' };
let subTab = 'directory';
let personId = '';

const D = () => App.D;
const canAdd = () => Kit.has('people.add');
const canEdit = () => Kit.has('people.edit');
const canDocs = () => Kit.has('docs.manage');
const canManage = () => Kit.has('people.manage') || canEdit();

const HR_DEPTS = ['HR', 'Administration', 'Operations', 'Finance', 'Other'];
const HR_TITLES = ['HR Executive', 'HR Manager', 'Senior HR Executive', 'HR Coordinator', 'HR Head', 'Other'];
const MGR_TITLES = ['Team Leader', 'Assistant Manager', 'Manager', 'Senior Manager', 'Department Head', 'Other'];
const EMP_TYPES = ['Full-time', 'Part-time', 'Contract'];

const DEFAULT_HR_PERMS = [
  ['people.view', 'View Employee Records'],
  ['people.add', 'Add New Employees'],
  ['people.edit', 'Edit Employee Records'],
  ['docs.manage', 'Manage Employee Documents'],
  ['attendance.view', 'View Attendance Records'],
  ['attendance.edit', 'Manage Attendance Corrections'],
  ['leave.view', 'View Leave Requests'],
  ['approve', 'Approve / Reject Leave Requests'],
  ['payroll.prepare', 'Manage Payroll'],
  ['payroll.view', 'View Payroll Records'],
  ['reports.view', 'Generate HR Reports']
];

const DEFAULT_MGR_PERMS = [
  ['team.view', 'View Assigned Team Members'],
  ['team.attendance.view', 'View Team Attendance'],
  ['team.reports.view', 'View Team Attendance Reports'],
  ['team.leave.view', 'View Team Leave Requests'],
  ['approve', 'Approve / Reject Team Leave Requests'],
  ['performance.manage', 'View Team Performance Reports'],
  ['team.payroll.view', 'View Team Payroll Information']
];

const hrPermList = () => (D().hrPerms && D().hrPerms.length ? D().hrPerms : DEFAULT_HR_PERMS);
const mgrPermList = () => (D().managerPerms && D().managerPerms.length ? D().managerPerms : DEFAULT_MGR_PERMS);

/* ---------- shared pieces */
function roleOptions(selected) {
  const list = [['staff', 'Employee'], ['manager', 'Manager']];
  if (Kit.has('*')) list.push(['hr', 'HR'], ['admin', 'Administrator']);
  else if (selected === 'hr') list.push(['hr', 'HR']);
  Object.values(D().roles || {}).forEach(r => list.push(['role:' + r.id, r.name + ' (custom)']));
  return Kit.opts(list, selected);
}
const roleKey = u => (u.roleId ? 'role:' + u.roleId : u.role);
function roleParams(v) { return v && v.startsWith('role:') ? { roleId: v.slice(5), role: '' } : { role: v || 'staff', roleId: '' }; }
const idLabelForRole = r => (r === 'hr' ? 'HR ID' : r === 'manager' ? 'Manager ID' : 'Employee ID');
const teamForManager = uid => Object.values(D().teams || {}).find(t => t && t.managerUid === uid) || null;
function suggestNextId(roleVal) {
  const prefix = roleVal === 'hr' ? 'HR-' : roleVal === 'manager' ? 'MGR-' : 'EMP-';
  const used = new Set(Object.values(D().users || {}).map(u => String(u.empId || '').trim().toLowerCase()).filter(Boolean));
  let n = 1;
  while (used.has((prefix + String(n).padStart(3, '0')).toLowerCase())) n++;
  return prefix + String(n).padStart(3, '0');
}
function suggestUsername(name) {
  const base = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 28);
  if (!base) return '';
  const taken = new Set(Object.values(D().users || {}).map(u => String(u.username || '').trim().toLowerCase()));
  if (base.length >= 2 && !taken.has(base)) return base;
  const stem = base.slice(0, 28);
  let n = 1;
  while (taken.has(stem + String(n).padStart(2, '0'))) n++;
  return stem + String(n).padStart(2, '0');
}

function statusTags(u) {
  const t = [];
  if (u.active === false) t.push(Kit.tag('Inactive', 't-mute'));
  else if (u.exitDate) t.push(Kit.tag('Leaves ' + Kit.dshort(u.exitDate), 't-warn'));
  if (u.onboard && u.onboard.done === false) t.push(Kit.tag('Onboarding', 't-blue'));
  if (u.mustChange) t.push(Kit.tag('Temporary password', 't-late'));
  if (!t.length) t.push(Kit.tag('Active', 't-ok'));
  return t.join(' ');
}

function permCheckGridHtml(name, list, selectedSet, o) {
  o = o || {};
  return list.map(([k, label]) => {
    const on = selectedSet && selectedSet.has(k);
    const note = o.optionalKey === k ? ' <span class="mute">(Optional)</span>' : '';
    return `<label class="role-perm-item"><input type="checkbox" name="${esc(name)}[]" value="${esc(k)}"${on ? ' checked' : ''}${o.disabled ? ' disabled' : ''}><span>${esc(label)}${note}</span></label>`;
  }).join('');
}

function teamPickerHtml(usersList, selectedSet, disabled) {
  const rows = usersList.map(u => {
    const on = selectedSet && selectedSet.has(u.id);
    const meta = [u.empId || '', u.dept || '', Kit.roleLabel(u)].filter(Boolean).join(' \u00b7 ');
    return `<label class="team-member-opt" data-member-search="${esc((u.name + ' ' + (u.empId || '') + ' ' + (u.dept || '')).toLowerCase())}">
      <input type="checkbox" name="teamMembers[]" value="${esc(u.id)}"${on ? ' checked' : ''}${disabled ? ' disabled' : ''}>
      <span><b>${esc(u.name)}</b><span class="team-member-meta">${esc(meta || 'Active user')}</span></span>
    </label>`;
  }).join('');
  return `
    <div class="team-picker">
      <div class="team-toolbar">
        <input type="search" class="team-search" data-team-search placeholder="Filter active employees by name, ID or department"${disabled ? ' disabled' : ''}>
        <span class="team-size-pill" data-team-size>Team Size: ${selectedSet ? selectedSet.size : 0}</span>
        ${disabled ? '' : '<div class="btnrow"><button type="button" class="link sm" data-team-sel="all">Select shown</button><button type="button" class="link sm" data-team-sel="none">Clear</button></div>'}
      </div>
      <div class="team-list" data-team-list>${rows || '<div class="mute" style="padding:8px">No existing active employees found yet. You can still assign team members later.</div>'}</div>
    </div>`;
}

function wireTeamPicker(root) {
  const updateSize = () => {
    const checked = root.querySelectorAll('input[name="teamMembers[]"]:checked').length;
    const badge = root.querySelector('[data-team-size]');
    if (badge) badge.textContent = `Team Size: ${checked}`;
  };
  root.querySelectorAll('input[name="teamMembers[]"]').forEach(cb => cb.addEventListener('change', updateSize));
  const search = root.querySelector('[data-team-search]');
  if (search) {
    search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      root.querySelectorAll('.team-member-opt').forEach(row => {
        const hay = row.getAttribute('data-member-search') || '';
        row.hidden = !!(q && !hay.includes(q));
      });
    });
  }
  root.querySelectorAll('[data-team-sel]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-team-sel');
      root.querySelectorAll('.team-member-opt').forEach(row => {
        const cb = row.querySelector('input[name="teamMembers[]"]');
        if (!cb || cb.disabled) return;
        if (mode === 'none') cb.checked = false;
        else if (!row.hidden) cb.checked = true;
      });
      updateSize();
    });
  });
  updateSize();
}

/* ---------- directory */
function filtered() {
  const q = st.q.trim().toLowerCase();
  return Kit.allUsers(true).filter(u =>
    (st.status === 'all' || (st.status === 'inactive') === (u.active === false)) &&
    (!st.dept || u.dept === st.dept) && (!st.region || u.region === st.region) && (!st.role || roleKey(u) === st.role) &&
    (!q || [u.name, u.username, u.empId, u.email, u.title, u.dept].some(x => String(x || '').toLowerCase().includes(q))));
}
function listHtml() {
  const rows = filtered();
  return `<div class="note" style="margin:0 0 8px">${rows.length} ${rows.length === 1 ? 'person' : 'people'}</div>` + Kit.table([
    { h: 'Name', v: u => `<button type="button" class="link" data-act="open" data-arg="${esc(u.id)}">${esc(u.name)}</button>${u.id === D().me ? ' <span class="mute">(you)</span>' : ''}<div class="mute" style="font-size:12px">${esc(u.username)}</div>` },
    { h: 'ID', v: u => esc(u.empId || '\u2013') },
    { h: 'Department', v: u => esc(u.dept || '\u2013') + (u.title ? `<div class="mute" style="font-size:12px">${esc(u.title)}</div>` : '') },
    { h: 'Location', v: u => esc(u.region || '\u2013') },
    { h: 'Role', v: u => Kit.tag(Kit.roleLabel(u), u.role === 'admin' ? 't-blue' : 't-mute') },
    { h: 'Manager', v: u => esc(u.manager ? Kit.nameOf(u.manager) : '\u2013') },
    { h: 'Shift', v: u => esc(Kit.shiftName(u.shift) || '\u2013') },
    { h: 'Status', v: statusTags },
  ], rows, { empty: 'Nobody matches these filters.' });
}
function renderDirectory(d) {
  const pane = document.getElementById('p-people');
  if (!pane) return;
  const tabs = [['directory', 'People directory']];
  if (Kit.has('onboarding.manage')) tabs.push(['onboarding', 'Onboarding']);
  if (Kit.has('org.manage') || Kit.has('departments.manage') || Kit.has('branches.manage')) tabs.push(['org', 'Organisation']);
  const reqTab = App.S && App.S.params && App.S.params.tab;
  if (reqTab && tabs.some(t => t[0] === reqTab)) { subTab = reqTab; delete App.S.params.tab; }
  if (!tabs.some(t => t[0] === subTab)) subTab = 'directory';

  const topTabs = tabs.length > 1 ? `<div class="card" id="pplTabsCard" style="padding-bottom:8px"><h2 style="margin:0 0 6px">People management</h2>${Kit.subtabs(tabs, subTab, 'pplTab')}</div>` : '';

  if (subTab === 'onboarding') {
    pane.innerHTML = `${topTabs}<div id="pplObHost"></div>`;
    bindPeopleTabs(pane);
    if (window.Pages && window.Pages.renderOnboarding) window.Pages.renderOnboarding(d, document.getElementById('pplObHost'));
    return;
  }
  if (subTab === 'org') {
    pane.innerHTML = `${topTabs}<div id="pplOrgHost"></div>`;
    bindPeopleTabs(pane);
    if (window.Pages && window.Pages.renderOrg) window.Pages.renderOrg(d, 'pplOrgHost');
    return;
  }

  const roleList = [['', 'All roles'], ['staff', 'Employee'], ['manager', 'Manager'], ['hr', 'HR'], ['admin', 'Administrator']].concat(Object.values(d.roles || {}).map(r => ['role:' + r.id, r.name]));
  pane.innerHTML = `
    ${topTabs}
    <div id="pplDirHost">
      <div class="card">
        <div class="toolbar">
          <div><h2 style="margin:0">People directory</h2><p style="margin:2px 0 0">${Kit.has('*') || d.scope === 'all' ? 'Everyone in your organisation.' : 'People in your scope.'}</p></div>
          <div class="btnrow">
            <button type="button" class="sec sm" data-act="exportCsv">Download list</button>
            ${canAdd() ? '<button type="button" class="sec sm" data-act="import">Import CSV</button><button type="button" class="pri sm" data-act="add">Add person</button>' : ''}
          </div>
        </div>
        <div class="filters" style="margin-top:12px">
          <div><label>Search</label><input data-f="q" type="search" value="${esc(st.q)}" placeholder="Name, username, ID, email"></div>
          <div><label>Department</label><select data-f="dept">${Kit.opts([['', 'All']].concat(Kit.depts()), st.dept)}</select></div>
          <div><label>Location</label><select data-f="region">${Kit.opts([['', 'All']].concat(Kit.locs()), st.region)}</select></div>
          <div><label>Role</label><select data-f="role">${Kit.opts(roleList, st.role)}</select></div>
          <div><label>Status</label><select data-f="status">${Kit.opts([['active', 'Active'], ['inactive', 'Inactive'], ['all', 'All']], st.status)}</select></div>
        </div>
      </div>
      <div class="card" id="pplList">${listHtml()}</div>
    </div>`;
  bindPeopleTabs(pane);
  bindDirectory(document.getElementById('pplDirHost'));
}
function bindPeopleTabs(pane) {
  const bar = document.getElementById('pplTabsCard');
  if (bar && !bar.__pplBound) {
    bar.__pplBound = true;
    UI.actions(bar, { pplTab: t => { subTab = t; renderDirectory(D()); } });
  }
}
function bindDirectory(dirHost) {
  if (!dirHost || dirHost.__b) return; dirHost.__b = true;
  const refresh = e => { const f = e.target.getAttribute && e.target.getAttribute('data-f'); if (!f) return; st[f] = e.target.value; document.getElementById('pplList').innerHTML = listHtml(); };
  dirHost.addEventListener('input', refresh); dirHost.addEventListener('change', refresh);
  UI.actions(dirHost, {
    open: id => App.go('person', { id }),
    add: openAdd, import: openImport,
    exportCsv: () => Kit.download('people.csv', Kit.toCsv([['Name', 'Username', 'Employee ID', 'Department', 'Title', 'Location', 'Role', 'Employment Type', 'Manager', 'Email', 'Joined', 'Status']].concat(filtered().map(u => [u.name, u.username, u.empId || '', u.dept || '', u.title || '', u.region || '', Kit.roleLabel(u), u.employmentType || '', u.manager ? Kit.nameOf(u.manager) : '', u.email || '', u.joinDate || '', u.active === false ? 'Inactive' : 'Active'])), 'text/csv;charset=utf-8')),
  });
}

/* ---------- add person */
function credentialsDialog(title, text, pw) {
  return UI.info(title, `<p>${esc(text)}</p>${pw ? `<div class="code">${esc(pw)}</div><p class="note">Share it with them privately. They must choose a new password at first sign-in.</p>` : ''}`);
}

function roleBodyHtml(roleVal, allUsers) {
  const shiftOpts = [['', 'Default hours']].concat(Kit.shifts().map(s => [s.id, s.name + ' ' + s.start + '\u2013' + s.end]));
  const mgrOpts = Kit.peopleOpts(allUsers, 'No manager');

  if (roleVal === 'hr') {
    return `
      <div class="role-sec">
        <div class="role-sec-head"><h4>HR Professional Information</h4></div>
        <div class="form-grid">
          ${Kit.select('hrDept', 'Department', HR_DEPTS, 'HR', 'id="apHrDept"')}
          <div id="apHrDeptOtherWrap" hidden>${Kit.input('hrDeptOther', 'Other department', '', 'id="apHrDeptOther" placeholder="Specify department"')}</div>
          ${Kit.select('hrTitle', 'HR Job Title', HR_TITLES, 'HR Executive', 'id="apHrTitle"')}
          <div id="apHrTitleOtherWrap" hidden>${Kit.input('hrTitleOther', 'Other HR job title', '', 'id="apHrTitleOther" placeholder="Specify job title"')}</div>
          ${Kit.select('manager', 'Reporting manager', mgrOpts, '')}
          ${Kit.select('employmentType', 'Employment type', EMP_TYPES, 'Full-time')}
          ${Kit.select('shift', 'Shift', shiftOpts, '')}
        </div>
      </div>
      <div class="role-sec">
        <div class="role-sec-head">
          <h4>HR Access & Responsibilities</h4>
          <div class="btnrow">
            <button type="button" class="link sm" data-perm-act="hr-all">Select all</button>
            <button type="button" class="link sm" data-perm-act="hr-none">Clear all</button>
          </div>
        </div>
        <p class="note" style="margin:0">Choose the specific HR modules this user may access. Unchecked responsibilities are blocked on both navigation and API.</p>
        <div class="role-perm-grid">${permCheckGridHtml('hrPerms', hrPermList(), new Set())}</div>
      </div>`;
  }

  if (roleVal === 'manager') {
    const activeEmployees = allUsers.filter(u => u.active !== false);
    const deptList = [['', 'None']].concat(Kit.depts(), [['__other__', 'Other']]);
    const teamDeptList = [['', 'Same as department']].concat(Kit.depts());
    return `
      <div class="role-sec">
        <div class="role-sec-head"><h4>Manager Professional Information</h4></div>
        <div class="form-grid">
          ${Kit.select('mgrDept', 'Department', deptList, Kit.depts()[0] || '', 'id="apMgrDept"')}
          <div id="apMgrDeptOtherWrap" hidden>${Kit.input('mgrDeptOther', 'Other department', '', 'id="apMgrDeptOther" placeholder="Specify department"')}</div>
          ${Kit.select('mgrTitle', 'Manager Job Title', MGR_TITLES, 'Manager', 'id="apMgrTitle"')}
          <div id="apMgrTitleOtherWrap" hidden>${Kit.input('mgrTitleOther', 'Other manager job title', '', 'id="apMgrTitleOther" placeholder="Specify job title"')}</div>
          ${Kit.select('manager', 'Reporting manager', mgrOpts, '')}
          ${Kit.select('employmentType', 'Employment type', EMP_TYPES, 'Full-time')}
          ${Kit.select('shift', 'Shift', shiftOpts, '')}
        </div>
      </div>
      <div class="role-sec">
        <div class="role-sec-head"><h4>Team Management Information</h4></div>
        <div class="form-grid">
          ${Kit.input('teamName', 'Team Name', '', 'placeholder="e.g. Sales North Team"')}
          ${Kit.select('teamDept', 'Team / Department', teamDeptList, '')}
        </div>
        <div>
          <label>Assigned Employees</label>
          ${teamPickerHtml(activeEmployees, new Set(), false)}
        </div>
      </div>
      <div class="role-sec">
        <div class="role-sec-head">
          <h4>Manager Permissions</h4>
          <div class="btnrow">
            <button type="button" class="link sm" data-perm-act="mgr-std">Select team defaults</button>
            <button type="button" class="link sm" data-perm-act="mgr-none">Clear all</button>
          </div>
        </div>
        <p class="note" style="margin:0">Managers can only access employees assigned to their team. Team payroll access is off by default.</p>
        <div class="role-perm-grid">${permCheckGridHtml('mgrPerms', mgrPermList(), new Set(), { optionalKey: 'team.payroll.view' })}</div>
      </div>`;
  }

  return `
    <div class="role-sec">
      <div class="role-sec-head"><h4>${roleVal === 'admin' ? 'Administrator Work Details' : 'Employment Details'}</h4></div>
      <div class="form-grid">
        ${Kit.select('dept', 'Department', [['', 'None']].concat(Kit.depts()), '')}
        ${Kit.input('title', 'Job title', '')}
        ${Kit.select('manager', 'Reporting manager', mgrOpts, '')}
        ${Kit.select('shift', 'Shift', shiftOpts, '')}
      </div>
    </div>`;
}

function wireAddRoleSection(bodyEl) {
  const toggleOther = (selId, wrapId, matchVal) => {
    const sel = bodyEl.querySelector(selId), wrap = bodyEl.querySelector(wrapId);
    if (!sel || !wrap) return;
    const sync = () => { wrap.hidden = sel.value !== matchVal; };
    sel.addEventListener('change', sync);
    sync();
  };
  toggleOther('#apHrDept', '#apHrDeptOtherWrap', 'Other');
  toggleOther('#apHrTitle', '#apHrTitleOtherWrap', 'Other');
  toggleOther('#apMgrDept', '#apMgrDeptOtherWrap', '__other__');
  toggleOther('#apMgrTitle', '#apMgrTitleOtherWrap', 'Other');
  wireTeamPicker(bodyEl);

  bodyEl.querySelectorAll('[data-perm-act]').forEach(btn => {
    btn.addEventListener('click', () => {
      const act = btn.getAttribute('data-perm-act');
      if (act === 'hr-all' || act === 'hr-none') {
        bodyEl.querySelectorAll('input[name="hrPerms[]"]').forEach(cb => { cb.checked = act === 'hr-all'; });
      } else if (act === 'mgr-std' || act === 'mgr-none') {
        bodyEl.querySelectorAll('input[name="mgrPerms[]"]').forEach(cb => {
          cb.checked = act === 'mgr-std' && cb.value !== 'team.payroll.view';
        });
      }
    });
  });
}

function openAdd() {
  const all = Kit.allUsers();
  Kit.modal('Add person', `
    <div class="role-sec">
      <div class="role-sec-head"><h4>Basic Information</h4></div>
      <div class="form-grid">
        ${Kit.input('name', 'Full name', '', 'required autocomplete="off"')}
        ${Kit.input('username', 'Username', '', 'required autocapitalize="none" autocomplete="off"')}
        ${Kit.input('email', 'Email', '', 'type="email" autocomplete="off"')}
        ${Kit.field('Role', `<select name="role" id="apRole" data-roles>${roleOptions('staff')}</select>`)}
        <div><label for="apEmpId" id="apIdLabel">Employee ID</label><div style="display:flex;gap:6px"><input id="apEmpId" name="empId" value="" style="flex:1;min-width:0"><button type="button" class="sec sm" id="apAutoId" title="Auto-generate unique ID">Auto</button></div></div>
        ${Kit.select('region', 'Location', Kit.locs(), Kit.locs()[0])}
        ${Kit.input('joinDate', 'Joining date', Kit.today(), 'type="date"')}
        ${Kit.input('password', 'Temporary password (optional)', '', 'type="password" autocomplete="new-password" placeholder="Leave empty to email an invitation"')}
      </div>
    </div>
    <div id="apRoleBody"></div>
    <p class="note" style="margin:0">${D().mailReady ? 'If you leave the password empty and enter an email address, they receive a link to choose their own password.' : 'Email is not set up, so enter a temporary password to give them.'} They will be asked to confirm their contact details when they first sign in.</p>`,
  { submit: 'Add person', wide: true,
    onOpen: (dlg) => {
      const roleSel = dlg.querySelector('#apRole');
      const roleBody = dlg.querySelector('#apRoleBody');
      const idLabel = dlg.querySelector('#apIdLabel');
      const empIdInp = dlg.querySelector('#apEmpId');
      const autoIdBtn = dlg.querySelector('#apAutoId');
      const nameInp = dlg.querySelector('input[name="name"]');
      const userInp = dlg.querySelector('input[name="username"]');
      if (autoIdBtn && empIdInp) {
        autoIdBtn.addEventListener('click', () => { empIdInp.value = suggestNextId(roleSel.value || 'staff'); });
      }
      let usernameEdited = false;
      if (userInp) {
        userInp.addEventListener('input', () => { usernameEdited = true; });
      }
      if (nameInp && userInp) {
        nameInp.addEventListener('input', () => {
          if (!usernameEdited) userInp.value = suggestUsername(nameInp.value);
        });
      }
      const syncRole = () => {
        const rv = roleSel.value || 'staff';
        if (idLabel) idLabel.textContent = idLabelForRole(rv);
        roleBody.innerHTML = roleBodyHtml(rv, all);
        wireAddRoleSection(roleBody);
      };
      roleSel.addEventListener('change', syncRole);
      syncRole();
    },
    onSubmit: async v => {
      const rp = roleParams(v.role);
      const base = rp.role;
      const p = Object.assign({
        name: v.name,
        username: v.username,
        email: v.email,
        empId: v.empId,
        region: v.region,
        manager: v.manager,
        shift: v.shift,
        joinDate: v.joinDate,
        password: v.password
      }, rp);

      if (base === 'hr') {
        p.dept = v.hrDept === 'Other' ? (v.hrDeptOther || '').trim() : v.hrDept;
        p.title = v.hrTitle === 'Other' ? (v.hrTitleOther || '').trim() : v.hrTitle;
        if (v.hrDept === 'Other' && !p.dept) { UI.msg('kitMsg', 'Enter the HR department name.', 'err'); return false; }
        if (v.hrTitle === 'Other' && !p.title) { UI.msg('kitMsg', 'Enter the HR job title.', 'err'); return false; }
        p.employmentType = v.employmentType || 'Full-time';
        p.customPerms = Array.isArray(v.hrPerms) ? v.hrPerms : [];
      } else if (base === 'manager') {
        p.dept = v.mgrDept === '__other__' ? (v.mgrDeptOther || '').trim() : v.mgrDept;
        p.title = v.mgrTitle === 'Other' ? (v.mgrTitleOther || '').trim() : v.mgrTitle;
        if (v.mgrDept === '__other__' && !p.dept) { UI.msg('kitMsg', 'Enter the department name.', 'err'); return false; }
        if (v.mgrTitle === 'Other' && !p.title) { UI.msg('kitMsg', 'Enter the manager job title.', 'err'); return false; }
        p.employmentType = v.employmentType || 'Full-time';
        p.teamName = (v.teamName || '').trim();
        p.teamDept = v.teamDept || p.dept || '';
        p.teamMembers = Array.isArray(v.teamMembers) ? v.teamMembers : [];
        p.customPerms = Array.isArray(v.mgrPerms) ? v.mgrPerms : [];
      } else {
        p.dept = v.dept;
        p.title = v.title;
      }

      const res = await Kit.act('addUser', p, { msgId: 'kitMsg' });
      if (!Kit.ok(res)) return false;
      if (res.data) credentialsDialog('Person added', res.msg, res.data); else Kit.toast(res.msg);
      return true;
    } });
}

/* ---------- CSV import */
const IMPORT_COLS = ['Name', 'Username', 'Email', 'Employee ID', 'Department', 'Location', 'Role', 'Joining date', 'Manager username', 'Job title'];
function openImport() {
  let rows = [];
  const dlg = Kit.modal('Import people from CSV', `
    <p class="note" style="margin:0">Columns, in this order: <b>${IMPORT_COLS.join(', ')}</b>. Role is employee, manager or hr (admins are added one by one). Up to 500 rows.</p>
    <div class="btnrow"><button type="button" class="sec sm" id="impTemplate">Download template</button><input type="file" id="impFile" accept=".csv,text/csv"></div>
    ${Kit.textarea('csv', 'Or paste rows here', '', 'id="impText" placeholder="Asha Rao,asha,asha@example.com,E101,Sales,Chennai,staff,2026-01-05,priya,Executive"')}
    <div id="impPreview" class="note"></div>`,
  { submit: 'Import', wide: true,
    onOpen: (d) => {
      const preview = () => {
        rows = Kit.parseCsv(d.querySelector('#impText').value).filter((r, i) => !(i === 0 && /name/i.test(r[0]) && /user/i.test(r[1] || '')));
        const locs = Kit.locs(), bad = [];
        rows.forEach((r, i) => { const why = []; if (!r[0]) why.push('no name'); if (!r[1]) why.push('no username'); if (r[5] && !locs.includes(r[5])) why.push('unknown location "' + r[5] + '"'); else if (!r[5]) why.push('no location'); if (why.length) bad.push(`Row ${i + 1}: ${why.join(', ')}`); });
        d.querySelector('#impPreview').innerHTML = rows.length ? `<b>${rows.length}</b> row${rows.length === 1 ? '' : 's'} read.${bad.length ? `<div class="banner-inline bad" style="margin-top:6px">${bad.slice(0, 8).map(esc).join('<br>')}${bad.length > 8 ? '<br>and ' + (bad.length - 8) + ' more' : ''}<br>Rows with a problem are skipped.</div>` : ' Looks good.'}` : '';
      };
      d.querySelector('#impText').addEventListener('input', preview);
      d.querySelector('#impFile').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; try { d.querySelector('#impText').value = await Kit.readFile(f); preview(); } catch (err) { UI.msg('kitMsg', err.message, 'err'); } });
      d.querySelector('#impTemplate').onclick = () => Kit.download('people-template.csv', Kit.toCsv([IMPORT_COLS, ['Asha Rao', 'asha', 'asha@example.com', 'E101', Kit.depts()[0] || 'Sales', Kit.locs()[0] || '', 'staff', Kit.today(), '', 'Executive']]), 'text/csv;charset=utf-8');
    },
    onSubmit: async () => {
      if (!rows.length) { UI.msg('kitMsg', 'Add some rows first.', 'err'); return false; }
      const res = await Kit.act('usersImport', { rows }, { msgId: 'kitMsg' });
      if (!Kit.ok(res)) return false;
      const made = (res.data && res.data.created) || [], skipped = (res.data && res.data.skipped) || [], needPw = made.filter(x => x.temp);
      UI.info('Import finished', `<p>${esc(res.msg)}</p>${needPw.length ? '<p>These people have no invitation email, so give them their temporary password:</p>' + Kit.table([{ h: 'Name', v: x => esc(x.name) }, { h: 'Username', v: x => esc(x.username) }, { h: 'Temporary password', v: x => `<span class="code">${esc(x.temp)}</span>` }], needPw) : ''}${skipped.length ? '<p>Skipped rows:</p><ul>' + skipped.slice(0, 20).map(s => `<li>${esc(s)}</li>`).join('') + '</ul>' : ''}`);
      if (needPw.length) Kit.download('new-people-passwords.csv', Kit.toCsv([['Name', 'Username', 'Temporary password']].concat(needPw.map(x => [x.name, x.username, x.temp]))), 'text/csv;charset=utf-8');
      return true;
    } });
  void dlg;
}

/* ---------- person profile */
function renderPerson(d) {
  const pane = document.getElementById('p-person');
  personId = (App.S.params && App.S.params.id) || personId;
  const u = d.users[personId];
  if (!u) { pane.innerHTML = `<div class="card">${Kit.empty('That person is not in your scope.')}<div class="btnrow" style="justify-content:center"><button type="button" class="sec" data-act="back">Back to the directory</button></div></div>`; bindPerson(pane); return; }
  const c = App.C, tdy = Kit.today(), mk = tdy.slice(0, 7), m = c.personMonth(u.id, mk), yr = tdy.slice(0, 4);
  const edit = canEdit(), docs = canDocs(), inviteOk = edit || Kit.has('onboarding.manage');
  const dis = edit ? '' : 'disabled';
  const others = Kit.allUsers().filter(x => x.id !== u.id);
  const types = c.ltypes();
  const recent = Object.values(c.recs(u.id)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14);
  const devices = (d.devices || []).filter(x => x.uid === u.id && x.kind === 'user');
  const team = u.role === 'manager' ? teamForManager(u.id) : null;
  const idLbl = idLabelForRole(u.role);
  const curPerms = new Set(u.hasCustomPerms ? (u.customPerms || []) : ((D().builtinRoles || {})[u.role] || []));
  const deptOpts = [['', 'None']].concat(Kit.depts().includes(u.dept) || !u.dept ? Kit.depts() : Kit.depts().concat(u.dept));
  const empTypeOpts = [['', 'Not specified']].concat(EMP_TYPES);

  pane.innerHTML = `
    <div class="card">
      <div class="toolbar">
        <div><button type="button" class="link sm" data-act="back">\u2190 People directory</button>
          <h2 style="margin:4px 0 2px">${esc(u.name)}</h2>
          <div class="btnrow">${Kit.tag(Kit.roleLabel(u), 't-blue')} ${statusTags(u)}${u.employmentType ? ' ' + Kit.tag(u.employmentType, 't-mute') : ''}${team ? ' ' + Kit.tag((team.name || 'Team') + ' (' + (team.members || []).length + ')', 't-mute') : ''}<span class="mute">${esc(u.title || '')}${u.title && u.dept ? ' \u00b7 ' : ''}${esc(u.dept || '')}</span></div></div>
        ${edit || inviteOk ? `<div class="btnrow">
          ${edit ? '<button type="button" class="sec sm" data-act="resetPw">Reset password</button>' : ''}
          ${edit && u.tfaOn ? '<button type="button" class="sec sm" data-act="reset2fa">Reset two-step</button>' : ''}
          ${inviteOk && u.onboard && u.onboard.done === false ? '<button type="button" class="sec sm" data-act="invite">Send invitation again</button>' : ''}
          <button type="button" class="sec sm" data-act="exportData">Export data</button>
          ${Kit.has('onboarding.manage') && u.active !== false && u.id !== d.me ? '<button type="button" class="no sm" data-act="offboard">Offboard</button>' : ''}
          ${Kit.has('data.manage') && u.id !== d.me ? '<button type="button" class="no sm" data-act="erase">Erase personal data</button>' : ''}
        </div>` : ''}
      </div>
    </div>
    <div class="grid">
      <form class="card" id="pfProfile" novalidate>
        <h2>Profile</h2>
        <div class="form-grid">
          ${Kit.input('name', 'Full name', u.name, dis)}${Kit.input('username', 'Username', u.username, dis + ' autocapitalize="none"')}
          ${Kit.input('empId', idLbl, u.empId, dis)}${Kit.input('title', 'Job title', u.title, dis)}
          ${Kit.input('email', 'Email', u.email, dis + ' type="email"')}${Kit.input('phone', 'Phone', u.phone, dis)}
          ${Kit.input('joinDate', 'Joining date', u.joinDate, dis + ' type="date"')}${Kit.input('emergency', 'Emergency contact', u.emergency, dis)}
          ${Kit.textarea('notes', 'HR notes (only HR sees these)', u.notes, dis, 'span2')}
        </div>
        ${edit ? '<div class="btnrow" style="margin-top:12px"><button type="submit" class="pri">Save profile</button></div>' : ''}
        <div id="pfMsg1" class="msg" hidden></div>
      </form>
      <form class="card" id="pfWork" novalidate>
        <h2>Role and assignment</h2>
        <div class="form-grid">
          ${Kit.field('Role', `<select name="role" ${dis}>${roleOptions(roleKey(u))}</select>`)}
          ${Kit.select('manager', 'Reporting manager', Kit.peopleOpts(others, 'No manager'), u.manager, dis)}
          ${Kit.select('dept', 'Department', deptOpts, u.dept, dis)}
          ${Kit.select('employmentType', 'Employment type', empTypeOpts, u.employmentType || '', dis)}
          ${Kit.select('region', 'Location', Kit.locs(), u.region, dis)}
          ${Kit.select('shift', 'Shift', [['', 'Default hours']].concat(Kit.shifts().map(s => [s.id, s.name + ' ' + s.start + '\u2013' + s.end])), u.shift, dis)}
          ${Kit.input('exitDate', 'Last working day', u.exitDate || '', dis + ' type="date"')}
        </div>
        <div style="margin-top:10px">${Kit.check('active', 'Account is active', u.active !== false).replace('<input', `<input ${dis}`)}</div>
        <div style="margin-top:6px">${Kit.check('otEligible', 'Eligible for overtime pay / comp-off', u.otEligible !== false).replace('<input', `<input ${dis}`)}<p class="note" style="margin:2px 0 0">When off, extra hours still count as hours worked but earn no overtime.</p></div>
        ${u.role === 'hr' && !u.roleId && Kit.has('*') ? `<div class="role-sec" style="margin-top:12px"><div class="role-sec-head"><h4>HR Access & Responsibilities</h4></div><div class="role-perm-grid">${permCheckGridHtml('customPerms', hrPermList(), curPerms, { disabled: !edit })}</div></div>` : ''}
        ${u.role === 'manager' && !u.roleId ? `
          <div class="role-sec" style="margin-top:12px">
            <div class="role-sec-head"><h4>Team Management</h4></div>
            <div class="form-grid">
              ${Kit.input('teamName', 'Team Name', team ? team.name : '', dis)}
              ${Kit.select('teamDept', 'Team / Department', [['', 'Same as department']].concat(Kit.depts()), team ? team.dept : u.dept, dis)}
            </div>
            <div><label>Assigned Employees</label>${teamPickerHtml(others.filter(x => x.active !== false), new Set(team ? team.members : []), !edit)}</div>
          </div>
          ${Kit.has('*') ? `<div class="role-sec" style="margin-top:12px"><div class="role-sec-head"><h4>Manager Permissions</h4></div><div class="role-perm-grid">${permCheckGridHtml('customPerms', mgrPermList(), curPerms, { optionalKey: 'team.payroll.view', disabled: !edit })}</div></div>` : ''}` : ''}
        ${edit ? '<div class="btnrow" style="margin-top:12px"><button type="submit" class="pri">Save assignment</button></div>' : ''}
        <div id="pfMsg2" class="msg" hidden></div>
      </form>
    </div>
    <div class="grid">
      <div class="card"><h2>${esc(Kit.monthName(mk))} so far</h2>
        <div class="stats" style="margin-bottom:10px">
          <div class="tile"><b>${m.present}</b><span>Days present</span></div><div class="tile"><b>${m.late}</b><span>Late</span></div>
          <div class="tile"><b>${Kit.fmtD(m.leave)}</b><span>Leave days</span></div><div class="tile"><b>${m.absent}</b><span>Absent</span></div>
          <div class="tile"><b>${Kit.fmtH(m.hours)}</b><span>Hours</span></div><div class="tile"><b>${Kit.fmtH(m.ot)}</b><span>Overtime</span></div></div>
        <p class="note" style="margin:0">Payable days so far: <b>${Kit.fmtD(m.payable)}</b>${m.flags.length ? ' \u00b7 ' + esc(m.flags.join(', ')) : ''}</p></div>
      <div class="card"><h2>Leave balances ${esc(yr)}</h2>${types.length ? Kit.table([{ h: 'Type', v: t => esc(t.name) }, { h: 'Entitled', cls: 'n', v: t => { const b = c.balance(u.id, t, yr, false); return b.unlimited ? '\u221e' : Kit.fmtD(b.ent + (b.carry || 0)); } }, { h: 'Used', cls: 'n', v: t => Kit.fmtD(c.balance(u.id, t, yr, false).used) }, { h: 'Left', cls: 'n', v: t => { const b = c.balance(u.id, t, yr, true); return b.unlimited ? '\u221e' : Kit.fmtD(b.left); } }], types) : Kit.empty('No leave types are set up yet.')}</div>
    </div>
    <div class="card"><h2>Recent attendance</h2>${Kit.table([
      { h: 'Date', v: r => esc(Kit.dlong(r.date)) },
      { h: 'In', v: r => esc(c.hmOf(r.in, u.id)) }, { h: 'Out', v: r => (r.out ? esc(c.hmOf(r.out, u.id)) : '<span class="mute">open</span>') },
      { h: 'Breaks', v: r => { const bt = UI.fmtBreaks(r, u.id, c); return bt ? esc(bt) : '\u2013'; } },
      { h: 'Hours', cls: 'n', v: r => Kit.fmtH(c.hoursOf(r, u.id)) },
      { h: 'Mode', v: r => esc(r.mode || '') },
      { h: 'Status', v: r => (c.isLate(r, u.id) ? Kit.tag('Late ' + c.lateMin(r, u.id) + ' min', 't-late') : Kit.tag('On time', 't-ok')) + (r.hist && r.hist.length ? ' ' + Kit.tag('Edited', 't-blue') : '') },
    ], recent, { empty: 'No attendance yet.' })}</div>
    <div class="grid">
      <div class="card"><h2>Documents</h2>${(u.docs || []).length ? Kit.table([{ h: 'Name', v: x => esc(x.name) }, { h: 'Link', v: x => (x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">Open</a>` : '\u2013') }, { h: '', v: (x, i) => (docs ? `<button type="button" class="link sm" data-act="docDel" data-arg="${i}">Remove</button>` : '') }], u.docs) : Kit.empty('No documents linked.')}
        ${docs ? '<div class="btnrow"><button type="button" class="sec sm" data-act="docAdd">Link a document</button></div>' : ''}</div>
      <div class="card"><h2>Onboarding checklist</h2>${(() => { const t = (u.onboard && Array.isArray(u.onboard.tasks)) ? u.onboard.tasks : []; return t.length ? Kit.table([{ h: 'Task', v: x => esc(x.label) }, { h: 'Status', v: x => x.done ? Kit.tag('Done', 't-ok') : Kit.tag('Open', 't-warn') }], t) : Kit.empty('No checklist started.'); })()}
        ${inviteOk ? '<div class="btnrow"><button type="button" class="sec sm" data-act="checklist">Open checklist</button></div>' : ''}</div>
      <div class="card"><h2>Devices</h2>${devices.length ? Kit.table([{ h: 'Device', v: x => esc(x.label || 'Device') }, { h: 'Last used', v: x => esc(Kit.when(x.last)) }, { h: 'Status', v: x => Kit.tag(x.status || 'approved', x.status === 'blocked' ? 't-no' : x.status === 'pending' ? 't-late' : 't-ok') }, { h: '', v: x => (edit ? `<span class="stack-btn"><button type="button" class="link sm" data-act="devOk" data-arg="${esc(x.id)}">Approve</button><button type="button" class="link sm" data-act="devBlock" data-arg="${esc(x.id)}">Block</button></span>` : '') }], devices) : Kit.empty('No registered devices.')}</div>
    </div>`;
  const pfWork = pane.querySelector('#pfWork');
  if (pfWork) wireTeamPicker(pfWork);
  bindPerson(pane);
}
function bindPerson(pane) {
  if (pane.__b) return; pane.__b = true;
  const person = () => D().users[personId];
  pane.addEventListener('submit', async e => {
    e.preventDefault(); const u = person(); if (!u) return; const v = Kit.read(e.target);
    if (e.target.id === 'pfProfile') await Kit.act('profile', { id: u.id, name: v.name, username: v.username, empId: v.empId, title: v.title, email: v.email, phone: v.phone, joinDate: v.joinDate, emergency: v.emergency, notes: v.notes }, { msgId: 'pfMsg1' });
    if (e.target.id === 'pfWork') {
      const rp = roleParams(v.role);
      const payload = Object.assign({ id: u.id, manager: v.manager, dept: v.dept, employmentType: v.employmentType, region: v.region, shift: v.shift, exitDate: v.exitDate, active: v.active, otEligible: !!v.otEligible }, rp);
      if (e.target.querySelector('input[name="customPerms[]"]')) payload.customPerms = Array.isArray(v.customPerms) ? v.customPerms : [];
      if (rp.role === 'manager' && e.target.querySelector('[name="teamName"]')) {
        payload.teamName = v.teamName;
        payload.teamDept = v.teamDept || v.dept || '';
        payload.teamMembers = Array.isArray(v.teamMembers) ? v.teamMembers : [];
      }
      await Kit.act('updUser', payload, { msgId: 'pfMsg2' });
    }
  });
  UI.actions(pane, {
    back: () => App.go('people'),
    resetPw: async () => {
      const u = person(); const email = !!(u.email && D().mailReady);
      const ok = await Kit.confirm('Reset password', email ? `Send ${u.name} an email with a link to choose a new password?` : `Create a new temporary password for ${u.name}? They will be signed out.`, email ? 'Send link' : 'Reset');
      if (!ok) return; const res = await Kit.act('resetPw', { id: u.id, email }); if (Kit.ok(res) && res.data) credentialsDialog('New temporary password', res.msg, res.data);
    },
    reset2fa: async () => {
      const u = person();
      const ok = await Kit.confirm('Reset two-step sign-in', `Turn off two-step sign-in for ${u.name}? They are signed out everywhere and can set it up again after signing in with their password.`, 'Reset');
      if (ok) Kit.act('tfaReset', { id: u.id });
    },
    invite: async () => { const res = await Kit.act('inviteResend', { id: person().id }); if (Kit.ok(res) && res.data) credentialsDialog('Temporary password', res.msg, res.data); },
    exportData: async () => { const res = await Kit.act('userData', { id: person().id }); if (Kit.ok(res)) Kit.download(person().username + '-data.json', JSON.stringify(res.data, null, 2), 'application/json'); },
    offboard: () => openOffboard(person()),
    checklist: () => { const u = person(); if (window.Pages && window.Pages.openChecklist && u) window.Pages.openChecklist(u); },
    erase: () => { const u = person(); Kit.modal('Erase personal data', `<p style="margin:0">This removes ${esc(u.name)}'s name, contact details, documents and photos for good. Attendance counts stay, without a name. This cannot be undone.</p>${Kit.input('confirm', `Type "${u.username}" to confirm`, '', 'autocomplete="off"')}`, { submit: 'Erase', danger: true, onSubmit: v => Kit.send('erasePerson', { id: u.id, confirm: v.confirm }) }); },
    docAdd: () => { const u = person(); Kit.modal('Link a document', Kit.input('name', 'Name', '', 'required') + Kit.input('url', 'Link (https://\u2026)', '', 'type="url"') , { onSubmit: v => Kit.send('docAdd', { id: u.id, name: v.name, url: v.url }) }); },
    docDel: async i => { if (await Kit.confirm('Remove document', 'Remove this document link?', 'Remove')) Kit.act('docDel', { id: person().id, i: +i }); },
    devOk: id => Kit.act('deviceDecide', { id, status: 'approved' }), devBlock: id => Kit.act('deviceDecide', { id, status: 'blocked' }),
  });
}
function openOffboard(u) {
  const reports = Kit.allUsers().filter(x => x.manager === u.id);
  const heirs = Kit.allUsers().filter(x => x.id !== u.id);
  Kit.modal('Offboard ' + u.name, `
    <div class="form-grid">${Kit.input('exitDate', 'Last working day', Kit.today(), 'type="date" required')}${Kit.input('reason', 'Reason (optional)', '')}</div>
    ${reports.length ? Kit.select('reassignTo', `${u.name} has ${reports.length} direct report${reports.length === 1 ? '' : 's'}. Who do they report to now?`, Kit.peopleOpts(heirs, 'Choose a manager'), '') : ''}
    <p class="note" style="margin:0">The account is turned off after the last working day. Attendance and leave history are kept.</p>`,
  { submit: 'Offboard', danger: true, onSubmit: v => Kit.send('offboard', { id: u.id, exitDate: v.exitDate, reason: v.reason, reassignTo: v.reassignTo || '' }) });
}

App.registerRoute('people', { render: d => d && d.auth && renderDirectory(d) });
App.registerRoute('person', { render: d => d && d.auth && renderPerson(d) });
