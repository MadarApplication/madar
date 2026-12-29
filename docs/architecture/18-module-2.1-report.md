# 18 — Module 2.1 Report: Areas and Staff

Built 28 December 2026 on a local branch, on the development machine only. The owner approved it the same day, with D-22, D-26 and D-27.

## 1. Completed work

- A staff page for top management: add, change name, roles and areas, reset a lost authenticator, deactivate. It works on desktop and phone.
- Changes apply on the person's next request. Deactivation and reset end every open session.
- Six property types from the specification, served with the areas by `GET /reference`.

## 2. Files

| Folder | Change |
|---|---|
| `supabase` | Migration `20261228000600_staff_management.sql`; `tests/staff.test.ts` |
| `apps/api` | `modules/staff/routes.ts`; login key in `identity` and the Supabase gateway; `test/staff.test.ts`; more real Supabase tests |
| `apps/web` | `staff-directory.tsx`, page `/staff`, navigation, browser test |
| `packages` | `contracts/src/staff.ts`, seven error codes, `CheckboxGroup` |
| CI, documents | Real Supabase job; 00, 03, 05–09, 12, 14–17 |

## 3. Decisions

| Decision | Why |
|---|---|
| Each account has a random login key, changed on reset and deactivation | Our database cuts access off first, so a failure at Supabase cannot leave an old session or authenticator usable (ADR-004) |
| All staff commands wait for one lock, and nobody changes their own account | Two executives cannot remove each other, so one always remains |
| Sales and collectors need at least one area | The specification defines both roles per area |

## 4. Database

One new table, `property_types`. New columns `accounts.login_key` and `staff.version`. Five new functions for signed-in staff. `link_auth_user` now also takes the login key.

## 5. Business rules

| Rule | State |
|---|---|
| BR-62 staff screen: add, role, area, deactivate | Working |
| BR-62 hand-over before deactivation | **Partial.** The gate exists and refuses, but requests (2.7) and deals (3.1) do not exist yet |
| BR-02, D-11 a number is a customer or an employee | Working when staff are added, also in a race |
| BR-68 second factor | Recovery added |
| BR-72 collector per area | Area required. Limits on properties come in 2.4 |

## 6. Checks

| Check | Result |
|---|---|
| Real Supabase, including 20 rounds each of two races | 15 passed |
| Database on embedded PostgreSQL | 48 passed |
| API, including every endpoint with every role | 36 passed |
| Contracts, messages, contrast | 23, 3 and 26 passed |
| Browser, desktop and phone | 12 passed |
| Rules broken on purpose | 12 on the embedded database: 9 caught at first, all 12 after three tests were strengthened. Removing the lock on the real one: caught |

**Not run:** the new CI job, a screen reader, real phones, Safari and Firefox.

## 7. Known limits

- A deactivated account cannot be reopened, and a work number cannot change (D-27). *Both work since UI-1.*
- The list of areas changes by migration in R1. The settings screen is R3.
- The person is not told by message that their login was reset. Messaging arrives in 2.3.

## 8. Security

- After a reset, whoever holds the work SIM can add the new authenticator. The screen tells the executive to confirm the request first.
- If Supabase fails to delete an old login, it stays there unused and only the log says so. A clean-up job can follow in 2.3.
- The audit log says that a name changed, but not the names, because it can never be erased.

## 9. Remaining

1. ~~Reopening an account and changing a work number (D-27, approved).~~ Done with UI-1.
2. A first run of the new CI job.

## 10. Recommended next step

After approval, module 2.2: documents and scanning. It needs D-22, the scanning method. Phase 1 already showed that the recommended one works locally.
