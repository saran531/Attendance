# Faithandlife People
## Attendance & HR Management Platform — Product Blueprint

**Status:** Implemented · Phases 0–7 delivered  
**Date:** 11 December 2026 · updated 15 December 2026  
**Baseline:** `attendance-server` v2.0.0, JSON schema v4 (extended additively with onboarding templates, payroll periods and audit fields)  
**Scope owner:** Faithandlife Tech

> **Delivery note.** The sections below are the approved design and are kept for reference. The current build implements the role-aware shell, employee, manager, HR and administrator portals, onboarding templates, attendance/leave administration, month-end payroll states and exports, security/integrations/data/health screens, and the supporting permissions and tests. The completed handover set is in `docs/GUIDE-EMPLOYEE.md`, `docs/GUIDE-MANAGER.md`, `docs/GUIDE-HR.md`, `docs/GUIDE-ADMIN.md`, `docs/GUIDE-SUPPORT.md` and `docs/DEMO-CREDENTIALS.md`.
>
> **Accepted limitations (documented, not gaps in the delivered scope):** payroll is attendance-based inputs and exports only (no salary master, deductions or payslips); month-end uses the calendar month with no separate payroll cutoff; the JSON store is single-writer and intended for one small organisation; English is complete while Malay/Hindi are near-complete and Tamil is partial with per-key English fallback.

---

## 1. Executive summary

The existing application is a working attendance product with unusually strong server-side domain logic. It already handles clocking, breaks, leave, corrections, overtime, shifts, rosters, swaps, approvals, delegation, reports, payroll CSV/PDF exports, audit, backups, SSO, 2FA, API keys and webhooks. It is not a prototype.

The gap is not the engine — it is the product around the engine:

- Only the **employee** experience exists in the current UI. Manager, HR and Administrator capabilities are backend-only.
- **HR is not a first-class role.** The system has `staff`, `manager` and `admin`.
- There is **no month-end lock, payroll run or payroll history** — only a payroll report/export.
- **Onboarding** stops at first-run setup and a temporary-password flag.
- The current UI is a flat tab bar, not a role-based HRMS shell with a sidebar, command area, approvals queue or operational dashboards.
- The API suite is currently red in three places (two-level leave and assistant cancel), so the baseline must be stabilised before feature work.

**Recommendation:** evolve the existing system rather than rewrite it. Keep the zero-build Node.js + vanilla ES-module stack, keep the JSON store, add HR as a built-in role, and build the missing portals around the existing business logic. The data model changes are additive only. No existing records need to be renamed or discarded.

**Delivery shape:** seven phases, roughly 26–34 focused delivery days depending on polish and the answers to the open decisions in §13. Each phase leaves the app in a usable, testable state.

---

## 2. Current-state inspection

### 2.1 What is already strong

| Area | Current capability | Assessment |
|---|---|---|
| Runtime | Node.js 18+, one runtime dependency (`nodemailer`), static serving from `public/` | Simple, auditable, cheap to host |
| Front end | No build step, plain HTML/CSS/ES modules, strict CSP (`script-src 'self'`) | Fast, secure; needs a component and layout layer |
| Storage | Single `data/db.json`, atomic writes, nightly backups | Adequate for a small/medium tenant; additive schema evolution is safe |
| Authentication | Password (scrypt), SSO/OIDC, TOTP 2FA, reset links, session revocation, login throttling, devices, API keys | Strong; onboarding/recovery UX is incomplete |
| Attendance | Clock in/out, breaks, split sessions, lateness, grace, IP/geo/kiosk rules, manual entries, corrections | Strong and policy-driven |
| Leave | Types, balances, half-days, certificates, two-level approval, cancellation/revocation, holidays, blackouts | Strong; approval history is thin |
| Shifts | Shift templates, rosters, swaps, open shifts | Strong; needs a scheduling UI |
| Requests | WFH, on-duty, short leave, corrections, overtime in reporting | Functional; needs a unified request centre |
| Approvals | Manager routing, delegation, escalation jobs, second-level leave | Functional; needs an inbox and clear authority rules |
| Reports | 13-month window, builder, saved/scheduled reports, CSV/Excel/PDF, payroll source | Strong; needs a payroll workflow around it |
| Administration | People, locations, companies, roles, policies, leave types, holidays, security, integrations, backups, health | Backend-complete; no screens |
| Audit | Append-only audit entries for most mutations, mail log | Good foundation; coverage must be made exhaustive |
| Tests | `tests/core.js`, `tests/api.js`, `tests/sso.js`, browser e2e | Core is green; API has three failures |

### 2.2 Gaps against the requested product

**P0 — blocks the requested experience**

1. No dedicated HR role, default permission set or HR scope.
2. No manager, HR or administrator UI. Backend actions exist but are unreachable by normal users.
3. No month-end review, lock, payroll run snapshot, export history or unlock-with-reason flow.
4. Employee state currently exposes every other user's name and role as a minimal "other" record. With strict role scoping this should be reduced to self, manager, direct team and explicit directory needs.
5. Baseline test failures around second-level leave and the assistant's cancel intent.
6. No role-aware application shell: sidebar, section navigation, page header, breadcrumbs, global search, notification tray.

**P1 — required for a complete HRMS**

7. No invite/onboarding pipeline; no checklist for documents, assets, probation or first-week tasks.
8. No permission-matrix UI; custom roles can only be created through the API.
9. No approvals inbox, exception queue or team attendance calendar.
10. No organisation structure: departments are a flat string list with no head, parent or cost centre.
11. No policy editor UI, no leave-type editor UI, no holiday/blackout calendar UI.
12. No payroll run, immutable snapshot or export audit trail.
13. No audit, backup, health or integration screens.
14. No unified request centre for WFH, on-duty, short leave, overtime, comp-off and shift swaps.
15. No first-class "document" or "asset" record beyond ad-hoc links on a user.
16. No notification preferences UI or notification centre.

**P2 — polish and scale**

17. Charts, trend analysis and heatmaps need a consistent SVG chart layer.
18. Bulk import, bulk approval and bulk reminders need designed flows.
19. Large-dataset paging, server-side report streaming and state-payload trimming.
20. Full i18n coverage for new screens (existing languages: English, Malay, Hindi, Tamil).

### 2.3 Baseline test status

`npm test` currently reports:

- Core rules: **41 passed, 0 failed**
- API: **3 failures**
  - long leave does not enter a second approval level
  - second-level request is already `approved` instead of `pending2`
  - final approval returns "Already decided"
- Assistant: **"NO cancels"** — the cancel intent is not recognised

These are pre-existing defects, not caused by this plan. Phase 0 fixes them and adds regression tests before any new surface is built.

### 2.4 What must not change

- Existing authentication, password hashes, sessions and SSO must keep working.
- Existing attendance, leave, correction, roster and decision records must remain readable.
- Existing payroll calculations must continue to produce the same results.
- The live administrator (`Yogesh`, `yogesh31`, org `Twin Nova`, location `Madurai`) must not be overwritten or locked out.
- The current employee workflows must remain available throughout the migration.

---

## 3. Product architecture

### 3.1 Stack decision

**Recommended: keep the current stack.**

| Option | Impact | Verdict |
|---|---|---|
| Keep Node + vanilla ES modules, extend UI | No migration risk, preserves CSP and data, fastest path to all four portals | **Recommended** |
| Add React/Vite front end | Requires a build pipeline, a second app structure, API reshaping and a full UI rewrite; risks CSP and existing flows | Not justified for this scope |
| Move to SQLite/Postgres now | Would improve scale but forces a storage rewrite before the product is complete | Defer until scale requires it |

The current architecture is a strength. A premium UI does not require a framework; it requires a design system, consistent components and disciplined layout. Charts can be hand-built SVG; no CDN is needed.

### 3.2 Runtime map

```
Browser
  public/index.html                 app shell, mount points
  public/js/app.js                  state, shell, routing, action wrapper
  public/js/boot.js                 auth gate, hash router
  public/js/ui.js                   DOM, escaping, toasts, dialogs, charts
  public/js/components/*            new: table, calendar, drawer, tabs, etc.
  public/js/pages/employee/*        existing pages, upgraded
  public/js/pages/manager/*         new
  public/js/pages/hr/*              new
  public/js/pages/admin/*           new
  public/core.js                    shared calculations (display mirror only)

Transport
  GET  /api/state                   scoped state for the signed-in user
  POST /api/act                     { type, p } + X-Att: 1, JSON only
  security headers + CSP + session cookie + CSRF-style header

Server
  server.js                         HTTP, session, routing, state assembly
  lib/auth.js                       passwords, sessions, 2FA, tokens
  lib/account.js                    self-service account actions
  lib/perms.js                      roles, permissions, scopes, routing
  lib/store.js                      atomic JSON persistence + backups
  lib/work.js                       attendance, leave, requests, roster, swaps
  lib/admin.js                      people, org, policies, settings, integrations
  lib/reports.js                    report builder, exports, schedules
  lib/mail.js                       email, in-app notifications, webhooks
  lib/jobs.js                       escalations, digests, backups, cleanup
  lib/payroll.js                    new: month-end, runs, locks, exports
  lib/onboarding.js                 new: invites, tasks, lifecycle
  lib/org.js                        new: departments, org chart queries
```

### 3.3 Request lifecycle

1. Browser sends `POST /api/act` with `{ type, p }`, `Content-Type: application/json` and `X-Att: 1`.
2. `server.js` resolves the session, loads the user and runs gate checks (`mustChange`, required 2FA).
3. The action handler declares a permission (`perm`) and performs an explicit scope check (`canManage`, `visibleIds`, self-only).
4. Domain code validates input, applies the change, writes an audit event and saves atomically.
5. The response returns `{ ok, msg, data, state }`. State is assembled per viewer, not globally.
6. The browser replaces `D`, rebuilds the browser core, re-renders the shell and current route, and shows a toast.

**Rule:** the browser's copy of `core.js` is a display mirror. Every authoritative calculation and every permission decision happens on the server.

### 3.4 Role and permission model

Four built-in roles:

| Role | Default scope | Purpose |
|---|---|---|
| `staff` (Employee) | `self` | Self-service attendance, leave, requests, shifts, account |
| `manager` | `team` | Direct reports, approvals, roster, team reports, delegation |
| `hr` | `company` | People lifecycle, onboarding, policy operations, month-end, payroll prep, org-wide attendance/leave, reports, audit view |
| `admin` | `all` | Everything, including security, integrations, roles, backups, restore, month unlock, health |

Custom roles remain supported (`roleId` + permissions + scope). A custom role can narrow or extend a built-in role.

**Permission split.** The existing `settings.manage` is too broad for HR because it also changes security settings. Add:

- `org.manage` — companies, locations, departments
- `policy.manage` — attendance rules, leave types, holidays, blackouts, shifts
- `security.manage` — password policy, 2FA enforcement, session/lockout, IP/device/geo, retention
- `payroll.prepare` — month-end review, payroll run generation, exports
- `payroll.lock` — lock a period
- `payroll.unlock` — unlock a locked period (admin by default)
- `onboarding.manage` — invites, tasks, probation, offboarding
- `people.view` — open a profile in scope (already exists)
- `audit.view` — read/export the audit trail (already exists)

Existing permissions remain valid. `staff`, `manager` and `admin` behaviour is preserved. `settings.manage` remains for policy/organisation settings; security-only fields are guarded by `security.manage`.

**Proposed matrix**

| Capability | Employee | Manager | HR | Admin |
|---|---|---|---|---|
| Own attendance, leave, requests, roster, account | ✓ | ✓ | ✓ | ✓ |
| View direct reports' profiles and attendance | — | ✓ | ✓ | ✓ |
| View all employees in company | — | — | ✓ | ✓ |
| Add, edit, invite, offboard people | — | — | ✓ | ✓ |
| Onboarding pipeline and tasks | — | team view | ✓ | ✓ |
| Approve leave / corrections / requests | — | team | company | all |
| Final approval on long leave | — | if granted | ✓ | ✓ |
| Edit or regularise attendance | own correction only | team | company | all |
| Manage roster and shifts | own swaps | team | company | all |
| Edit leave types, holidays, blackouts, attendance policy | — | — | ✓ | ✓ |
| Generate month-end payroll run and export | — | — | ✓ | ✓ |
| Lock a payroll period | — | — | optional | ✓ |
| Unlock a payroll period | — | — | — | ✓ |
| View audit trail | own activity | team actions | ✓ | ✓ |
| Manage roles and permission matrix | — | — | — | ✓ |
| Security settings, SSO, API keys, webhooks | own 2FA/sessions | own | own | ✓ |
| Backups, restore, retention, erase | — | — | — | ✓ |
| System health and jobs | — | — | — | ✓ |
| Announcements | read | read | post | post |

Every action is guarded twice: permission first, then scope (`self`, `team`, `company`, `all`). Hiding a menu item is never treated as security.

### 3.5 State assembly and privacy

`stateFor(uid)` will return only what the viewer is allowed to see:

- Employee: self, manager chain, direct teammates needed for swaps, approvers, holidays, leave types, roster, own requests. No full staff directory by default.
- Manager: direct/indirect reports, delegated managers, team data, own data.
- HR: company-scoped people, attendance, leave, onboarding, payroll periods and runs, policies, audit.
- Admin: all scoped data, system settings, integrations, keys (secrets masked), devices, backups, health.

Sensitive fields (`hash`, `salt`, `tfa`, reset tokens, API secrets, session keys) never leave the server. Large collections are windowed by date (attendance currently 400 days) and role needs.

---

## 4. Information architecture

### 4.1 Global shell

```
┌──────────────────────────────────────────────────────────────────────┐
│  Logo / Org switcher       Global search        Theme  Bell  Avatar  │
├──────────────┬───────────────────────────────────────────────────────┤
│  Sidebar     │  Page header: title, breadcrumb, actions              │
│  (collapsible│  ┌─────────────────────────────────────────────────┐  │
│   280/72 px) │  │ Content                                         │  │
│              │  │ cards · tables · calendars · charts             │  │
│  Workspace   │  └─────────────────────────────────────────────────┘  │
│  My work     │                                                       │
│  Team        │                                                       │
│  People      │                                                       │
│  Operations  │                                                       │
│  Insights    │                                                       │
│  Admin       │                                                       │
│  Account     │                                                       │
└──────────────┴───────────────────────────────────────────────────────┘
```

- Sidebar groups are filtered by role/permission, not just visually disabled.
- Mobile: bottom navigation for the four primary destinations, hamburger opens the full drawer.
- Tablet: icon rail with tooltips; desktop: expanded sidebar with persisted state.
- Sticky page header with primary action, secondary actions in an overflow menu, and a period/department filter where relevant.
- The notification bell opens a tray with unread count, filters and deep links.
- A lightweight command palette (optional, P2) can jump to people, pages and actions.

### 4.2 Navigation architecture by role

**Employee**

| Group | Items |
|---|---|
| Workspace | Home |
| My work | Time clock · My attendance · Leave · Shifts · Requests |
| Inbox | Notifications |
| Account | Profile · Security & sessions · Preferences |

**Manager**

| Group | Items |
|---|---|
| Workspace | Team home |
| My work | My time clock · My attendance · My leave · My shifts · Requests |
| Team | Team attendance · People · Roster · Approvals · Leave calendar · Exceptions |
| Insights | Team reports |
| Account | Delegation · Profile · Security · Preferences |

**HR**

| Group | Items |
|---|---|
| Workspace | HR home |
| My work | My attendance · My leave · My requests |
| People | People directory · Onboarding · Offboarding · Org structure |
| Operations | Attendance administration · Exceptions · Leave administration · Scheduling · Month-end · Payroll history |
| Policies | Attendance & leave policy · Leave types · Holidays & blackouts · Shift templates |
| Insights | Reports · Announcements |
| Account | Audit trail (read) · Profile · Security · Preferences |

**Administrator**

| Group | Items |
|---|---|
| Workspace | Admin home |
| People | All people · Roles & permissions |
| Organisation | Companies · Locations · Departments · Org chart |
| Operations | Attendance admin · Leave admin · Scheduling · Month-end / payroll · Announcements |
| Insights | Reports · Audit & logs |
| System | Security · SSO · Email · API keys · Webhooks · Kiosks & devices · Data & backups · System health |
| Account | Profile · Security · Preferences |

### 4.3 Route map

Hash routes remain, extended with query parameters and a route metadata table.

| Route | Screen | Access |
|---|---|---|
| `#home` | Role-aware home | all |
| `#clock` | Time clock | all |
| `#attendance` | My attendance | all |
| `#leave` | My leave | all |
| `#shifts` | My roster / swaps | all |
| `#requests` | Request centre | all |
| `#inbox` | Notifications | all |
| `#account` | Profile, security, preferences | all |
| `#approvals` | Approval inbox | manager, HR, admin |
| `#approvals?id=…` | Approval detail | approver |
| `#team` | Team directory | manager, HR, admin |
| `#team-attendance` | Team attendance | manager, HR, admin |
| `#roster` | Roster planner | manager, HR, admin |
| `#reports` | Reports hub | manager, HR, admin |
| `#people` | People directory | HR, admin |
| `#person?uid=…` | Person profile | scoped |
| `#onboarding` | Onboarding pipeline | HR, admin |
| `#org` | Org structure | HR, admin |
| `#attendance-admin` | Organisation attendance | HR, admin |
| `#exceptions` | Exception queue | manager, HR, admin |
| `#leave-admin` | Leave administration | HR, admin |
| `#payroll` | Month-end workspace | HR, admin |
| `#payroll?period=YYYY-MM` | Payroll run | HR, admin |
| `#policies` | Policy editor | HR, admin |
| `#announcements` | Announcements | HR, admin |
| `#admin` | System overview | admin |
| `#security` | Security settings | admin |
| `#integrations` | Integrations | admin |
| `#audit` | Audit & logs | HR read, admin |
| `#data` | Backups & data | admin |
| `#health` | System health | admin |
| `#signin`, `#reset`, `#setup`, `#invite`, `#gate` | Public / auth | public or signed-in |

Router behaviour: unknown route → home; unauthorised route → permission-denied page with a safe link back; signed-out private route → `#signin`; `mustChange`/`need2fa` → `#account` gate with a focused task.

---

## 5. Role journeys and workflows

### 5.1 Employee journey

1. Receives an invite or signs in.
2. If new: sets password, completes profile, accepts policies, sets up 2FA if required.
3. Lands on Home: today's shift, clock status, next holiday, leave balance, pending requests, announcements.
4. Clocks in; starts/ends breaks; clocks out. Late or missing states are explained in context.
5. Reviews attendance calendar; files a correction for a wrong punch.
6. Applies for leave, sees the balance impact before submitting, tracks approval stage.
7. Requests WFH, on-duty, short leave, overtime or comp-off from one request centre.
8. Swaps a shift with a colleague or claims an open shift.
9. Receives in-app and email notifications at every decision.
10. Manages profile, password, 2FA, sessions and notification preferences.
11. At month-end, sees the period as locked and cannot alter it; corrections route to HR.

### 5.2 Manager journey

1. Opens Team home: who is in, late, on leave, missing, pending approvals, uncovered shifts.
2. Reviews the exception queue and resolves or forwards each item.
3. Works the approvals inbox: leave, corrections, WFH/on-duty, overtime, swaps.
4. Approves or rejects with a note; long leave moves to final approval when configured.
5. Plans the weekly roster, publishes it, and fills gaps from open shifts.
6. Uses the team attendance calendar and reports to spot patterns.
7. Delegates approval authority while away; delegation expires automatically.
8. Cannot see or change policy, payroll or security settings.

### 5.3 HR journey

**Daily:** exceptions, joiners/leavers, approvals that escalate, leave balance questions, roster gaps, announcements.  
**Monthly:** month-end readiness → resolve exceptions → generate payroll run → review totals → submit for lock → export → archive.  
**Lifecycle:** invite → onboard (documents, assets, training, probation) → confirm → transfer/promote → offboard with records preserved.

HR can operate the entire people and attendance cycle without touching system security or backups.

### 5.4 Administrator journey

1. First-run setup: organisation, timezone, first admin, locations, companies.
2. Configure departments, shifts, leave types, policies, holidays and payroll cutoff.
3. Create roles, assign managers and HR, invite people.
4. Configure security: password policy, 2FA enforcement, SSO, session/lockout, IP/device rules.
5. Configure email, API keys, webhooks and kiosks.
6. Monitor audit, mailbox log, backups, restores, retention and system health.
7. Lock or unlock payroll periods with a reason; every action is audited.
8. Never needs to edit raw JSON.

### 5.5 Workflow diagrams

#### A. Invite and first login

```mermaid
flowchart LR
  A[HR creates person] --> B[Inactive user + single-use invite]
  B --> C{Email configured?}
  C -- yes --> D[Invite email]
  C -- no --> E[Copy invite link]
  D --> F[Set password]
  E --> F
  F --> G[Complete profile + accept policies]
  G --> H{2FA required?}
  H -- yes --> I[Enrol TOTP]
  H -- no --> J[Active session]
  I --> J
  J --> K[Role-scoped home]
  K --> L[Onboarding tasks visible to HR]
```

#### B. Attendance and correction

```mermaid
flowchart TD
  A[Clock in] --> B[Work / breaks]
  B --> C[Clock out]
  C --> D{Record complete and within policy?}
  D -- yes --> E[Counted in attendance]
  D -- no --> F[Exception raised]
  F --> G[Employee files correction]
  G --> H[Original punch preserved]
  H --> I{Manager / HR decision}
  I -- approve --> J[Overlay applied + audit]
  I -- reject --> K[Reason returned to employee]
  J --> L[Reports and payroll use corrected value]
  K --> M[Exception remains open]
```

#### C. Leave approval

```mermaid
flowchart TD
  A[Employee applies] --> B{Overlap, balance, blackout, notice valid?}
  B -- no --> C[Inline error, no request created]
  B -- yes --> D[Pending L1]
  D --> E[Manager or delegate]
  E -- reject --> F[Rejected + notify]
  E -- approve --> G{Duration >= second-level threshold?}
  G -- no --> H[Approved + balance updates]
  G -- yes --> I[Pending L2]
  I --> J[HR / final approver]
  J -- reject --> F
  J -- approve --> H
  H --> K[Calendar, reports, payroll reflect approved leave]
```

#### D. Month-end and payroll

```mermaid
flowchart TD
  A[Cutoff reached] --> B[Open month-end workspace]
  B --> C[Readiness checks: exceptions, missing punches, pending leave, OT]
  C --> D{All blockers resolved?}
  D -- no --> E[Assign / remind owners]
  E --> C
  D -- yes --> F[Generate payroll run snapshot]
  F --> G[HR reviews totals and line detail]
  G --> H{Approve run?}
  H -- no --> I[Adjust and regenerate new version]
  I --> G
  H -- yes --> J[Lock period]
  J --> K[Export CSV / PDF, audited]
  K --> L[Payroll history]
  L --> M{Reopen needed?}
  M -- yes --> N[Admin unlocks with reason + audit]
  N --> F
```

#### E. Shift swap

```mermaid
flowchart LR
  A[Employee requests swap] --> B[Colleague accepts]
  B --> C[Manager reviews]
  C -- reject --> D[No roster change]
  C -- approve --> E[Roster updated]
  E --> F[Both employees notified]
  F --> G[Audit entry]
```

#### F. Exception handling

```mermaid
flowchart TD
  A[Derived exception] --> B[Queue by team / severity]
  B --> C{Resolution path}
  C -- employee fixes --> D[Correction request]
  C -- manager fixes --> E[Manual entry / edit]
  C -- HR waives --> F[Excuse with reason]
  D --> G[Decision]
  E --> G
  F --> G
  G --> H[Exception closed + audit]
  G --> I[Payroll readiness updates]
```

---

## 6. Data model

### 6.1 Design principles

- **Additive only.** Existing keys stay; new collections are added with defaults in `normalise()`. No destructive migration.
- **UTC milliseconds** for instants; **`YYYY-MM-DD`** for attendance dates in the employee's location timezone.
- **Keyed maps** for O(1) lookup (`users`, `days`, `leaves`, `corr`, `reqs`, `dec`, `roster`).
- **Decisions are separate from requests**, so the original request is never overwritten.
- **Corrections are overlays**, not edits to the raw punch. The original value is retained and shown in the audit/detail view.
- **Payroll runs are immutable snapshots.** Regeneration creates a new version; old versions and exports remain.
- **Audit is append-only.**
- Schema version moves from `v4` to `v5`; `normalise()` supplies new defaults for old files.

### 6.2 Entity–relationship diagram

```mermaid
erDiagram
  COMPANY ||--o{ LOCATION : contains
  COMPANY ||--o{ DEPARTMENT : owns
  LOCATION ||--o{ USER : employs
  DEPARTMENT ||--o{ USER : groups
  USER ||--o{ USER : manages
  ROLE ||--o{ USER : assigned
  USER ||--o{ ATTENDANCE_DAY : has
  USER ||--o{ LEAVE_REQUEST : files
  USER ||--o{ CORRECTION_REQUEST : files
  USER ||--o{ GENERIC_REQUEST : files
  USER ||--o{ ROSTER_ENTRY : scheduled
  SHIFT ||--o{ ROSTER_ENTRY : fills
  LEAVE_REQUEST ||--o{ DECISION : decided_by
  CORRECTION_REQUEST ||--o{ DECISION : decided_by
  GENERIC_REQUEST ||--o{ DECISION : decided_by
  USER ||--o{ NOTIFICATION : receives
  USER ||--o| ONBOARDING_CASE : has
  ONBOARDING_CASE ||--o{ ONBOARDING_TASK : contains
  USER ||--o{ DOCUMENT : owns
  PAY_PERIOD ||--o{ PAY_RUN : contains
  PAY_RUN ||--o{ PAY_LINE : snapshots
  USER ||--o{ PAY_LINE : paid_for
  USER ||--o{ AUDIT_EVENT : acts
  USER ||--o{ SESSION : signs_in
  USER ||--o{ DEVICE : registers
  USER ||--o{ API_KEY : creates
```

### 6.3 Entity dictionary

#### Existing entities (keep as-is, extend fields)

| Entity | Storage | Key fields | Notes |
|---|---|---|---|
| User / Employee | `users` | `id, name, username, empId, email, phone, dept, title, region, shift, role, roleId, manager, active, joinDate, exitDate, status, mustChange, delegate, docs` | Add `status`, `probationEnd`, `notifPrefs`, `onboardCaseId`; retain password/2FA fields server-only |
| Role | `roles` | `id, name, perms[], scope` | Add `builtin: 'hr'` metadata if needed; custom roles unchanged |
| Company | `settings.companies` | `id, name, legalName, active` | Unchanged |
| Location | `settings.locs` | `name (key), company, tz, start, grace` | Unchanged |
| Department | `settings.depts` + new `settings.deptInfo` | `name`, `headId, parent, code, costCenter, active` | Keep the string list for compatibility; `deptInfo` adds structure by name |
| Shift | `settings.shifts` | `id, name, start, end, grace, hours` | Unchanged |
| Roster entry | `roster[uid][date]` | shift id or `off` | Unchanged |
| Attendance day | `days[uid][date]` | `in, out, breaks[], source, edited, ...` | Raw punch retained; corrections overlay separately |
| Leave request | `leaves[uid][id]` | `id, kind, from, to, part, reason, certId, created` | Unchanged |
| Correction request | `corr[uid][id]` | `id, date, in, out, reason, original, created` | Original preserved |
| Generic request | `reqs[uid][id]` | `id, type, from, to, part, note, created` | Types: WFH, on-duty, short leave, overtime, comp-off, excuse |
| Decision | `dec[uid][key]` | `status, by, at, note, reason` | Add `history[]` for full multi-level trail; keep `pending2` semantics |
| Holiday | `holidays` | `id, date, name, region, type` | Unchanged |
| Delegation | `users[uid].delegate` | `{ to, from, until }` | Unchanged |
| Notification | `notes[uid]` | `id, kind, title, body, link, read, created` | Unchanged |
| Announcement | `announce` | `id, title, body, audience, until, createdBy` | Unchanged |
| Audit event | `audit` | `id, at, by, action, detail, entity, ip, ua` | Add entity/ip/ua where missing; never delete |
| Mail log | `mailLog` | `id, to, subject, kind, status, error, at` | Unchanged |
| Report definition | `reports` | `id, owner, name, spec, schedule` | Unchanged |
| API key | `apiKeys` | `id, name, hash, createdBy, lastUsed` | Secret shown once |
| Session | `sessions` (auth store) | hashed key, uid, created, last, ip, ua, revoked | Existing |
| Device | `devices` | `id, uid, label, hash, status, first, last` | Existing |
| Reset token | `resets` | `id, uid, hash, expires, used` | Existing |
| Certificate | `certs` | `id, uid, name, file, uploaded` | Existing |

#### New entities

| Entity | Storage | Key fields | Purpose |
|---|---|---|---|
| Department info | `settings.deptInfo` | `{ [name]: { headId, parent, code, costCenter, active } }` | Org structure, department head approval routing |
| Onboarding case | `onboarding` | `id, uid, startDate, status, buddyId, probationEnd, tasks[], completedAt` | Invite-to-productive lifecycle |
| Onboarding task | embedded | `id, title, ownerId, due, status, note` | Documents, assets, training, introductions |
| Pay period | `payPeriods` | `key (company:YYYY-MM), status, cutoff, lockedBy, lockedAt, unlockHistory[]` | Month-end state and lock |
| Pay run | `payRuns` | `id, periodKey, version, generatedBy, generatedAt, lines[], totals, status, exports[]` | Immutable payroll snapshot |
| Pay line | embedded | `uid, empId, name, dept, wdays, present, paidLeave, unpaidLeave, absent, halfDays, shortDays, lop, payable, ot, otWeighted, lateMins` | One row per employee |
| Exception resolution | `exceptions` | `uid, date, type, status, note, resolvedBy, resolvedAt` | Override/closure record for derived exceptions |
| Document | `users[uid].docs` + `onboarding` tasks | `id, name, url, kind, uploadedBy, at` | Contracts, IDs, certificates |
| Notification preference | `users[uid].notifPrefs` | `email, digest, approvals, roster, payroll, security` | Per-user delivery control |
| Payroll config | `settings.payroll` | `cutoffDay, lockRole, exportTemplate, requireRunReview` | Month-end policy |
| Onboarding templates | `settings.onboardingTemplates` | `id, name, tasks[]` | Reusable checklists by role/department |

### 6.4 Compatibility and migration

1. Add defaults to `defSettings()` and `blank()`; extend `normalise()` to create `payPeriods`, `payRuns`, `onboarding`, `exceptions`, `deptInfo` and default payroll config.
2. Do not rename existing keys. `settings.depts` remains the canonical name list; `deptInfo` is keyed by the same names.
3. Migrate `dec` entries in place: if a request has `status: 'pending2'`, preserve it; add `history` only when new decisions occur.
4. New `payPeriods` and `payRuns` start empty. No payroll data is invented.
5. Before the first write under v5, write a `pre-v5` backup via the existing backup routine.
6. Add a dry-run migration command and a verification script that compares counts and payroll totals before/after.

### 6.5 Scale note

The JSON store is a good fit for a single-tenant deployment up to roughly 300–500 employees and a few years of attendance. Beyond that, the size of `/api/state` and the cost of scanning `days` become the limiting factors. The repository layer should be kept clean so a later SQLite/Postgres move is a storage swap, not a domain rewrite. This is not part of the initial delivery.

---

## 7. Business rules and validation

### 7.1 Identity, access and scoping

- Every action requires an authenticated, active, non-erased user.
- Permission check precedes scope check; both are server-side.
- `self` scope: only the actor's records. `team`: direct reports plus active delegators. `company`: same company as the actor's location. `all`: every active user.
- Managers cannot approve their own requests; HR/admin cannot approve their own leave without a second authorised approver.
- A user cannot be their own manager; management chains are cycle-checked.
- The last active administrator cannot be deactivated, demoted or erased.
- Custom role changes are audited; sessions of affected users are not silently elevated.
- Password change, 2FA reset and role change revoke other sessions.
- `mustChange` and required 2FA block all actions except the gate actions.
- API keys are scoped, hashed at rest, shown once, revocable and rate-limited.
- Employee state does not include other employees' private fields or the full directory unless the role needs it.

### 7.2 Attendance

- All times are stored as UTC milliseconds; the business date is derived in the location timezone.
- Overnight shifts are supported; the shift end may fall on the next calendar day.
- Grace applies to lateness only, not to payable hours.
- Breaks are deducted per policy; missing clock-out is an exception, not an assumed full day.
- Split shifts and multiple punches follow `settings.multiPunch`.
- Half-day, short-day, minimum-hours and late-mark rules are policy-driven.
- Geo/IP/kiosk/device rules are evaluated at punch time and recorded; a failed rule creates an exception rather than silently accepting the punch.
- Manual entries and edits are flagged `source: manual` and require `attendance.edit` plus scope.
- Corrections never overwrite the original punch. The request stores the original, the proposed value, the reason, the decision and the audit link.
- A locked period rejects attendance edits, manual entries, corrections and retroactive leave unless an admin unlocks it.
- Attendance statuses are deterministic: present, late, half-day, short day, leave, holiday, off, absent, missing, on-duty, WFH.
- Payable days use the same rules as the existing payroll source; no parallel calculation is introduced.

### 7.3 Leave

- Balance = entitlement + carry + accrual − approved usage. Pending requests do not reduce the balance but are shown as "available after approval".
- Only approved leave affects balances, payroll and reports. Rejection or cancellation leaves the balance unchanged; revocation reverses it.
- Overlapping requests for the same person are rejected.
- Date range must be valid, within policy, and respect notice periods, maximum consecutive days and blackout dates.
- Half-day and short-leave rules are validated against the shift.
- Certificates are required after the configured threshold; missing certificate blocks final approval until supplied.
- Approval routing: manager of record at submission → delegate if active → department head → HR/admin fallback. Long leave uses the configured second-level threshold and `approve.final`.
- A manager cannot approve their own leave. If no manager exists, the request routes to an approver in scope.
- Cancellation is allowed only while pending; revocation of approved leave requires `approve` and reverses the balance with an audit entry.
- Leave taken across a locked period requires an unlock.

### 7.4 Requests and corrections

- One request type registry: leave, correction, WFH, on-duty, short leave, overtime, comp-off, shift swap, excuse.
- Request status is derived from the decision record, never stored redundantly.
- Duplicate active requests for the same person/date/type are rejected.
- Cancellation is allowed only while pending and only by the requester (or an admin with reason).
- Approvers see the original values, the requested values and the policy context.
- Every approval, rejection, cancellation, edit and revocation writes an audit event with actor, timestamp and reason where applicable.

### 7.5 Approvals and delegation

- The approver is resolved at submission time and stored on the request, so a later manager change does not rewrite history.
- Delegation is date-bounded and only grants approval authority, never profile or policy access.
- Delegated approvals show "on behalf of" in the audit trail.
- Escalation after `escalateHours` notifies the next authority and HR; it does not auto-approve.
- Second-level approval is required when the leave duration meets `leaveL2Days` and the organisation has `approve.final` configured.
- Approval notes are optional for routine requests and required for rejections and overrides.
- Bulk approval is allowed only for homogeneous, low-risk items and is audited per item.

### 7.6 Month-end and payroll

- A pay period is identified by company + month (`company:YYYY-MM`). Single-company deployments use a stable default key.
- Period states: `open` → `review` → `locked` → `exported`; `locked` can return to `review` only through an admin unlock with a reason.
- Readiness checks block generation while there are unresolved missing punches, pending leave that affects the period, unapproved overtime, or employees without a payroll-relevant profile field.
- Generation creates an immutable `payRun` snapshot with a version number, line-level values and totals.
- Recomputing creates a new version; it never mutates an exported run.
- HR prepares, reviews and exports. Locking requires `payroll.lock`; unlocking requires `payroll.unlock` (admin by default).
- Exports are audited with actor, period, version, row count and file hash.
- Locked periods are read-only for attendance, leave and corrections. The UI explains why and offers the request path.
- Payroll scope is **attendance-based inputs** (payable days, LOP, leave, overtime, late minutes) plus CSV/PDF. Salary masters, deductions and payslips are out of scope unless explicitly added.

### 7.7 Onboarding and offboarding

- An invited person is inactive and cannot sign in until the invite is accepted and a password is set.
- Invite tokens are single-use, expire (default 7 days), are hashed at rest and can be reissued.
- First login forces a password change if a temporary password was used; required 2FA must be enrolled before normal navigation.
- Onboarding tasks have an owner, due date and status. Required tasks block "onboarding complete".
- Probation end is tracked and surfaced to the manager and HR.
- Offboarding sets an exit date, disables sign-in at the end of the last working day, revokes sessions and preserves attendance/payroll records for the final period.
- Erasure is a separate, audited admin action with legal/retention checks; it is not part of routine offboarding.

### 7.8 Notifications

- In-app notifications are always created for actionable events; email honours user and organisation preferences.
- Events: request submitted, decision, escalation, correction applied, roster published, swap requested/accepted/approved, onboarding task due, probation due, month-end reminder, period locked, payroll exported, security event.
- Notifications deep-link to the relevant screen and are marked read individually or in bulk.
- Duplicate notifications for the same event/user/channel are suppressed.
- Email failures are logged, never silently swallowed; the in-app record remains.

### 7.9 Time, locale and data integrity

- Timezone comes from the location, falling back to the organisation timezone.
- Date arithmetic uses calendar days, not 24-hour millisecond offsets.
- Currency and number formatting follow the organisation locale; payroll exports use stable decimal formatting.
- JSON writes are atomic; a failed write must not leave a partial file.
- Backups run nightly and before destructive operations (restore, erase, migration).
- Restore validates schema and referential integrity before replacing live data.

---

## 8. UI system and screen inventory

### 8.1 Design language

- **Mood:** calm, premium, operational. Closer to Linear/Notion than a legacy HR portal.
- **Accent:** indigo/blue (`#4F46E5` primary, `#2563EB` interactive); slate neutrals; semantic green/amber/red.
- **Surfaces:** light background `#F6F7FB`, cards `#FFFFFF`, dark background `#0B1020`, cards `#121A2E`.
- **Radius:** 16px cards, 10px controls, 999px pills. **Shadows:** one soft elevation, never stacked.
- **Typography:** system UI stack (`Inter` if self-hosted later); 14px base, 13px table text, tabular numerals for all metrics. Headings 20/24/30px with tight tracking.
- **Spacing:** 4/8/12/16/24/32/48 scale. Generous whitespace; dense but readable tables.
- **Motion:** 150–200ms ease; respect `prefers-reduced-motion`.
- **Iconography:** inline SVG, 20px stroke icons; no icon font, no CDN.

### 8.2 Component library

Buttons (primary, secondary, ghost, danger, icon), inputs, textarea, select, combobox, date/month pickers, toggles, checkboxes, radios, segmented control, tabs, breadcrumbs, avatars, badges/status pills, tooltips, popovers, dropdown menus, cards, stat tiles, progress rings, tables (sticky header, sort, filter, pagination, bulk select, column visibility), calendars (month/week/agenda), timeline, charts (line, bar, stacked bar, donut, heatmap), drawers, modals, confirm dialog, toast, banner, skeleton, empty state, error state, stepper, file/link list, command palette (P2).

All components are accessible: labelled controls, visible focus rings, keyboard operation, ARIA for dialogs/tabs/tables, 44px touch targets, AA contrast.

### 8.3 Screen inventory

Priorities: **P0** = required for the first usable release of that portal; **P1** = required for completeness; **P2** = polish.

#### Authentication and shared

| ID | Screen | Role | Priority |
|---|---|---|---|
| A1 | Sign in | public | P0 |
| A2 | Forgot password | public | P0 |
| A3 | Reset password | public | P0 |
| A4 | First-run setup | public | P0 |
| A5 | Accept invite / set password | invitee | P0 |
| A6 | 2FA challenge | signed-in | P0 |
| A7 | 2FA setup | signed-in | P0 |
| A8 | Forced password change | signed-in | P0 |
| A9 | Session expired / locked | public | P1 |
| A10 | Notification tray and centre | all | P0 |
| A11 | Profile | all | P0 |
| A12 | Security and sessions | all | P0 |
| A13 | Preferences (theme, language, notifications) | all | P1 |
| A14 | Privacy and data export | all | P1 |
| A15 | Permission denied | all | P1 |

#### Employee

| ID | Screen | Priority |
|---|---|---|
| E1 | Employee home | P0 |
| E2 | Time clock | P0 |
| E3 | My attendance (calendar + list) | P0 |
| E4 | Day detail and correction request | P0 |
| E5 | Leave overview and balances | P0 |
| E6 | Apply for leave | P0 |
| E7 | Leave request detail and timeline | P0 |
| E8 | Leave calendar and holidays | P1 |
| E9 | My roster | P0 |
| E10 | Shift swap request | P1 |
| E11 | Open shifts | P1 |
| E12 | Request centre | P0 |
| E13 | Request detail | P0 |
| E14 | Inbox | P0 |
| E15 | Account (shared A11–A14) | P0 |

#### Manager

| ID | Screen | Priority |
|---|---|---|
| M1 | Team home | P0 |
| M2 | Team attendance — today | P0 |
| M3 | Team attendance — calendar | P0 |
| M4 | Team member attendance detail | P0 |
| M5 | Approvals inbox | P0 |
| M6 | Approval detail (leave/correction/request/swap) | P0 |
| M7 | Team directory and profile | P1 |
| M8 | Roster planner | P0 |
| M9 | Open shifts and gaps | P1 |
| M10 | Team reports | P1 |
| M11 | Report builder (shared) | P1 |
| M12 | Delegation settings | P0 |
| M13 | Team leave calendar | P1 |
| M14 | Exception queue | P0 |

#### HR

| ID | Screen | Priority |
|---|---|---|
| H1 | HR home | P0 |
| H2 | People directory | P0 |
| H3 | Add person / invite | P0 |
| H4 | Person profile (overview, employment, attendance, leave, documents, onboarding, security) | P0 |
| H5 | Onboarding pipeline | P0 |
| H6 | Onboarding case detail | P0 |
| H7 | Offboarding | P1 |
| H8 | Org structure and org chart | P1 |
| H9 | Attendance administration (org calendar) | P0 |
| H10 | Exception queue | P0 |
| H11 | Manual entry / bulk import | P0 |
| H12 | Leave administration | P0 |
| H13 | Leave types and policy | P0 |
| H14 | Holidays and blackouts | P0 |
| H15 | Shift templates | P0 |
| H16 | Roster / scheduling (org) | P0 |
| H17 | Month-end workspace | P0 |
| H18 | Payroll run detail and review | P0 |
| H19 | Payroll history and exports | P0 |
| H20 | Reports hub | P1 |
| H21 | Announcements | P1 |
| H22 | Audit trail (read-only) | P1 |
| H23 | HR operational settings (cutoff, templates) | P1 |

#### Administrator

| ID | Screen | Priority |
|---|---|---|
| X1 | Admin home / system overview | P0 |
| X2 | Companies | P0 |
| X3 | Locations | P0 |
| X4 | Departments and org chart | P1 |
| X5 | People and roles | P0 |
| X6 | Role builder and permission matrix | P0 |
| X7 | Security settings | P0 |
| X8 | SSO / OIDC | P1 |
| X9 | Email / SMTP | P1 |
| X10 | API keys | P1 |
| X11 | Webhooks | P1 |
| X12 | Kiosks and devices | P1 |
| X13 | Audit and mail logs | P1 |
| X14 | Data, backups and restore | P1 |
| X15 | Retention and erasure | P1 |
| X16 | System health and jobs | P1 |
| X17 | Announcements | P1 |
| X18 | Integrations overview | P2 |
| X19 | Month unlock (inside payroll history) | P0 |
| X20 | Organisation policy overview | P1 |

### 8.4 Required states

Every data screen must implement:

- **Loading:** skeleton rows/cards, never a blank flash.
- **Empty:** a specific explanation and the primary next action.
- **Error:** human-readable message, retry, and a support reference for server errors.
- **Denied:** explains the missing permission and offers a safe route back.
- **Locked:** payroll/attendance lock banner with period, actor and date.
- **Offline/session expired:** existing global banners, preserved.
- **Success:** toast plus inline confirmation; destructive actions use a typed or checkbox confirmation.

### 8.5 Responsive behaviour

- ≥ 1280px: expanded sidebar, multi-column dashboards, full tables.
- 768–1279px: icon rail, two-column cards, tables scroll horizontally with sticky first column.
- < 768px: bottom nav, stacked cards, drawer filters, calendar becomes agenda/list, approval actions become a sticky footer.
- Tables are never simply shrunk; key columns are prioritised and the rest move into a detail drawer.

---

## 9. Implementation roadmap

### Delivery status

| Phase | Status | Notes |
|---|---|---|
| 0 — Baseline and foundation | Delivered | Role-aware shell, `hr` built-in role, permissions, routing, demo seed, privacy fix |
| 1 — Identity, roles and onboarding | Delivered | Invites, forced password change, 2FA, sessions, onboarding templates, offboarding |
| 2 — Employee portal | Delivered | Home, clock, attendance, leave, requests, shifts, inbox, account |
| 3 — Manager portal | Delivered | Team home, approvals, exceptions, roster, reports, delegation, announcements |
| 4 — HR portal | Delivered | People, onboarding, org, attendance/leave administration, policies, reports, audit |
| 5 — Month-end and payroll | Delivered | Prepare, verify, lock, frozen snapshot, unlock with reason, CSV/Excel/PDF; calendar-month basis, no separate cutoff |
| 6 — Administrator portal | Delivered | Roles, security, integrations, data/backups, health, audit |
| 7 — Hardening and release | Delivered | Role/permission QA, a11y, responsive, i18n audit, regression tests, handover guides |

### Phase 0 — Baseline and foundation (2–3 days)

**Goal:** a green, safe base and the shell that every portal will use.

- Fix the three failing API tests and the assistant cancel intent; add regression coverage.
- Add `hr` as a built-in role with default permissions and `company` scope.
- Add the new permission constants and map existing actions without changing staff/manager/admin behaviour.
- Add the role-aware route registry, navigation manifest, route guards and permission-denied screen.
- Build the shell: collapsible sidebar, top bar, mobile navigation, page header, notification tray.
- Establish design tokens, light/dark themes, typography, cards, buttons, form controls, badges, tables, modals, drawers, toasts, skeletons, empty/error states.
- Add `public/js/components/` and migrate one existing page as the reference implementation.
- Fix the employee state-privacy leak; add tests.
- Add an opt-in demo-data seed that never touches the live admin.

**Exit:** all tests green; an employee, manager, HR and admin can sign in and see a role-correct shell and home placeholder.

### Phase 1 — Identity, roles and onboarding (3–4 days)

- Invite tokens, accept-invite page, forced password change, 2FA setup gate, session management.
- Onboarding cases, templates and tasks; HR pipeline; probation tracking.
- Person lifecycle status: invited, active, probation, notice, exited.
- Role builder and permission matrix UI; role assignment; audit of changes.
- Offboarding with session revocation and final-period preservation.
- Security event audit.

**Exit:** HR can invite a person; the person completes first login; admin can define a custom role; offboarding is safe.

### Phase 2 — Employee portal (4–5 days)

- Employee home with today card, clock status, balances, pending items and announcements.
- Time clock with breaks, WFH/on-duty shortcuts, geo/IP messaging.
- Attendance calendar/list, day detail, correction flow and timeline.
- Leave overview, apply, balance preview, requests and calendar.
- Request centre for WFH, on-duty, short leave, overtime and comp-off.
- Roster, swap request, open shifts.
- Inbox, profile, security, preferences, data export.

**Exit:** an employee can complete every self-service workflow without admin help.

### Phase 3 — Manager portal (4–5 days)

- Team home: in/late/leave/missing, approvals, coverage gaps.
- Team attendance today, calendar and member detail.
- Exception queue with resolve, regularise, waive and escalate.
- Approvals inbox and detail for leave, corrections, requests and swaps.
- Roster planner with publish, copy week and open-shift fill.
- Team leave calendar and reports.
- Delegation settings with date bounds.

**Exit:** a manager can run daily team operations and approvals without touching HR/admin screens.

### Phase 4 — HR portal (5–6 days)

- HR home: headcount, attendance rate, exceptions, onboarding, month-end readiness.
- People directory, filters, add/invite, profile tabs, documents.
- Onboarding pipeline and case detail; offboarding.
- Org structure: departments, heads, parents, cost centres, org chart.
- Organisation attendance, manual entry, bulk import, exception handling.
- Leave administration, balances, leave types, holidays and blackouts.
- Shift templates, org roster and swaps.
- Policy editor for attendance rules, lateness, overtime, half-days and blackouts.
- Reports hub and announcements.
- Audit read-only view.

**Exit:** HR can run the full employee lifecycle and the monthly attendance cycle.

### Phase 5 — Month-end and payroll (3–4 days)

- Pay-period state machine, cutoff and readiness checks.
- Month-end workspace with blocker lists and bulk reminders.
- Pay-run generation, immutable snapshot, line review, totals and versioning.
- Lock, export CSV/PDF, export history, admin unlock with reason.
- Block attendance/leave edits in locked periods across all roles.
- Payroll history and audit.

**Exit:** HR can prepare, review, lock and export a month; admin can unlock with a full audit trail.

### Phase 6 — Administrator portal (4–5 days)

- Admin home with health and security summaries.
- Companies, locations, departments, org chart.
- People and roles, role builder integration.
- Security settings, SSO, email, API keys, webhooks, kiosks/devices.
- Audit and mail logs with filters and export.
- Data and backups, restore validation, retention and erasure.
- System health, jobs, scheduled reports, version and storage.

**Exit:** an administrator can configure and operate the system without editing JSON or calling the API by hand.

### Phase 7 — Hardening and release (3–4 days)

- Role-matrix API tests for every permission and scope.
- Browser e2e journeys for all four roles and the month-end cycle.
- Accessibility audit, keyboard pass, contrast and reduced motion.
- Responsive pass at 360/768/1024/1440.
- Payload-size and large-dataset pass; pagination and date windowing.
- Security review: CSP, CSRF header, session fixation, rate limits, reset tokens, API keys, SSRF/webhooks.
- Backup/restore drill and migration dry run.
- Deployment guide, environment matrix, runbook, demo credentials, handover.

**Exit:** production-readiness checklist signed off; demo data and accounts available.

### Suggested sequencing note

Month-end depends on the employee, manager and HR attendance/leave surfaces being complete. Admin security screens can run in parallel with HR screens because they touch different domains. The employee portal is deliberately before manager/HR: it is the foundation every other role reads from.

---

## 10. Testing checklist

> **Current status (15 December 2026).** `npm test` covers 222 domain, API and SSO checks; `npm run test:ops` covers 38 payroll, onboarding, approval, absence and department checks. Manual QA has rendered 81 page visits across the four roles with no page errors or overflow, and has passed the accessibility, permission, responsive, onboarding and admin-screen suites. A browser walkthrough also covers prepare → verify → lock → unlock against a temporary copy of the data. The boxes below remain as the fuller release checklist; deployment and environment boxes are intentionally left for the target host.

### Unit and domain

- [ ] Lateness, grace, half-day, short day, minimum hours, late marks.
- [ ] Overnight shifts, split sessions, multiple punches, break deduction.
- [ ] Leave entitlement, carry, accrual, paid/unpaid, certificate threshold, blackouts, notice.
- [ ] Balance changes only on approved leave; rejection/cancel/revoke reversals.
- [ ] Overtime thresholds, weighting, off-day rates, TOIL expiry.
- [ ] Payroll payable days, LOP, leave, overtime and totals.
- [ ] Month-end readiness rules and lock enforcement.
- [ ] Timezone and DST boundaries (location timezone vs UTC).
- [ ] Permission resolution and scope for staff/manager/hr/admin/custom roles.
- [ ] Invite token expiry, single use, reissue.
- [ ] Delegation date bounds and expiry.

### API and security

- [ ] Every action: allowed role succeeds; other roles receive 403.
- [ ] Cross-scope access blocked for profile, attendance, leave, reports, exports.
- [ ] Self-approval blocked; last admin protected.
- [ ] `mustChange` and `need2fa` gates block all but gate actions.
- [ ] Session revocation, password change, 2FA reset.
- [ ] CSRF header required; JSON content type required; body size limit.
- [ ] Login throttling and timing-safe password checks.
- [ ] Reset token single use and expiry.
- [ ] API key scope, hashing, revocation, last-used.
- [ ] Webhook URL validation and secret redaction.
- [ ] State payload contains no password hashes, salts, TOTP secrets, session keys or unrestricted directory data.
- [ ] Locked period blocks edits through every entry point (UI and API).
- [ ] Audit entry written for every mutation and export.

### Browser end-to-end

- [ ] First-run setup → invite HR → invite manager → invite employee.
- [ ] Employee: first login → clock in → break → clock out → correction → leave → request → swap.
- [ ] Manager: approval inbox → approve → reject with note → delegate → roster publish.
- [ ] HR: onboarding task → profile update → exception resolution → leave admin → month-end → generate → lock → export.
- [ ] Admin: department → shift → leave type → role → security → audit → backup → health.
- [ ] Second-level leave for a long request.
- [ ] Locked period: employee and manager see the lock; admin unlocks with reason; audit shows it.
- [ ] Dark/light theme, language switch, mobile navigation.
- [ ] Empty states, loading skeletons, errors and retries.
- [ ] Keyboard-only approval and form submission; focus trapped in dialogs.
- [ ] 360px, 768px, 1024px and 1440px layouts.

### Data integrity and operations

- [ ] Corrections preserve original punches and show both values.
- [ ] Payroll snapshot totals equal report totals for the same period.
- [ ] Re-running a payroll creates a new version; previous exports are unchanged.
- [ ] Restore validates and preserves users, attendance, leave and audit.
- [ ] Backup before destructive actions exists and is restorable.
- [ ] Retention cleanup does not delete active payroll or audit references.
- [ ] Concurrent edits do not corrupt JSON (atomic write test).
- [ ] Large state response is gzip-compressed and within agreed latency.

### Accessibility and UX

- [ ] All controls labelled; table headers scoped; dialogs named.
- [ ] Contrast AA in both themes; status is not colour-only.
- [ ] Focus visible and logical; no keyboard traps.
- [ ] `prefers-reduced-motion` respected.
- [ ] Errors are announced via `aria-live` and linked to fields.
- [ ] Touch targets ≥ 44px.

---

## 11. Deployment and production readiness

### Configuration

- [ ] `NODE_ENV=production`, Node 18+ LTS.
- [ ] `DATA_DIR` on persistent storage; backups on a separate volume or off-host.
- [ ] `COOKIE_SECURE=1` behind TLS; `TRUST_PROXY=1` only behind a trusted reverse proxy.
- [ ] `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` configured and tested.
- [ ] SSO issuer/client/secret configured and tested if used.
- [ ] `WEBHOOK_ALLOW_PRIVATE` left off in production.
- [ ] Organisation name, logo, timezone, locations, companies, departments, shifts, leave types, holidays and payroll cutoff set.
- [ ] At least two active administrators; break-glass procedure documented.
- [ ] 2FA policy decided (optional, required for admins, required for all).
- [ ] Password policy, lockout and session lifetime approved.

### Runtime

- [ ] Process manager or systemd unit with restart-on-failure.
- [ ] Reverse proxy with TLS, HSTS, request limits and gzip.
- [ ] Static asset caching for versioned files; `no-store` for API.
- [ ] Health endpoint monitored; disk, memory and response time alerts.
- [ ] Log rotation; audit and mail logs retained per policy.
- [ ] Nightly backup verified; restore drill completed.
- [ ] Scheduled jobs (digests, escalation, cleanup, backup) observed for one full cycle.
- [ ] Timezone and DST verified against a real location.

### Release

- [ ] Schema migration dry run on a copy of production data.
- [ ] Backup taken immediately before upgrade.
- [ ] Smoke test: setup gate, sign-in, clock, leave, approval, report, payroll export, audit.
- [ ] Rollback plan: previous build + pre-upgrade backup.
- [ ] Change log and admin release note prepared.
- [ ] Demo accounts and sample data isolated from production.

### Security and privacy

- [ ] CSP, `X-Frame-Options`, `nosniff`, referrer policy and permissions policy verified.
- [ ] No secrets in the repository, client bundle or logs.
- [ ] Password reset and invite links expire; tokens hashed.
- [ ] Session cookies HttpOnly, SameSite=Lax, Secure in production.
- [ ] API keys and webhook secrets masked in UI and state.
- [ ] Audit trail covers role changes, security changes, exports, locks, restores and erasure.
- [ ] Data retention and erasure policy signed off.
- [ ] Privacy notice and employee data-access process available.
- [ ] Dependency audit: `npm audit`, `nodemailer` current.
- [ ] Rate limits on login, reset, kiosk enrolment and webhook test.

### Handover

- [x] Admin guide: people, policies, payroll, security, backup. (`docs/GUIDE-ADMIN.md`)
- [x] Manager guide: approvals, roster, exceptions. (`docs/GUIDE-MANAGER.md`)
- [x] Employee guide: clock, leave, requests, corrections. (`docs/GUIDE-EMPLOYEE.md`)
- [x] Support runbook: locked accounts, 2FA resets, restore, month unlock. (`docs/GUIDE-SUPPORT.md`)
- [x] HR guide: lifecycle, policies, attendance administration, month-end. (`docs/GUIDE-HR.md`)
- [x] Demo credentials and tour. (`docs/DEMO-CREDENTIALS.md`)
- [x] Known limitations and scale thresholds documented. (blueprint delivery note and support runbook §11)

---

## 12. Delivery principles

1. **Preserve before adding.** Every phase keeps existing employee flows working.
2. **One source of truth.** The server calculates; the client displays. No parallel payroll logic.
3. **Additive data.** No renames, no destructive migrations, no lost punches.
4. **Scope at the query.** Never fetch everything and hide it in the browser.
5. **Audit the decision, not just the result.** Actor, reason, before/after and timestamp.
6. **A screen is not done until it has loading, empty, error and denied states.**
7. **Design for the person doing the job at 6pm.** Fewer clicks, clear next action, no dead ends.
8. **Test the role boundary, not only the happy path.**
9. **Ship in phases.** Each phase is demonstrable and reversible.
10. **No disconnected demo pages.** Every screen reads and writes real, interconnected data.

---

## 13. Decisions needed before implementation

The plan above is designed to proceed without changing the existing stack or destroying data. The following choices affect scope and should be confirmed:

1. **Stack:** keep the current zero-build Node + vanilla ES-module app (recommended), or rebuild the front end with a framework?
2. **HR role:** add `hr` as a first-class built-in role with company scope (recommended), or model HR only as a custom role?
3. **Existing data:** preserve the live `Twin Nova` / `Yogesh` admin and add an opt-in demo dataset (recommended), or reset to a fresh demo organisation?
4. **Branding:** show the product as **Faithandlife People** and keep `Twin Nova` as the tenant organisation, or rename the organisation to Faithandlife Tech?
5. **Payroll depth:** attendance-based payroll inputs and CSV/PDF exports (recommended, matches the current engine), or a full salary/payslip engine with compensation, deductions and payslips?
6. **Rollout:** phased delivery with a review after each portal (recommended), or one large delivery at the end?
7. **Demo accounts:** create employee/manager/HR/admin demo logins for review (recommended), or keep only the existing admin?

Once these are confirmed, Phase 0 starts with the failing tests and the new shell, followed by the employee portal upgrade and then manager, HR and admin.

---

*This blueprint is the working contract for the build. It will be updated as decisions are confirmed and phases are completed.*
