# Administrator guide

Administrators have full scope and every permission (`*`). Use a named administrator account; never share one login between people.

## Default roles

| Area | Employee | Manager | HR | Administrator |
|---|---|---|---|---|
| Own attendance, leave, shifts, requests | Yes | Yes | Yes | Yes |
| Team approvals | - | Team | Company | All |
| People directory | Self only | View team | Manage company | Manage all |
| Onboarding and offboarding | Own welcome | - | Company | All |
| Departments and org chart | - | - | Departments (companies/locations read-only) | Full |
| Attendance and leave administration | - | Team exceptions | Company | All |
| Month-end payroll | - | - | Prepare, verify, lock, export | Also unlock |
| Policies, leave types, holidays | - | - | Yes | Yes |
| Reports | Own, if enabled | Team | Company | All |
| Audit trail | - | - | Read-only | Read-only |
| Security, integrations, backups, health, custom roles | - | - | - | Full |

HR has company scope and cannot act on an administrator's record. A full administrator is required to reset an administrator's password or two-step sign-in, change an administrator, or grant `*`.

Custom roles can be added under **Admin overview → Roles & permissions**. A custom role has a base (Employee, Manager, HR or Administrator), a scope (Self, Team, Company or All) and explicit permissions. Unknown permissions are dropped, and only a full administrator can hand out `*`.

## Admin overview

The overview shows counts for people, active accounts, administrators, offices, integrations and recent audit activity. It flags posture warnings such as a single administrator, no backup, email not set up, or two-step not required for administrators.

- **Administrators** lists full administrators and their last sign-in. Keep at least two.
- **Roles & permissions** shows the matrix for built-in and custom roles. Create, edit and delete custom roles here. Deleting a role does not delete people; they fall back to their base role.
- System shortcuts link to Security, Integrations, Data & backups and System health.

## People and organisation

HR manages people and onboarding day to day. As administrator you can also:

- Change a person's built-in role or custom role, manager, department, location, shift, joining date and last working day.
- Reset passwords and two-step sign-in.
- Offboard or erase personal data. Erasure is irreversible: it removes name, contact details, documents and photos; attendance counts remain de-identified.
- Manage companies, locations and time zones under **Organisation**. Each location belongs to a company and has its own time zone.
- Add departments, set heads and parents, and review both org charts.

## Security

Security settings apply to everyone:

- **Access checks**: require the JSON CSRF header, allowed IP ranges, office network and device checks for clock-in.
- **Two-step sign-in**: off, required for administrators, or required for everyone. Users set it up in My account and receive eight one-time recovery codes.
- **Password policy**: minimum length, complexity, lockout threshold and lock duration.
- **Devices and kiosks**: record, approve or require devices; register shared kiosks and restrict enrolments.
- **Location and selfie**: record or require location and a selfie at clock-in. Photos are retained for the configured number of days.
- **Offices**: add office locations and radius for geo checks.
- **Retention**: audit log days, email log days and attendance years. Zero means keep indefinitely.

Changing `twoFactor` to `admins` or `all` forces the affected people to set it up at the next sign-in. They can still complete the setup gate.

## Integrations

- **API keys**: create a key for a trusted system. The key is shown once and stored only as a hash. It grants read-only access to:
  - `GET /api/v1/employees`
  - `GET /api/v1/attendance?from=YYYY-MM-DD&to=YYYY-MM-DD&user=<id>`
  - `GET /api/v1/leaves?from=YYYY-MM-DD&to=YYYY-MM-DD`
  - `GET /api/v1/payroll?month=YYYY-MM`
  Send it as `Authorization: Bearer att_...`. Revoke a key immediately if it leaks.
- **Webhooks**: add HTTPS endpoints, choose events, set a secret and test delivery. Secrets are masked in the interface. Private addresses are rejected unless `WEBHOOK_ALLOW_PRIVATE=1` is set for development. Delivery attempts and failures appear under System health.
- **Kiosks and devices**: register a shared kiosk and restrict it to an office network or device. User devices can be approved or blocked; blocking signs the device out at the next check.
- **Email**: SMTP is configured with environment variables (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`). Use **Send test email** to verify. Notification types can be switched on or off here and in Policies → Approval workflow.
- **Single sign-on**: shows whether SSO is configured. SSO secrets live in the environment, not the database.

## Data and backups

- **Download backup** writes a JSON snapshot of the whole database, including audit history. Store it off the server.
- **Restore** accepts a backup file. You must type `RESTORE` to confirm. Restore validates the file, writes a safety backup first, replaces the data and signs everyone out.
- **Ready-made templates** load a demo workspace or a minimal starter. They are additive and never touch the existing administrator.
- **Erase everything** requires typing `ERASE`, takes a safety backup, and removes all data. Use only for a deliberate reset.
- Nightly backups are written to `DATA_DIR/backups` and pruned according to the retention policy. Copy them off-host regularly.

## System health

The health page shows:

- Process uptime, Node version, memory, data file size and record counts.
- Data directory and backup status, last backup time and count.
- Email configuration and queue state.
- Scheduled jobs and their last runs.
- Recent webhook deliveries and failures.

`GET /healthz` returns `{"ok":true}` for uptime monitors. Protect the admin interface with TLS and network controls; do not expose the data directory.

## Operational rules

- Take a backup before upgrades, restore, erase or bulk imports.
- Verify a restore on a copy before relying on it.
- Keep the audit log and mail log per policy; do not shorten retention without sign-off.
- Payroll unlock is deliberate: it requires a reason, returns the month to prepared, and must be verified and locked again.
- The server's clock and the location time zones are authoritative. Keep the host clock synchronised with NTP.
