# HR guide

HR owns the employee lifecycle, organisation structure, policies, attendance administration and the month-end payroll inputs. HR sees one company and cannot open the administrator's system screens.

## HR home

The home screen summarises headcount, attendance, pending approvals, onboarding and month-end readiness. Use it to spot exceptions before they reach payroll.

## People directory

- Filter by search, department, location, role and active/inactive status.
- **Add person** creates the account, sends an invitation when email is configured, and starts the onboarding checklist.
- Open a person to edit their profile, role, manager, department, location, shift, joining date and last working day.
- **Reset password** sends a reset link or creates a temporary password. The person must choose a new password at the next sign-in.
- **Reset two-step** turns off two-step sign-in for someone who lost their authenticator. Only a full administrator can reset an administrator's two-step.
- Attach document links, review the onboarding checklist, approve or block registered devices, export a person's data, offboard them or erase their personal data.
- HR cannot act on an administrator's record; a full administrator must do that.

## Onboarding and offboarding

The onboarding board has two tabs:

**New joiners** lists people whose account is not finished or who still have an open checklist. The progress column shows account created, password chosen, contact details confirmed, and department and manager set. The checklist column shows how many tasks are done.

- Select the checklist count to tick tasks, add tasks (one per line), or replace the list with a template.
- **Checklist templates** are reusable lists for standard, manager or department onboarding. Applying a template copies its tasks to that person; editing a template later does not change people already on it. Templates can hold up to 50 tasks.
- **Send invitation again** issues a fresh temporary password or invite link.
- **Add person** starts a new joiner. HR can also open a profile and add tasks there.

**Leavers** shows people with a last working day, their manager, reason and status. **Offboard someone** asks for the exit date, reason and who takes over direct reports. Offboarding revokes sessions and preserves attendance history.

## Organisation

- **Locations and time zones**: read-only for HR. Each location carries its own time zone and company.
- **Organisation**: read-only name, logo and default time zone.
- **Departments**: add, rename, remove, set a head and a parent department. The org chart follows reporting lines and department hierarchy.
- Ask an administrator to add companies or locations.

## Attendance administration

Three views:

- **Daily**: everyone's status for a date, with in/out times, hours, work mode and notes. Fix an open clock-out or replace/add an entry. Manual entries are marked.
- **Corrections**: every correction request and its decision.
- **Edited records**: records changed by someone other than the employee in the last three months.

Every edit keeps the original punches in the record history. Use the **History** or **Original** action to see them. A locked payroll month rejects edits until an administrator unlocks it.

## Leave administration

- **Requests**: every request in scope, with status, dates, days, type and decision. Approved requests can be revoked with a reason; the balance is recalculated.
- **Balances**: per person and leave type, including entitlement, carry, used and remaining.
- **Record leave**: record approved leave on someone's behalf, for example when a certificate arrives late.

Leave types, blackout dates, accrual and carry rules live under **Policies → Leave types** and **Policies → Blackout dates**.

## Month-end payroll

Payroll is attendance-based: payable days, paid and unpaid leave, absences, half days, short days, late-mark loss of pay, hours, overtime and comp-off. It does not calculate salary, deductions, statutory contributions or payslips.

1. Select the month in **Month-end payroll**. The month must be over before it can be prepared.
2. **Prepare month** runs the readiness checks. Pending approvals, missed clock-outs and other blockers are listed; clear them through Approvals, Exceptions or Attendance administration, then **Check again**.
3. **Verify month** confirms nothing is outstanding. Add a note if useful.
4. **Finalize and lock** writes a frozen snapshot and blocks further attendance, leave and overtime edits for that month.
5. Download **CSV**, **Excel** or **PDF** from the frozen snapshot. The history card records who prepared, verified and locked it.

HR cannot unlock a month by default. Ask a full administrator to unlock it with a reason; the month returns to prepared state and must be verified and locked again. A custom role can be given the `payroll.unlock` permission if the organisation wants HR to unlock.

## Policies

- **Attendance rules**: start time, grace, standard hours, half-day and absence thresholds, late marks, working days, breaks, overtime and comp-off, correction limits, alerts and multiple clock-ins.
- **Shifts**: add and edit shift templates and assign them by person or group.
- **Group policies**: override rules for a department or location.
- **Leave types**: entitlement, accrual, carry-forward, paid/unpaid, certificate threshold and replacement-leave type.
- **Blackout dates**: periods when leave is blocked.
- **Holidays**: add, remove or import public holidays per location and year.
- **Approval workflow**: approval levels, second-level leave threshold, rejection reasons, escalation and auto-approval rules.

Changes apply to new calculations. Existing approved records are not silently rewritten.

## Reports and announcements

The Reports hub covers attendance, leave, overtime, headcount, lateness and payroll inputs. Choose a date range and columns, then export or email on a schedule. Managers only see their team; HR sees the company.

Post announcements with an optional department, location and end date. They appear in the Inbox and on Home. The Audit trail records changes, approvals, exports, security events and payroll locks. It is read-only.

## Boundaries and safe practice

- Only full administrators can change security settings, integrations, backups, restore, erase, or administrator accounts.
- Restore and erase are destructive. Take a backup first and read the confirmation prompts.
- Do not share temporary passwords in the same channel as the username. Prefer the email invite when SMTP is configured.
- Keep at least two active administrators and a documented break-glass procedure.
