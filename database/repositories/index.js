'use strict';
const { blank, normalise } = require('../../public/core.js').util;
const createSettingsRepo = require('./settingsRepo');
const createUsersRepo = require('./usersRepo');
const createAttendanceRepo = require('./attendanceRepo');
const createRequestsRepo = require('./requestsRepo');
const createPayrollRepo = require('./payrollRepo');
const createLogsRepo = require('./logsRepo');
const createSessionsRepo = require('./sessionsRepo');
const createFilesRepo = require('./filesRepo');

module.exports = function createRepositories(conn) {
  const { db } = conn;
  const settings = createSettingsRepo(db);
  const users = createUsersRepo(db);
  const attendance = createAttendanceRepo(db);
  const requests = createRequestsRepo(db);
  const payroll = createPayrollRepo(db);
  const logs = createLogsRepo(db);
  const sessions = createSessionsRepo(db);
  const files = createFilesRepo(db);

  function replaceFullState(data) {
    const nd = normalise(data || {});
    const validUserIds = new Set(Object.keys(nd.users));
    conn.txImmediate(() => {
      settings.saveAllSettings(nd.settings, nd.v || 4);
      settings.replaceAllRoles(nd.roles);
      settings.replaceAllHolidays(nd.holidays);
      users.replaceAllUsers(nd.users);
      users.replaceAllTeams(nd.teams, validUserIds);
      users.replaceAllResets(nd.resets, validUserIds);
      users.replaceAllApiKeys(nd.apiKeys);
      users.replaceAllDevices(nd.devices, validUserIds);
      attendance.replaceAllDays(nd.days, validUserIds);
      attendance.replaceAllRoster(nd.roster, validUserIds);
      attendance.replaceAllSwaps(nd.swaps, validUserIds);
      attendance.replaceAllOpenShifts(nd.openShifts);
      attendance.replaceAllAbsAck(nd.absAck, validUserIds);
      requests.replaceAllLeaves(nd.leaves, validUserIds);
      requests.replaceAllCorr(nd.corr, validUserIds);
      requests.replaceAllReqs(nd.reqs, validUserIds);
      requests.replaceAllDec(nd.dec, validUserIds);
      payroll.replaceAllPayroll(nd.payroll);
      payroll.replaceAllReports(nd.reports, validUserIds);
      payroll.replaceAllPerf(nd.perf, validUserIds);
      logs.replaceAllAudit(nd.audit);
      logs.replaceAllMailLog(nd.mailLog);
      logs.replaceAllJobState(nd.mailState);
      logs.replaceAllNotifications(nd.notes, validUserIds);
      logs.replaceAllAnnouncements(nd.announce);
    });
    return nd;
  }

  function loadFullState() {
    if (!settings.isInitialized()) {
      const fresh = blank();
      replaceFullState(fresh);
      return fresh;
    }
    const { v, settings: st } = settings.loadSettings();
    const raw = {
      v,
      settings: st,
      users: users.loadUsers(),
      teams: users.loadTeams(),
      days: attendance.loadDays(),
      leaves: requests.loadLeaves(),
      corr: requests.loadCorr(),
      dec: requests.loadDec(),
      roster: attendance.loadRoster(),
      holidays: settings.loadHolidays(),
      audit: logs.loadAudit(20000),
      mailLog: logs.loadMailLog(2000),
      mailState: logs.loadJobState(),
      roles: settings.loadRoles(),
      reqs: requests.loadReqs(),
      swaps: attendance.loadSwaps(),
      openShifts: attendance.loadOpenShifts(),
      notes: logs.loadNotifications(),
      announce: logs.loadAnnouncements(),
      reports: payroll.loadReports(),
      apiKeys: users.loadApiKeys(),
      resets: users.loadResets(),
      devices: users.loadDevices(),
      certs: {},
      payroll: payroll.loadPayroll(),
      absAck: attendance.loadAbsAck(),
      perf: payroll.loadPerf()
    };
    return normalise(raw);
  }

  function getRecordCounts() {
    const tables = [
      'users', 'roles', 'holidays', 'attendance_days', 'attendance_breaks',
      'attendance_segments', 'attendance_history', 'leaves', 'attendance_corrections',
      'requests', 'decisions', 'roster', 'shift_swaps', 'open_shifts', 'absence_acks',
      'notifications', 'announcements', 'saved_reports', 'api_keys', 'password_resets',
      'devices', 'payroll_periods', 'performance_goals', 'performance_reviews',
      'audit_logs', 'mail_logs', 'job_state', 'sessions', 'files', 'backup_metadata',
      'user_documents', 'delegations', 'user_onboarding_tasks', 'user_role_permissions',
      'manager_teams', 'manager_team_members', 'companies', 'branches',
      'locations', 'departments', 'shifts', 'leave_types', 'offices', 'policies',
      'blackouts', 'webhooks', 'pay_connectors', 'onboarding_templates'
    ];
    const counts = {};
    for (const t of tables) {
      counts[t] = db.prepare(`SELECT COUNT(*) AS cnt FROM ${t}`).get().cnt;
    }
    return counts;
  }

  return {
    settings,
    users,
    attendance,
    requests,
    payroll,
    logs,
    sessions,
    files,
    loadFullState,
    replaceFullState,
    getRecordCounts
  };
};
