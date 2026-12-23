# Complete SQLite Database Implementation Audit — Attendance + HRMS Application

**Application:** `attendance-server` v2.0.0  
**Runtime Audited:** Node.js `v24.14.0`, `better-sqlite3` `13.2.0`  
**Audit Mode:** Strictly read-only code, schema, configuration, live-DB read-only inspection (`{ readonly: true }`), and isolated temporary-DB test verification. No existing application files, JSON data, SQLite databases, passwords, or `.env` settings were modified.

---

## Overall Assessment

**B. SQLite implemented but requires corrections.**

SQLite (`better-sqlite3` in WAL mode with foreign keys enabled and 47 tables) is genuinely wired as the **sole primary runtime database** with zero JSON fallback. However, several operational, consistency, backup, Docker/Render deployment, and migration-safety issues must be corrected before deploying to Render or treating it as production-hardened.

---

## 1. Executive Summary

| Audit Area | Status | Key Observation |
|---|---|---|
| Architecture & Primary DB | **VERIFIED** | SQLite (`better-sqlite3` `^13.2.0`) initialized via [lib/store.js](lib/store.js) and [database/connection.js](database/connection.js); zero runtime fallback to `db.json` or `sessions.json`. |
| Database Connection & PRAGMAs | **VERIFIED** | WAL mode, `busy_timeout = 5000`, `synchronous = NORMAL`, `foreign_keys = ON`, automatic dir creation, graceful `SIGTERM`/`SIGINT` checkpoint & close. |
| Schema & Indexing | **VERIFIED** | 47 tables (`46` domain + `schema_migrations`) and `36` custom indexes cleanly created; live `PRAGMA integrity_check` = `ok`. |
| Data Persistence (All Modules) | **PARTIAL** | All core writes persist to SQLite repositories, **but** in-memory `X.D` mutations occur before SQLite commit without in-memory rollback if a DB write fails. |
| JSON-to-SQLite Migration | **PARTIAL** | [scripts/migrate-json-to-sqlite.js](scripts/migrate-json-to-sqlite.js) is thorough, transactional, idempotent on re-runs against migrated data, and never deletes JSON—**but** lacks an empty-DB guard and would overwrite newer SQLite edits with stale `db.json` data if run again later. |
| Backup & Restore | **PARTIAL** | Online `.db` snapshots (`db.backup`), `.json` snapshots, uploaded file copies, and AES-256-GCM encryption exist, **but** `BACKUP_PASSPHRASE` is currently empty in `.env`, backups remain on the same disk, and Admin Web UI restore supports JSON only (not `.db`/`.db.enc` or uploaded file restoration). |
| Security & Hygiene | **FAIL** | Nightly backups and `.db` backup in `data/backups/` are currently unencrypted (`BACKUP_PASSPHRASE` empty); `data/db.json` and `data/sessions.json` remain on disk containing historical hashes/data; `tests/db.js` opens the live DB read-write in its final block. |
| Test Coverage & Execution | **PASS** (Isolated) / **PARTIAL** | `394/394` isolated assertions passed (`core`, `api`, `sso`, `ops`, `account-e2e`, `break-dashboard-e2e`); `tests/db.js` (`61` assertions) and `tests/run.js` (`e2e.js`) inspected only (`tests/db.js` touches workspace DB at lines 259–271). |
| Render Hosting Readiness | **PARTIAL** | `DB_PATH` & `/healthz` ready for Render Persistent Disk (`/var/data`), **but** `Dockerfile` (`node:22-alpine`) lacks build toolchain fallback for native `better-sqlite3`, `docker-compose.yml` misses `DB_PATH` override, and Render-specific deployment config/off-site backup are not yet set up. |

---

## 2. Current Application Architecture

- **Entry Point & State Model:** [server.js](server.js) boots an HTTP server using Node's built-in `http` module (`PORT=3000`, `HOST=0.0.0.0`).
- **Storage Orchestration:** [lib/store.js](lib/store.js) opens SQLite via `openDatabase(dbPath)`, instantiates all modular repositories via [database/repositories/index.js](database/repositories/index.js), and hydrates the in-memory workspace state `X.D = repos.loadFullState()` at startup.
- **Read/Write Flow:**
  - **Reads:** Business rules in [public/core.js](public/core.js) and route handlers read from the hydrated in-memory object `X.D`, while session lookups (`X.auth.getSession`) and file metadata queries hit SQLite directly (`sessionsRepo`, `filesRepo`).
  - **Writes:** Domain modules (`lib/auth.js`, `lib/account.js`, `lib/work.js`, `lib/admin.js`, `lib/ops.js`, `lib/perf.js`, `lib/reports.js`, `lib/mail.js`, `lib/jobs.js`) update `X.D` and persist synchronously to SQLite using parameterized `better-sqlite3` statements wrapped in `X.tx(...)` / `X.txImmediate(...)`. `X.save()` and `X.saveSoon()` in [lib/store.js](lib/store.js) are intentional no-ops.
  - **Binary Assets:** Clock-in selfies and leave medical certificates are written to disk under `DATA_DIR` (`data/photos/<uid>/<date>.jpg`, `data/certs/<id>.<ext>`), with metadata stored in SQLite table `files` via [database/repositories/filesRepo.js](database/repositories/filesRepo.js).

---

## 3. SQLite Integration Status

- **Library:** `better-sqlite3` `^13.2.0` (`13.2.0` installed in `node_modules`) — **VERIFIED**.
- **Initialization Module:** [lib/store.js](lib/store.js) calls `resolveDbPath` + `openDatabase` in [database/connection.js](database/connection.js) — **VERIFIED**.
- **Environment Variable:** `DB_PATH` controls the database path (fallback order in `server.js`: `ENV.DB_PATH` -> `$DATA_DIR/attendance.db` -> `./database/attendance.db`; identical precedence in `resolveDbPath()`) — **VERIFIED**.
- **Automatic Directory Creation:** `server.js` (line 22) and `openDatabase()` (`database/connection.js`, line 16) call `fs.mkdirSync(..., { recursive: true })` — **VERIFIED**.
- **Connection PRAGMAs (`database/connection.js` lines 24–28):**
  - `PRAGMA journal_mode = WAL` — **VERIFIED** (`wal` confirmed on live DB).
  - `PRAGMA busy_timeout = 5000` (5000 ms + constructor `timeout: 5000`) — **VERIFIED**.
  - `PRAGMA synchronous = NORMAL` — **VERIFIED**.
  - `PRAGMA foreign_keys = ON` — **VERIFIED**.
  - `PRAGMA temp_store = MEMORY` — **VERIFIED**.
- **Graceful Shutdown (`server.js` lines 275–276):** `SIGTERM` and `SIGINT` invoke `X.flush()` (`wal_checkpoint(PASSIVE)`), `X.closeDb()` (`wal_checkpoint(PASSIVE)` + `db.close()`), and `process.exit(0)` — **VERIFIED**.
- **Restart Safety:** `runMigrations()` checks `schema_migrations` idempotently (`CREATE TABLE IF NOT EXISTS ...`) and skips already-applied migrations (`version = 1`), and `loadFullState()` checks `settings.isInitialized()` before seeding defaults — **VERIFIED**.

---

## 4. Actual Database File Location

- **Configured in `.env`:** `DB_PATH=./database/attendance.db`, `DATA_DIR=./data` — **VERIFIED**.
- **Resolved Active File:** `d:\attendance-server\attendance-server\database\attendance.db` — **VERIFIED**.
- **Live Files Observed on Disk (Read-Only Inspection):**
  - `database/attendance.db`: `651,264` bytes (`mtime: 2026-12-19T07:15:49.634Z`)
  - `database/attendance.db-wal`: `206,032` bytes (`mtime: 2026-12-19T07:46:46.743Z`, actively accumulating WAL frames from running local app)
  - `database/attendance.db-shm`: `32,768` bytes (`mtime: 2026-12-19T07:15:59.333Z`)
- **Database Integrity Check (`PRAGMA integrity_check` read-only):** `ok` — **VERIFIED**.

---

## 5. Database Schema and Table Inventory

Defined in [database/schema.sql](database/schema.sql) and applied by [database/migrations/001_initial.js](database/migrations/001_initial.js): **47 tables** and **36 custom indexes** (**VERIFIED** via both schema inspection and read-only `sqlite_master` query).

| Domain | Tables & Purpose (Live Row Count) | Keys, Foreign Keys & Indexes |
|---|---|---|
| **Migrations & Settings** | `schema_migrations` (`1`), `app_settings` (`51`) | `version` PK; `key` PK |
| **Organisation** | `companies` (`0`), `branches` (`0`), `locations` (`1`), `departments` (`4`), `shifts` (`3`), `leave_types` (`4`), `offices` (`0`), `policies` (`0`), `blackouts` (`0`), `webhooks` (`0`), `pay_connectors` (`0`), `onboarding_templates` (`2`), `roles` (`0`), `holidays` (`5`) | String/autoincrement PKs; `UNIQUE` on `leave_types.name`, `roles.name COLLATE NOCASE`; `CHECK` on `roles.base`/`scope`; `idx_holidays_region_date` |
| **Users & Lifecycle** | `users` (`13`), `user_documents` (`0`), `delegations` (`0`), `user_onboarding_tasks` (`24`) | `users.id` PK, `username UNIQUE COLLATE NOCASE`; indexes on `manager`, `region`, `dept`, `email`, `active`; child FKs `REFERENCES users(id) ON DELETE CASCADE` |
| **Auth, Sessions & Security** | `sessions` (`1`), `password_resets` (`0`), `api_keys` (`0`), `devices` (`0`) | Hashed tokens (`token_hash` PK on `sessions`/`password_resets`, `api_keys.hash UNIQUE`); FKs to `users(id) ON DELETE CASCADE`; `CHECK (kind IN ('user','kiosk'))`; `idx_sessions_uid`, `idx_sessions_created`, `idx_resets_exp`, `idx_devices_*` |
| **Attendance & Roster** | `attendance_days` (`243`), `attendance_breaks` (`243`), `attendance_segments` (`0`), `attendance_history` (`0`), `roster` (`4`), `shift_swaps` (`0`), `open_shifts` (`0`), `absence_acks` (`0`) | Composite PK `(uid, date)` on `attendance_days`, `roster`, `absence_acks`; composite FKs `FOREIGN KEY (uid, date) REFERENCES attendance_days(uid, date) ON DELETE CASCADE` on breaks/segments/history; `idx_attendance_date`, `idx_attendance_open`, `idx_attendance_*_day`, `idx_roster_date`, `idx_swaps_users`, `idx_open_shifts_region_date` |
| **Leave & Approvals** | `leaves` (`5`), `attendance_corrections` (`2`), `requests` (`2`), `decisions` (`233`) | User cascade FKs on all 4; `CHECK (kind IN ('wfh','onduty','permission'))`; composite PK `(uid, dec_key)` on `decisions`; `idx_leaves_uid_dates`, `idx_corr_uid_date`, `idx_requests_uid` |
| **Payroll & Performance** | `payroll_periods` (`0`), `saved_reports` (`0`), `performance_goals` (`0`), `performance_reviews` (`0`) | `month` PK; user cascade FKs on reports/goals/reviews; indexes `idx_saved_reports_owner`, `idx_perf_goals_uid`, `idx_perf_reviews_uid` |
| **Audit, Mail & Comms** | `audit_logs` (`185`), `mail_logs` (`12`), `job_state` (`12`), `notifications` (`7`), `announcements` (`2`) | Composite PK `(uid, id)` + user cascade FK on `notifications`; indexes `idx_audit_at`, `idx_audit_by`, `idx_mail_logs_at`, `idx_notifications_uid_at`, `idx_announcements_created` |
| **Files & Backups** | `files` (`0`), `backup_metadata` (`1`) | `files.uid` cascade FK, `CHECK (kind IN ('photo','cert','doc'))`, `idx_files_uid_kind`, `idx_files_ref`; `backup_metadata.filename UNIQUE`, `idx_backup_metadata_created` |

**Schema Audit Observations (Non-blocking / Low-to-Medium):**
- Soft-reference fields (`users.dept`, `users.region`, `users.shift`, `users.role_id`, `users.manager`, `attendance_days.fixed_by`) are stored as `TEXT` without strict FK constraints so historical records and offboarded/erased references do not break — appropriate for HRMS history, provided application handlers maintain cascade updates (verified in `locSave`, `deptSave`, `shiftDel`).
- Complex nested objects (`tfa_json`, `prefs_json`, `offboard_json`, `spec_json`, `schedule_json`, `history_json`, `signoffs_json`, `snapshot_json`) use `JSON.parse()` directly on read in repositories without `try/catch` wrapping (except `attendanceRepo.js` `hist`), meaning corrupted JSON in a row would abort startup `loadFullState()`.
- Live `files` table count is `0`, matching `0` files in `data/photos/` and `data/certs/`.

---

## 6. Data Persistence Verification

| Workflow | Module & Repo Method | Status | Notes |
|---|---|---|---|
| Employee creation | `lib/admin.js` (`addUser`, `usersImport`) -> `usersRepo.upsertUser` inside `X.tx` | **VERIFIED & PASS** | Live DB has `13` users vs `12` in `db.json` (new user persisted directly to SQLite). Also tested in `tests/api.js`, `tests/ops.js`, `tests/account-e2e.js`, `tests/break-dashboard-e2e.js`. |
| Employee updates / onboarding / offboarding | `lib/admin.js` (`updUser`, `profile`, `erasePerson`), `lib/ops.js` (`onboard*`, `offboard`), `lib/account.js` (`me`, `pw`, `tfa*`, `doc*Self`) -> `usersRepo.upsertUser` | **VERIFIED & PASS** | Profile, password hashes, TOTP, links, delegations, onboarding tasks persist to `users`, `user_documents`, `delegations`, `user_onboarding_tasks`. |
| Clock-in & Clock-out | `lib/work.js` (`punch`) -> `attendanceRepo.upsertDay` + `filesRepo.upsert` (photo) | **VERIFIED & PASS** | Live DB has `243` `attendance_days` vs `242` in `db.json`; break + clock persistence verified in `tests/break-dashboard-e2e.js` and `tests/api.js`. |
| Break start & end | `lib/work.js` (`break`) -> `attendanceRepo.upsertDay` (`attendance_breaks`) | **VERIFIED & PASS** | Live DB has `243` `attendance_breaks` vs `241` in `db.json`; `tests/break-dashboard-e2e.js` confirmed break rows survive server restart. |
| Leave, corrections, WFH/OD/short-leave & approvals | `lib/work.js`, `lib/ops.js` -> `requestsRepo` + `attendanceRepo` + `filesRepo` | **VERIFIED & PASS** | Tested across `tests/api.js` and `tests/ops.js`. |
| Admin / Org / Payroll / Performance changes | `lib/admin.js`, `lib/ops.js`, `lib/perf.js`, `lib/reports.js` -> `settingsRepo`, `payrollRepo`, `logsRepo` | **VERIFIED & PASS** | Tested across `tests/api.js`, `tests/ops.js`. |
| Audit & Mail logs / Notifications / Job state | `lib/store.js` (`audit`), `lib/mail.js`, `lib/jobs.js` -> `logsRepo` | **VERIFIED & PASS** | Live DB `audit_logs` = `185` (vs `174` in `db.json`). Note: `audit_logs` capped at `20,000`, `mail_logs` at `2,000`, `notifications` per user at `200`. |
| Session management | `lib/auth.js` (`newSession`, `getSession`, `endSession`, `dropSessionsOf`, `revokeSession`, `pruneSessions`) -> `sessionsRepo` | **VERIFIED & PASS** | Sessions hashed with SHA-256 (`att_sid` cookie token never stored raw) in SQLite `sessions` table; zero JSON file usage. |

**Persistence Gap (`PARTIAL`):** In-memory mutations on `X.D` occur prior to/outside SQLite rollback semantics across most action handlers (detailed in Section 13).

---

## 7. JSON Dependency Status

- **Runtime Primary Store Dependency on JSON:** **NONE (Removed)** — **VERIFIED**.
  - Searching `server.js`, `lib/*.js`, `database/**/*.js` confirms **no runtime code reads or writes `data/db.json` or `data/sessions.json`**.
- **Remaining Intentional JSON Usage:**
  - `seed/*.json`: Static template files loaded read-only via `seedList` / `seedApply` (`lib/admin.js`).
  - `database/backup.js` & `GET /api/backup`: Writes nightly JSON compatibility snapshots (`db-YYYY-MM-DD.json` / `.json.enc`) alongside `.db` snapshots so browser-based JSON download/restore continues working.
- **Legacy Files Still on Disk:** `data/db.json` (`111,235` bytes), `data/sessions.json` (`508` bytes), and `data/backups/db-2026-12-*.json` remain untouched as historical backup artifacts.
- **Outdated Documentation:** [README.md](README.md#L124), [DEVELOPER.md](DEVELOPER.md), [docs/GUIDE-SUPPORT.md](docs/GUIDE-SUPPORT.md), and [docs/PRODUCT-BLUEPRINT.md](docs/PRODUCT-BLUEPRINT.md) still describe `data/db.json` and `data/sessions.json` as primary storage.

---

## 8. Migration Readiness

Inspected [scripts/migrate-json-to-sqlite.js](scripts/migrate-json-to-sqlite.js) (not executed per audit rules) and compared `data/db.json` + `data/sessions.json` vs `database/attendance.db` read-only:

- **IDs & Password Hashes:** User IDs, entity IDs, `salt`, `algo`, `hash`, `pwAt`, and legacy TOTP/session hashes are preserved without plaintext conversion — **VERIFIED**.
- **Historical Data:** Attendance days, breaks, segments, edit history, leaves, corrections, WFH/OD requests, decisions, roster, holidays, mail logs, job state, announcements, and uploaded photo/cert file metadata are all mapped — **VERIFIED**.
- **Duplicate Handling & Validation:** Pre-scans for duplicate usernames (case-insensitive) and deduplicates notifications by `(uid, id)` keeping the latest timestamp (`19` raw notes -> `7` unique records verified in live DB vs `db.json`). Validates JSON structure before opening DB write transactions — **VERIFIED**.
- **Transaction Protection:** Entire import runs inside `conn.txImmediate(...)` so any error rolls back all inserts atomically — **VERIFIED**.
- **Already Executed Live Migration Comparison (Read-Only):** Live `database/attendance.db` contains all migrated entities plus newer activity created since migration (`users`: `13` vs `12`; `attendance_days`: `243` vs `242`; `attendance_breaks`: `243` vs `241`; `audit_logs`: `185` vs `174`; `leaves`: `5`/`5`; `attendance_corrections`: `2`/`2`; `requests`: `2`/`2`; `decisions`: `233`/`233`; `holidays`: `5`/`5`; `mail_logs`: `12`/`12`; `announcements`: `2`/`2`) — **VERIFIED**.
- **Migration Risk (`PARTIAL`):** Running `npm run migrate:sqlite` again on an active database overwrites existing records/settings from the older `db.json` because there is no "already initialized" guard (`settings.isInitialized()` check missing).

---

## 9. Backup and Restore Status

Inspected [database/backup.js](database/backup.js), [scripts/restore-sqlite-backup.js](scripts/restore-sqlite-backup.js), [scripts/decrypt-backup.js](scripts/decrypt-backup.js), [lib/admin.js](lib/admin.js), [lib/jobs.js](lib/jobs.js), [server.js](server.js), and [public/js/pages/data.js](public/js/pages/data.js):

- **Online SQLite Snapshot Mechanism (`VERIFIED`):** `createSqliteSnapshot()` uses `better-sqlite3`'s `db.backup(tmp)` API followed by atomic `fs.renameSync`. SQLite's Online Backup API safely captures committed WAL pages even while the server is serving requests.
- **Included Files (`VERIFIED`):** Nightly `writeBackup()` writes JSON (`db-YYYY-MM-DD.json[.enc]`), SQLite (`db-YYYY-MM-DD.db[.enc]`), copies `photos/` and `certs/` into `data/backups/files-YYYY-MM-DD/`, logs into `backup_metadata` table, and retains the newest `30` backups (`pruneBackups()`).
- **Restore Validation & Safety Backups (`VERIFIED`):**
  - `validateSqliteBackupFile()` opens backup readonly, verifies `PRAGMA integrity_check === 'ok'`, checks required tables (`users`, `app_settings`, `attendance_days`, `leaves`), and confirms at least one active admin with a password hash exists.
  - `validateBackupDocument()` validates JSON restores and active admin requirement.
  - Both CLI SQLite restore (`scripts/restore-sqlite-backup.js`) and HTTP JSON restore (`restore`) create a `before-*-restore` safety backup and clear all active sessions (`sessionsRepo.clear()`).
- **Issues (`FAIL` / `PARTIAL`):**
  1. `BACKUP_PASSPHRASE` in `.env` is currently **empty**, so live backup `data/backups/db-2026-12-19.db` and `db-2026-12-19.json` are unencrypted (`encrypted: 0` in `backup_metadata`).
  2. Backups are written on the same local volume (`data/backups`), providing **no protection against host/disk loss** — an off-server/external backup sync (Render disk snapshots + off-site object storage) is still required.
  3. Browser Admin UI (`public/js/pages/data.js` -> `POST /api/act` `restore`) supports **JSON restore only** (not `.db` / `.db.enc`), and JSON restore does not restore binary photo/certificate files from `files-YYYY-MM-DD/`.
  4. Download button in [public/js/pages/data.js](public/js/pages/data.js#L140) calls `/api/backup` (JSON) without exposing a UI button for `/api/backup?format=sqlite`.

---

## 10. Security Findings

- **SQL Injection Prevention (`VERIFIED`):** All repository queries use `better-sqlite3` prepared statements with `?` positional parameters. Only `getRecordCounts()` interpolates table names from an internal hardcoded array (`database/repositories/index.js` lines 94–107).
- **Password & Token Security (`VERIFIED`):**
  - Passwords hashed with `crypto.scrypt` (16-byte random salt, N=16384, r=8, p=1) in `lib/auth.js`. Legacy SHA-256/FNV hashes automatically upgrade to `scrypt` on successful sign-in.
  - `att_sid` sessions, API keys (`att_...`), password reset tokens, and kiosk enrollment tokens are SHA-256 hashed before SQLite persistence and compared via `crypto.timingSafeEqual` (`safeEq`).
  - Browser state (`stateFor` in `server.js`) strips `hash`, `salt`, `algo`, `tfa`, `tfaPending`, `ip` on attendance records, and masks `smtp.pass`, `sso.clientSecret`, `webhook.secret`, `payConnectors[].secret`.
- **Backup Protection (`FAIL`):** `BACKUP_PASSPHRASE` is unset in `.env`, leaving `db-2026-12-19.db`, `db-2026-12-19.json`, and historical backups in `data/backups/` unencrypted on disk.
- **Public Exposure Prevention (`VERIFIED`):** Static HTTP server in [server.js](server.js#L126-L130) strictly serves files resolved inside `public/` (`f.startsWith(PUB + path.sep)`). Neither `database/` nor `data/` is exposed via HTTP static routes; `/api/backup` requires authenticated `data.manage` permission.
- **Tracked / Sensitive Repo Files (`VERIFIED` / Advisory):** Workspace is not currently initialized as a `.git` repository (`fatal: not a git repository`). `.gitignore` and `.dockerignore` properly exclude `node_modules`, `data`, `.env`, `database/*.db*`, `*.db*`. Note: [docs/DEMO-CREDENTIALS.md](docs/DEMO-CREDENTIALS.md) and [scripts/demo-seed.js](scripts/demo-seed.js) contain documented demo credentials intended for demo environments only.

---

## 11. Test Coverage and Actual Test Results

### Pre-Execution Isolation Audit
- **Safe Isolated Suites (use `os.tmpdir()` `DATA_DIR` / `DB_PATH`):** `tests/core.js`, `tests/api.js`, `tests/sso.js`, `tests/ops.js`, `tests/account-e2e.js`, `tests/break-dashboard-e2e.js`, `tests/run.js` (`tests/e2e.js`).
- **Unsafe to Execute Against Live DB:** `tests/db.js` — lines `68–256` use `tmpRoot` in `os.tmpdir()`, **but lines `259–271` open the live workspace `database/attendance.db` read-write** (`openDatabase(prodDb, { fileMustExist: true })`), running PRAGMAs and WAL checkpointing on close. Per the audit constraint, `tests/db.js` was **inspected only and not executed** in this audit.
- **Not Executed:** `npm run test:browser` (`tests/run.js` / `tests/e2e.js`) — inspected; uses `chromium.launch()` (Playwright's managed browser binary) rather than the local Chrome fallback used in `account-e2e.js` / `break-dashboard-e2e.js`.

### Actually Executed Tests (All Run on Isolated Temporary SQLite Databases)

| Suite / Command | Scope Exercised | Result |
|---|---|---|
| `npm run test:rules` (`node tests/core.js`) | Attendance calculation rules, policies, payroll math | **PASS — 41 passed, 0 failed** |
| `npm run test:api` (`node tests/api.js`) | Full HTTP/REST API, SQLite persistence, setup, auth, 2FA, punches, leaves, certs, approvals, payroll, backups, restore rejection | **PASS — 222 passed, 0 failed** |
| `npm run test:sso` (`node tests/sso.js`) | OIDC SSO login flow, PKCE, token validation, SQLite session creation | **PASS — 15 passed, 0 failed** |
| `npm run test:ops` (`node tests/ops.js`) | Multi-level approvals, payroll sign-off/lock/unlock, onboarding, offboarding, performance, SMTP/SSO/connector secret masking | **PASS — 68 passed, 0 failed** |
| `node tests/account-e2e.js` | Playwright real Chrome E2E: My Account 9 tabs, temp password enforcement, SQLite persistence | **PASS — 27 passed, 0 failed** |
| `node tests/break-dashboard-e2e.js` | Playwright real Chrome E2E: Break visibility (`Working`/`Late` -> `On Break` -> original working status), HR/Admin dashboards, server restart SQLite persistence | **PASS — 21 passed, 0 failed** |
| `npm run test:db` (`node tests/db.js`) | WAL, schema, tx rollback, migration idempotency, concurrent writes, backup/restore, restart persistence | **NOT EXECUTED** (inspected only; lines 259–271 open live `database/attendance.db` non-readonly) |
| `npm run test:browser` (`node tests/run.js`) | Basic Playwright E2E with SMTP sink | **NOT EXECUTED** (inspected only) |

---

## 12. Render Hosting Readiness

| Render Requirement | Status | Details & Gaps |
|---|---|---|
| `DB_PATH` & `DATA_DIR` Support | **VERIFIED** | `resolveDbPath()` and `server.js` honor `DB_PATH` and `DATA_DIR` and auto-create parent directories (`fs.mkdirSync(..., { recursive: true })`). |
| Persistent Disk & Recommended Mount Path | **PARTIAL** | Recommended mount path: **`/var/data`** on a paid Render Web Service (Free tier has no persistent disk). Set `DB_PATH=/var/data/attendance.db` and `DATA_DIR=/var/data` so DB, WAL files, photos, certs, and local backups persist across deploys/restarts. |
| SQLite WAL Compatibility on Render | **VERIFIED (with Single-Instance Constraint)** | Render Persistent Disks are local SSD volumes attached to a single instance, which supports SQLite WAL (`-wal`/`-shm` mmap). **Strict constraint:** Scale **must remain 1 instance** (never run multiple replicas or blue-green simultaneous writers sharing one disk). |
| Native `better-sqlite3` Build (`Dockerfile` vs Native) | **FAIL** | [Dockerfile](Dockerfile) uses `FROM node:22-alpine` and runs `npm ci --omit=dev` without `python3`, `make`, or `g++`. If `prebuild-install` cannot fetch an Alpine musl binary for a Node ABI upgrade, the Render Docker build fails. On Render's native Node runtime (Ubuntu/Debian), prebuilds or `node-gyp` build tools generally work, but pinning/supporting build deps in `Dockerfile` (or switching to `node:22-slim`) is recommended. |
| `docker-compose.yml` Environment Override | **FAIL** | [docker-compose.yml](docker-compose.yml#L5-L8) loads `env_file: .env` (`DB_PATH=./database/attendance.db`) without setting `DB_PATH: /data/attendance.db` under `environment:`, bypassing the `/data` volume mount if `.env` defines relative `DB_PATH`. |
| Health Check | **VERIFIED** | `GET /healthz` returns `200 {"ok":true}` quickly without blocking on DB locks; Dockerfile configures `HEALTHCHECK`. |
| Production Env & Secrets | **PARTIAL** | Production must set `NODE_ENV=production`, `APP_URL=https://<service>.onrender.com`, `TRUST_PROXY=1`, `DB_PATH=/var/data/attendance.db`, `DATA_DIR=/var/data`, and a strong `BACKUP_PASSPHRASE` (currently empty in local `.env`). Also configure off-site backup export/Render disk snapshots. |

---

## 13. Critical & High-Priority Issues

1. **In-Memory `X.D` Mutation Before SQLite Commit (`PARTIAL` Consistency Risk)**
   - **File paths:** [lib/work.js](lib/work.js) (`punch`, `break`, `fixOut`, `recalc`), [lib/account.js](lib/account.js) (`me`, `pw`, `tfaSetup`, `tfaEnable`, `tfaDisable`, `tfaReset`, `notifClear`, `docAddSelf`, `docDelSelf`), [lib/admin.js](lib/admin.js) (`updUser`, `profile`, `companyDel`, `branch*`, `role*`, `policySave`, `blackoutSave`, `shift*`, `leaveTypes`, `office*`, `mailServerSave`, `ssoSave`, `webhookSave`), [lib/ops.js](lib/ops.js) (`pushHist`, `payroll*`, `onboard*`, `dept*`, `settingsMore`, `prefs`, `notifArchive`, `notifRestore`, `payConnectorSave`).
   - **Exact Problem:** Mutations are written directly into the live singleton `X.D` JavaScript object before or inside `X.tx(...)`. SQLite rolls back on exception, but `X.D` in Node RAM retains the failed mutation.
   - **Impact:** Any mid-transaction SQLite failure (disk full, I/O error, constraint violation) desynchronizes RAM from SQLite until server restart.
   - **Recommended Correction:** Mutate cloned objects (like `admin.js` `settings` `structuredClone` pattern) or apply mutations into `X.D` only after `X.tx(...)` commits successfully.

2. **Empty `BACKUP_PASSPHRASE` Leaves SQLite & JSON Backups Unencrypted (`FAIL`)**
   - **File paths:** `.env`, [database/backup.js](database/backup.js) (`writeBackup`).
   - **Exact Problem:** `BACKUP_PASSPHRASE` is blank, causing nightly `.db` and `.json` backups (`data/backups/db-2026-12-19.db`, `db-2026-12-19.json`) to be written unencrypted (`encrypted: 0`).
   - **Impact:** Sensitive employee PII, password hashes, and TOTP secrets sit unencrypted in backup files on disk.
   - **Recommended Correction:** Configure a strong `BACKUP_PASSPHRASE` in `.env` and Render environment variables, and remove/re-encrypt prior plaintext backups once encrypted backups are verified.

3. **`docker-compose.yml` Overrides `DATA_DIR` Without Overriding `DB_PATH` (`FAIL`)**
   - **File path:** [docker-compose.yml](docker-compose.yml) (lines 5–10).
   - **Exact Problem:** `env_file: .env` injects `DB_PATH=./database/attendance.db`, and `environment:` only sets `DATA_DIR: /data`.
   - **Impact:** Docker Compose containers persist `attendance.db` inside `/app/database/` (ephemeral container layer) instead of the `./data:/data` host volume.
   - **Recommended Correction:** Add `DB_PATH: /data/attendance.db` under `environment:` in `docker-compose.yml`.

4. **`Dockerfile` Uses Alpine Without Native SQLite Build Fallback (`PARTIAL`)**
   - **File path:** [Dockerfile](Dockerfile) (lines 1–4).
   - **Exact Problem:** `FROM node:22-alpine` runs `npm ci --omit=dev` without `python3`, `make`, `g++` (needed if `prebuild-install` falls back to source compilation).
   - **Impact:** Docker image builds on Render or CI can fail for Node/musl combinations lacking matching `better-sqlite3` prebuilds.
   - **Recommended Correction:** Switch base image to `node:22-bookworm-slim` (glibc with widest prebuild support) or install/cleanup `python3 make g++` around `npm ci`.

5. **Idempotent Migration Script Lacks Initialized-DB Protection (`PARTIAL`)**
   - **File path:** [scripts/migrate-json-to-sqlite.js](scripts/migrate-json-to-sqlite.js) (`migrateJsonToSqlite`).
   - **Exact Problem:** Upserts and `saveAllSettings()` overwrite newer SQLite records/settings from `data/db.json` without checking whether `settings.isInitialized()` already has newer post-migration data.
   - **Impact:** Accidentally re-running `npm run migrate:sqlite` against the live DB (`13` users, `243` days) would revert edited users/settings back to `db.json` (`12` users, `242` days).
   - **Recommended Correction:** Refuse to overwrite an already-initialized DB unless `--force` is passed, and automatically invoke `createSafetyBackup()` before migrating.

6. **`tests/db.js` Opens Live Workspace `database/attendance.db` in Read-Write Mode (`PARTIAL`)**
   - **File path:** [tests/db.js](tests/db.js#L259-L271) (`run`).
   - **Exact Problem:** `openDatabase(prodDb, { fileMustExist: true })` opens `database/attendance.db` read-write and runs `PRAGMA` + WAL checkpointing on close.
   - **Impact:** Running `npm run test:db` touches the active development/workspace DB while the app may be running.
   - **Recommended Correction:** Open `prodDb` with `new Database(prodDb, { readonly: true, fileMustExist: true })` (or gate behind an opt-in env flag like `VERIFY_WORKSPACE_DB=1`).

7. **Browser Admin Restore Only Supports JSON & Does Not Restore Uploaded Files/Metadata (`PARTIAL`)**
   - **File paths:** [lib/admin.js](lib/admin.js#L324-L331) (`restore`), [public/js/pages/data.js](public/js/pages/data.js) (`pickRestore`, `backupCard`).
   - **Exact Problem:** Web UI only downloads `/api/backup` (JSON) and restores JSON, omitting binary `.db`/`.db.enc` backup download/restore, `files` table reconstruction, and `photos/`/`certs/` restore. Also `health` label in `data.js` line 61 displays `"Plain JSON"` when `BACKUP_PASSPHRASE` is unset.
   - **Recommended Correction:** Expose `/api/backup?format=sqlite` in the Admin Data UI and document/implement off-site backup sync for both DB snapshots and uploaded files (`photos/`, `certs/`).

8. **Unprotected `JSON.parse` on Repository Load & Stale Documentation (`PARTIAL`)**
   - **File paths:** [database/repositories/usersRepo.js](database/repositories/usersRepo.js), [requestsRepo.js](database/repositories/requestsRepo.js), [payrollRepo.js](database/repositories/payrollRepo.js), [settingsRepo.js](database/repositories/settingsRepo.js), [logsRepo.js](database/repositories/logsRepo.js); plus [README.md](README.md), [DEVELOPER.md](DEVELOPER.md), [docs/GUIDE-SUPPORT.md](docs/GUIDE-SUPPORT.md), [docs/PRODUCT-BLUEPRINT.md](docs/PRODUCT-BLUEPRINT.md).
   - **Exact Problem:** Repository `load*()` methods assume valid JSON in `*_json` columns (`JSON.parse` unguarded outside `attendance_history`); project docs still describe `data/db.json` as primary storage.
   - **Recommended Correction:** Add defensive `safeJsonParse` helper across repositories and update documentation for SQLite operations & backup recovery.

---

## 14. Recommended Fixes (Prioritized)

1. **Before Render Deploy (Required):**
   - Create a Render Persistent Disk mounted at `/var/data` (single instance only, zero horizontal scaling).
   - Set Render env vars: `NODE_ENV=production`, `DB_PATH=/var/data/attendance.db`, `DATA_DIR=/var/data`, `APP_URL=https://<your-app>.onrender.com`, `TRUST_PROXY=1`, `BACKUP_PASSPHRASE=<strong-random-secret>`.
   - Configure Render Disk Snapshots and/or an external off-site backup job copying `$DATA_DIR/backups` (`*.db.enc` + `files-*`).
   - Update `Dockerfile` (use `node:22-bookworm-slim` or add build deps for `better-sqlite3`) and `docker-compose.yml` (`DB_PATH: /data/attendance.db`).
2. **Code Hardening (Recommended Next Sprint):**
   - Add an in-memory state commit/rollback guard around `X.tx(...)` / `X.D` mutations.
   - Add an already-initialized guard + automatic safety backup to `scripts/migrate-json-to-sqlite.js`.
   - Switch `tests/db.js` lines 259–271 to read-only inspection so `npm run test:db` never touches an active workspace DB.
   - Add `safeJsonParse` helper for repository `*_json` columns and update `data.js` UI health label / SQLite download option.
   - Update `README.md`, `DEVELOPER.md`, and `docs/GUIDE-SUPPORT.md` to reflect SQLite architecture and break-glass procedures.

---

## 15. Files That Need Modification (When Implementing Fixes)

- `docker-compose.yml` — add `DB_PATH: /data/attendance.db`.
- `Dockerfile` — ensure reliable native `better-sqlite3` build (`node:22-bookworm-slim` or build tools).
- `scripts/migrate-json-to-sqlite.js` — add `isInitialized()` guard (`--force` flag) + pre-migration safety backup.
- `tests/db.js` — use `{ readonly: true }` for workspace DB verification block.
- `lib/work.js`, `lib/account.js`, `lib/admin.js`, `lib/ops.js` — prevent partial `X.D` mutations on DB transaction errors.
- `database/repositories/*.js` — add shared `safeJsonParse` fallback helper.
- `public/js/pages/data.js` — add SQLite backup download button and fix `"Plain JSON"` label.
- `README.md`, `DEVELOPER.md`, `docs/GUIDE-SUPPORT.md` — update storage/recovery documentation from JSON to SQLite.
- `.env` (local) / Render Dashboard (production) — populate `BACKUP_PASSPHRASE` and Render `/var/data` paths.

---

## 16. Final Go-Live Recommendation

- **Local / Single-Server Usage:** **Ready for continued local operation** once `BACKUP_PASSPHRASE` is set in `.env`. SQLite is functioning properly as the sole primary DB, WAL mode and foreign keys are active, data integrity is `ok`, and all `394` isolated functional/API/browser tests pass.
- **Render Production Go-Live:** **Conditional Go (`Option B`):** Complete the Render Persistent Disk configuration (`/var/data` for both `DB_PATH` and `DATA_DIR`, single-instance lock), set a strong `BACKUP_PASSPHRASE` + off-site backup sync, and apply the `Dockerfile` / `docker-compose.yml` / migration-guard / `tests/db.js` fixes before cutting over to Render production.
