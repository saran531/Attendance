# Attendance Server: High-Level Design

Scope: one attendance, leave and approvals system for **Employees, Managers and Admins**.
Basis: `README.md`, `DEVELOPER.md`, `.env.example`, `package.json`, `lib/*.js` (headers and permission/auth/work/admin code).
Status legend: **[Built]** present in the codebase, **[Add]** recommended must-have not yet confirmed in the code, **[Later]** nice to have.

---

## 1. Goals and principles

1. **Trustworthy time.** The server clock is the only official time. Devices never supply timestamps.
2. **Role-safe by default.** The server decides what each role may see or do. Hiding a button is never security.
3. **One rules engine.** All calculations (lateness, shifts, leave, overtime, payroll) live in `public/core.js` and are shared by server and browser, so dashboards, emails and payroll always agree.
4. **Simple to run.** One Node.js process, one data folder, HTTPS via Caddy, Docker or systemd. Suits up to a few hundred staff.
5. **Auditable.** Every sensitive change is written to an audit log; every email is logged.

---

## 2. Actors and what each needs

| Actor | Primary goals | Scope of data |
|---|---|---|
| **Employee (staff)** | Clock in/out fast, request leave and corrections, see balances, see own history and payslip inputs | Self only |
| **Manager** | Know who is in/late/absent, approve requests, run the roster, fix missed clock-outs, see team reports | Self + direct reports (plus delegated teams) |
| **Admin** | Set up people, policies, shifts, holidays, locations, security, integrations, backups; trace anything | Everyone (or company scope for custom roles) |
| **System (scheduler)** | Digests, reminders, weekly/monthly mails, backups, cleanup | n/a |
| **Kiosk (shared tablet)** | Quick clock in/out with password at `/#quick` | One person per punch, no session |

---

## 3. System context and architecture

```
 Employee / Manager / Admin (phone or desktop browser)      Office tablet (#quick)
              │  HTTPS                                              │
              ▼                                                     ▼
        Caddy reverse proxy (auto TLS)  ─────────────────────────────
              │
              ▼
   Node.js server (server.js + lib/*)
   ├─ auth.js      passwords (scrypt), sessions, throttling, 2-step codes, reset links, API keys, devices
   ├─ perms.js     roles, permissions, scope (self / team / company / all), delegation
   ├─ work.js      clock, breaks, leave, corrections, overtime, rosters, swaps, open shifts
   ├─ admin.js     people, org structure, roles, policies, settings, holidays, integrations, data
   ├─ account.js   self-service profile and security
   ├─ reports.js   dashboards, team reports, PDF/CSV, payroll CSV
   ├─ jobs.js      60-second scheduler (digests, reminders, weekly, monthly, maintenance)
   ├─ mail.js      SMTP via nodemailer + email log
   ├─ sso.js       OpenID Connect sign-in (optional)
   ├─ assistant.js chat assistant / channel (e.g. WhatsApp via provider) (optional)
   ├─ store.js     load/save db.json (atomic), backups
   └─ public/core.js  shared business rules (also loaded by the browser)
              │
              ▼
   data/ : db.json, photos/, certs/, backups/ (nightly, encrypted if passphrase set), sessions

 External: SMTP server · OIDC provider (Entra/Google) · chat provider · webhook receivers
```

**Request model.** `GET /api/state` returns everything the caller may see, already filtered by role. `POST /api/act {type,p}` runs one validated action and returns fresh state. All POSTs need JSON content type and the `X-Att: 1` header (CSRF defence).

---

## 4. Role and permission model

Built-in roles map to permission sets; admins can also create **custom roles** with a base role, a permission list and a scope.

| Scope | Sees |
|---|---|
| self | own records |
| team | self + direct reports (+ people of managers who delegated to them) |
| company | everyone at that company's locations |
| all | everyone |

| Permission | Employee | Manager | Admin |
|---|:--:|:--:|:--:|
| Clock in/out, breaks, own history | ✔ | ✔ | ✔ |
| Request leave / correction / swap, cancel own pending | ✔ | ✔ | ✔ |
| Approve or reject (`approve`) | | team | all |
| Final approval on long leave (`approve.final`) | | optional | ✔ |
| Edit roster, open shifts, approve swaps (`roster.manage`) | | team | all |
| Fix clock-outs / manual entries (`attendance.edit`) | | team | all |
| View reports (`reports.view`) / export (`reports.export`) | | team | all |
| Post announcements (`announce.manage`) | | ✔ | ✔ |
| Add/edit/offboard people (`people.manage`) | | | ✔ |
| Settings, shifts, leave types, locations (`settings.manage`) | | | ✔ |
| Holidays (`holidays.manage`), custom roles (`roles.manage`) | | | ✔ |
| Audit and email logs (`audit.view`), mail settings (`mail.manage`) | | | ✔ |
| Backup / restore / erase / retention (`data.manage`) | | | ✔ |
| API keys and webhooks (`integrations.manage`) | | | ✔ |

Guard rules **[Built]**: at least one active admin always exists; nobody can grant rights they do not hold; a sole admin may approve their own requests; delegation lets a manager hand approvals to a colleague for a date range.

---

## 5. Feature set by role

### 5.1 Employee (must-have)

| Area | Feature | Status |
|---|---|---|
| Attendance | One-tap clock in / out using server time; work mode (Office / WFH / Client site) | Built |
| | Break tracking; multiple sessions per day (optional) | Built |
| | Optional photo and location check, office geofences, IP allow-list, approved-device check | Built |
| | Quick clock-in on shared tablet | Built |
| | Lateness judged against own shift and location time zone | Built |
| Leave | Leave types, full/half day, balances, monthly accrual, carry-forward, replacement leave (TOIL) | Built |
| | Block requests over balance; cancel pending; attach certificate | Built |
| Requests | Attendance correction request; overtime visible and approved by manager | Built |
| | Shift swap and open-shift pickup | Built |
| Self-service | My day/week/month view, calendar with holidays, announcements | Built |
| | Edit own contact details and language (English, Bahasa Melayu, Hindi, Tamil); change password | Built |
| | Two-step sign-in (TOTP), single sign-on | Built |
| Notifications | Approval result email; "you have not clocked in" reminder; "forgot to clock out" | Built |
| Gaps | Installable PWA with push reminders (phone-first experience) | Add |
| | Downloadable own attendance statement / payslip-input summary | Add |
| | Offline clock-in queue with server-time reconciliation | Later |

### 5.2 Manager (must-have)

| Area | Feature | Status |
|---|---|---|
| Visibility | Team dashboard: present / late / absent / on leave / not yet in | Built |
| | Team leave calendar, 12-month trends | Built |
| Approvals | Approve or reject leave, corrections, overtime, swaps; delegate while away | Built |
| | Instant email on new request; escalation to admins if no manager | Built |
| Operations | Weekly roster with day-off overrides, overnight shifts, open shifts | Built |
| | Fix missed clock-outs, add manual entries (audited) | Built |
| Reporting | Team reports, late-limit alert, weekly summary email, PDF and CSV export | Built |
| | "Who is not in yet" daily digest | Built |
| Gaps | Pending-approval SLA reminder / auto-escalation after N days | Add |
| | Team coverage view (minimum staffing per shift) | Later |

### 5.3 Admin (must-have)

| Area | Feature | Status |
|---|---|---|
| People | Create, edit, deactivate/offboard, reset password, invite by email, documents, emergency contacts | Built |
| | Departments, titles, managers, regions/locations, companies | Built |
| Policy | Shifts (incl. overnight), grace period, working days, break default, overtime rules and approval | Built |
| | Leave types, entitlements, carry-forward caps, accrual | Built |
| | Holidays per country with CSV import (India, Malaysia preloaded) | Built |
| | Geofence offices, selfie mode, IP allow-list, device approval | Built |
| Access | Custom roles, scopes, permissions | Built |
| | Password rules, lockout after 5 failures, session timeout, SSO (OIDC), 2-step | Built |
| Operations | Email alert settings, test email, email log | Built |
| | Announcements, API keys, webhooks, chat channel | Built |
| Data | Audit log (capped 20,000), nightly backup (30 days, optional AES-256-GCM), download/restore, erase, photo retention | Built |
| | Health endpoint `/healthz` | Built |
| Reporting | Payroll CSV (payable days), monthly PDF, company-wide reports | Built |
| Gaps | Month-end **lock** (freeze a closed month so records cannot change without an audited reopen) | Add |
| | Data export for a single person (privacy request) and scheduled retention purge by policy | Add |
| | Admin dashboard: system health (last backup, mail failures, jobs) in one panel | Add |

---

## 6. Core domain model

```
Org settings ──< Locations (tz, start, grace, company) ──< Offices (geofence)
     │
     ├──< Shifts          ├──< Leave types      ├──< Holidays (per location)
     └──< Roles (perms, scope)

User (role, manager, location, shift, dept) ──< Day records (in/out/breaks/geo/photo/late)
   │                                       ──< Leave requests ──┐
   │                                       ──< Corrections ─────┼──> Decisions (approved/rejected, by, at)
   │                                       ──< Overtime (derived)┘
   └──< Roster overrides (shift | off) ──< Swaps / Open shifts

Audit log · Email log · Scheduler state · Sessions · API keys · Devices · Webhooks
```

Conventions: timestamps are UTC ms; dates are `YYYY-MM-DD` in the person's local time zone; "pending" means no decision entry exists.

---

## 7. Key workflows

**Clock in**
1. Employee taps Clock in → browser sends mode, optional geo/photo.
2. Server stamps time, checks IP / device / geofence / photo rules, creates the day record, computes lateness from shift + grace.
3. If the late-limit for the month is reached, the manager is emailed.

**Leave request**
1. Employee submits type, dates, half-day option → server counts working days, blocks if over balance.
2. Manager (or delegate, or admins if none) is emailed → approves/rejects with a decision record.
3. Long leave may require final approval. Employee is emailed; balance and calendar update; audit entry written.

**Correction / missed clock-out**
Employee requests correction → manager approves, or manager fixes the clock-out directly (audited). Nightly "did you forget to clock out" reminder reduces these.

**Roster and swaps**
Manager publishes weekly roster and open shifts → employees pick up or request swaps → manager approves.

**Month end**
Scheduler emails weekly summaries; on the 1st, payroll CSV for the previous month is sent to chosen addresses. Admin downloads PDF/CSV. (Recommended: lock the month after payroll.)

**Daily scheduler (every 60 s, jobs run once per key within 3 h of their time)**
Digest of who is not in · staff reminders · missed clock-out · weekly summary (Mondays) · monthly payroll (1st) · maintenance (photo cleanup, nightly backup, pruning).

---

## 8. Integrations

| Integration | Purpose | Status |
|---|---|---|
| SMTP (M365, Google, SES, Brevo, SendGrid, Mailgun) | All notifications | Built |
| OpenID Connect (Entra ID, Google) | Single sign-on, matched by email | Built |
| Chat channel (WhatsApp via provider) | "leave balance" style queries by phone number | Built |
| Webhooks (e.g. `clock.in`, `clock.out`, `user.added`) | Push events to HRMS / Slack | Built |
| API keys | Read/write integrations | Built |
| Payroll CSV | Hand-off to payroll software | Built |

---

## 9. Non-functional requirements

| Concern | Design |
|---|---|
| **Security** | HTTPS required; scrypt hashes; HttpOnly + SameSite cookies; sessions stored hashed, 12 h max + idle timeout; login throttling; CSRF header; strict CSP; output escaping; CSV-injection guard; photo and path sanitising; admin-only fields never sent to other roles |
| **Privacy** | Data minimisation by scope; photo retention window; location is a hint not proof; erase and export tools |
| **Reliability** | Atomic writes; nightly backup (30 days) with restore; restart-safe scheduler; health check |
| **Performance / scale** | Single JSON file is fine to ~300–500 staff; full-state refresh is acceptable at this size |
| **Availability** | Single process; use provider disk snapshots; restore tested from `data/backups/` |
| **Observability** | Audit log, email log, `/healthz`; add structured request logging |
| **Localisation** | Time zone per location; English, Bahasa Melayu, Hindi, Tamil (main labels) |
| **Accessibility / UX** | Mobile-first layout, light/dark themes, stacked tables on phones |
| **Testing** | `npm test` (rules, API, SSO) and browser end-to-end (`tests/run.js`) |

---

## 10. Deployment view

```
Internet ── 80/443 ── Caddy (TLS) ── attendance (Node 18+) ── ./data volume
                                                         └── SMTP / OIDC / webhooks (outbound)
```
Options: Docker Compose (recommended) or systemd/PM2 with Caddy or Nginx. Config only through `.env`. Updates replace code and rebuild; `data/` is untouched.

---

## 11. Gaps and recommended roadmap

**Phase 1: close must-have gaps (low risk)**
1. Month-end lock with audited reopen.
2. Approval SLA reminders and auto-escalation.
3. Admin health panel (last backup, mail failures, failed jobs).
4. Employee attendance statement download; per-person data export.

**Phase 2: phone experience**
5. PWA manifest + service worker, push notifications, offline-tolerant UI.

**Phase 3: scale and resilience**
6. Move `db.json` to SQLite or PostgreSQL (data access is concentrated in `store.js`/`server.js`).
7. Configurable countries/locations beyond India and Malaysia (drive from `settings.locs`).
8. Staffing-coverage rules and reports; long-range historical reports on demand.

---

## 12. Out of scope (for this design)

Payroll calculation and tax, biometric hardware integration, GPS tracking during the day, and multi-tenant (many companies on one server) hosting.
