'use strict';
/* Combined MongoDB repositories facade covering all 50 logical collections. */
const { blank, normalise } = require('../../public/core.js').util;
const { ALL_COLLECTIONS } = require('../indexes');
const createSettingsRepo = require('./settingsRepo');
const createUsersRepo = require('./usersRepo');
const createAttendanceRepo = require('./attendanceRepo');
const createRequestsRepo = require('./requestsRepo');
const createPayrollRepo = require('./payrollRepo');
const createLogsRepo = require('./logsRepo');
const createSessionsRepo = require('./sessionsRepo');
const createFilesRepo = require('./filesRepo');

module.exports = function createRepositories(conn) {
  const settings = createSettingsRepo(conn);
  const users = createUsersRepo(conn);
  const attendance = createAttendanceRepo(conn);
  const requests = createRequestsRepo(conn);
  const payroll = createPayrollRepo(conn);
  const logs = createLogsRepo(conn);
  const sessions = createSessionsRepo(conn);
  const files = createFilesRepo(conn);

  async function replaceFullState(data, opts = {}) {
    const nd = normalise(data || {});
    const validUserIds = new Set(Object.keys(nd.users));
    await conn.withTransaction(async () => {
      await settings.saveAllSettings(nd.settings, nd.v || 4);
      await settings.replaceAllRoles(nd.roles);
      await settings.replaceAllHolidays(nd.holidays);
      await users.replaceAllUsers(nd.users);
      await users.replaceAllTeams(nd.teams, validUserIds);
      await users.replaceAllResets(nd.resets, validUserIds);
      await users.replaceAllApiKeys(nd.apiKeys);
      await users.replaceAllDevices(nd.devices, validUserIds);
      await attendance.replaceAllDays(nd.days, validUserIds);
      await attendance.replaceAllRoster(nd.roster, validUserIds);
      await attendance.replaceAllSwaps(nd.swaps, validUserIds);
      await attendance.replaceAllOpenShifts(nd.openShifts);
      await attendance.replaceAllAbsAck(nd.absAck, validUserIds);
      await requests.replaceAllLeaves(nd.leaves, validUserIds);
      await requests.replaceAllCorr(nd.corr, validUserIds);
      await requests.replaceAllReqs(nd.reqs, validUserIds);
      await requests.replaceAllDec(nd.dec, validUserIds);
      await payroll.replaceAllPayroll(nd.payroll);
      await payroll.replaceAllReports(nd.reports, validUserIds);
      await payroll.replaceAllPerf(nd.perf, validUserIds);
      await logs.replaceAllAudit(nd.audit);
      await logs.replaceAllMailLog(nd.mailLog);
      await logs.replaceAllJobState(nd.mailState);
      await logs.replaceAllNotifications(nd.notes, validUserIds);
      await logs.replaceAllAnnouncements(nd.announce);
      if (opts.clearSystemInit) {
        await conn.collection('app_settings').deleteOne({ key: 'system_initialized' }, conn.getActiveSession() ? { session: conn.getActiveSession() } : {});
      } else if (Object.keys(nd.users).length > 0 && !(await settings.isSystemInitialized())) {
        await settings.markSystemInitialized({ source: opts.initSource || 'restore' });
      }
    });
    return nd;
  }

  async function loadFullState() {
    if (!(await settings.isInitialized())) {
      const fresh = blank();
      await conn.withTransaction(async () => {
        await settings.saveAllSettings(fresh.settings, fresh.v || 4);
      });
      return fresh;
    }
    const [
      stWrap, usersMap, teamsMap, daysMap, leavesMap, corrMap, decMap,
      rosterMap, holidaysMap, auditList, mailLogList, mailStateMap,
      rolesMap, reqsMap, swapsMap, openShiftsMap, notesMap, announceMap,
      reportsMap, apiKeysMap, resetsMap, devicesMap, payrollMap, absAckMap, perfMap
    ] = await Promise.all([
      settings.loadSettings(),
      users.loadUsers(),
      users.loadTeams(),
      attendance.loadDays(),
      requests.loadLeaves(),
      requests.loadCorr(),
      requests.loadDec(),
      attendance.loadRoster(),
      settings.loadHolidays(),
      logs.loadAudit(20000),
      logs.loadMailLog(2000),
      logs.loadJobState(),
      settings.loadRoles(),
      requests.loadReqs(),
      attendance.loadSwaps(),
      attendance.loadOpenShifts(),
      logs.loadNotifications(),
      logs.loadAnnouncements(),
      payroll.loadReports(),
      users.loadApiKeys(),
      users.loadResets(),
      users.loadDevices(),
      payroll.loadPayroll(),
      attendance.loadAbsAck(),
      payroll.loadPerf()
    ]);

    return normalise({
      v: stWrap.v,
      settings: stWrap.settings,
      users: usersMap,
      teams: teamsMap,
      days: daysMap,
      leaves: leavesMap,
      corr: corrMap,
      dec: decMap,
      roster: rosterMap,
      holidays: holidaysMap,
      audit: auditList,
      mailLog: mailLogList,
      mailState: mailStateMap,
      roles: rolesMap,
      reqs: reqsMap,
      swaps: swapsMap,
      openShifts: openShiftsMap,
      notes: notesMap,
      announce: announceMap,
      reports: reportsMap,
      apiKeys: apiKeysMap,
      resets: resetsMap,
      devices: devicesMap,
      certs: {},
      payroll: payrollMap,
      absAck: absAckMap,
      perf: perfMap
    });
  }

  async function getRecordCounts() {
    const counts = {};
    const sOpt = conn.getActiveSession() ? { session: conn.getActiveSession() } : {};
    await Promise.all(ALL_COLLECTIONS.map(async name => {
      if (name === 'schema_migrations' || name === 'app_settings') return;
      counts[name] = await conn.collection(name).countDocuments({}, sOpt);
    }));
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
