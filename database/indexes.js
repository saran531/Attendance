'use strict';
/* MongoDB collection definitions, validators, and indexes covering all 50 logical collections
   mapped from the previous SQLite schema. Designed for MongoDB Atlas Free tier (100-150 employees). */

const ALL_COLLECTIONS = [
  // System & organisation (15)
  'schema_migrations', 'app_settings', 'companies', 'branches', 'locations',
  'departments', 'shifts', 'leave_types', 'offices', 'policies',
  'blackouts', 'webhooks', 'pay_connectors', 'onboarding_templates', 'roles',
  // User & authentication (11)
  'users', 'user_role_permissions', 'manager_teams', 'manager_team_members',
  'user_documents', 'delegations', 'user_onboarding_tasks',
  'sessions', 'password_resets', 'api_keys', 'devices',
  // Attendance management (4)
  'attendance_days', 'attendance_breaks', 'attendance_segments', 'attendance_history',
  // Leave & request management (9)
  'leaves', 'attendance_corrections', 'requests', 'decisions',
  'roster', 'holidays', 'shift_swaps', 'open_shifts', 'absence_acks',
  // Notifications & reports (6)
  'notifications', 'announcements', 'saved_reports',
  'payroll_periods', 'performance_goals', 'performance_reviews',
  // Audit & system operations (5)
  'audit_logs', 'mail_logs', 'job_state', 'files', 'backup_metadata'
];

const VALIDATORS = {
  users: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['id', 'username', 'usernameLower', 'name', 'role'],
      properties: {
        id: { bsonType: 'string' },
        username: { bsonType: 'string' },
        usernameLower: { bsonType: 'string' },
        name: { bsonType: 'string' },
        role: { enum: ['staff', 'manager', 'hr', 'admin'] },
        active: { bsonType: 'bool' }
      }
    }
  },
  roles: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['id', 'name', 'base', 'scope'],
      properties: {
        base: { enum: ['staff', 'manager', 'hr', 'admin'] },
        scope: { enum: ['self', 'team', 'company', 'all'] }
      }
    }
  },
  requests: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['id', 'uid', 'kind'],
      properties: {
        kind: { enum: ['wfh', 'onduty', 'permission'] }
      }
    }
  },
  devices: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['id', 'kind'],
      properties: {
        kind: { enum: ['user', 'kiosk'] }
      }
    }
  },
  attendance_days: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['uid', 'date']
    }
  },
  files: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['id', 'uid', 'kind'],
      properties: {
        kind: { enum: ['photo', 'cert', 'doc'] }
      }
    }
  }
};

const INDEX_SPECS = {
  schema_migrations: [
    [{ version: 1 }, { unique: true, name: 'ux_schema_migrations_version' }]
  ],
  app_settings: [
    [{ key: 1 }, { unique: true, name: 'ux_app_settings_key' }]
  ],
  companies: [
    [{ id: 1 }, { unique: true, name: 'ux_companies_id' }]
  ],
  branches: [
    [{ id: 1 }, { unique: true, name: 'ux_branches_id' }],
    [{ company_id: 1 }, { name: 'ix_branches_company' }]
  ],
  locations: [
    [{ name: 1 }, { unique: true, name: 'ux_locations_name' }]
  ],
  departments: [
    [{ name: 1 }, { unique: true, name: 'ux_departments_name' }]
  ],
  shifts: [
    [{ id: 1 }, { unique: true, name: 'ux_shifts_id' }]
  ],
  leave_types: [
    [{ nameLower: 1 }, { unique: true, name: 'ux_leave_types_name' }]
  ],
  offices: [
    [{ id: 1 }, { unique: true, name: 'ux_offices_id' }]
  ],
  policies: [
    [{ id: 1 }, { unique: true, name: 'ux_policies_id' }]
  ],
  blackouts: [
    [{ date_from: 1, date_to: 1 }, { name: 'ix_blackouts_dates' }]
  ],
  webhooks: [
    [{ id: 1 }, { unique: true, name: 'ux_webhooks_id' }]
  ],
  pay_connectors: [
    [{ id: 1 }, { unique: true, name: 'ux_pay_connectors_id' }]
  ],
  onboarding_templates: [
    [{ id: 1 }, { unique: true, name: 'ux_onboarding_templates_id' }]
  ],
  roles: [
    [{ id: 1 }, { unique: true, name: 'ux_roles_id' }],
    [{ nameLower: 1 }, { unique: true, name: 'ux_roles_name' }]
  ],
  users: [
    [{ id: 1 }, { unique: true, name: 'ux_users_id' }],
    [{ usernameLower: 1 }, { unique: true, name: 'ux_users_username' }],
    [{ empIdLower: 1 }, { unique: true, partialFilterExpression: { empIdLower: { $type: 'string', $gt: '' } }, name: 'ux_users_emp_id_partial' }],
    [{ emailLower: 1 }, { name: 'ix_users_email' }],
    [{ manager: 1 }, { name: 'ix_users_manager' }],
    [{ dept: 1 }, { name: 'ix_users_dept' }],
    [{ region: 1 }, { name: 'ix_users_region' }],
    [{ role: 1, active: 1 }, { name: 'ix_users_role_active' }]
  ],
  user_role_permissions: [
    [{ uid: 1, perm: 1 }, { unique: true, name: 'ux_user_role_perms_uid_perm' }],
    [{ perm: 1 }, { name: 'ix_user_role_perms_perm' }]
  ],
  manager_teams: [
    [{ id: 1 }, { unique: true, name: 'ux_manager_teams_id' }],
    [{ manager_uid: 1 }, { unique: true, name: 'ux_manager_teams_mgr' }],
    [{ dept: 1 }, { name: 'ix_manager_teams_dept' }]
  ],
  manager_team_members: [
    [{ team_id: 1, employee_uid: 1 }, { unique: true, name: 'ux_manager_team_members' }],
    [{ employee_uid: 1 }, { name: 'ix_manager_team_members_emp' }]
  ],
  user_documents: [
    [{ uid: 1, sort_order: 1 }, { name: 'ix_user_documents_uid' }]
  ],
  delegations: [
    [{ uid: 1 }, { unique: true, name: 'ux_delegations_uid' }],
    [{ to_uid: 1, date_from: 1, date_until: 1 }, { name: 'ix_delegations_to' }]
  ],
  user_onboarding_tasks: [
    [{ uid: 1, id: 1 }, { unique: true, name: 'ux_user_onboarding_tasks' }],
    [{ uid: 1, sort_order: 1 }, { name: 'ix_user_onboarding_order' }]
  ],
  sessions: [
    [{ token_hash: 1 }, { unique: true, name: 'ux_sessions_token_hash' }],
    [{ uid: 1 }, { name: 'ix_sessions_uid' }],
    [{ created_at: 1 }, { name: 'ix_sessions_created' }],
    [{ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'ttl_sessions_expires' }]
  ],
  password_resets: [
    [{ token_hash: 1 }, { unique: true, name: 'ux_resets_token_hash' }],
    [{ uid: 1 }, { name: 'ix_resets_uid' }],
    [{ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'ttl_resets_expires' }]
  ],
  api_keys: [
    [{ id: 1 }, { unique: true, name: 'ux_api_keys_id' }],
    [{ hash: 1 }, { unique: true, name: 'ux_api_keys_hash' }]
  ],
  devices: [
    [{ id: 1 }, { unique: true, name: 'ux_devices_id' }],
    [{ uid: 1 }, { name: 'ix_devices_uid' }],
    [{ kind: 1, status: 1 }, { name: 'ix_devices_kind' }]
  ],
  attendance_days: [
    [{ uid: 1, date: 1 }, { unique: true, name: 'ux_attendance_uid_date' }],
    [{ date: 1 }, { name: 'ix_attendance_date' }],
    [{ uid: 1, out_ms: 1 }, { name: 'ix_attendance_open' }]
  ],
  attendance_breaks: [
    [{ uid: 1, date: 1, sort_order: 1 }, { name: 'ix_attendance_breaks_day' }]
  ],
  attendance_segments: [
    [{ uid: 1, date: 1, seq: 1 }, { name: 'ix_attendance_segments_day' }]
  ],
  attendance_history: [
    [{ uid: 1, date: 1, at: 1 }, { name: 'ix_attendance_history_day' }]
  ],
  leaves: [
    [{ id: 1 }, { unique: true, name: 'ux_leaves_id' }],
    [{ uid: 1, date_from: 1, date_to: 1 }, { name: 'ix_leaves_uid_dates' }],
    [{ date_from: 1, date_to: 1 }, { name: 'ix_leaves_dates' }]
  ],
  attendance_corrections: [
    [{ id: 1 }, { unique: true, name: 'ux_corr_id' }],
    [{ uid: 1, date: 1 }, { name: 'ix_corr_uid_date' }]
  ],
  requests: [
    [{ id: 1 }, { unique: true, name: 'ux_requests_id' }],
    [{ uid: 1, kind: 1 }, { name: 'ix_requests_uid_kind' }]
  ],
  decisions: [
    [{ uid: 1, dec_key: 1 }, { unique: true, name: 'ux_decisions_uid_key' }],
    [{ status: 1, at: -1 }, { name: 'ix_decisions_status_at' }],
    [{ by_uid: 1, at: -1 }, { name: 'ix_decisions_approver' }]
  ],
  roster: [
    [{ uid: 1, date: 1 }, { unique: true, name: 'ux_roster_uid_date' }],
    [{ date: 1 }, { name: 'ix_roster_date' }]
  ],
  holidays: [
    [{ id: 1 }, { unique: true, name: 'ux_holidays_id' }],
    [{ region: 1, date: 1 }, { name: 'ix_holidays_region_date' }]
  ],
  shift_swaps: [
    [{ id: 1 }, { unique: true, name: 'ux_swaps_id' }],
    [{ from_uid: 1, date: 1 }, { name: 'ix_swaps_from' }],
    [{ to_uid: 1, date: 1 }, { name: 'ix_swaps_to' }]
  ],
  open_shifts: [
    [{ id: 1 }, { unique: true, name: 'ux_open_shifts_id' }],
    [{ region: 1, date: 1 }, { name: 'ix_open_shifts_region_date' }]
  ],
  absence_acks: [
    [{ uid: 1, date: 1 }, { unique: true, name: 'ux_absence_acks_uid_date' }]
  ],
  notifications: [
    [{ uid: 1, id: 1 }, { unique: true, name: 'ux_notifications_uid_id' }],
    [{ uid: 1, at: -1 }, { name: 'ix_notifications_uid_at' }],
    [{ uid: 1, read: 1 }, { name: 'ix_notifications_uid_read' }]
  ],
  announcements: [
    [{ id: 1 }, { unique: true, name: 'ux_announcements_id' }],
    [{ created: -1 }, { name: 'ix_announcements_created' }]
  ],
  saved_reports: [
    [{ id: 1 }, { unique: true, name: 'ux_saved_reports_id' }],
    [{ owner_uid: 1 }, { name: 'ix_saved_reports_owner' }]
  ],
  payroll_periods: [
    [{ month: 1 }, { unique: true, name: 'ux_payroll_month' }]
  ],
  performance_goals: [
    [{ id: 1 }, { unique: true, name: 'ux_perf_goals_id' }],
    [{ uid: 1 }, { name: 'ix_perf_goals_uid' }]
  ],
  performance_reviews: [
    [{ id: 1 }, { unique: true, name: 'ux_perf_reviews_id' }],
    [{ uid: 1 }, { name: 'ix_perf_reviews_uid' }]
  ],
  audit_logs: [
    [{ at: -1 }, { name: 'ix_audit_at_desc' }],
    [{ by_uid: 1, at: -1 }, { name: 'ix_audit_by' }]
  ],
  mail_logs: [
    [{ at: -1 }, { name: 'ix_mail_logs_at_desc' }]
  ],
  job_state: [
    [{ job_key: 1 }, { unique: true, name: 'ux_job_state_key' }]
  ],
  files: [
    [{ id: 1 }, { unique: true, name: 'ux_files_id' }],
    [{ uid: 1, kind: 1 }, { name: 'ix_files_uid_kind' }],
    [{ kind: 1, ref_id: 1 }, { name: 'ix_files_kind_ref' }]
  ],
  backup_metadata: [
    [{ filename: 1 }, { unique: true, name: 'ux_backup_metadata_filename' }],
    [{ created_at: -1 }, { name: 'ix_backup_metadata_created' }]
  ]
};

async function ensureCollectionsAndIndexes(db) {
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name));

  for (const name of ALL_COLLECTIONS) {
    const validator = VALIDATORS[name];
    if (!existing.has(name)) {
      const createOpts = validator ? { validator, validationLevel: 'moderate', validationAction: 'error' } : {};
      try {
        await db.createCollection(name, createOpts);
      } catch (e) {
        if (e && e.code !== 48) throw e; // NamespaceExists is safe under concurrent startup
      }
    } else if (validator) {
      try {
        await db.command({ collMod: name, validator, validationLevel: 'moderate', validationAction: 'error' });
      } catch (e) {
        // Ignore if user role lacks collMod permission on restricted clusters
      }
    }

    const specs = INDEX_SPECS[name] || [];
    const col = db.collection(name);
    for (const [keys, opts] of specs) {
      try {
        await col.createIndex(keys, opts);
      } catch (e) {
        // Retry without crashing only if an identical index exists under an older name
        if (e && (e.code === 85 || e.code === 86)) continue;
        throw e;
      }
    }
  }
}

module.exports = {
  ALL_COLLECTIONS,
  VALIDATORS,
  INDEX_SPECS,
  ensureCollectionsAndIndexes
};
