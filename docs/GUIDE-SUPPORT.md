# Support runbook

Day-to-day operations for whoever supports Faithandlife People. Prefer the interface over editing `data/db.json`; every action in the app is audited and validated, direct file edits are not.

Keep this open during an incident, record the time, the affected username, the screen and the exact message, and check the audit trail before changing anything.

## 0. First checks

1. Is the service up? `GET /healthz` should return `{"ok":true}`.
2. Is everyone affected or one person? Check the sign-in screen in another browser and, if possible, another network.
3. Note the exact error text. "Wrong username or password" is a credentials problem; "Too many attempts" is throttling; a blank screen is usually a frontend cache or console error.
4. Check disk space and that `data/db.json` is writable. A full disk stops saves.
5. Take a backup (Admin → Data & backups → Download backup) before a risky change.

## 1. Locked out after wrong passwords

Sign-in throttling is in memory and keyed by IP address and username. The default is 5 failed attempts in 5 minutes; both values are under **Security → Password policy** (`lockAfter`, `lockMinutes`).

**Wait it out.** The lock clears by itself after the lock window. If several people are locked behind the same office NAT address, wait for the window or restart the service: restarting clears the in-memory attempt counters and active sessions stay valid (sessions are stored on disk, hashed).

**If the person forgot the password**, reset it instead of waiting:

1. Open **People**, search the person, open the profile.
2. **Reset password**.
   - If email is configured (`mailReady` is true), choose to send a reset link. The link is single-use and expires.
   - If email is not configured, the app creates a temporary password. Give it to the person through a different channel from the username, and ask them to sign in and choose a new password.
3. Resetting a password signs the person out everywhere. The account is flagged `mustChange`, so the new password must be replaced at the next sign-in.

Only a full administrator can reset an administrator's password. A manager or HR user cannot act on an administrator record.

## 2. Lost authenticator (two-step sign-in)

1. Verify the person's identity using your normal process; do not accept a chat message alone.
2. Open the profile and choose **Reset two-step**.
3. The reset removes the secret and recovery codes and signs the person out everywhere. They sign in with their password and set up the authenticator again.
4. If they still have a recovery code, they can use it at the sign-in prompt instead; each code works once.

Only a full administrator can reset an administrator's two-step sign-in. If the only administrator is locked out, use the recovery codes; if those are lost too, use the documented break-glass procedure: stop the service, remove only the `tfa` and `tfaPending` fields for that administrator in a copy of `db.json`, keep a backup, and restart. Treat this as a security incident and rotate credentials afterwards.

Do not disable `twoFactor` globally just to let one person in.

## 3. "I'm signed in somewhere else" / lost or stolen device

1. The person can open **My account → Sessions and devices** and use **Sign out other devices**.
2. HR can block a registered device on the person's profile. A blocked device is rejected at the next check.
3. For a stolen phone with an authenticator, reset two-step (section 2) and sign out all sessions.
4. For a lost kiosk tablet, remove the kiosk under **Integrations → Kiosks**, or block it in Security.

Sessions expire automatically after the configured maximum lifetime and are pruned. `data/sessions.json` stores only hashes; deleting it signs everyone out.

## 4. Missed clock-out or wrong attendance

1. The employee asks for a correction from **My attendance**. The manager approves it and the original record stays in history.
2. For a same-day fix, a manager with `attendance.edit` can use **Fix clock-out** on Team overview or **Attendance administration**.
3. If the day belongs to a **locked** month, edits are rejected. Unlock the month first (section 6), make the change, then verify and lock it again.

Never edit attendance by hand in `db.json`: balances, overtime, late marks and the frozen payroll snapshot will disagree.

## 5. Leave balance looks wrong

- A balance changes only when leave is approved, or when an approved leave is revoked/cancelled by HR with the balance restored.
- A pending, rejected or withdrawn request does not change the balance.
- Check **Leave administration → Balances** for the person, the leave type, the year and the carry-forward. Check **Policies → Leave types** for the entitlement and accrual rules.
- If a person joined mid-year, pro-rating and the joining date explain most differences. Check the joining date on the profile first.
- If an approved leave was recorded on the wrong type, revoke it with a reason and record it again on the correct type; do not delete records.

## 6. Unlock a finalized (locked) month

Only an administrator with `payroll.unlock` can do this. HR cannot by default.

1. Confirm why the change is needed and who approved it. Unlocking is recorded in the audit trail.
2. Open **Month-end payroll**, select the month, choose **Unlock** and give a reason. The state returns to prepared and the frozen export is retained for history.
3. Make the correction through the normal attendance, leave or approval screen.
4. **Verify** the month again and **Finalize and lock**. The new snapshot becomes the current one.

A locked month blocks attendance, leave and overtime edits for every role. Do not unlock a month that has already been sent to payroll without telling payroll.

## 7. Email is not being sent

1. Check **Integrations → Email** and press **Send test email**. The app returns a clear message when SMTP is missing; a 400 response is expected in that case.
2. Required environment variables: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Restart after changing `.env`.
3. Check **System health** for failed deliveries and the mail log. Check spam and the sending domain's SPF/DKIM.
4. The Inbox still works without email. Invitations and reset links must be delivered another way (temporary password shown once to the administrator).

## 8. Backup and restore

**Backups:** nightly copies are written to `DATA_DIR/backups` as `db-YYYY-MM-DD.json` and pruned by the configured retention. Admin → Data & backups also downloads a full JSON snapshot. Copy backups off the host regularly; a backup on the same disk is not a disaster plan.

**Restore:**

1. Take a fresh encrypted backup first (`Admin → Backup and system health → Run maintenance` or `Download SQLite (.db)`).
2. Browser restore: **Backup and system health** → Restore, choose a `.json` backup (decrypt `.json.enc` offline first using `scripts/decrypt-backup.js`), and type `RESTORE`.
3. Full SQLite + uploaded files restore (CLI): stop the app service, run `node scripts/restore-sqlite-backup.js <backup.db.enc>`, then restart the service.
4. Both restore procedures validate database integrity and admin accounts, write an encrypted `before-*-restore-*.db.enc` safety copy, replace the database, and sign everyone out.
5. Local backups inside `DATA_DIR/backups/` are **not** off-server backups. Copy `DATA_DIR/backups/*.enc` and `files-*` (and/or disk snapshots) to separate off-site storage regularly.

### Protecting and Rotating `BACKUP_PASSPHRASE`

- Store `BACKUP_PASSPHRASE` only in `.env` (with restricted OS permissions) or your hosting provider's secret store; never commit it to source control or store it next to backup files.
- **Rotation procedure:**
  1. Generate a new 32+ character random passphrase and keep the **old** passphrase recorded securely in your password vault until all backups encrypted with the old key have expired (30 days).
  2. Update `BACKUP_PASSPHRASE` in `.env` / hosting secrets and restart the service.
  3. Trigger **Run maintenance** (or verify nightly run) and confirm the new `db-YYYY-MM-DD.db.enc` / `.json.enc` files decrypt/restore cleanly with the new passphrase before retiring the old passphrase.

**Erase everything** requires typing `ERASE`, writes an encrypted safety backup and removes all data. There is no undo beyond the safety file. Do not use it to "clean up" demo accounts; offboard or delete individual people instead.

## 9. Onboarding, offboarding and departures

- **New joiner:** People → Add person. If email is configured, the invite is sent; otherwise show the temporary password once. Their onboarding checklist comes from the chosen template.
- **Leaver:** open the profile → **Offboard**, set the last working day and reason, and choose who takes over direct reports. Sessions are revoked. Attendance history is preserved.
- **Erase personal data** is different from offboarding: it removes name, contact details, documents and photos while keeping de-identified counts. Use only on a verified erasure request and take a backup first.

A re-run of `npm run demo:seed` is additive: it skips existing people and does not restore checklist progress. Do not run it on production.

## 10. Server and upgrade procedure

1. Announce the window; ask people to finish approvals.
2. Download a backup and copy `DB_PATH` (`attendance.db` or encrypted `.db.enc` backup) plus `DATA_DIR` (`photos/`, `certs/`, `backups/`) to another host.
3. Deploy the new files. Static frontend changes need no restart; backend changes need `npm start` / the service restart.
4. Run `npm test`, `npm run test:ops`, and `npm run test:db` against isolated temp storage first. Watch the service log for startup errors.
5. Sign in as each role, open Home, clock, leave, approvals, month-end and one admin screen.
6. If something is wrong, stop the service, restore from the verified `.db.enc` backup (`node scripts/restore-sqlite-backup.js ...`), and start it again. Restoring the database signs everyone out.

`GET /healthz` is a cheap uptime check. Do not expose `DATA_DIR` or `DB_PATH` through the web server. Use TLS and restrict the admin interface by network where possible.

## 11. Known limitations

- Payroll is attendance-based inputs, not a salary engine. There are no salaries, deductions, statutory contributions or payslips. Month-end uses the calendar month; there is no separate payroll cutoff.
- Single Node process with SQLite WAL (`better-sqlite3`). Keep one writer instance and never run multiple replicas against the same `DB_PATH` / `DATA_DIR`.
- English is the complete interface language. Malay and Hindi are near-complete; Tamil is partial and falls back to English per key.
- SSO and SMTP are environment-configured. Secrets are not stored in the database.
- There is no in-app log viewer for server stdout; use the host service logs.
- Two-step lockout recovery requires either recovery codes or the documented break-glass file edit.

## 12. Information to collect before escalating

- Username(s), role, location, local time and time zone of the incident.
- Exact screen and message, plus a screenshot if possible.
- Browser and device, and whether other people are affected.
- Recent changes: deploy, restore, role change, policy change or payroll lock.
- The relevant audit entries and the server log lines around the incident time.
- Whether a backup exists from before the incident.
