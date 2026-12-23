# Demo credentials and tour

The demo workspace sits alongside the live tenant. The live administrator (`yogesh31`, company **Twin Nova**) is never modified by the seeder.

**Password for every demo account:** `Demo#12345`

Open the app, sign out of any live account, and sign in with one of the usernames below. All demo people use the **Madurai** location, India time zone.

| Username | Name | Role | Use it to see |
|---|---|---|---|
| `demo.admin` | Dev Anand | Administrator | Everything: roles, security, integrations, backups, health, payroll unlock |
| `demo.hr` | Meera Krishnan | HR | People, onboarding, policies, attendance admin, month-end payroll |
| `demo.manager` | Arjun Raman | Manager | Team overview, approvals, roster, delegation, exceptions, team reports |
| `demo.employee` | Aarav Sen | Employee | Home, clock, attendance, leave, requests, shifts, inbox, account |
| `demo.riya` | Riya Nair | Employee | Approved future leave and an approved correction |
| `demo.arun` | Arun Kumar | Employee | Pending work-from-home request |
| `demo.kavya` | Kavya Iyer | Employee | Approved short leave; HR's direct report |
| `demo.sam` | Sam Fernandes | Employee | Leaver with a last working day (+21 days) and a pending correction |
| `demo.neha` | Neha Menon | Employee | New joiner, 4 of 6 onboarding tasks done, must change password |
| `demo.vikram` | Vikram Rao | Employee | New joiner, 2 of 6 onboarding tasks done, must change password |

`demo.neha` and `demo.vikram` are flagged `mustChange`: signing in asks for a new password before the workspace opens. That is intentional. If you change it, re-run the seed with `--reset` to restore the demo password.

## Things to try

1. **Employee** (`demo.employee`): clock in from Home or Time clock, then apply for casual leave for a future date. Withdraw the request from My leave.
2. **Manager** (`demo.manager`): open Approvals. There is leave from Aarav, leave from Riya, a work-from-home request from Arun and a correction from Sam. Approve one, reject one with a reason, and try **Approve selected**.
3. **HR** (`demo.hr`): open Onboarding. Neha and Vikram are on the board, Sam is under Leavers. Tick a checklist task, then open a person profile and reset two-step or a password.
4. **HR month-end**: open Month-end payroll and pick a month that has ended (for example last month). The generated overtime is already approved, so the readiness check should be clear. Prepare, check, verify and lock. Then try to edit attendance in that month as the manager: it is rejected until an administrator unlocks it.
5. **Administrator** (`demo.admin`): create a custom role, create an API key (shown once), register a kiosk, load the Data & backups page and open System health.
6. **Responsive**: use the browser's device mode at 390 px. The sidebar becomes a drawer and the bottom navigation appears.
7. **Theme**: switch light, dark and automatic under My account → Appearance.

## What the demo seeder does

`npm run demo:seed`:

- Adds the ten demo people if they are missing. Existing people are skipped, so re-running it does not overwrite profile changes.
- Adds six weeks of attendance, leave history, a pending correction, WFH and short-leave requests, rosters, announcements and notifications.
- Adds a standard onboarding checklist to Neha and Vikram and marks Sam as a leaver.
- Writes a `pre-demo-<timestamp>.json` backup to `data/backups` before saving.
- Leaves the live administrator and company data untouched.

`npm run demo:seed -- --reset` resets the demo accounts' passwords back to `Demo#12345`. Neha and Vikram still see the first-sign-in password prompt because that flow is part of the demo.

Because the seed skips existing people, re-running it will not restore onboarding checklist progress. Restore a backup if you need the original demo state.

## Removing demo data

Individual demo people can be offboarded or erased from the People directory as an administrator. There is no bulk "remove demo" command: restoring the pre-demo backup is the clean way to return to the live data, and it signs everyone out.

Demo data is intentionally realistic and should not be loaded on a production tenant without telling the people who will see it.
