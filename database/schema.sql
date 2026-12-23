-- SQLite schema for Attendance Management + HRMS
-- Enforces foreign keys, primary keys, check constraints, and query indexes.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);

-- Key-value configuration settings (scalars and nested config objects)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Organisation structure
CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  company_id TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS locations (
  name TEXT PRIMARY KEY,
  start_time TEXT NOT NULL DEFAULT '',
  grace INTEGER,
  tz TEXT NOT NULL,
  company_id TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS departments (
  name TEXT PRIMARY KEY,
  head_uid TEXT NOT NULL DEFAULT '',
  parent_name TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS shifts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  grace INTEGER NOT NULL DEFAULT 0,
  hours REAL NOT NULL DEFAULT 8,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS leave_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  days REAL,
  carry REAL NOT NULL DEFAULT 0,
  accrue INTEGER NOT NULL DEFAULT 0,
  paid INTEGER NOT NULL DEFAULT 1,
  toil INTEGER NOT NULL DEFAULT 0,
  notice INTEGER NOT NULL DEFAULT 0,
  max_run REAL NOT NULL DEFAULT 0,
  cert_days INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS offices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  radius REAL NOT NULL DEFAULT 200,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS policies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  match_json TEXT NOT NULL,
  set_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS blackouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date_from TEXT NOT NULL,
  date_to TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  types_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS webhooks (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  secret TEXT NOT NULL DEFAULT '',
  events_json TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pay_connectors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  secret TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS onboarding_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tasks_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  base TEXT NOT NULL CHECK (base IN ('staff', 'manager', 'hr', 'admin')),
  scope TEXT NOT NULL CHECK (scope IN ('self', 'team', 'company', 'all')),
  perms_json TEXT NOT NULL DEFAULT '[]'
);

-- Users and employee records
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  emp_id TEXT NOT NULL DEFAULT '',
  dept TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  shift TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'staff',
  role_id TEXT NOT NULL DEFAULT '',
  manager TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  emergency TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL DEFAULT 'en',
  active INTEGER NOT NULL DEFAULT 1,
  created INTEGER NOT NULL,
  join_date TEXT NOT NULL DEFAULT '',
  exit_date TEXT NOT NULL DEFAULT '',
  must_change INTEGER NOT NULL DEFAULT 0,
  must_tfa INTEGER NOT NULL DEFAULT 0,
  ot_eligible INTEGER,
  erased INTEGER,
  salt TEXT NOT NULL DEFAULT '',
  algo TEXT NOT NULL DEFAULT '',
  hash TEXT NOT NULL DEFAULT '',
  pw_at INTEGER,
  tfa_json TEXT,
  tfa_pending_json TEXT,
  onboard_done INTEGER,
  onboard_at INTEGER,
  onboard_template_id TEXT,
  offboard_json TEXT,
  prefs_json TEXT,
  employment_type TEXT NOT NULL DEFAULT '',
  has_custom_perms INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_users_manager ON users(manager);
CREATE INDEX IF NOT EXISTS idx_users_region ON users(region);
CREATE INDEX IF NOT EXISTS idx_users_dept ON users(dept);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_active ON users(active);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_emp_id_unique ON users(LOWER(TRIM(emp_id))) WHERE TRIM(emp_id) != '';

CREATE TABLE IF NOT EXISTS user_role_permissions (
  uid TEXT NOT NULL,
  perm TEXT NOT NULL,
  granted_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (uid, perm),
  FOREIGN KEY (uid) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_user_role_perms_uid ON user_role_permissions(uid);
CREATE INDEX IF NOT EXISTS idx_user_role_perms_perm ON user_role_permissions(perm);

CREATE TABLE IF NOT EXISTS manager_teams (
  id TEXT PRIMARY KEY,
  manager_uid TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  dept TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (manager_uid) REFERENCES users(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_manager_teams_mgr ON manager_teams(manager_uid);
CREATE INDEX IF NOT EXISTS idx_manager_teams_dept ON manager_teams(dept);

CREATE TABLE IF NOT EXISTS manager_team_members (
  team_id TEXT NOT NULL,
  employee_uid TEXT NOT NULL,
  added_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (team_id, employee_uid),
  FOREIGN KEY (team_id) REFERENCES manager_teams(id) ON DELETE CASCADE,
  FOREIGN KEY (employee_uid) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_manager_team_members_team ON manager_team_members(team_id);
CREATE INDEX IF NOT EXISTS idx_manager_team_members_emp ON manager_team_members(employee_uid);

CREATE TABLE IF NOT EXISTS user_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  file_path TEXT NOT NULL DEFAULT '',
  by_uid TEXT NOT NULL DEFAULT '',
  at INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_user_documents_uid ON user_documents(uid, sort_order);

CREATE TABLE IF NOT EXISTS delegations (
  uid TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  to_uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date_from TEXT NOT NULL,
  date_until TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_delegations_to ON delegations(to_uid, date_from, date_until);

CREATE TABLE IF NOT EXISTS user_onboarding_tasks (
  id TEXT NOT NULL,
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  at INTEGER,
  by_uid TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (uid, id)
);
CREATE INDEX IF NOT EXISTS idx_onboard_tasks_uid ON user_onboarding_tasks(uid, sort_order);

-- Sessions, resets, API keys, devices
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  ua TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sessions_uid ON sessions(uid);
CREATE INDEX IF NOT EXISTS idx_sessions_created ON sessions(created_at);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'reset',
  exp INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_resets_exp ON password_resets(exp);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  created INTEGER NOT NULL,
  by_uid TEXT NOT NULL DEFAULT '',
  last_used INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  dev TEXT NOT NULL DEFAULT '',
  uid TEXT REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('user', 'kiosk')),
  label TEXT NOT NULL DEFAULT '',
  hash TEXT NOT NULL DEFAULT '',
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'approved'
);
CREATE INDEX IF NOT EXISTS idx_devices_uid ON devices(uid);
CREATE INDEX IF NOT EXISTS idx_devices_kind ON devices(kind);

-- Attendance, breaks, segments, correction history
CREATE TABLE IF NOT EXISTS attendance_days (
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  in_ms INTEGER,
  in_min INTEGER,
  out_ms INTEGER,
  mode TEXT NOT NULL DEFAULT 'Office',
  note TEXT NOT NULL DEFAULT '',
  brk INTEGER,
  geo_json TEXT,
  photo INTEGER NOT NULL DEFAULT 0,
  photo_fail INTEGER NOT NULL DEFAULT 0,
  ip TEXT NOT NULL DEFAULT '',
  ip_ok INTEGER,
  late_min INTEGER NOT NULL DEFAULT 0,
  late INTEGER NOT NULL DEFAULT 0,
  fixed_by TEXT,
  fixed_at INTEGER,
  manual INTEGER NOT NULL DEFAULT 0,
  ot_req INTEGER,
  co_req INTEGER,
  break_over INTEGER,
  PRIMARY KEY (uid, date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance_days(date);
CREATE INDEX IF NOT EXISTS idx_attendance_open ON attendance_days(uid, out_ms);

CREATE TABLE IF NOT EXISTS attendance_breaks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  date TEXT NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (uid, date) REFERENCES attendance_days(uid, date) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_attendance_breaks_day ON attendance_breaks(uid, date);

CREATE TABLE IF NOT EXISTS attendance_segments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  date TEXT NOT NULL,
  in_ms INTEGER NOT NULL,
  out_ms INTEGER,
  seq INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (uid, date) REFERENCES attendance_days(uid, date) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_attendance_segments_day ON attendance_segments(uid, date);

CREATE TABLE IF NOT EXISTS attendance_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  date TEXT NOT NULL,
  at INTEGER NOT NULL,
  by_uid TEXT NOT NULL DEFAULT '',
  why TEXT NOT NULL DEFAULT '',
  snapshot_json TEXT NOT NULL,
  FOREIGN KEY (uid, date) REFERENCES attendance_days(uid, date) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_attendance_history_day ON attendance_history(uid, date);

-- Leave, corrections, WFH/on-duty/short-leave, approvals
CREATE TABLE IF NOT EXISTS leaves (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  date_from TEXT NOT NULL,
  date_to TEXT NOT NULL,
  part TEXT NOT NULL DEFAULT 'full',
  reason TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  by_uid TEXT NOT NULL DEFAULT '',
  cert_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_leaves_uid_dates ON leaves(uid, date_from, date_to);

CREATE TABLE IF NOT EXISTS attendance_corrections (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  in_time TEXT NOT NULL,
  out_time TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'time',
  cert_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_corr_uid_date ON attendance_corrections(uid, date);

CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('wfh', 'onduty', 'permission')),
  date TEXT NOT NULL DEFAULT '',
  date_from TEXT NOT NULL DEFAULT '',
  date_to TEXT NOT NULL DEFAULT '',
  time_from TEXT NOT NULL DEFAULT '',
  time_to TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_requests_uid ON requests(uid, kind);

CREATE TABLE IF NOT EXISTS decisions (
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dec_key TEXT NOT NULL,
  status TEXT NOT NULL,
  by_uid TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  stage INTEGER NOT NULL DEFAULT 1,
  revoked INTEGER NOT NULL DEFAULT 0,
  prev_json TEXT,
  chain_json TEXT,
  PRIMARY KEY (uid, dec_key)
);

-- Roster, holidays, shift swaps, open shifts, absence acknowledgements
CREATE TABLE IF NOT EXISTS roster (
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  shift_val TEXT NOT NULL,
  PRIMARY KEY (uid, date)
);
CREATE INDEX IF NOT EXISTS idx_roster_date ON roster(date);

CREATE TABLE IF NOT EXISTS holidays (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  name TEXT NOT NULL,
  region TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'Company'
);
CREATE INDEX IF NOT EXISTS idx_holidays_region_date ON holidays(region, date);

CREATE TABLE IF NOT EXISTS shift_swaps (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  from_uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_val TEXT NOT NULL,
  to_val TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  created INTEGER NOT NULL,
  answered INTEGER,
  by_uid TEXT NOT NULL DEFAULT '',
  at INTEGER,
  comment TEXT NOT NULL DEFAULT '',
  chain_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_swaps_users ON shift_swaps(from_uid, to_uid, date);

CREATE TABLE IF NOT EXISTS open_shifts (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  shift_id TEXT NOT NULL,
  region TEXT NOT NULL,
  slots INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  by_uid TEXT NOT NULL DEFAULT '',
  claims_json TEXT NOT NULL DEFAULT '[]',
  assigned_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open',
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_open_shifts_region_date ON open_shifts(region, date);

CREATE TABLE IF NOT EXISTS absence_acks (
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  by_uid TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  PRIMARY KEY (uid, date)
);

-- Notifications, announcements, saved reports
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT NOT NULL,
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0,
  ref TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (uid, id)
);
CREATE INDEX IF NOT EXISTS idx_notifications_uid_at ON notifications(uid, at);

CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  until TEXT NOT NULL DEFAULT '',
  audience_json TEXT NOT NULL DEFAULT '{}',
  by_uid TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_announcements_created ON announcements(created);

CREATE TABLE IF NOT EXISTS saved_reports (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  spec_json TEXT NOT NULL,
  schedule_json TEXT NOT NULL DEFAULT '{}',
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saved_reports_owner ON saved_reports(owner_uid);

-- Payroll periods and performance
CREATE TABLE IF NOT EXISTS payroll_periods (
  month TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'open',
  history_json TEXT NOT NULL DEFAULT '[]',
  signoffs_json TEXT NOT NULL DEFAULT '{}',
  prepared_by TEXT,
  prepared_at INTEGER,
  checks_json TEXT,
  verified_by TEXT,
  verified_at INTEGER,
  note TEXT,
  locked_by TEXT,
  locked_at INTEGER,
  snapshot_json TEXT,
  unlocked_by TEXT,
  unlocked_at INTEGER,
  unlock_reason TEXT
);

CREATE TABLE IF NOT EXISTS performance_goals (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  due TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  progress REAL NOT NULL DEFAULT 0,
  by_uid TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  updated_by TEXT,
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_perf_goals_uid ON performance_goals(uid);

CREATE TABLE IF NOT EXISTS performance_reviews (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  rating INTEGER NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  by_uid TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_perf_reviews_uid ON performance_reviews(uid);

-- Audit logs, mail logs, scheduled job state
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  by_uid TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_logs(at);
CREATE INDEX IF NOT EXISTS idx_audit_by ON audit_logs(by_uid);

CREATE TABLE IF NOT EXISTS mail_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  to_addr TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  err TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_mail_logs_at ON mail_logs(at);

CREATE TABLE IF NOT EXISTS job_state (
  job_key TEXT PRIMARY KEY,
  ran_at INTEGER NOT NULL
);

-- Uploaded file metadata (photos, leave certificates, documents stored on disk)
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'cert', 'doc')),
  ref_id TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL DEFAULT '',
  rel_path TEXT NOT NULL,
  orig_name TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_files_uid_kind ON files(uid, kind);
CREATE INDEX IF NOT EXISTS idx_files_ref ON files(ref_id);

-- Backup metadata
CREATE TABLE IF NOT EXISTS backup_metadata (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  encrypted INTEGER NOT NULL DEFAULT 0,
  record_counts_json TEXT NOT NULL DEFAULT '{}',
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_backup_metadata_created ON backup_metadata(created_at);
