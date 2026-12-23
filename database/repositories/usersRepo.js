'use strict';

module.exports = function createUsersRepo(db) {
  const stmtUpsertUser = db.prepare(`
    INSERT INTO users (
      id, username, name, emp_id, dept, title, region, shift, role, role_id, manager,
      email, phone, emergency, notes, lang, active, created, join_date, exit_date,
      must_change, must_tfa, ot_eligible, erased, salt, algo, hash, pw_at,
      tfa_json, tfa_pending_json, onboard_done, onboard_at, onboard_template_id,
      offboard_json, prefs_json, employment_type, has_custom_perms
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?
    )
    ON CONFLICT(id) DO UPDATE SET
      username = excluded.username,
      name = excluded.name,
      emp_id = excluded.emp_id,
      dept = excluded.dept,
      title = excluded.title,
      region = excluded.region,
      shift = excluded.shift,
      role = excluded.role,
      role_id = excluded.role_id,
      manager = excluded.manager,
      email = excluded.email,
      phone = excluded.phone,
      emergency = excluded.emergency,
      notes = excluded.notes,
      lang = excluded.lang,
      active = excluded.active,
      created = excluded.created,
      join_date = excluded.join_date,
      exit_date = excluded.exit_date,
      must_change = excluded.must_change,
      must_tfa = excluded.must_tfa,
      ot_eligible = excluded.ot_eligible,
      erased = excluded.erased,
      salt = excluded.salt,
      algo = excluded.algo,
      hash = excluded.hash,
      pw_at = excluded.pw_at,
      tfa_json = excluded.tfa_json,
      tfa_pending_json = excluded.tfa_pending_json,
      onboard_done = excluded.onboard_done,
      onboard_at = excluded.onboard_at,
      onboard_template_id = excluded.onboard_template_id,
      offboard_json = excluded.offboard_json,
      prefs_json = excluded.prefs_json,
      employment_type = excluded.employment_type,
      has_custom_perms = excluded.has_custom_perms
  `);

  const stmtGetUsers = db.prepare('SELECT * FROM users');
  const stmtClearUsers = db.prepare('DELETE FROM users');

  const stmtClearDocs = db.prepare('DELETE FROM user_documents WHERE uid = ?');
  const stmtInsertDoc = db.prepare(
    'INSERT INTO user_documents (uid, name, url, file_path, by_uid, at, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const stmtGetAllDocs = db.prepare('SELECT * FROM user_documents ORDER BY uid, sort_order, id');

  const stmtDeleteDelegation = db.prepare('DELETE FROM delegations WHERE uid = ?');
  const stmtUpsertDelegation = db.prepare(
    'INSERT INTO delegations (uid, to_uid, date_from, date_until) VALUES (?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET to_uid = excluded.to_uid, date_from = excluded.date_from, date_until = excluded.date_until'
  );
  const stmtGetAllDelegations = db.prepare('SELECT * FROM delegations');

  const stmtClearOnboardTasks = db.prepare('DELETE FROM user_onboarding_tasks WHERE uid = ?');
  const stmtInsertOnboardTask = db.prepare(
    'INSERT INTO user_onboarding_tasks (id, uid, label, done, at, by_uid, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const stmtGetAllOnboardTasks = db.prepare('SELECT * FROM user_onboarding_tasks ORDER BY uid, sort_order');

  const stmtClearRolePerms = db.prepare('DELETE FROM user_role_permissions WHERE uid = ?');
  const stmtInsertRolePerm = db.prepare(
    'INSERT INTO user_role_permissions (uid, perm, granted_by, created_at) VALUES (?, ?, ?, ?)'
  );
  const stmtGetAllRolePerms = db.prepare('SELECT * FROM user_role_permissions ORDER BY uid, perm');

  const stmtUpsertTeam = db.prepare(
    'INSERT INTO manager_teams (id, manager_uid, name, dept, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET manager_uid = excluded.manager_uid, name = excluded.name, dept = excluded.dept, updated_at = excluded.updated_at'
  );
  const stmtDeleteTeam = db.prepare('DELETE FROM manager_teams WHERE id = ?');
  const stmtDeleteTeamByMgr = db.prepare('DELETE FROM manager_teams WHERE manager_uid = ?');
  const stmtClearTeams = db.prepare('DELETE FROM manager_teams');
  const stmtGetAllTeams = db.prepare('SELECT * FROM manager_teams ORDER BY created_at, id');
  const stmtClearTeamMembers = db.prepare('DELETE FROM manager_team_members WHERE team_id = ?');
  const stmtInsertTeamMember = db.prepare(
    'INSERT OR IGNORE INTO manager_team_members (team_id, employee_uid, added_at) VALUES (?, ?, ?)'
  );
  const stmtDeleteMemberEverywhere = db.prepare('DELETE FROM manager_team_members WHERE employee_uid = ?');
  const stmtGetAllTeamMembers = db.prepare('SELECT * FROM manager_team_members ORDER BY team_id, added_at, employee_uid');

  const stmtUpsertReset = db.prepare(
    'INSERT INTO password_resets (token_hash, uid, kind, exp) VALUES (?, ?, ?, ?) ON CONFLICT(token_hash) DO UPDATE SET uid = excluded.uid, kind = excluded.kind, exp = excluded.exp'
  );
  const stmtDeleteReset = db.prepare('DELETE FROM password_resets WHERE token_hash = ?');
  const stmtDeleteResetsByUser = db.prepare('DELETE FROM password_resets WHERE uid = ?');
  const stmtPruneResets = db.prepare('DELETE FROM password_resets WHERE exp < ?');
  const stmtGetResets = db.prepare('SELECT * FROM password_resets');
  const stmtClearResets = db.prepare('DELETE FROM password_resets');

  const stmtUpsertApiKey = db.prepare(
    'INSERT INTO api_keys (id, name, hash, prefix, created, by_uid, last_used) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, hash = excluded.hash, prefix = excluded.prefix, created = excluded.created, by_uid = excluded.by_uid, last_used = excluded.last_used'
  );
  const stmtTouchApiKey = db.prepare('UPDATE api_keys SET last_used = ? WHERE id = ?');
  const stmtDeleteApiKey = db.prepare('DELETE FROM api_keys WHERE id = ?');
  const stmtGetApiKeys = db.prepare('SELECT * FROM api_keys');
  const stmtClearApiKeys = db.prepare('DELETE FROM api_keys');

  const stmtUpsertDevice = db.prepare(
    'INSERT INTO devices (id, dev, uid, kind, label, hash, first_seen, last_seen, ip, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET dev = excluded.dev, uid = excluded.uid, kind = excluded.kind, label = excluded.label, hash = excluded.hash, first_seen = excluded.first_seen, last_seen = excluded.last_seen, ip = excluded.ip, status = excluded.status'
  );
  const stmtDeleteDevice = db.prepare('DELETE FROM devices WHERE id = ?');
  const stmtDeleteUserDevices = db.prepare('DELETE FROM devices WHERE uid = ?');
  const stmtGetDevices = db.prepare('SELECT * FROM devices');
  const stmtClearDevices = db.prepare('DELETE FROM devices');

  function upsertUserCore(u) {
    const ob = u.onboard && typeof u.onboard === 'object' ? u.onboard : null;
    stmtUpsertUser.run(
      u.id,
      u.username || '',
      u.name || '',
      u.empId || '',
      u.dept || '',
      u.title || '',
      u.region || '',
      u.shift || '',
      u.role || 'staff',
      u.roleId || '',
      u.manager || '',
      u.email || '',
      u.phone || '',
      u.emergency || '',
      u.notes || '',
      u.lang || 'en',
      u.active === false ? 0 : 1,
      u.created || Date.now(),
      u.joinDate || '',
      u.exitDate || '',
      u.mustChange ? 1 : 0,
      u.mustTfa ? 1 : 0,
      u.otEligible === false ? 0 : null,
      u.erased ? +u.erased : null,
      u.salt || '',
      u.algo || '',
      u.hash || '',
      u.pwAt ? +u.pwAt : null,
      u.tfa ? JSON.stringify(u.tfa) : null,
      u.tfaPending ? JSON.stringify(u.tfaPending) : null,
      ob ? (ob.done ? 1 : 0) : null,
      ob && ob.at ? +ob.at : null,
      ob && ob.templateId ? String(ob.templateId) : null,
      u.offboard ? JSON.stringify(u.offboard) : null,
      u.prefs ? JSON.stringify(u.prefs) : null,
      u.employmentType || '',
      u.hasCustomPerms ? 1 : 0
    );
  }

  function syncUserChildren(u) {
    stmtClearDocs.run(u.id);
    if (Array.isArray(u.docs)) {
      u.docs.forEach((doc, idx) => {
        if (!doc || !doc.name) return;
        stmtInsertDoc.run(u.id, doc.name, doc.url || '', doc.filePath || '', doc.by || '', doc.at || null, idx);
      });
    }

    stmtClearOnboardTasks.run(u.id);
    if (u.onboard && Array.isArray(u.onboard.tasks)) {
      const seen = new Set();
      u.onboard.tasks.forEach((t, idx) => {
        if (!t || !t.id || seen.has(t.id)) return;
        seen.add(t.id);
        stmtInsertOnboardTask.run(String(t.id), u.id, t.label || '', t.done ? 1 : 0, t.at || null, t.by || '', idx);
      });
    }

    stmtClearRolePerms.run(u.id);
    if (u.hasCustomPerms && Array.isArray(u.customPerms)) {
      const now = u.customPermsAt || u.created || Date.now();
      const by = u.customPermsBy || '';
      const seenP = new Set();
      u.customPerms.forEach(p => {
        if (!p || seenP.has(p)) return;
        seenP.add(p);
        stmtInsertRolePerm.run(u.id, String(p), by, now);
      });
    }
  }

  function syncUserDelegation(u) {
    stmtDeleteDelegation.run(u.id);
    if (u.delegate && u.delegate.to && u.delegate.from && u.delegate.until) {
      stmtUpsertDelegation.run(u.id, u.delegate.to, u.delegate.from, u.delegate.until);
    }
  }

  function upsertUser(u) {
    const run = db.transaction(() => {
      upsertUserCore(u);
      syncUserChildren(u);
      syncUserDelegation(u);
    });
    run();
  }

  function replaceAllUsers(usersMap) {
    const list = Object.values(usersMap || {});
    const ids = new Set(list.map(u => u.id));
    stmtClearUsers.run();
    for (const u of list) {
      upsertUserCore(u);
      syncUserChildren(u);
    }
    for (const u of list) {
      if (u.delegate && u.delegate.to && ids.has(u.delegate.to)) {
        syncUserDelegation(u);
      }
    }
  }

  function loadUsers() {
    const docsByUser = {};
    for (const r of stmtGetAllDocs.all()) {
      const d = { name: r.name, url: r.url };
      if (r.file_path) d.filePath = r.file_path;
      if (r.by_uid) d.by = r.by_uid;
      if (r.at) d.at = r.at;
      (docsByUser[r.uid] = docsByUser[r.uid] || []).push(d);
    }

    const delByUser = {};
    for (const r of stmtGetAllDelegations.all()) {
      delByUser[r.uid] = { to: r.to_uid, from: r.date_from, until: r.date_until };
    }

    const tasksByUser = {};
    for (const r of stmtGetAllOnboardTasks.all()) {
      const t = { id: r.id, label: r.label, done: !!r.done };
      if (r.at) t.at = r.at;
      if (r.by_uid) t.by = r.by_uid;
      (tasksByUser[r.uid] = tasksByUser[r.uid] || []).push(t);
    }

    const rolePermsByUser = {};
    for (const r of stmtGetAllRolePerms.all()) {
      (rolePermsByUser[r.uid] = rolePermsByUser[r.uid] || []).push(r.perm);
    }

    const out = {};
    for (const r of stmtGetUsers.all()) {
      const u = {
        id: r.id,
        name: r.name,
        username: r.username,
        empId: r.emp_id,
        dept: r.dept,
        title: r.title,
        region: r.region,
        shift: r.shift,
        role: r.role,
        manager: r.manager,
        email: r.email,
        active: !!r.active,
        created: r.created
      };
      if (r.role_id) u.roleId = r.role_id;
      if (r.join_date) u.joinDate = r.join_date;
      if (r.exit_date) u.exitDate = r.exit_date;
      if (r.phone) u.phone = r.phone;
      if (r.emergency) u.emergency = r.emergency;
      if (r.notes) u.notes = r.notes;
      if (r.lang && r.lang !== 'en') u.lang = r.lang; else if (r.lang) u.lang = r.lang;
      if (r.must_change) u.mustChange = true;
      if (r.must_tfa) u.mustTfa = true;
      if (r.ot_eligible === 0) u.otEligible = false;
      if (r.erased) u.erased = r.erased;
      if (r.salt) u.salt = r.salt;
      if (r.algo) u.algo = r.algo;
      if (r.hash) u.hash = r.hash;
      if (r.pw_at) u.pwAt = r.pw_at;
      if (r.tfa_json) u.tfa = JSON.parse(r.tfa_json);
      if (r.tfa_pending_json) u.tfaPending = JSON.parse(r.tfa_pending_json);
      if (delByUser[r.id]) u.delegate = delByUser[r.id];
      if (r.onboard_done != null || tasksByUser[r.id]) {
        u.onboard = {
          done: !!r.onboard_done,
          at: r.onboard_at || r.created
        };
        if (r.onboard_template_id != null) u.onboard.templateId = r.onboard_template_id;
        if (tasksByUser[r.id]) u.onboard.tasks = tasksByUser[r.id];
      }
      if (r.offboard_json) u.offboard = JSON.parse(r.offboard_json);
      if (r.prefs_json) u.prefs = JSON.parse(r.prefs_json);
      if (r.employment_type) u.employmentType = r.employment_type;
      if (r.has_custom_perms) {
        u.hasCustomPerms = true;
        u.customPerms = rolePermsByUser[r.id] || [];
      }
      if (docsByUser[r.id]) u.docs = docsByUser[r.id];
      out[r.id] = u;
    }
    return out;
  }

  function upsertTeam(t) {
    const run = db.transaction(() => {
      const now = Date.now();
      stmtUpsertTeam.run(t.id, t.managerUid, t.name || '', t.dept || '', t.createdBy || '', t.createdAt || now, t.updatedAt || now);
      stmtClearTeamMembers.run(t.id);
      const seen = new Set();
      (t.members || []).forEach(empUid => {
        if (!empUid || empUid === t.managerUid || seen.has(empUid)) return;
        seen.add(empUid);
        stmtInsertTeamMember.run(t.id, empUid, now);
      });
    });
    run();
  }

  function deleteTeam(teamId) {
    stmtDeleteTeam.run(teamId);
  }

  function deleteTeamByManager(managerUid) {
    stmtDeleteTeamByMgr.run(managerUid);
  }

  function removeMemberFromTeams(employeeUid) {
    stmtDeleteMemberEverywhere.run(employeeUid);
  }

  function replaceAllTeams(teamsMap, validUserIds) {
    stmtClearTeams.run();
    Object.values(teamsMap || {}).forEach(t => {
      if (!t || !t.id || !t.managerUid) return;
      if (validUserIds && !validUserIds.has(t.managerUid)) return;
      const members = Array.isArray(t.members)
        ? t.members.filter(eid => (!validUserIds || validUserIds.has(eid)) && eid !== t.managerUid)
        : [];
      upsertTeam({ ...t, members });
    });
  }

  function loadTeams() {
    const membersByTeam = {};
    for (const m of stmtGetAllTeamMembers.all()) {
      (membersByTeam[m.team_id] = membersByTeam[m.team_id] || []).push(m.employee_uid);
    }
    const out = {};
    for (const r of stmtGetAllTeams.all()) {
      out[r.id] = {
        id: r.id,
        managerUid: r.manager_uid,
        name: r.name,
        dept: r.dept,
        createdBy: r.created_by,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        members: membersByTeam[r.id] || []
      };
    }
    return out;
  }

  function upsertReset(tokenHash, r) {
    stmtUpsertReset.run(tokenHash, r.uid, r.kind || 'reset', r.exp);
  }
  function deleteReset(tokenHash) {
    stmtDeleteReset.run(tokenHash);
  }
  function deleteResetsByUser(uid) {
    stmtDeleteResetsByUser.run(uid);
  }
  function pruneResets(now) {
    stmtPruneResets.run(now);
  }
  function replaceAllResets(resetsMap, validUserIds) {
    stmtClearResets.run();
    Object.entries(resetsMap || {}).forEach(([k, r]) => {
      if (r && r.uid && (!validUserIds || validUserIds.has(r.uid))) upsertReset(k, r);
    });
  }
  function loadResets() {
    const out = {};
    for (const r of stmtGetResets.all()) {
      out[r.token_hash] = { uid: r.uid, kind: r.kind, exp: r.exp };
    }
    return out;
  }

  function upsertApiKey(k) {
    stmtUpsertApiKey.run(k.id, k.name || '', k.hash, k.prefix || '', k.created || Date.now(), k.by || '', k.last || 0);
  }
  function touchApiKey(id, last) {
    stmtTouchApiKey.run(last, id);
  }
  function deleteApiKey(id) {
    stmtDeleteApiKey.run(id);
  }
  function replaceAllApiKeys(keysMap) {
    stmtClearApiKeys.run();
    Object.values(keysMap || {}).forEach(upsertApiKey);
  }
  function loadApiKeys() {
    const out = {};
    for (const r of stmtGetApiKeys.all()) {
      out[r.id] = { id: r.id, name: r.name, hash: r.hash, prefix: r.prefix, created: r.created, by: r.by_uid, last: r.last_used };
    }
    return out;
  }

  function upsertDevice(d) {
    stmtUpsertDevice.run(
      d.id,
      d.dev || '',
      d.uid || null,
      d.kind || 'user',
      d.label || '',
      d.hash || '',
      d.first || Date.now(),
      d.last || 0,
      d.ip || '',
      d.status || 'approved'
    );
  }
  function deleteDevice(id) {
    stmtDeleteDevice.run(id);
  }
  function deleteUserDevices(uid) {
    stmtDeleteUserDevices.run(uid);
  }
  function replaceAllDevices(devicesMap, validUserIds) {
    stmtClearDevices.run();
    Object.values(devicesMap || {}).forEach(d => {
      if (!d || !d.id) return;
      if (d.uid && validUserIds && !validUserIds.has(d.uid)) return;
      upsertDevice(d);
    });
  }
  function loadDevices() {
    const out = {};
    for (const r of stmtGetDevices.all()) {
      const d = {
        id: r.id,
        kind: r.kind,
        label: r.label,
        first: r.first_seen,
        last: r.last_seen,
        status: r.status
      };
      if (r.dev) d.dev = r.dev;
      if (r.uid) d.uid = r.uid;
      if (r.hash) d.hash = r.hash;
      if (r.ip) d.ip = r.ip;
      out[r.id] = d;
    }
    return out;
  }

  return {
    upsertUser,
    replaceAllUsers,
    loadUsers,
    upsertTeam,
    deleteTeam,
    deleteTeamByManager,
    removeMemberFromTeams,
    replaceAllTeams,
    loadTeams,
    upsertReset,
    deleteReset,
    deleteResetsByUser,
    pruneResets,
    replaceAllResets,
    loadResets,
    upsertApiKey,
    touchApiKey,
    deleteApiKey,
    replaceAllApiKeys,
    loadApiKeys,
    upsertDevice,
    deleteDevice,
    deleteUserDevices,
    replaceAllDevices,
    loadDevices
  };
};
