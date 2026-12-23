# Developer guide: Attendance server

This guide is for developers who maintain or extend the app. For hosting and day-to-day admin, see `README.md`.

## Contents
- [1. What it is](#1-what-it-is)
- [2. Files](#2-files)
- [3. Run it locally](#3-run-it-locally)
- [4. How it fits together](#4-how-it-fits-together)
- [5. Data model](#5-data-model-datadbjson)
- [6. HTTP API](#6-http-api)
- [7. Actions](#7-actions-post-apiact)
- [8. Permissions](#8-permissions)
- [9. Business rules](#9-business-rules-publiccorejs)
- [10. Time zones](#10-time-zones-read-before-touching-dates)
- [11. Email and scheduled jobs](#11-email-and-scheduled-jobs)
- [12. Front end](#12-front-end-publicappjs--indexhtml)
- [13. How to add a feature](#13-how-to-add-a-feature-checklist)
- [14. Security rules (do not break)](#14-security-rules-do-not-break)
- [15. Testing](#15-testing)
- [16. Deploying changes](#16-deploying-changes)
- [17. Known limits and next steps](#17-known-limits-and-next-steps)

---

## 1. What it is

- **Stack:** a Node.js web server (Node 18+) and a plain HTML/JS front end.
  - No framework and no build step.
  - One runtime dependency: `nodemailer`.
- **Storage:** one JSON file, `data/db.json`. Photos are stored as files, and backups are taken nightly.
- **Roles:**
  - **staff** see their own data.
  - **manager** see their own data plus anyone whose `manager` field is their id.
  - **admin** see everything.

## 2. Files

| File | What it does |
|---|---|
| `server.js` | HTTP server, sessions, passwords, permission checks, all write actions, email, scheduled jobs, backups. |
| `public/core.js` | **Business rules shared by the server and the browser**: lateness, shifts, working days, leave days, balances, overtime, replacement leave, monthly stats, weekly summary, payroll CSV. Loaded by `require()` on the server and as `<script>` in the browser. |
| `public/app.js` | Browser app: rendering, forms, charts, camera/location capture, print/PDF, CSV export. |
| `public/index.html` | Markup and CSS (light/dark themes, mobile layout). |
| `tests/` | End-to-end test (`npm test`): mail sink + fresh server + Playwright. |
| `.env.example` | All configuration. Copy to `.env`. |
| `Dockerfile`, `docker-compose.yml`, `Caddyfile` | Production setup (app + automatic HTTPS). |
| `attendance.service` | systemd unit for running without Docker. |

## 3. Run it locally

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm start
```

Open http://localhost:3000. The first screen creates the admin account.

- **Data location:** data goes to `./data/`. Delete that folder to start fresh.
- **Email:** with `SMTP_HOST` empty, no email is sent. Every attempt is still written to the email log (Admin → Email alerts) with status "not sent".
- **Testing email:** to see real messages, point SMTP at a local catcher, for example `node tests/smtp-sink.js` with `SMTP_HOST=127.0.0.1 SMTP_PORT=2525`. Messages are appended to `mail.log`.
- **Camera and location:** these only work on `localhost` or over https.

## 4. How it fits together

```
Browser (index.html + core.js + app.js)
   │  GET  /api/state   → everything this user may see (filtered by role)
   │  POST /api/act     → {type, p}  one action; reply includes fresh state
   ▼
server.js
   ├─ getSession()      cookie att_sid → user id
   ├─ act()             validates + permission check + mutates D + save()
   ├─ core.js           same rules the browser uses
   ├─ sendMail()        nodemailer, logs to D.mailLog
   └─ tick() every 60s  daily digest, reminders, weekly, monthly, maintenance
   ▼
data/db.json (+ data/photos/, data/backups/, data/sessions.json)
```

Key design points:

- **The server decides; the browser displays.**
  - Every change goes through `act()` on the server, which checks permissions and validates input.
  - The browser never writes data directly.
  - Clock times come from the server clock, never from the device.
- **One rules file.** `core.js` is the single source of truth for calculations, so dashboards (browser) and emails or payroll (server) always agree. Never copy a rule into `app.js` or `server.js`; add it to `core.js`.
- **Whole-state refresh.** Every action returns the user's full filtered state, and the browser re-renders. This is simple and fine at this scale.
  - The browser also re-fetches every 60 s, skipped while a form field has focus or on admin pages.
  - It also re-fetches when the tab becomes visible.

## 5. Data model (`data/db.json`)

```js
{
  v: 3,
  settings: {                // see defSettings() in core.js for every key and default
    org, logo, tz, start, grace, hours, defBreak, workdays:[1..5],
    locs: { India:{start,grace,tz}, Malaysia:{start,grace,tz} },
    alertRate, lateLimit, idle, depts:[], otMin, otApproval, toil,
    shifts:[{id,name,start,end,grace,hours}],
    geo:'off|record|require', offices:[{id,name,lat,lng,radius}],
    selfie:'off|ask|require', photoDays,
    leaveTypes:[{name,days|null,carry,accrue,paid,toil?}],
    mail:{newReq,decisions,lateLimit,digest,digestAt,remindStaff,missedOut,missedOutAt,weekly,weeklyAt,weeklyExtra,monthly,monthlyTo}
  },
  users:   { [uid]: {id,name,username,hash,salt,algo,role,manager,region,shift,dept,title,empId,
                     joinDate,email,phone,emergency,notes,docs:[{name,url}],lang,active,created,mustChange} },
  days:    { [uid]: { [YYYY-MM-DD]: {date,in,inMin,out,mode,note,brk,breaks:[{s,e}],geo,photo,photoFail,
                                     late,lateMin,fixedBy,fixedAt,ip} } },
  leaves:  { [uid]: { [lid]: {id,kind,from,to,part:'full|am|pm',reason,created} } },
  corr:    { [uid]: { [cid]: {id,date,in,out,reason,created} } },      // correction requests
  dec:     { [uid]: { 'lv_'+lid | 'cr_'+cid | 'ot_'+date : {status:'approved|rejected',by,at} } },
  roster:  { [uid]: { [date]: shiftId | 'off' } },                    // overrides only
  holidays:{ [id]: {id,date,name,region,type} },
  audit:   [ {at,by,action,detail} ],      // capped at 20,000
  mailLog: [ {at,to,subject,kind,status,err} ],   // capped at 2,000
  mailState:{ [jobKey]: timestamp }        // which scheduled jobs already ran
}
```

Rules:

- **Timestamps** (`in`, `out`, `at`, `created`) are **UTC milliseconds**.
- **Dates** (`date`, keys) are `YYYY-MM-DD` strings in the **employee's local time zone**. `inMin` is the minutes after local midnight.
- **Pending means no decision.** A request is pending when there is no matching `dec` entry. Decisions are kept separate from requests on purpose.
- **Missing fields get defaults.** `normalise()` in `core.js` fills defaults on load, so you can add a new setting just by adding it to `defSettings()`.
- **Old backups still restore.** `normalise()` also migrates backups from the old single-file versions. Their passwords are converted to scrypt on first sign-in (`checkPw`).
- **Writes are atomic** (write to `db.json.tmp`, then rename). Node is single-threaded, so writes never overlap.

## 6. HTTP API

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /` `/app.js` `/core.js` | none | Static files |
| `GET /healthz` | none | `{ok, users, mail}` for uptime checks |
| `GET /api/state` | optional | Signed in: full filtered state (`stateFor`). Signed out: public info (setup needed? org name, logo) |
| `POST /api/setup` | none | Creates the first admin; refused once any user exists |
| `POST /api/login` | none | Sets the `att_sid` cookie. Rate-limited: 5 failures per IP+username → 5 min lock |
| `POST /api/quick` | password in body | Kiosk clock in/out without a session. `{probe:true}` first tells the browser whether it is a clock-in (so it can take the photo/location) |
| `POST /api/logout` | session | Ends the session |
| `POST /api/act` | session | `{type, p}`: see section 7 |
| `GET /api/photo?u=&d=` | session | Clock-in photo; own photo, or the team's for managers and admins |
| `GET /api/backup` | admin | Full `db.json` download |

**Every POST must send `Content-Type: application/json` and the header `X-Att: 1`.** This is the CSRF protection: browsers cannot add custom headers to cross-site requests. Requests without it get a 403.

Replies:
- Success: `{ok:true, msg?, data?, state}`.
- User error: HTTP 400 `{error:"plain-language message"}`, which the UI shows as is.
- Unexpected failure: HTTP 500.

## 7. Actions (`POST /api/act`)

| Who | Actions |
|---|---|
| Anyone signed in | `punch`, `break`, `leaveReq`, `leaveCancel`, `corrReq`, `corrCancel`, `me` (own contact details and language), `pw` |
| Manager (own team) or admin | `decide` (`key` = `lv_…`, `cr_…`, `ot_…`), `fixOut`, `roster`, `weeklySend` |
| Admin only | `addUser`, `updUser`, `resetPw`, `profile`, `docAdd`, `docDel`, `holAdd`, `holDel`, `holImport`, `settings` (whitelisted keys only), `shiftAdd`, `shiftDel`, `leaveTypes`, `officeAdd`, `officeDel`, `testEmail`, `restore`, `wipe` |

The pattern every action follows (copy it):

```js
case 'myAction': {
  adminOnly();                                  // or: need(mgr && canManage(uid, p.uid), '…')
  need(isDate(p.date), 'Pick a valid date.');   // validate every input; messages are shown to users
  /* change D */
  audit(uid, 'Something changed', 'details');   // anything an admin may need to trace later
  save();
  return { msg: 'Saved.' };                     // optional: res, data, signout
}
```

- `need(cond, msg)` throws `UserErr`, which becomes HTTP 400 with your message. Write messages for end users, in plain language.
- Use `str(v, maxLen)` for every text input. It trims, caps the length and stops oversized text.

## 8. Permissions

- **Filtering what each user sees:**
  - `visibleIds(uid)` decides whose records a user receives.
  - `stateFor(uid)` filters by that list.
  - Users outside it are sent as `{id, name, role, active, other:true}`, so names can still be displayed.
- **Never sent to any browser:** `hash`, `salt` and `algo`, plus the `ip` on day records.
- **Admin-only fields:** `notes` (admin-only notes), `audit` and `mailLog` are stripped for everyone else.
- **Write checks:**
  - `canManage(actor, target)` is the single check for manager actions.
  - It is true for admins, or for a manager acting on a direct report who isn't themselves.
  - A sole admin may approve their own requests (`soleAdmin`).
- **Admin protections:** at least one active admin must always exist. Both `updUser` and `restore` enforce this.

**Any new field or action must be checked against this list.** Hiding something in the UI is not security. The server must refuse the action and must not send the data.

## 9. Business rules (`public/core.js`)

`makeCore({getD, now})` returns the rule functions. The server passes the real clock. The browser passes the server clock plus a correction for any drift.

| Function | Rule |
|---|---|
| `shiftFor(uid, date)` | A roster override wins, then the person's default shift, then the location's start time and grace period ("Standard"). Overnight if end < start. |
| `isWorkday(uid, date)` | A roster override wins. Otherwise the day must be one of the configured working days and not a holiday for the person's location. |
| `lateMin(rec, uid)` | Minutes after the shift start, counted only when beyond the grace period. Otherwise 0. |
| `hoursOf(rec, uid)` | (out − in) minus breaks. Uses the tracked `breaks`, otherwise `brk` minutes, otherwise `settings.defBreak`. An open record counts up to now (today and yesterday only). |
| `otRaw` / `otCounted` | Hours beyond the shift's full hours, counted only when ≥ `otMin` minutes. With `otApproval` on, only approved overtime counts. |
| `toilOf` | Work on a non-working day earns replacement leave: ≥75% of a full day earns 1 day, ≥40% earns 0.5. |
| `leaveDays` | Counts working days only. A single-day `am`/`pm` request counts 0.5. |
| `balance(uid, type, year)` | Entitlement (monthly accrual if set) + carry-forward (capped) − used. Replacement leave = earned − used. `days:null` = unlimited. |
| `dayStatus(uid, date)` | One of: future, before (joining date), present, late, off, holiday, leave, pending (today), absent. |
| `personRange(uid, from, to)` | Monthly and weekly stats used by dashboards, reports, payroll and emails. Skips days before the joining date. |
| `payrollCsv(ids, month)` | Payable days = working days + weekday holidays − unpaid leave − absent days. |

## 10. Time zones (read before touching dates)

- **Each location has its own time zone:** `settings.locs[region].tz` (India `Asia/Kolkata`, Malaysia `Asia/Kuala_Lumpur`). `settings.tz` is the main zone, used for weekly and monthly jobs.
- **Getting "today" for a person:** always `C.todayOf(uid)`. Never `new Date()` date parts. The server may run in UTC.
- **Date maths** is done on `YYYY-MM-DD` strings with UTC helpers: `kAdd`, `dow`, `monthEnd`. This avoids daylight-saving and server time zone bugs.
- **Showing a time:** use `C.hmOf(ms, uid)`, which shows it in that person's zone.
- **Local time to a timestamp:** use `util.zoned(date, minutes, tz)` (used for corrections and fixed clock-outs).

## 11. Email and scheduled jobs

- **Sending:**
  - `sendMail(to, subject, html, {kind, text, raw, attachments})` sends one email.
  - It wraps the body in the standard layout (unless `raw`) and records the result in `mailLog`.
  - Call it without `await` from actions, so a slow mail server never blocks the user.
- **Recipients:**
  - `emailOf(uid)` returns the person's address, or nothing if they are inactive or have no valid address.
  - `approversOf(uid)` returns their manager, falling back to the admins.
- **Scheduler:** `tick()` runs every 60 s.
  - Each job runs once per key through `jobOnce(key, fn)`. Run state is stored in `mailState`, so restarts do not send duplicates.
  - Each job fires only within **3 hours after** its set time, so a server that was down all day does not send stale emails late at night.

| Job key | When | Function |
|---|---|---|
| `digest:<region>:<date>` | `digestAt`, in each region's time zone | `digest()`: not in / late, to managers and admins, plus optional staff reminders |
| `missed:<region>:<date>` | `missedOutAt` | `missedOut()`: still clocked in (overnight shifts skipped) |
| `weekly:<date>` | Mondays at `weeklyAt`, main zone | `weeklyJob()`: last Mon–Sun, uses `C.weekly()` |
| `monthly:<YYYY-MM>` | 1st of the month at `weeklyAt` | `monthlyJob()`: payroll CSV attached |
| `maint:<date>` | Once a day | Deletes old photos, takes the nightly backup (keeps 30), prunes `mailState` and sessions |

To add a scheduled email, follow this pattern:

```js
if (M.myJob && inWindow(p.min, M.myJobAt)) jobOnce(`myjob:${rg}:${p.date}`, () => myJob(rg, p.date));
```

Then add the toggle and time to `defSettings().mail`, the whitelist in the `settings` action, and the Email alerts form.

## 12. Front end (`public/`)

The employee front end is plain HTML/CSS/JS, served by the server from `public/`. No framework, no build step, no CDN, no external fonts or scripts.

### File layout
| File | What it does |
|------|-------------|
| `public/index.html` | App shell: header, navigation tabs, banners, page panes. Served on `GET /`. |
| `public/css/app.css` | Mobile-first styles, light/dark themes (CSS variables, `prefers-color-scheme` + manual toggle), stacked tables on phones. |
| `public/js/core.js` | Business rules shared with the server (`makeCore`). Reused by the browser for all date/time/leave/overtime calculations. |
| `public/js/i18n.js` | Translations (`en`, `ms`, `hi`, `ta`) and the `esc()` HTML-escaping helper. `T(key)` translates; `data-i18n` binds static text. |
| `public/js/qr.js` | Self-contained QR Code renderer (ISO/IEC 18004, no library) for two-step setup. |
| `public/js/ui.js` | Shared DOM/helpers, `role="status"` messages, theming, formatting, tiny SVG sparklines, confirm dialog. |
| `public/js/api.js` | Fetch wrapper. Every POST sends `Content-Type: application/json` and header `X-Att: 1`. |
| `public/js/app.js` | Hash routing (`#home`, `#clock`, `#attendance`, `#leave`, `#shifts`, `#inbox`, `#account`, `#assistant`), shell rendering, state refresh every 60 s / on visibility / after actions (skipped while a field has focus). |
| `public/js/pages/*.js` | One module per page, each exporting `render(D, S)` and registering via `App.registerRoute(route, mod)`. |

### Pages
- `signin` — sign in (password, SSO, two-step, forgot password), quick clock-in, reset, first-run setup (signed out).
- `home` — dashboard: greeting, shift, clock button, KPI tiles, calendar, chart, leave, holiday.
- `clock` — clock in/out, breaks, location & photo checks, multi-session.
- `attendance` — history table/calendar, month summary, correction requests, overtime.
- `leave` — balances, apply with live preview, requests, calendar, holidays, replacement leave.
- `shifts` — roster, swaps, open shifts (hidden when no shifts configured).
- `inbox` — notifications, announcements.
- `account` — profile, password, two-step, sessions, devices, appearance, data download, documents.
- `assistant` — chat panel (when `state.assistant` is true).

### State and calls
- `D` holds the full filtered state from `GET /api/state`; `C` is the browser `makeCore` instance (server clock corrected). `S` holds UI state.
- `App.doAct(type, p, opts)` posts `{type, p}` to `POST /api/act`, swaps in the returned `state`, re-renders, and shows `msg`/`error`.
- `App.fetchState()` re-fetches `/api/state` and re-renders.
- If `D.mustChange` or `D.need2fa` is true, only `pw`, `me`, `tfaSetup`, `tfaEnable`, `sessionRevokeOthers`, `myData` work; the user is routed to the gate/account page.

### Translations
Static text uses `data-i18n="key"`; text built in JS uses `T(key)`. English is complete; `ms`, `hi`, `ta` cover the main labels. Missing keys fall back to English.

### Escaping
**Always** wrap user data with `esc()` (from `i18n.js` / `UI.esc`) before inserting into HTML. Never use `innerHTML` with unescaped data.

### Content Security Policy
Served with a strict CSP (`script-src 'self'`). No inline `<script>`, no `onclick="…"` attributes — attach all handlers from JS. Images/fonts are local or `data:` URLs.

### Styling
Colours are CSS variables on `:root` with dark-theme overrides. Reuse classes: `card`, `tile`, `tag t-ok|t-late|t-no|t-lv|t-hol|t-mute`, `pri|sec|ok|no` buttons, `stack` tables for the mobile card layout (each cell needs `data-l="Label"`). Tables become stacked cards on phones (`@media (max-width: 700px)`).

### How to add a page
1. Confirm the exact action payload and validation rules in the matching `lib/*.js` handler (do not invent field names).
2. Add markup to `public/index.html` (a `#p-<route>` pane) and a nav label if needed.
3. Create `public/js/pages/<route>.js` exporting `render(D, S)` (and optional handlers).
4. Register it: `App.registerRoute('<route>', <module>)` in `app.js`, and add a `TABS` entry.
5. Use `data-i18n` for static text, `T(key)` in JS, `esc()` for user data, `data-l` on table cells.
6. Test: extend `tests/e2e.js`, run `npm test` and `npm run test:browser`, check a 360 px phone view.


## 13. How to add a feature (checklist)

1. **Data:** add new settings to `defSettings()`. Fields on users or records need no schema change, but must be handled in `normalise()` if old data needs migrating.
2. **Rule:** if it's a calculation, put it in `core.js` and export it from `makeCore`.
3. **Server action:** add a `case` in `act()`. Include a permission check, validate each input with `need()`/`str()`, add an audit entry, then `save()`. Add new admin settings to the `settings` whitelist.
4. **Privacy:** check `stateFor()`. Does the new data reach only the users who may see it?
5. **UI:** markup in `index.html`, then rendering and handlers in `app.js`. Use `esc()`, add `data-l` on table cells, and add `data-i18n` for static labels.
6. **Email (optional):** call `sendMail` behind an on/off toggle in `settings.mail`.
7. **Test:** extend `tests/e2e.js`, run `npm test`, and check a phone-width view.
8. **Docs:** update `README.md` (for admins) and this file (for developers).

## 14. Security rules (do not break)

- **Passwords:**
  - Store passwords as scrypt hashes only (`setPw`), with a minimum of 8 characters.
  - Never log or return a password, except the one-time temporary password from `resetPw`.
- **Sessions:**
  - `att_sid` is HttpOnly and SameSite=Lax, and Secure behind https.
  - Sessions expire after 12 hours or after the idle timeout.
  - Deactivating a user or resetting their password ends their sessions.
- **Request checks:** keep the `X-Att` header check and the JSON-only body check.
- **Body size:** 1 MB, or 30 MB for `/api/act` (backup restore).
- **Photos:**
  - Photos must be JPEG data under ~300 KB.
  - File paths are built only from cleaned ids (`photoPath`), so never pass raw user input into a file path.
- **CSV exports:** use `csvq()`. It neutralises values starting with `= + - @` (spreadsheet formula injection).
- **Proxy headers:** set `TRUST_PROXY=1` only behind a reverse proxy you control. It makes the app trust `X-Forwarded-For/Proto`.
- **Location check:** location comes from the device, so the server can only check distance. Do not market it as proof of presence.

## 15. Testing

```bash
npm i -D playwright
```

```bash
npx playwright install chromium
```

```bash
npm test
```

`tests/run.js` starts a mail sink and a server on a temporary data folder. It then runs `tests/e2e.js`, which covers:

- Setup, adding a manager and a staff member.
- Clock in, breaks, a correction request.
- A half-day leave request, and a leave request over the balance (must be refused).
- A staff account trying an admin action (must be refused), and a request without the CSRF header (must be refused).
- A check that staff cannot see other people's data or password hashes.
- Manager approvals, roster, leave calendar, reports, payroll CSV and the weekly email.
- Quick clock-in, and a wrong password.
- Every admin page, the test email, a shift and a profile edit.
- Phone-width layout.

It fails if the page throws an error or fewer than 6 emails arrive. Screenshots and the payroll CSV are saved in the temp folder it prints.

**Before every release:** run `node --check` on the three JS files and run `npm test`.

## 16. Deploying changes

```bash
cd /opt/attendance-server && sudo docker compose up -d --build
```

- **Data is safe across updates:** `data/` is a mounted folder and is never touched by a rebuild.
- **Changing the data shape:** make `normalise()` handle old data, and download a backup first.
- **Rollback:** restore the previous code. If needed, copy a file from `data/backups/` over `data/db.json` while the app is stopped.

## 17. Known limits and next steps

| Limit | When it matters | Suggested change |
|---|---|---|
| Single JSON file, whole file rewritten on each change | Above ~300–500 staff, or more than one server | Move to SQLite (`node:sqlite` / better-sqlite3) or PostgreSQL; `D` access is concentrated in `server.js` |
| Reports only load the last ~13 months | Year-on-year reports | Add a server endpoint that returns older months on demand |
| One server process | High availability | Needs the database move first |
| Locations fixed to India and Malaysia | New country | Make `REGIONS` (server) and the location lists (HTML) come from `settings.locs` |
| No 2-factor sign-in, no single sign-on | Stricter security policies | Add TOTP, or Microsoft/Google sign-in |
| Translations cover main labels only | Full localisation | Move remaining strings into `I18N` and have a native speaker check them |
| No phone app or push notifications | Staff without email | Add a PWA manifest and service worker, or WhatsApp/SMS via a provider API |
