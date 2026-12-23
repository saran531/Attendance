# Employee Pages: Build Specification

Audience: the developer building the employee front end for `D:\attendance-server`.
Checked against: `server.js`, `lib/work.js`, `lib/account.js`, `lib/perms.js`, `lib/auth.js`, `legacy-ui/index.html`, `DEVELOPER.md`.

---

## 1. Current state (verified)

| Item | Finding |
|---|---|
| Server serves the UI from | `public/index.html` (`server.js`, static route, `PUB = ./public`) |
| `public/index.html` | **Missing** |
| `public/js/` and `public/css/` | **Empty** |
| `public/core.js` | Present (shared business rules, loaded by server and browser) |
| `legacy-ui/index.html` + `app.js` | Present (about 130 KB). The old front end, with employee pages, but it predates the current backend |
| Back end employee actions | **Present** (clock, leave, corrections, swaps, open shifts, notifications, 2-step, sessions, own-data export) |

Result: with the current folders, opening the app returns 404. **There are no served employee pages. They need to be built**, using `legacy-ui` as a visual and functional reference and the back end below as the contract.

The legacy UI already had: Dashboard, Clock in/out (with corrections and history), Leave, My account. It lacks: shift swaps, open shifts, notifications and announcements, two-step sign-in, active sessions, device status, personal data download, and the assistant. Build those in the new version.

---

## 2. Technical constraints (from `server.js`, do not break)

- Files: `public/index.html`, `public/css/app.css`, `public/js/app.js` (split into modules if you like).
- **CSP:** `script-src 'self'`. No inline `<script>`, no `onclick=""`, no CDNs. `style-src` allows inline styles. Fonts and images must be local or `data:`.
- **Camera and location** are allowed for `self` only, and need HTTPS (or `localhost`).
- **Every POST** needs `Content-Type: application/json` and header `X-Att: 1`.
- Always escape user data (`esc()`) before putting it in HTML.
- Reuse `public/core.js` for all calculations. Never copy a rule into the UI.
- Time comes from the server (`state.now`). Do not use the device clock for records.
- Mobile first, light and dark themes, tables become stacked cards on phones, and strings need `data-i18n` (en, ms, hi, ta).

---

## 3. API contract the pages use

| Call | Purpose |
|---|---|
| `GET /api/state` | Signed out: `{auth:false, setup, org, logo, sso, canReset, selfie, geo}`. Signed in: full state filtered to the caller (`me`, `users`, `days`, `leaves`, `corr`, `reqs`, `dec`, `roster`, `holidays`, `settings`, `perms`, `scope`, `notes`, `unread`, `announce`, `swaps`, `openShifts`, `sessions`, `tfa`, `need2fa`, `mustChange`, `assistant`) |
| `POST /api/login`, `/api/logout`, `/api/quick` | Sign in, sign out, kiosk punch (`{probe:true}` first) |
| `POST /api/act {type, p}` | One action, returns fresh state |
| `GET /api/photo?u=&d=` | Own clock-in photo |
| SSO | Redirect flow via the SSO module when `state.sso` is set; callback is `/api/sso/callback` |

Action names found in the code for employees:

| Area | Actions |
|---|---|
| Clock | `punch`, `break` |
| Leave | `leaveReq`, `leaveCancel` |
| Corrections | `corrReq`, `corrCancel` |
| Swaps | `swapReq`, `swapAnswer`, `swapCancel` |
| Open shifts | `openClaim`, `openWithdraw` |
| Account | `me`, `pw`, `tfaSetup`, `tfaEnable`, `tfaDisable`, `sessionRevoke`, `sessionRevokeOthers`, `myData` |
| Inbox | `notifRead`, `notifClear` |

Gate rules you must handle (`server.js`): if `mustChange` is true, only `pw`, `me`, `tfaSetup`, `tfaEnable`, `sessionRevokeOthers`, `myData` work. If `need2fa` is true, the same list applies until two-step is set up.

To confirm before coding: the `punch` payload (`mode`, `note`, `brk`, `geo`, `photo`, `req`), the `break` payload, the `leaveReq` payload (`kind`, `from`, `to`, `part`, `reason`, attachment), the generic `reqs` collection (type of requests it holds), and the in-app assistant action. Read `lib/work.js` and `lib/assistant.js` for these.

---

## 4. Page inventory

| # | Page | Route / tab | Priority |
|---|---|---|---|
| 0 | App shell (header, nav, banners) | all | Must |
| 1 | Sign in, quick clock, reset, setup | signed out | Must |
| 2 | Home (dashboard) | `#home` | Must |
| 3 | Clock (today) | `#clock` | Must |
| 4 | My attendance (history and calendar) | `#attendance` | Must |
| 5 | Leave | `#leave` | Must |
| 6 | Shifts (roster, swaps, open shifts) | `#shifts` | Must (only shown when shifts or roster are used) |
| 7 | Inbox (notifications and announcements) | `#inbox` | Must |
| 8 | My account | `#account` | Must |
| 9 | Assistant | `#assistant` | Optional |

---

## 5. Page details

### 0. App shell
- **Header:** logo and organisation name, notification bell with unread count (`state.unread`), theme toggle (auto / light / dark), language selector, avatar, name, role chip, sign out.
- **Navigation:** bottom tab bar on phones, top tabs on desktop. Show Team and Admin tabs only if the person's permissions allow (out of scope for this spec).
- **Banners** (stacked, dismissible only when informational):
  - Temporary password: link to My account → Password. Blocks other actions until changed.
  - Two-step required (`need2fa`): link to My account → Two-step.
  - Active announcements (title, text, end date).
  - Offline or session-expired state with a "Sign in again" button.
- **Behaviour:** re-fetch state every 60 s, when the tab becomes visible, and after every action. Skip the refresh while a form field has focus.

### 1. Sign in (signed out)
- Tabs: **Sign in** and **Quick clock in / out**.
- Sign-in form: username, password, show/hide password, language selector, "Forgot password?" (only if `canReset`), "Sign in with {SSO name}" (only if `sso`).
- Two-step: after valid password, ask for the 6-digit code, with "Use a recovery code".
- Quick mode (shared tablet): username, password, working-from select. Call `/api/quick {probe:true}` first. If it would be a clock-in, collect photo and location as required, then send. Show a clear success screen ("Ravi clocked in at 09:02") that resets after 5 s.
- Reset page (`?reset=token`): new password and confirm, with password rules from settings (`pwMin`, `pwComplex`).
- First-run setup (only when `setup` is true): organisation, admin name, username, password, email, main location.
- Errors: wrong password, locked account (5 min after 5 failures), inactive account. Show plain-language messages from the server.

### 2. Home (dashboard)
- Greeting, today's shift (name, start, end) and a primary button that is Clock in or Clock out depending on state.
- Alert strip: not clocked in yet and past shift start; open shift with no clock-out; pending items needing attention (swap to answer).
- KPI tiles for the current month: days present, late count (with the limit, for example "3 of 5"), absent days, average hours, overtime hours, leave taken.
- Month calendar with status colours: on time, late, leave, holiday, absent, off, pending. Tap a day to see in/out, hours, mode, note.
- Clock-in time chart for the last 30 days.
- Cards: next public holiday, my leave (balances and pending), this week (bars per day).
- Print / PDF of the month.

### 3. Clock (today)
- **Live clock** from server time (use `state.now` plus elapsed time, resync on each fetch). Show date and time zone name of the person's location.
- **State pill:** Not clocked in, Working (since 09:02), On break (since 12:30), Clocked out, On leave, Holiday, Day off.
- **Controls:** working-from select (Office, Work from home, Client site), note (120 chars), break minutes (only when not using the break button), big Clock in / Clock out button, Start / End break button.
- **Checks before punching** (driven by `settings`):
  - Location (`geo`: `off`, `record`, `require`): request browser location, show distance to the nearest office, block with the server message if too far and mode is Office.
  - Photo (`selfie`: `off`, `ask`, `require`): camera preview (mirrored), capture JPEG under about 300 KB, retry, skip when optional.
  - Office network (`ipMode`) and approved device (`deviceMode`): show the server's blocked message and what to do.
  - Multiple sessions per day (`multiPunch`): show each session and total.
- **After punching:** confirmation toast with time and hours; undo is not allowed (use a correction).
- **Today panel:** in time, break total, hours so far, lateness ("12 min late"), geo result, photo thumbnail.
- **This week:** bars per day, totals, shift note.
- **Empty and error states:** location denied, camera denied, no network (queue is not allowed; show "Try again when online").

### 4. My attendance
- **Month selector** (previous, next, picker) with a table: date, status tag, in, out, breaks, hours, overtime, mode and note, and a photo thumbnail where present.
- **Calendar view** toggle that reuses the dashboard calendar.
- **Summary** for the month: working days, present, late, absent, leave, holidays, total hours, overtime (counted and pending approval).
- **Correction request form** (forgot to clock in or out): date, in time, out time (optional), reason. Validate that the date is not in the future and not before joining.
- **My correction requests** table: date, in, out, status (pending, approved, rejected), decided by and when, Cancel for pending.
- **Overtime:** show each day's overtime with status (pending, approved, rejected) when approval is on.
- **Export:** Print / PDF of the month.

### 5. Leave
- **Balances:** one card per leave type (annual, sick, replacement and so on) showing entitlement, carried forward, used, pending, remaining. Unlimited types show "No limit".
- **Apply form:** type, from, to, part (full, morning, afternoon, only for a single day), reason, certificate upload where the type needs it (see `certPath` in `lib/work.js`). Live preview: "3 working days, balance after: 11". Block and explain when over balance, overlapping an existing request, or in the past beyond policy.
- **My requests** table: type, dates, days, status, decided by, Cancel while pending, Withdraw after approval if allowed.
- **Leave calendar:** my leave and public holidays for my location; optionally teammates on leave (names only, if policy allows).
- **Holiday list:** the year's public holidays for my location, with the next one highlighted.
- **Replacement leave:** show days earned from working on days off and how to use them.

### 6. Shifts
- **My roster:** next 4 weeks, one row per day with shift name and time, day-off badges, holidays, leave.
- **Swap shifts:**
  - Request: date (next 60 days), colleague, note. The server checks both people are on different shifts and expressible shifts.
  - Incoming requests: Accept or Decline.
  - Outgoing requests: status (asked, accepted, declined, approved, rejected, cancelled) and Cancel.
- **Open shifts:** list for my location (date, shift, slots left). Claim, Withdraw, status of my claims (waiting for manager, assigned).
- Hide the page when the organisation has no shifts configured.

### 7. Inbox
- **Notifications:** list newest first with kind icon (approval, swap, shift, announcement, system), title, body, time, unread dot. Tap opens the related item. Mark one read, Mark all read, Clear all.
- **Announcements:** current announcements for my department and location, with date posted and expiry.
- Live unread count in the header.

### 8. My account
- **Profile:** name, username, employee ID, department, title, location, shift, manager, join date (read only). Editable: email, phone, emergency contact, preferred language (`me` action).
- **Password:** current, new, confirm, rule hints. Success message that other devices were signed out.
- **Two-step sign-in:** status. Setup shows secret and QR (render the `otpauth://` URI), asks for a 6-digit code, then shows recovery codes **once** with copy and download. Disable requires password (blocked when the organisation requires it).
- **Sessions:** list of signed-in devices (browser, IP, last seen, this device marked). Sign out one or all others.
- **Registered devices:** status (approved, pending, blocked) when device approval is on.
- **Appearance:** theme and language.
- **My data:** "Download my data" (JSON from `myData`) with a short explanation of what it includes.
- **Documents:** list of HR documents attached to my profile (read only links).

### 9. Assistant (optional)
- Chat panel, "Ask about your leave balance, hours, who is on leave" with suggested prompts.
- Backend: `state.assistant` is true when enabled. Confirm the endpoint in `lib/assistant.js` before building.

---

## 6. Cross-cutting requirements

| Area | Requirement |
|---|---|
| Accessibility | Labels on all inputs, focus states, 44 px touch targets, status not by colour alone, `role="status"` for messages, keyboard-operable dialogs |
| Responsive | 360 px phone to wide desktop, no horizontal page scroll, stacked tables with `data-l` labels |
| Performance | No framework needed; render per pane; avoid full re-render while typing |
| Security | Escape everything, never store tokens in JS, rely on HttpOnly cookie, respect CSP |
| Localisation | `I18N` object for en, ms, hi, ta; dates and times formatted in the person's time zone using `core.js` helpers |
| Empty / loading / error | Every list has an empty state; every action disables its button while pending and shows the server message |
| Print | Clean print stylesheet for the monthly report |

---

## 7. Suggested build order

1. **Shell and sign-in** (pages 0 and 1) so you can log in and see state.
2. **Clock page** (3) with server time, break, mode, note. Add location and photo checks next.
3. **Home** (2) and **My attendance** (4) using `core.js` for status, hours and overtime.
4. **Leave** (5).
5. **My account** (8): password first, then two-step, sessions, data download.
6. **Inbox** (7).
7. **Shifts** (6).
8. Polish: dark mode, translations, print, accessibility pass, then the assistant (9).

Tests: extend `tests/e2e.js` (`npm run test:browser`) for sign-in, clock in/out, a correction, a leave request over balance (must be refused), password change, and a phone-width screenshot.

---

## 8. Definition of done (employee side)

- An employee can sign in (password, SSO, two-step), clock in and out with the configured checks, and see the result immediately.
- They can see their month, fix mistakes through a correction, apply for leave with correct balances, handle shift swaps and open shifts, read notifications, and manage their own security and data.
- They never see another person's data (verify through `/api/state`), and all pages work on a phone.
