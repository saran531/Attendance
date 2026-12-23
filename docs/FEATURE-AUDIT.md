# Faithandlife People - Enterprise HRMS Feature Audit

**Date:** 15 December 2026  
**Scope:** The running application in `D:\attendance-server`, audited against the four-role enterprise HRMS brief (Employee, Manager, HR, Administrator).  
**Method:** Source inspection of the navigation, page modules, server actions, data model, permission guards, and the existing automated/browser test evidence. No code was changed for this audit.

## Verdict

The application is no longer a basic attendance tracker. The core operating model is implemented end to end:

- Role-scoped state and navigation for Employee, Manager, HR and Administrator.
- Clock-in/out, breaks, shifts, overtime, leave, comp-off, WFH/on-duty/short-leave, corrections, swaps and open shifts.
- Manager approval inbox with context, comments, bulk decisions and two-level approvals.
- HR people administration, onboarding, policies, holidays, rosters, month-end attendance processing and payroll exports.
- Administrator organisation, roles/permissions matrix, approval workflow configuration, security, integrations, audit, backup/restore, retention and health.
- Audit trails, payroll locking, preserved attendance history, timezone-aware calculations and role-scope tests.

The remaining gaps are concentrated in five areas:

1. **Role-specific dashboards are uneven.** Manager has a strong Team overview and Administrator has an Admin overview, but HR has no org-level dashboard and Employee lacks several requested insights.
2. **Several requested screens exist only as tabs or embedded cards.** HR Shifts/Holidays and Admin Locations/Departments/Roles/Approval Workflows are functional but not surfaced in the navigation the brief asks for.
3. **Some employee self-service surfaces are thin.** Monthly PDF/Excel export, team leave calendar, notification preferences, on-time streak and upcoming approved leave are missing or partial.
4. **A few administrator configuration surfaces remain environment-only.** SMTP/email, SSO and session-timeout configuration are not editable in the admin UI.
5. **The payroll workflow lacks a manager verification step.** Managers clear approvals/exceptions, but there is no explicit manager sign-off before HR verifies and locks.

No requested module is absent at the level of "there is no backend at all". The gaps are mostly depth, navigation and a small number of workflow/config surfaces.

## 1. Current application sitemap

### 1.1 Signed-in routes

| Route | Screen | Who can use it |
|---|---|---|
| `#home` | Personal home / role-labelled home | All roles |
| `#clock` | Time clock, work mode, breaks, geolocation, selfie | All roles |
| `#attendance` | My attendance, calendar/table, corrections, overtime | All roles |
| `#leave` | Leave balances, apply, history, holidays, comp-off | All roles |
| `#shifts` | My roster, swaps, open shifts | All roles when shifts exist |
| `#requests` | WFH, on-duty, short leave, overtime, comp-off requests | All roles |
| `#inbox` | Notifications, read/unread, archive/clear | All roles |
| `#account` | Profile, password, 2FA, sessions, devices, appearance, my data, documents | All roles |
| `#team` | Team overview, live board, leave calendar, missed clock-outs | Manager, HR, Admin |
| `#approvals` | Approval inbox and review dialog | Manager, HR, Admin |
| `#roster` | Weekly/monthly roster, shifts, day off, swaps, open shifts | Manager/HR/Admin with `roster.manage` or `settings.manage` |
| `#exceptions` | Missed clock-outs, absences, late, off-day work, long breaks | Approvers with `attendance.edit` |
| `#team-reports` | Team reports | Roles with `reports.view` |
| `#delegation` | Backup approver delegation | Roles with `approve` |
| `#people` | People directory, add person, CSV import, exports | HR, Admin |
| `#person` | Person profile, assignment, balances, documents, onboarding checklist | Scoped HR/Admin/manager profile links |
| `#onboarding` | Onboarding board, templates, leavers, welcome flow | HR, Admin |
| `#org` | Organisation, companies, locations, departments, org chart | HR, Admin |
| `#attendance-admin` | Daily attendance, manual entries, corrections, edited records | HR, Admin |
| `#leave-admin` | Organisation/team leave requests, balances, record/revoke | HR, Admin |
| `#payroll` | Month-end checks, prepare, verify, lock, unlock, exports | HR, Admin |
| `#policies` | Attendance rules, shifts, group policies, leave types, blackout, holidays, approval workflow | HR, Admin |
| `#reports` | Report builder, saved reports, schedules, CSV/XLSX/PDF | Manager, HR, Admin |
| `#announcements` | Announcements | Roles with `announce.manage` |
| `#audit` | Audit trail, sign-in history, email log | HR read, Admin |
| `#admin` | Admin overview, roles and permission matrix | Admin |
| `#security` | Sign-in, password, 2FA, IP/device/geo/selfie, retention | Admin |
| `#integrations` | API keys, webhooks, kiosks/devices, email, SSO | Admin |
| `#data` | Backup, restore, templates, erase | Admin |
| `#health` | Version, memory, database, jobs, deliveries | Admin |
| `#signin`, `#reset`, `#setup`, `#quick`, `#gate`, `#invite`, `#onboard` | Authentication, reset, first-run, quick clock, security gate, invite, first-sign-in welcome | Public / signed-in as applicable |

### 1.2 Requested navigation vs actual navigation

Legend: **Exact** = requested item is a direct navigation entry; **Buried** = functionality exists inside another screen/tab; **Split** = functionality exists but the landing screen is not the role dashboard; **Missing** = no screen/entry.

#### Employee

| Requested | Actual | Status |
|---|---|---|
| Dashboard | `#home` personal dashboard | Partial - dashboard exists, some requested metrics missing |
| My Attendance | `#attendance` | Exact |
| My Schedule | `#shifts` | Exact (label "My shifts") |
| Leave | `#leave` | Exact |
| My Requests | `#requests` | Exact |
| Notifications | `#inbox` | Exact |
| My Account | `#account` | Exact |

#### Manager

| Requested | Actual | Status |
|---|---|---|
| Dashboard | `#home` is personal; `#team` is the team dashboard | Split |
| Team Attendance | `#team` live board | Buried in Team overview |
| Approvals | `#approvals` | Exact |
| Team Roster | `#roster` | Exact |
| Leave Calendar | Card inside `#team` | Buried |
| Employees | No directory route in manager nav; team table links to `#person` | Partial |
| Reports | `#reports` and `#team-reports` | Exact |
| Delegation | `#delegation` | Exact |

#### HR

| Requested | Actual | Status |
|---|---|---|
| HR Dashboard | No org-level HR dashboard; `#home` is the personal dashboard | Missing |
| People | `#people` | Exact |
| Attendance | `#attendance-admin` | Exact |
| Leave Management | `#leave-admin` | Exact |
| Shifts | Policies > Shifts tab, plus `#roster` | Buried |
| Policies | `#policies` | Exact |
| Holidays | Policies > Holidays tab | Buried |
| Payroll Export | `#payroll` (includes CSV/XLSX/PDF) | Exact |
| Reports | `#reports` | Exact |

#### Administrator

| Requested | Actual | Status |
|---|---|---|
| Admin Dashboard | `#admin` | Exact |
| Organization | `#org` | Exact |
| Locations | Org tab | Buried |
| Departments | Org tab | Buried |
| Policies | `#policies` | Exact |
| Roles and Permissions | Admin > Roles & permissions tab | Buried |
| Approval Workflows | Policies > Approval workflow tab | Buried |
| Security | `#security` | Exact |
| Integrations | `#integrations` | Exact |
| Audit Logs | `#audit` | Exact |
| Backup and System Health | `#data` + `#health` | Exact (two pages) |

## 2. Role-by-role feature audit

Status key: **Present** = implemented and wired; **Partial** = implemented but missing depth/entry point/edge case; **Missing** = no working implementation.

### 2.1 Employee portal

| Feature | Backend | Frontend | Status | Evidence / gap |
|---|---|---|---|---|
| Greeting, today's shift, current status | Present | Present | Present | `home.js` greeting, `homeShift`, state banner |
| Clock in/out from dashboard | Present | Present | Present | Dashboard button routes to `#clock` |
| Work mode Office/WFH/Client site | Present | Present | Present | `clock.js` mode select |
| Break start/end and break minutes | Present | Present | Present | `clock.js`, `break` action |
| Working hours today | Present | Present | Present | Clock page and dashboard week bars |
| Monthly attendance calendar | Present | Present | Present | `home.js` calendar; `attendance.js` calendar/table toggle |
| Attendance percentage | Data present (`personRange.rate`) | Not shown as a dashboard KPI | Partial | Counts shown; percentage not surfaced for employees |
| On-time percentage | Data present (late/present) | Not shown | Missing | No employee on-time percentage tile |
| Monthly total working hours | Data present (`personRange.hours`) | Dashboard shows average hours; attendance page shows total | Partial | Dashboard KPI is average, not monthly total |
| Leave balance | Present | Present | Present | `home.js` leave card, `leave.js` balances |
| Overtime hours | Present | Present | Present | Dashboard KPI and attendance overtime |
| On-time streak | Not implemented | Not implemented | Missing | No streak calculation anywhere |
| Recent attendance history | Present | Partial | Partial | Dashboard weekly bars; full history on `#attendance`, not a recent list on Home |
| Upcoming holidays | Present | Present | Present | Next holiday card |
| Upcoming approved leave | Data present | Missing | Missing | Dashboard leave card shows balances only |
| Attendance history and filters | Present | Month selector, previous/next | Partial | No custom date range filter |
| Attendance calendar | Present | Present | Present | Table/calendar toggle |
| Correction requests | Present | Present | Present | `corr` model and `cr_` decisions |
| Missed clock-in/out handling | Present | Present | Present | Correction request; manager Fix clock-out |
| Monthly PDF and Excel exports | Report engine supports CSV/XLSX/PDF | Only browser Print on `#attendance` | Missing | Staff lack `reports.view`/`reports.export` and export buttons |
| Casual/sick/earned/unpaid/half-day/comp-off | Configurable leave types | Present | Present | Policies > Leave types; half-day and comp-off supported |
| Leave balance, accrual, carry | Present | Present | Present | `balance()` with `accrue`, `carry`, `inclPending` preview |
| Public holidays | Present | Present | Present | `#leave` holiday list |
| Team leave calendar | `teamCalendar` action exists with peer scoping | Not rendered for employees | Missing | Only manager Team page renders a team leave calendar |
| Leave history | Present | Present | Present | `#leave` request table |
| Supporting document upload | Present | Present | Present | File to data URL, `/api/cert` |
| Leave approval flow and notifications | Present | Present | Present | Manager decision, balance update, notification |
| WFH, on-duty, short leave | Present | Present | Present | `reqNew`; `#requests` |
| Overtime and comp-off requests | Present | Present | Present | `otReq`, `compReq` |
| Shift swap requests | Present | Present | Present | `#shifts`; `swapReq`, `swapAnswer` |
| Request status/history/comments/withdraw | Present | Present | Present | `dec.chain`; withdrawals preserved by `ops.js` overrides |
| Personal/contact/emergency details | Present | Present | Present | `#account` profile |
| Password, language, theme, 2FA | Present | Present | Present | `#account` |
| Active sessions and devices | Present | Present | Present | `#account` sessions/devices |
| Documents | HR can add links; employee can view | Present (read-only) | Partial | No employee self-upload |
| Notification preferences | `prefs` action exists | No UI found | Missing | Backend supports decisions/reminders/announcements |
| Forgot/reset password | Present | Present | Present | `#reset`; email link when SMTP is ready |
| First-run setup and first administrator | Present | Present | Present | `#setup` |
| Invitation/onboarding | Present | Present | Present | Invite/temporary password; `#onboard` welcome |
| Forced password change and security gate | Present | Present | Present | `#gate`; `mustChange`, `need2fa` |
| Contact/department/location/manager/shift review | Present | Present | Present | `#onboard` welcome |
| Two-step verification | Present | Present | Present | TOTP + recovery codes |
| Session timeout configuration | Fixed max 12h; `settings.idle` exists | No admin UI | Partial | Admin cannot edit idle/max timeout from UI |

### 2.2 Manager portal

| Feature | Backend | Frontend | Status | Evidence / gap |
|---|---|---|---|---|
| Dashboard totals: present/late/absent/leave/break/not clocked in | Present | Present | Present | `team.js` stat tiles |
| Attendance percentage and late trend | Present | Present | Present | Attendance-rate and late-arrival sparklines |
| Pending approvals and missed clock-outs | Present | Present | Present | Tiles + lists |
| Leave/correction/overtime/comp-off/WFH/on-duty/short-leave approvals | Present | Present | Present | `approvals.js` tabs and `decide`/`decideBulk` |
| Employee info, balance, attendance history in review | Present | Present | Present | Review dialog `extras()` |
| Team leave conflicts | Present | Present | Present | Clash banner in approval detail |
| Attachments and previous decisions | Present | Present | Present | Certificate link; approval chain |
| Comments, rejection reasons, bulk approval | Present | Present | Present | `rejectReason`, `decideBulk` |
| Two-level approvals | Present | Present | Present | `settings.levels`, `approve.final`, `pending2` |
| Today's team attendance | Present | Present | Present | Live board |
| Weekly/monthly roster | Present | Present | Present | `#roster` |
| Shift assignment and day off | Present | Present | Present | Roster cell dialog and `roster` action |
| Shift swaps and open shifts | Present | Present | Present | `swapDecide`, `openAssign` |
| Team leave calendar | Present | Present | Present | Embedded in `#team` |
| Employee attendance detail | Present | Present | Partial | Team/person links open scoped profile; no dedicated Employees directory |
| Performance trends | Attendance trends only | Present (attendance charts) | Partial | No performance-review data model |
| Delegation/backup approver | Present | Present | Present | `#delegation`; delegation-aware approvers |
| Daily/weekly/monthly/late/absence/overtime/leave/trend reports | Present | Present | Present | `reports.js`, `lib/reports.js` |
| CSV/Excel/PDF report downloads | Present | Present | Present | `reports.export`, report engine |
| Dedicated Employees page | Scoped person route exists | No manager directory/nav entry | Partial | Closest is Team overview |
| Explicit manager verification for payroll | Not implemented | Not implemented | Missing | Payroll has prepare/verify/lock for HR; no manager sign-off stage |

### 2.3 HR portal

| Feature | Backend | Frontend | Status | Evidence / gap |
|---|---|---|---|---|
| HR dashboard | Data available via state/reports | No org-level HR dashboard; personal Home only | Missing | `home.js` has no HR role branch |
| People directory/add/edit/profile | Present | Present | Present | `people.js` |
| CSV import and validation | Present | Present | Present | `usersImport`, preview/validation, temp passwords |
| Department/title/employee ID/join date/location/shift/manager/role | Present | Present | Present | Add/edit forms and `updUser`/`profile` |
| Activate/deactivate/offboard | Present | Present | Present | `active`, `exitDate`, `offboard`, reassignment |
| Company/locations/departments/hierarchy/timezones | Present | Present | Present | `#org` tabs and org chart |
| Attendance policy | Present | Present | Present | Workdays, shifts, grace, late, half-day, min hours, breaks, overtime, weekly off, overnight |
| Leave policy | Present | Present | Present | Types, entitlement, accrual, carry, paid/unpaid, max run, notice, certificate threshold, comp-off validity, blackout |
| Daily attendance, manual entries, corrections, edited history | Present | Present | Present | `#attendance-admin` |
| Monthly absence/exceptions review | Present | Present | Present | `payrollCheck`, `absenceConfirm`, exception queue |
| Month-end prepare/verify/finalize/lock | Present | Present | Present | `#payroll`; frozen snapshot |
| Payroll exports with employee ID/payable/present/leave/holiday/OT/comp-off | Present | Present | Present | `payroll.js` COLS and `lib/reports.js` payroll source |
| Shift configuration | Present | In Policies > Shifts tab | Buried | No top-level HR Shifts page |
| Roster and shift assignment | Present | Present | Present | `#roster` |
| Holiday management | Present | Policies > Holidays tab | Buried | No top-level HR Holidays page |
| Leave administration | Present | Present | Present | `#leave-admin` requests/balances/record/revoke |
| Reports | Present | Present | Present | `#reports` |
| Onboarding templates/checklists | Present | Present | Present | `#onboarding` |
| Manager verification before HR finalization | Not implemented | Not implemented | Missing | See payroll workflow gap |
| Default leave types on a fresh workspace | `leaveTypes: []` | Seed templates available | Partial | HR must add types or load a template; demo seed supplies them |
| Per-person overtime eligibility | Global overtime policy | No per-person switch found | Partial | Overtime rules are policy/global, not an explicit employee flag |

### 2.4 Administrator portal

| Feature | Backend | Frontend | Status | Evidence / gap |
|---|---|---|---|---|
| Admin dashboard | Present | Present | Present | `#admin` overview, system posture, warnings |
| Organisation settings | Present | Present | Present | `#org` |
| Companies and locations | Present | Present | Present | `org.js` tabs |
| Departments and hierarchy | Present | Present | Present | `org.js`, org chart |
| Policies | Present | Present | Present | `#policies` |
| Roles and permissions matrix | Present | Admin > Roles & permissions | Buried | `admin.js` matrix, custom roles |
| Custom roles with base/scope/permissions | Present | Present | Present | `roleSave` |
| Attendance, leave, shift configuration | Present | `#policies` | Present | Tabs |
| Approval workflow configuration | Present | Policies > Approval workflow | Buried | Levels, leave L2 threshold, escalation hours, rejection reason |
| Password policy, lockout, 2FA | Present | `#security` | Present | `security.js` |
| IP/device/geo/selfie attendance checks | Present | `#security` | Present | Settings and clock enforcement |
| Session timeout configuration | `settings.idle` read by auth; max 12h | No UI | Partial | Add admin control if required |
| SSO configuration | OIDC backend | Status/instructions only | Partial | Configuration is environment-only (`OIDC_*`) |
| Email/SMTP settings | Environment variables | Status/instructions only | Partial | No admin form to set SMTP |
| Notification settings | Present | `#integrations` email tab | Present | Decisions, late, missed-out, digest, monthly, reminders |
| API keys | Present | `#integrations` | Present | Read-only API |
| Webhooks | Present | `#integrations` | Present | Signed events, test delivery |
| Kiosks and devices | Present | `#integrations` | Present | Enrollment/restriction |
| Payroll integrations | No dedicated connector | No UI | Missing | Generic API/webhooks + CSV/XLSX/PDF export only |
| Audit logs | Present | `#audit` | Present | Audit trail, sign-in history, email log |
| Login history | Present | Audit > Sign-in history | Present | Filter/export |
| Backup and restore | Present | `#data` | Present | Download, restore, pre-restore copy |
| Data retention | Present | `#security` | Present | Audit/mail/attendance retention |
| System health | Present | `#health` | Present | Version, memory, DB size, jobs, deliveries |
| Data erase | Present | `#data` | Present | Typed confirmation and safety copy |
| Requested Admin nav grouping | Present but grouped differently | Org/Locations/Departments/Roles/Workflows are tabs | Partial | Functionality exists; navigation is not the requested flat structure |

### 2.5 Authentication, security and cross-cutting

| Feature | Backend | Frontend | Status | Evidence / gap |
|---|---|---|---|---|
| Sign in | Present | Present | Present | Session cookie, hashed token |
| Forgot password | Present | Present when SMTP ready | Present | Reset link |
| Reset password | Present | Present | Present | `#reset` |
| First-run organization setup | Present | Present | Present | `#setup` |
| First administrator registration | Present | Present | Present | Setup creates first admin |
| Employee invitation/onboarding | Present | Present | Present | Invite, temporary password, welcome |
| Forced password change | Present | Present | Present | `#gate` |
| Two-step verification | Present | Present | Present | TOTP, recovery codes, enforced modes |
| Active sessions and revocation | Present | Present | Present | `#account`, admin sign-in history |
| Session idle/max timeout | Idle setting exists; max fixed 12h | No config UI | Partial | Add admin control if required |
| Role scoping (self/team/company/all) | Present | Enforced in state/routes | Present | Tests cover employee/manager/HR/admin |
| Attendance calculations follow policy | Present | Present | Present | Grace, late, half-day, short day, OT, breaks, overnight |
| Corrections preserve original records | Present | Present | Present | `r.hist`, edited-record view |
| Leave balances update only from approved leave | Present | Present | Present | `usedLeave` counts approved; pending only for preview |
| Approvals/rejections recorded | Present | Present | Present | `dec.chain` |
| Audit logging of important changes | Present | Present | Present | `audit` |
| Payroll lock prevents edits | Present | Present | Present | `assertOpen`, frozen snapshot |
| Timezone/shift-aware calculations | Present | Present | Present | Location timezone, overnight shifts |
| Notifications: event, read/unread, history | Present | Present | Present | `#inbox`, notification actions |
| Responsive shell and accessibility | Present | Present | Present | Sidebar/drawer, focus handling, `UI.a11y`, audits |
| Consistent interconnected data | Present | Present | Present | Shared core calculations and scoped state |

## 3. Missing backend capabilities

These are true backend or workflow gaps, not just UI placement:

1. **Manager payroll verification stage.** The period moves `open -> prepared -> verified -> locked` under HR permissions. There is no manager sign-off/attestation before HR verification. Managers can clear items, but the workflow does not record that the manager verified their team.
2. **Employee self-service export permission/endpoint.** The report engine can produce CSV/XLSX/PDF, but staff have no `reports.view`/`reports.export` path for their own attendance. A self-scoped export action (or a safe self-report permission) is needed.
3. **HR dashboard aggregation.** HR can see all people and reports, but there is no org-level HR dashboard query/endpoint. The frontend would otherwise compute a large dashboard from the full state.
4. **Notification preference UI wiring.** The `prefs` action exists (decisions/reminders/announcements), but there is no frontend call. This is primarily frontend; the backend is ready.
5. **Session timeout configuration.** `settings.idle` is read by `getSession`, and `MAX_SESSION` is fixed at 12 hours. There is no admin setting/action to change idle or maximum session lifetime.
6. **SMTP and SSO configuration APIs.** Both are environment-driven. The admin UI shows status/instructions but cannot save credentials. This is deliberate for secrets, but it means the requested "email settings" and "SSO configuration" screens are partial.
7. **Payroll integration connector.** There is no dedicated payroll-provider integration. The current supported path is CSV/XLSX/PDF export plus the read-only API and webhooks.
8. **Performance trend data.** Manager "performance trends" is implemented only as attendance-rate and late-arrival trends. There is no performance-review/rating/goal data model.
9. **Optional depth items:** per-person overtime eligibility, a separate branch entity, employee document self-upload, and default leave types on a fresh workspace. These are configuration/model decisions rather than broken functionality.

## 4. Missing or partial frontend screens/controls

### Employee

1. HR-style dashboard insights on `#home`: attendance %, on-time %, monthly total hours, on-time streak, upcoming approved leave, richer recent attendance list.
2. PDF/Excel buttons on `#attendance` (currently Print only).
3. Team leave calendar for employees (backend already returns peer-scoped data).
4. Notification preferences tab/panel in `#account`.
5. Optional employee document upload (currently view-only links added by HR).

### Manager

1. A dedicated **Employees** directory/nav entry. Team links open scoped person profiles, but there is no manager-facing directory page.
2. A dedicated **Leave Calendar** route. It is currently a card inside Team overview.
3. A recorded **manager verification** action for month-end payroll.
4. Optional performance-trend screen beyond attendance charts.

### HR

1. A real **HR Dashboard** with org headcount, today's attendance, pending approvals, exceptions, leave liability, month-end readiness and onboarding/leaver counts.
2. Top-level navigation for **Shifts**, **Holidays** and **Leave Management** if the requested flat HR nav is mandatory. Functionality already exists in Policies/Roster/Leave admin.
3. A visible manager-verification status in month-end payroll.

### Administrator

1. Top-level navigation for **Organisation**, **Locations**, **Departments**, **Roles & Permissions** and **Approval Workflows** if the requested flat admin nav is mandatory. All five are functional tabs today.
2. A session-timeout control (idle minutes / maximum session age) in Security.
3. SMTP/email settings form or a clear "environment-managed" configuration page with validation/test.
4. SSO configuration form or a documented environment-only setup with a connection test.
5. Payroll integration configuration (provider, endpoint, credentials, sync/test) or an explicit "export/API only" product decision.
6. Optional branch hierarchy above locations.

## 5. Workflow audit

| Workflow | Status | Notes |
|---|---|---|
| 1. Employee attendance: sign in -> dashboard -> clock in -> break -> clock out -> calculation -> history | **Present** | Clock, break, work mode, late/OT/break calculations, history and calendar |
| 2. Leave: apply -> manager review -> approve/reject -> notify -> balance update | **Present** | Balance preview, document, blackout/notice/max-run checks, approval chain, notification |
| 3. Correction: submit -> review -> approve/reject -> original/corrected preserved -> attendance update | **Present** | `r.hist` keeps originals; edited-record view; correction decisions |
| 4. Onboarding: HR creates -> department/shift -> login -> invitation -> onboarding | **Present** | Add person, invite/temp password, forced change, welcome checklist, contact confirmation |
| 5. Monthly payroll: collect -> manager verification -> HR review -> finalize -> export | **Partial** | Collection, exceptions, HR prepare/verify/lock and exports exist; manager sign-off is missing |
| 6. Shift: HR configures -> manager assigns -> employee sees roster -> swaps -> attendance follows shift | **Present** | Policies shifts, roster, swaps, open shifts, overnight handling |
| 7. Notifications: event -> generation -> recipient -> read/unread -> history | **Present** | In-app notifications, email where configured, archive/clear |
| 8. Exceptions: missed clock-in/out, late, insufficient balance, overlapping leave, holiday attendance, manager unavailability | **Present** | Missed-out fix, absence confirmation, late/off-day/long-break queues, balance and overlap blocks, delegation + escalation |

## 6. Deliverables status

All thirteen requested deliverables already have a home in `docs/PRODUCT-BLUEPRINT.md`; this audit adds the current implementation status and gap list.

| Deliverable | Where it lives | Status |
|---|---|---|
| Complete application sitemap | Section 1 above; Blueprint 4.3 | Present |
| Role-based navigation architecture | Section 1.2 above; Blueprint 4.2 | Present, with tabs-vs-flat-nav drift noted |
| Detailed employee flow | Blueprint 5.1 | Present |
| Detailed manager flow | Blueprint 5.2 | Present |
| Detailed HR flow | Blueprint 5.3 | Present |
| Detailed administrator flow | Blueprint 5.4 | Present |
| Complete system workflow diagrams | Blueprint 5.5 (Mermaid) | Present |
| Database entity/relationship design | Blueprint 6.2/6.3 | Present |
| Business rules and validation | Blueprint 7 | Present |
| Complete UI screen inventory | Blueprint 8.3; route table above | Present |
| Responsive UI design | `public/css/app.css`; Blueprint 8.5; browser QA | Present |
| Module-by-module implementation plan | Blueprint 9 | Present; phases 0-7 delivered |
| Testing checklist | Blueprint 10; test suites below | Present |
| Deployment/production-readiness checklist | Blueprint 11 | Present; host-specific boxes remain |

## 7. Prioritized completion plan

### P0 - Close the acceptance-critical gaps

1. **HR Dashboard** (`#home` role branch or a dedicated `#hr-dashboard`): headcount, today's present/late/absent/leave, pending approvals, exceptions, month-end readiness, onboarding/leavers.
2. **Employee dashboard completion**: attendance %, on-time %, monthly total hours, on-time streak, upcoming approved leave, recent attendance list.
3. **Employee attendance exports**: PDF/Excel buttons with a self-scoped backend action and tests.
4. **Employee team leave calendar** on `#leave` using the existing `teamCalendar` action.
5. **Notification preferences** panel in `#account` wired to `prefs`.
6. **Manager payroll verification**: add an explicit manager attestation step/status before HR verification, with audit trail.
7. **Navigation surfacing**: either add the requested top-level HR/Admin entries or document that tabs are the intentional information architecture. This is a product decision, not a bug.

### P1 - Admin control and manager productivity

8. Session timeout controls in Security (idle minutes, max session age) with validation.
9. SMTP/email settings and SSO configuration: either editable admin forms with secret handling or a first-class "environment-managed" setup screen with test connection.
10. Payroll integration surface: provider/endpoint/credentials plus test/sync, or an explicit export/API-only decision.
11. Manager **Employees** directory and a dedicated **Leave Calendar** route.
12. Optional performance-trends module or remove it from the promised scope.

### P2 - Depth and polish

13. Per-person overtime eligibility.
14. Default leave-type seeding on a fresh workspace.
15. Employee document upload/acknowledgement.
16. Branch hierarchy above locations.
17. Report/export polish (custom date ranges on My Attendance, scheduled report coverage).

## 8. Verification evidence

Last verified before this audit:

- `npm test`: **222 passed, 0 failed**.
- `npm run test:ops`: **38 passed, 0 failed**.
- Month-end browser E2E against a temporary DB copy: **14 passed, 0 failed** (prepare -> verify -> lock -> HR cannot unlock -> admin unlock with reason).
- Page render QA: **81 page visits across four roles, 0 errors/overflow** at desktop and mobile widths.
- Accessibility audit: **0 issues** after the label/dialog/keyboard pass.
- Live data intact: `Yogesh` / `Twin Nova`, 11 users, 10 demo accounts, schema v4.
- Demo month-end readiness check for `2026-11`: **0 items** after approved overtime/seeded data.

## 9. Accepted limitations

- Payroll is attendance-input based; salary, deductions and payslips are explicitly out of scope.
- Payroll uses the calendar month; there is no separate payroll cutoff calendar.
- Storage is a single-writer JSON document; it is appropriate for this deployment but not horizontally scalable.
- Tamil translation is partial with English fallback.
- SSO/email are environment-managed today.
- No performance-review module exists; manager trends are attendance trends.

## 10. Recommendation

Do not rewrite the application. The existing architecture, scoping, audit model and payroll lock are sound. Close the P0 gaps additively:

- add role dashboard data/rendering;
- expose existing backend actions for employee exports, team calendar and notification preferences;
- add the manager payroll attestation;
- decide whether the requested flat navigation is mandatory or whether the existing grouped navigation is the product's information architecture.

That work reuses the current actions and data model, preserves live records, and keeps the already-green test suites intact.

---

## Completion update — gaps from §3/§4 closed in code

The items below were verified missing at audit time and are now implemented (backend + frontend wired, covered by `tests/ops.js` / `tests/api.js`):

**Backend**
- Manager payroll sign-off: `payrollSignoff` / `payrollSignoffInfo` with the `mgrSignoff` requirement (Approval workflows) blocking HR verify until every manager has signed; HR sees per-manager status in `payrollCheck`.
- Employee self-export: `/api/export` forces `uid = caller` for anyone without `reports.view`, so staff can export only their own daily attendance (CSV/Excel/PDF).
- HR dashboard aggregation: `hrDashboard` action (headcount, today's counts, pending, missed clock-outs, joiners/leavers, onboarding, month-end readiness + sign-off status, leave totals, dept/location counts).
- Session timeout: `settings.idle` (minutes) and `settings.maxSession` (hours, clamped 1–168) enforced in `lib/auth.js`; cookie lifetime follows `maxSessionMs()`.
- SMTP in-app settings: `mailServerSave` / `mailServerTest` (settings win over `.env`); SSO in-app settings: `ssoSave` / `ssoTest`. Secrets are masked in browser state (`••••last4`, empty for staff).
- Payroll integration connector: `payConnectorSave` / `payConnectorTest` / `payConnectorSync` — signed JSON (`payroll.sync`) delivery of a month's payroll rows to a configured HTTPS endpoint.
- Performance data: `lib/perf.js` goals + reviews (`perfList`, `perfGoalSave/Update/Del`, `perfReviewSave`) under the `performance.manage` permission, scoped to the caller's people.
- Per-person overtime eligibility: `otEligible` honoured in core calculations, settable per person (assignment form + `addUser`/`updUser`).
- Branch entity: `branchSave` / `branchDel`; locations carry an optional `branch` (`locSave`), companies guard on branches.
- Default leave types: a fresh workspace (`blank()`) seeds Annual/Medical/Emergency/Compassionate/Unpaid; existing databases are untouched.

**Frontend**
- Employee home: attendance %, on-time %, monthly total hours, on-time streak, upcoming approved leave, recent attendance list.
- My Attendance: Export CSV/Excel/PDF buttons (self-scoped) and a custom date-range (≤93 days) filter.
- Employee team leave calendar on My Leave (dates/status only, via `teamCalendar`).
- My Account: Notifications preferences tab (wired to `prefs`) and employee document links (`docAddSelf` / `docDelSelf`, own record only).
- Manager: Employees directory, Team Attendance and Leave Calendar are top-level routes; Month-end sign-off card + nav entry; Performance page.
- HR: HR dashboard page (backend aggregation with client fallback), top-level Shifts and Holidays, manager-verification status on the payroll screen.
- Administrator: top-level Locations, Departments, Roles & Permissions, Approval Workflows; session-timeout controls in Security; SMTP and SSO forms with connection tests in Integrations; Payroll connector tab; Backup and System Health combined on one page (`#data`, single nav entry; `#health` still opens for old links).

Verified after this work: `npm test` (278 checks) and `npm run test:ops` (68 checks) pass; browser spot-checks of the new pages for admin, manager and employee roles render with no console errors.
