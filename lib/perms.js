'use strict';
/* Roles, permissions and who can see or manage whom. Built-in roles: admin, manager, staff, hr. Admins can add custom roles or assign per-user permissions. */
module.exports = function (X) {
  const PERMS = {
    'people.manage': 'Add, edit, offboard and reset people',
    'people.view': 'View employee records in scope',
    'people.add': 'Add new employees',
    'people.edit': 'Edit employee records',
    'docs.manage': 'Manage employee documents',
    'attendance.view': 'View attendance records',
    'leave.view': 'View leave requests',
    'payroll.view': 'View payroll records',
    'team.view': 'View assigned team members',
    'team.attendance.view': 'View team attendance',
    'team.reports.view': 'View team attendance reports',
    'team.leave.view': 'View team leave requests',
    'team.performance.view': 'View team performance reports',
    'team.payroll.view': 'View team payroll information',
    'onboarding.manage': 'Invite, onboard, confirm and offboard people',
    'holidays.manage': 'Edit holidays', 'settings.manage': 'Change rules, shifts, policies and leave types',
    'org.manage': 'Manage companies, locations and departments', 'departments.manage': 'Manage departments and reporting structure',
    'policy.manage': 'Edit attendance, leave, shift and blackout policy', 'security.manage': 'Change security, sign-in, device and retention settings',
    'roles.manage': 'Create custom roles', 'data.manage': 'Backups, restore, erase, retention, system health',
    'audit.view': 'See the audit and email logs', 'mail.manage': 'Email settings and test emails',
    'approve': 'Approve or reject requests', 'approve.final': 'Give the final approval on long leave',
    'roster.manage': 'Edit rosters, open shifts and approve swaps', 'reports.view': 'Run reports for people in scope',
    'reports.export': 'Download payroll and report files', 'attendance.edit': 'Fix clock-outs and add manual entries',
    'announce.manage': 'Post announcements', 'integrations.manage': 'API keys, webhooks and kiosks',
    'payroll.prepare': 'Prepare month-end and generate payroll runs', 'payroll.lock': 'Lock a reviewed payroll period',
    'payroll.unlock': 'Unlock a payroll period with a reason',
    'performance.manage': 'Write performance reviews and set goals for people in scope'
  };

  const HR_PERMS = [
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

  const MANAGER_PERMS = [
    ['team.view', 'View Assigned Team Members'],
    ['team.attendance.view', 'View Team Attendance'],
    ['team.reports.view', 'View Team Attendance Reports'],
    ['team.leave.view', 'View Team Leave Requests'],
    ['approve', 'Approve / Reject Team Leave Requests'],
    ['performance.manage', 'View Team Performance Reports'],
    ['team.payroll.view', 'View Team Payroll Information']
  ];

  const BUILTIN = {
    admin: ['*'],
    hr: ['people.manage', 'people.view', 'onboarding.manage', 'settings.manage', 'departments.manage', 'policy.manage',
      'holidays.manage', 'approve', 'approve.final', 'roster.manage', 'reports.view', 'reports.export', 'attendance.edit', 'announce.manage',
      'audit.view', 'payroll.prepare', 'payroll.lock', 'performance.manage'],
    manager: ['people.view', 'approve', 'roster.manage', 'reports.view', 'reports.export', 'attendance.edit', 'announce.manage', 'performance.manage'],
    staff: []
  };

  const role = uid => { const u = X.D.users[uid]; return u && u.roleId ? X.D.roles[u.roleId] : null; };
  function permsOf(uid) {
    const u = X.D.users[uid];
    if (!u) return new Set();
    if (u.hasCustomPerms) return new Set(Array.isArray(u.customPerms) ? u.customPerms : []);
    const r = role(uid);
    return new Set(r ? r.perms : (BUILTIN[u.role] || []));
  }
  function has(uid, p) {
    const u = X.D.users[uid];
    if (!u) return false;
    const s = permsOf(uid);
    if (s.has('*') || s.has(p)) return true;
    const custom = !!u.hasCustomPerms;
    if (p === 'people.view') return s.has('people.manage') || s.has('team.view');
    if (p === 'people.add' || p === 'people.edit' || p === 'docs.manage') return s.has('people.manage');
    if (p === 'attendance.view') return s.has('attendance.edit') || s.has('team.attendance.view') || (!custom && (s.has('people.view') || s.has('reports.view')));
    if (p === 'leave.view') return s.has('team.leave.view') || s.has('approve') || s.has('approve.final') || (!custom && s.has('people.view'));
    if (p === 'reports.view') return s.has('team.reports.view');
    if (p === 'reports.export') return s.has('payroll.view') || s.has('payroll.prepare') || s.has('team.payroll.view') || (custom && (s.has('reports.view') || s.has('team.reports.view')));
    if (p === 'payroll.view') return s.has('payroll.prepare') || s.has('payroll.lock') || s.has('payroll.unlock') || s.has('team.payroll.view') || (!custom && s.has('reports.export'));
    if (p === 'payroll.lock') return custom && u.role === 'hr' && s.has('payroll.prepare');
    if (p === 'performance.manage') return s.has('team.performance.view');
    return false;
  }
  function scopeOf(uid) {
    const u = X.D.users[uid];
    if (!u) return 'self';
    const r = role(uid);
    if (r) return r.scope;
    return u.role === 'admin' ? 'all' : u.role === 'hr' ? 'company' : u.role === 'manager' ? 'team' : 'self';
  }
  const companyOf = uid => { const u = X.D.users[uid]; return u ? ((X.D.settings.locs[u.region] || {}).company || '') : ''; };
  function delegatorsOf(uid) {
    const t = X.C.todayOf(uid); return Object.values(X.D.users).filter(x => x.active !== false && x.delegate && x.delegate.to === uid && x.delegate.from <= t && x.delegate.until >= t).map(x => x.id);
  }
  const teamByManager = uid => Object.values(X.D.teams || {}).find(t => t && t.managerUid === uid) || null;
  function teamSet(uid) {
    const by = [uid, ...delegatorsOf(uid)], s = new Set();
    by.forEach(mgrUid => {
      const t = teamByManager(mgrUid);
      if (t) {
        (t.members || []).forEach(id => {
          if (id && id !== mgrUid && X.D.users[id]) s.add(id);
        });
      } else {
        Object.values(X.D.users).forEach(x => {
          if (x.manager && x.manager === mgrUid && x.id !== mgrUid) s.add(x.id);
        });
      }
    });
    return s;
  }
  function visibleIds(uid) {
    const u = X.D.users[uid]; if (!u) return []; const sc = scopeOf(uid), all = Object.keys(X.D.users);
    if (sc === 'all') return all; if (sc === 'company') { const c = companyOf(uid); return all.filter(i => companyOf(i) === c); }
    if (sc === 'team') return [...new Set([uid, ...teamSet(uid)])]; return [uid];
  }
  /* People this person is responsible for (their own team, or everyone in scope). Used for approvals and reports. */
  function scopeList(uid) {
    const sc = scopeOf(uid); if (sc === 'all') return Object.keys(X.D.users); if (sc === 'company') return visibleIds(uid);
    if (sc === 'team') return [...teamSet(uid)].filter(i => i !== uid); return [];
  }
  function canManage(actor, target) {
    const a = X.D.users[actor], t = X.D.users[target]; if (!a || !t) return false; const sc = scopeOf(actor);
    // Only a full administrator may act on an administrator's record.
    if (t.role === 'admin' && target !== actor && !permsOf(actor).has('*')) return false;
    if (sc === 'all') return true; if (sc === 'company') return companyOf(actor) === companyOf(target);
    if (sc === 'team') return target !== actor && teamSet(actor).has(target); return false;
  }
  const soleAdmin = uid => { const u = X.D.users[uid]; return !!u && u.role === 'admin' && !Object.values(X.D.users).some(x => x.id !== uid && x.role === 'admin' && x.active !== false); };
  /* People who should be told about a request from `uid`: their manager (or a delegate), else everyone who can approve in scope. */
  function approverIds(uid, perm = 'approve') {
    const u = X.D.users[uid] || {}, ids = [];
    if (u.manager && X.D.users[u.manager] && X.D.users[u.manager].active !== false) { ids.push(u.manager); const m = X.D.users[u.manager]; if (m.delegate && m.delegate.to && X.D.users[m.delegate.to] && delegatorsOf(m.delegate.to).includes(m.id)) ids.push(m.delegate.to); }
    Object.values(X.D.teams || {}).forEach(t => {
      if (t && Array.isArray(t.members) && t.members.includes(uid) && t.managerUid && X.D.users[t.managerUid] && X.D.users[t.managerUid].active !== false && has(t.managerUid, perm)) {
        ids.push(t.managerUid);
        const m = X.D.users[t.managerUid];
        if (m.delegate && m.delegate.to && X.D.users[m.delegate.to] && delegatorsOf(m.delegate.to).includes(m.id)) ids.push(m.delegate.to);
      }
    });
    if (!ids.length) Object.values(X.D.users).forEach(x => { if (x.active !== false && x.id !== uid && has(x.id, perm) && canManage(x.id, uid)) ids.push(x.id); });
    return [...new Set(ids)];
  }
  Object.assign(X, { PERMS, HR_PERMS, MANAGER_PERMS, BUILTIN, permsOf, has, scopeOf, companyOf, delegatorsOf, teamByManager, teamSet, visibleIds, scopeList, canManage, soleAdmin, approverIds });
};
