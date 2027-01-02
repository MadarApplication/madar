# Module 4.5: site access for viewings and its log (BR-31)

Built on 2 January 2027 on the branch `feat/site-access`, on the development machine. The fifth module of R2. **Launch still waits for R1** (C-49). Approved on 2 January 2027 with D-143 to D-148.

## 1. Completed work

- An owner names who opens each property for viewings, with the days, hours and last day, and stops or resumes it at once (D-146).
- The permission is separate from marketing: a stop changes no listing and no agreement.
- A viewing time outside it cannot be set, moved to, offered or chosen (D-144).
- Attendance outside it needs a written special permission (D-145).
- The owner reads the log of use, without the client's identity (BR-21).
- Fixed from 4.4: erasure left the text of decided objections and withdrawn claims behind (D-148).

## 2. Screens, with demo data

| Screen | File |
|---|---|
| Owner: setting the permission | [owner-access-form-phone](module-4.5/owner-access-form-phone.png) |
| Owner: the permission and its log | [owner-access-log-phone](module-4.5/owner-access-log-phone.png) |
| Staff: a viewing outside the hours | [staff-site-access](module-4.5/staff-site-access.png) |

## 3. Database changes

One migration, `20270103000500_site_access.sql`, forward only: two tables ([06](06-database.md)). Scheduling, offering, choosing, changing, attendance, the lead's viewings, the person's export and anonymisation were redefined.

## 4. Security

- Row level security is enabled and forced on both tables; they are reached only through functions.
- Another owner, or a former one, cannot set or read a permission.
- The number of the person who opens the property reaches only the owner and the staff who set or attend the viewing.
- A refusal for site access spends none of the three tries of the attendance code.
- The owner routes answer 404 while the portals are switched off.

## 5. Tests

Run on the development machine: database, API and web tests, the type check, the linter, the build and bundle check, and the browser runs. The journey against a real Supabase stack runs in CI only, because Docker is off on this machine.

## 6. Open, and what is not done

- D-143 to D-148 are approved.
- One person and one window for each property; no separate hours for different days or for parts.
- The person who opens the property receives no message.
- A visit by someone other than a client with a viewing is not recorded: the system has no such event.
