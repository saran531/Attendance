/* nav.js — strict role-aware navigation manifest and route metadata. */
'use strict';

(function () {
  const item = (route, label, ic, extra) => ({ route, label, icon: ic, ...(extra || {}) });

  /* Employee sidebar: EXACTLY 7 pages */
  const EMPLOYEE_GROUPS = [
    {
      id: 'employee', label: 'EMPLOYEE', items: [
        item('home', 'Dashboard', 'home', { primary: true }),
        item('attendance', 'My Attendance', 'calendar'),
        item('shifts', 'My Schedule', 'swap'),
        item('leave', 'Leave Management', 'leave'),
        item('requests', 'My Requests', 'file'),
        item('inbox', 'Notifications', 'inbox'),
        item('account', 'My Account', 'user')
      ]
    }
  ];

  /* Manager sidebar: EXACTLY 10 pages */
  const MANAGER_GROUPS = [
    {
      id: 'manager', label: 'MANAGER', items: [
        item('team', 'Dashboard', 'grid', { primary: true, perm: ['team.view', 'people.view', 'attendance.view'] }),
        item('team-attendance', 'Team Attendance', 'clock', { perm: ['attendance.view', 'attendance.edit'] }),
        item('approvals', 'Approvals', 'check', { primary: true, perm: ['approve', 'approve.final'] }),
        item('roster', 'Team Roster', 'calendar', { perm: ['team.view', 'roster.manage', 'settings.manage'] }),
        item('leave-calendar', 'Leave Calendar', 'leave', { perm: ['leave.view', 'approve'] }),
        item('employees', 'Employees', 'user', { perm: ['team.view', 'people.view'] }),
        item('team-reports', 'Reports', 'chart', { perm: 'reports.view' }),
        item('delegation', 'Delegation', 'user', { perm: 'approve' }),
        item('inbox', 'Notifications', 'inbox'),
        item('account', 'My Account', 'user')
      ]
    }
  ];

  /* HR sidebar: EXACTLY 11 pages */
  const HR_GROUPS = [
    {
      id: 'hr', label: 'HR', items: [
        item('hr-home', 'HR Dashboard', 'grid', { primary: true, perm: ['people.view', 'attendance.view', 'leave.view', 'payroll.view', 'reports.view'] }),
        item('people', 'People Management', 'team', { primary: true, perm: ['people.view', 'people.add', 'people.edit', 'docs.manage'] }),
        item('attendance-admin', 'Attendance Management', 'clock', { perm: ['attendance.view', 'attendance.edit'] }),
        item('leave-admin', 'Leave Management', 'leave', { perm: ['leave.view', 'approve', 'settings.manage'] }),
        item('hr-shifts', 'Shift Management', 'swap', { perm: ['settings.manage', 'policy.manage', 'roster.manage'] }),
        item('policies', 'Policies', 'book', { perm: ['policy.manage', 'settings.manage'] }),
        item('hr-holidays', 'Holidays', 'calendar', { perm: 'holidays.manage' }),
        item('payroll', 'Payroll Export', 'money', { perm: ['payroll.prepare', 'payroll.view', 'payroll.lock', 'payroll.unlock'] }),
        item('reports', 'Reports', 'chart', { perm: 'reports.view' }),
        item('inbox', 'Notifications', 'inbox'),
        item('account', 'My Account', 'user')
      ]
    }
  ];

  /* Administrator sidebar: preserved unchanged */
  const ADMIN_GROUPS = [
    {
      id: 'workspace', label: 'Workspace', items: [
        item('home', 'Home', 'home', { roles: ['staff', 'manager', 'hr', 'admin'], primary: true }),
        item('hr-home', 'HR dashboard', 'grid', { roles: ['hr', 'admin'], perm: 'people.view' })
      ]
    },
    {
      id: 'my', label: 'My work', items: [
        item('clock', 'Time clock', 'clock'),
        item('attendance', 'My attendance', 'calendar'),
        item('leave', 'My leave', 'leave'),
        item('shifts', 'My shifts', 'swap', { when: D => !!(D.settings && D.settings.shifts && D.settings.shifts.length) }),
        item('requests', 'Requests', 'file'),
        item('inbox', 'Inbox', 'inbox'),
        item('assistant', 'Assistant', 'sparkles', { when: D => !!D.assistant })
      ]
    },
    {
      id: 'team', label: 'Team', roles: ['manager', 'hr', 'admin'], items: [
        item('team', 'Team overview', 'team', { perm: ['team.view', 'people.view', 'attendance.view'] }),
        item('team-attendance', 'Team attendance', 'clock', { perm: 'attendance.view' }),
        item('employees', 'Employees', 'user', { perm: ['team.view', 'people.view'] }),
        item('leave-calendar', 'Leave calendar', 'leave', { perm: ['leave.view', 'approve'] }),
        item('approvals', 'Approvals', 'check', { primary: true, perm: ['approve', 'approve.final'] }),
        item('roster', 'Roster', 'calendar', { perm: ['roster.manage', 'settings.manage'] }),
        item('exceptions', 'Exceptions', 'alert', { perm: 'attendance.edit' }),
        item('team-reports', 'Team reports', 'chart', { perm: 'reports.view' }),
        item('performance', 'Performance', 'chart', { perm: 'performance.manage' }),
        item('delegation', 'Delegation', 'user', { perm: 'approve' })
      ]
    },
    {
      id: 'people', label: 'People', roles: ['hr', 'admin'], items: [
        item('people', 'People directory', 'team', { perm: ['people.view', 'people.add', 'people.edit', 'docs.manage'], primary: true }),
        item('onboarding', 'Onboarding', 'plus', { perm: 'onboarding.manage' }),
        item('org', 'Organisation', 'building', { perm: ['org.manage', 'departments.manage'] })
      ]
    },
    {
      id: 'ops', label: 'Operations', roles: ['hr', 'admin'], items: [
        item('attendance-admin', 'Attendance admin', 'calendar', { perm: ['attendance.view', 'attendance.edit'] }),
        item('leave-admin', 'Leave admin', 'leave', { perm: ['leave.view', 'approve', 'settings.manage'] }),
        item('hr-shifts', 'Shifts', 'swap', { perm: ['settings.manage', 'policy.manage'] }),
        item('hr-holidays', 'Holidays', 'calendar', { perm: 'holidays.manage' }),
        item('payroll', 'Month-end payroll', 'money', { perm: ['payroll.prepare', 'payroll.view', 'payroll.lock', 'payroll.unlock'] })
      ]
    },
    {
      id: 'policies', label: 'Policies', roles: ['hr', 'admin'], items: [
        item('policies', 'Attendance & leave', 'book', { perm: ['policy.manage', 'settings.manage'] })
      ]
    },
    {
      id: 'insights', label: 'Insights', roles: ['manager', 'hr', 'admin'], items: [
        item('reports', 'Reports', 'chart', { perm: 'reports.view' }),
        item('announcements', 'Announcements', 'bell', { perm: 'announce.manage' }),
        item('audit', 'Audit trail', 'shield', { perm: 'audit.view' })
      ]
    },
    {
      id: 'system', label: 'System', roles: ['admin'], items: [
        item('admin', 'Admin overview', 'grid', { primary: true }),
        item('adm-locations', 'Locations', 'building', { perm: 'org.manage' }),
        item('adm-departments', 'Departments', 'team', { perm: ['departments.manage', 'org.manage'] }),
        item('adm-roles', 'Roles & permissions', 'shield', { perm: 'roles.manage' }),
        item('adm-workflows', 'Approval workflows', 'check', { perm: ['settings.manage', 'policy.manage'] }),
        item('security', 'Security', 'shield', { perm: 'security.manage' }),
        item('integrations', 'Integrations', 'plug', { perm: 'integrations.manage' }),
        item('data', 'Backup and system health', 'database', { perm: 'data.manage' })
      ]
    },
    {
      id: 'account', label: 'Account', items: [
        item('account', 'My account', 'user')
      ]
    }
  ];

  const BOTTOM = {
    staff: ['home', 'attendance', 'leave', 'inbox'],
    manager: ['team', 'approvals', 'team-attendance', 'inbox'],
    hr: ['hr-home', 'people', 'payroll', 'inbox'],
    admin: ['home', 'people', 'audit', 'admin']
  };
  const BOTTOM_ITEM = item('inbox', 'Notifications', 'inbox');

  const AUTH_META = {
    signin: { label: 'Sign in', group: 'Account' },
    reset: { label: 'Reset password', group: 'Account' },
    setup: { label: 'First-run setup', group: 'Account' },
    quick: { label: 'Quick clock', group: 'Account' },
    gate: { label: 'Account security', group: 'Account' },
    person: { label: 'Person profile', group: 'People' }
  };

  function userOf(D) {
    if (!D || !D.me || !D.users) return null;
    return D.users[D.me] || null;
  }

  function permsOf(D) {
    return new Set((D && D.perms) || []);
  }

  function hasAny(D, perm) {
    if (!perm) return true;
    return (Array.isArray(perm) ? perm : [perm]).some(p => window.UI && window.UI.hasPerm ? window.UI.hasPerm(D, p) : permsOf(D).has(p));
  }

  function visible(itemDef, D, role) {
    if (itemDef.roles && !itemDef.roles.includes(role)) return false;
    if (itemDef.perm && !hasAny(D, itemDef.perm)) return false;
    if (itemDef.when && !itemDef.when(D)) return false;
    return true;
  }

  function groupsForRole(role) {
    if (role === 'staff') return EMPLOYEE_GROUPS;
    if (role === 'manager') return MANAGER_GROUPS;
    if (role === 'hr') return HR_GROUPS;
    return ADMIN_GROUPS;
  }

  function labelFor(itemDef, role) {
    if (role === 'admin' && itemDef.route === 'home') return 'Admin home';
    return itemDef.label;
  }

  function forUser(D) {
    const me = userOf(D);
    if (!me) return [];
    const role = me.role || 'staff';
    return groupsForRole(role).map(g => {
      if (g.roles && !g.roles.includes(role)) return null;
      const items = g.items.filter(i => visible(i, D, role)).map(i => ({ ...i, label: labelFor(i, role) }));
      return items.length ? { ...g, items } : null;
    }).filter(Boolean);
  }

  function meta(route, D) {
    if (AUTH_META[route]) return AUTH_META[route];
    const groups = D ? forUser(D) : [];
    for (const g of groups) {
      const hit = g.items.find(i => i.route === route);
      if (hit) return { label: hit.label, group: g.label, icon: hit.icon, item: hit };
    }
    return { label: route || 'Home', group: '', icon: 'dot' };
  }

  function bottomFor(D, hasRoute) {
    const me = userOf(D);
    if (!me) return [];
    const role = me.role || 'staff';
    const groups = forUser(D);
    const all = groups.flatMap(g => g.items).filter(i => !hasRoute || hasRoute(i.route));
    const routes = BOTTOM[role] || BOTTOM.staff;
    const out = [];
    routes.forEach(r => {
      const hit = all.find(i => i.route === r);
      if (hit) out.push(hit);
    });
    if (!out.some(i => i.route === 'inbox')) {
      const inbox = all.find(i => i.route === 'inbox');
      if (inbox) out.push(inbox);
    }
    if (out.length < 4) {
      all.forEach(i => { if (out.length < 4 && !out.some(o => o.route === i.route)) out.push(i); });
    }
    if (!out.length) out.push(BOTTOM_ITEM);
    return out.slice(0, 5);
  }

  window.Nav = { groups: ADMIN_GROUPS, forUser, meta, bottomFor };
})();
