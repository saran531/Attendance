# Twin Nova People

A role-based attendance and HR platform backed by **MongoDB Atlas** (official `mongodb` Node.js driver). You host it once on a server; employees, managers, HR and administrators share the same MongoDB database from any phone or computer.

## What it does

- **Clock in and out.** The server's clock is the official time. Staff can track breaks. Lateness is judged against each person's shift and location (India and Malaysia each have their own time zone). Optional photo and location check at clock-in.
- **Quick clock in / out** from the sign-in screen, for a shared office tablet. Open `https://your-address/#quick`.
- **Leave.** Configurable leave types, half days, monthly accrual, carry-forward and replacement leave earned by working on days off. Requests over the balance are blocked.
- **Corrections, overtime and missed clock-outs.** Corrections and overtime go to the manager for approval. Managers can also fix missed clock-outs.
- **Shifts and roster.** Shifts can run overnight. Managers set a weekly roster with day-off overrides.
- **Public holidays** for India and Malaysia, with CSV import.
- **Dashboards** for each role. Team reports, 12-month trends, a leave calendar, monthly PDF reports, a payroll CSV and an audit log.
- **Four portals.** Employees get self-service; managers get their team, approvals, roster, exceptions and delegation; HR runs the employee lifecycle, policies, attendance administration and month-end; administrators configure security, integrations, backups, health, roles and people.
- **Onboarding.** Reusable checklist templates, a new-joiner board, progress tracking, invitations and a safe offboarding/leaver flow.
- **Month-end payroll inputs.** Prepare, verify and lock a calendar month with readiness checks, a frozen snapshot and CSV/Excel/PDF exports. A locked month blocks attendance and leave edits until an administrator unlocks it with a reason.
- **Email alerts.** See the next section.
- **Data safety.** The server makes a nightly backup and keeps 30 days. Admins can download a backup and restore one. Backups from the old single-file version restore here too, and existing passwords keep working.

## Guides

| Audience | Guide |
|---|---|
| Everyone | [Employee guide](docs/GUIDE-EMPLOYEE.md) |
| Managers | [Manager guide](docs/GUIDE-MANAGER.md) |
| HR | [HR guide](docs/GUIDE-HR.md) |
| Administrators | [Administrator guide](docs/GUIDE-ADMIN.md) |
| Support / operations | [Support runbook](docs/GUIDE-SUPPORT.md) |
| Demo presenters | [Demo credentials and tour](docs/DEMO-CREDENTIALS.md) |
| Product and delivery | [Product blueprint](docs/PRODUCT-BLUEPRINT.md) |

## Email alerts (Integrations → Email)

| Alert | Goes to | When |
|---|---|---|
| New leave or correction request | Their manager (or admins if they have no manager) | Straight away |
| Request approved or rejected | The employee | Straight away |
| Monthly late-arrival limit reached | Their manager | On the clock-in that reaches it |
| "Who is not in yet" digest | Managers (their team) and admins (everyone) | Daily at a set time, in each location's time zone, on working days |
| "You have not clocked in" reminder | Each missing person | Same time as the digest (optional) |
| "Did you forget to clock out?" | The person | Daily at a set time |
| Weekly summary | Managers, admins and extra addresses | Mondays at a set time |
| Payroll CSV for last month | Addresses you choose | 1st of each month (optional) |

Every email is listed in the mail log, reachable from **Integrations → Email → Email log** and from **System health**. Emails go to the address in each person's profile, so fill those in.

## Hosting it: recommended setup

What you need:
- A small Linux server: 1 vCPU and 1 GB RAM is plenty for about 300 staff. Any provider works: AWS Lightsail, Alibaba Cloud ECS, DigitalOcean and so on.
- A subdomain, for example `attendance.yourcompany.com`, with a DNS **A record** pointing at the server's IP address.
- Ports 80 and 443 open in the server's firewall.

**HTTPS is required.** Phones block the camera and location on plain http, and passwords must not travel unencrypted. The setup below gets a free certificate automatically.

### Option A: Docker (easiest)

```bash
sudo apt update && sudo apt install -y docker.io docker-compose-v2
```

Copy this folder to the server, for example to `/opt/attendance-server`, then:

```bash
cd /opt/attendance-server
```

```bash
cp .env.example .env
```

```bash
nano .env
```

In `.env`, set `MONGODB_URI`, `MONGODB_DB_NAME`, `APP_URL`, `BACKUP_PASSPHRASE`, and the SMTP lines. Optionally set `SETUP_TOKEN` to gate first-time Administrator setup on public deployments. Then edit `Caddyfile` and replace `attendance.yourcompany.com` with your domain.

```bash
sudo docker compose up -d --build
```

Open `https://your-domain`. The first screen creates the admin account.

### Option B: Node.js directly, without Docker

1. Install Node.js 18 or newer.
2. Copy the folder to `/opt/attendance-server`.
3. Run `npm ci --omit=dev`.
4. Create `.env` from `.env.example`.
5. Run it with the included `attendance.service` (systemd) or with PM2.
6. Put a reverse proxy in front for HTTPS (Caddy, or Nginx with Let's Encrypt), and set `TRUST_PROXY=1`.

To try it on your own computer first, run `npm install` and then `npm start`, and open http://localhost:3000. On plain http the camera and location checks only work on localhost.

## Email (SMTP) settings

Add these to `.env`, then restart the app (`sudo docker compose restart attendance`). Afterwards use **Integrations → Email → Send test email**.

- **Microsoft 365:**
  - `SMTP_HOST=smtp.office365.com`, `SMTP_PORT=587`.
  - Use a licensed mailbox, for example attendance@yourcompany.com, with **Authenticated SMTP** turned on for that mailbox in the Microsoft 365 admin center.
  - If the tenant has Security Defaults on, SMTP AUTH may be blocked. In that case use an SMTP relay service instead.
- **Google Workspace / Gmail:**
  - `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`.
  - `SMTP_PASS` must be an **app password**, which needs 2-step verification on the account.
- **Transactional email services** (Amazon SES, Brevo, SendGrid, Mailgun): use the SMTP details they give you. These are best when you send a lot of email.

`MAIL_FROM` must be an address the mailbox is allowed to send as. Add SPF/DKIM for your domain, or alerts may land in spam.

## Day-to-day

- **Moving from the single-file version:**
  1. Download a backup from the old single-file app.
  2. Set up this app.
  3. Sign in as an administrator, open **Admin → Data & backups → Restore**, choose the file and type `RESTORE`.
- **Backups:**
  - Every night the server copies the data to `data/backups/`. Copy that folder off the server regularly, for example with your provider's disk snapshots.
  - Admins can also download a backup at any time.
- **Updating the app:** replace `server.js` and `public/`, then run `sudo docker compose up -d --build`. Your data lives in `data/` and is not touched.
- **Health check:** `https://your-domain/healthz` returns `{"ok":true}` when the app is running. Use it for uptime monitoring; email and data status are on **System health**.

## Good to know

- **Database (MongoDB Atlas).** All business data (50 collections, indexes, transactions, sessions, audit logs, and backup metadata) is stored exclusively in MongoDB via `MONGODB_URI` and `MONGODB_DB_NAME` (default `twin_nova_people`). There is no SQLite, JSON, or in-memory fallback.
- **Uploaded files.** Clock-in photos and leave/correction certificates are stored under `DATA_DIR` (`data/photos/` and `data/certs/`). On ephemeral hosting platforms, attach a persistent disk volume or configure off-server object storage backups.
- **Backups.** Nightly encrypted `.mongo.enc` + `.json.enc` archives are written to `DATA_DIR/backups/` using `BACKUP_PASSPHRASE`. MongoDB Atlas Free tier does not provide automated backups; copy encrypted archives to off-site storage regularly and restore via `npm run restore:mongo -- <file.mongo.enc>`.
- **Location is not proof.** The location check uses the position the phone reports, so treat it as a strong hint. A shared office tablet with Quick clock-in, or the photo check, is harder to fake.
- **Sign-in protection.** Accounts lock for 5 minutes after 5 wrong passwords. Inactive accounts are signed out immediately.
- **Reports** cover the last 13 months. Older data stays on the server and in backups.
- **Holidays.**
  - India 2027 is pre-loaded from the central government gazetted list.
  - Malaysia 2027 is pre-loaded with the federal dates sources agree on. Islamic dates are marked *Provisional*.
  - Chinese New Year, Awal Muharram and Deepavali 2027 for Malaysia are **not** included because sources disagree.
  - Check against official notices and add your state holidays.
- **Leave defaults are placeholders**, for example 14 days annual leave. Set your own policy and local legal minimums in Policies → Leave types.
- **Translations.** English is complete. Bahasa Melayu and Hindi are near-complete; Tamil is partial. Missing keys fall back to English, so the interface never shows a raw key. Have a native speaker review the wording before relying on it.

## Front end

The app lives in `public/` and is served by the server (no build step, no framework, no CDN):

- `public/index.html` — app shell: role-aware sidebar, top bar, mobile navigation and page panes.
- `public/css/app.css` — mobile-first styles, light/dark themes (CSS variables + `prefers-color-scheme` plus manual toggle), cards, tables and the responsive shell.
- `public/js/i18n.js` — translations (`en`, `ms`, `hi`, `ta`). English is complete; other languages fall back to English per key.
- `public/js/nav.js` — role-aware navigation groups, route metadata and visibility rules.
- `public/js/qr.js` — self-contained QR Code renderer (no library) for two-step sign-in setup.
- `public/js/ui.js` — shared DOM helpers, accessibility upgrades, messages (`role="status"`), theming, formatting.
- `public/js/kit.js` — page builders, labelled fields, tables, dialogs and toasts.
- `public/js/api.js` — fetch wrapper; every POST sends `Content-Type: application/json` and header `X-Att: 1`.
- `public/js/app.js` — hash routing and route guards, state refresh every 60 s / on focus / after actions.
- `public/js/pages/*.js` — one module per page: employee, manager, HR and administrator screens, plus sign-in and account.
- `public/core.js` — shared business rules (loaded by the server and the browser); the UI never re-implements a rule.

### Pages
Signed-in employees see Home, Time clock, My attendance, My leave, My shifts (when shifts exist), Requests, Inbox, Assistant (when enabled) and My account. Managers add Team overview, Approvals, Roster, Exceptions, Team reports, Delegation and Announcements. HR adds People, Onboarding, Organisation, Attendance administration, Leave administration, Month-end payroll, Policies, Reports and the audit trail. Administrators add Admin overview, Roles & permissions, Security, Integrations, Data & backups and System health. Signed out: sign in, SSO, two-step, forgot password, quick clock for a shared tablet, first-run setup and password reset.

### Content Security Policy
The page is served with a strict CSP (`script-src 'self'`). There is no inline `<script>` and no `onclick=""` attribute; all handlers are attached from the JS modules. Images/fonts are local or `data:` URLs.

### Running and testing
- `npm start` — serves the app on `http://localhost:3000` (requires `MONGODB_URI`; first visit on an empty database opens first-run Administrator setup).
- `npm test` — unit tests for business rules, API and SSO against an isolated `MongoMemoryReplSet`.
- `npm run test:db` — MongoDB connection, 50 collections, indexes, ACID transactions, concurrent setup, restart persistence, and backup/restore tests.
- `npm run test:ops` — payroll periods, onboarding, approvals, departments and shift tests.
- `npm run restore:mongo -- <backup.mongo.enc>` — validates and restores a MongoDB backup archive.
- `npm run demo:seed` — opt-in demo workspace loader (never run on production client data).
- `npm run test:browser` — end-to-end browser test with Playwright against an isolated `MongoMemoryReplSet`.

