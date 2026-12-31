# 35 — Phase 5A, the local part: readiness for R1

Built on 31 December 2026 on the development machine and CI only. Nothing was deployed and no hosted database was touched. **This does not pass the release gate and the system is not ready to launch.** **Approved by the owner on 31 December 2026** as the local part of 5A.

## 1. Completed work

- A security review of the whole project, with its fixes ([09](09-security-threat-model.md), last section).
- Home screens by role, and the protections screen.
- A rehearsal of a database dump and restore, in CI on every change.
- Largest Contentful Paint of the public pages on simulated 4G, in CI on every change.
- A failed browser run in CI now keeps its traces for seven days.

## 2. Files

`supabase/migrations/20261231000700_home_and_protections.sql`, `packages/contracts/src/home.ts`, `apps/api/src/modules/reports/routes.ts`, `apps/web/app/components/home-blocks.tsx` and `protection-list.tsx`, `apps/web/app/staff/(workspace)/protections/`, `scripts/restore-rehearsal.sh`, `.github/workflows/ci.yml`, and their tests. Screens with demo data: [manager](module-5a/home-manager.png), [its map](module-5a/home-manager-map.png), [on a phone](module-5a/home-manager-phone.png), [coordinator](module-5a/home-coordinator.png), [finance](module-5a/home-finance.png), [protections](module-5a/protections.png), [on a phone](module-5a/protections-phone.png).

## 3. Architecture decisions

- The database chooses the home blocks by role, so a screen cannot show more than the person may see.
- The protections list leads to the request, where the decision on prior knowledge already is.
- The restore is compared by rows per table, privileges, row level security, functions, policies, triggers and constraints.

## 4. Database changes

One migration adding two read functions, `api.home` and `api.list_protections`. No table changed. Not applied to any hosted database.

## 5. Business rules

No rule added or changed. The screens show rules already built: BR-50, BR-51, BR-70.

## 6. Tests and results

| Check | Result |
|---|---|
| Type check, lint, format, build, bundle limit | Pass |
| Messaging, contracts, UI, database, web, API | 25, 36, 122, 222, 35, 94 pass |
| Browser journeys in CI | 45 pass |
| Restore rehearsal in CI | Identical: 116 row counts, 100 tables, 284 functions, 3 policies, 77 triggers, 545 constraints |
| LCP in CI, home / listings / one listing | 876 / 876 / 924 ms (limit 2,500) |
| LCP on the development machine | 2,064 / 1,796 / 1,380 ms |

One run of `main` failed on a browser test: on the phone size, the focus did not return to its button after a window closed. It was a real fault. A second Escape pressed before the focus had come back left the question window with nothing to return to, and it then moved the focus to the page title, away from the button. Fixed in `packages/ui/src/lib/focus.ts`, and the browser test now drives that case.

A later run of `main` hung on an authenticator code. That fault was in the tests: their imitation of the login service accepted only the current 30-second step, where the real one also accepts the step before and after. Fixed.

## 7. Known limitations

- The restore proves that our schema and data survive a dump and restore of a local Supabase. It does not prove that a hosted backup restores, does not cover files in Storage, and does not check contract hashes ([13](13-cloudflare-deployment.md) §7).
- The rehearsal restores into the same database server, where every role already exists. A dump does not carry roles, so it does not show that a restore into an empty project would work.
- LCP is a laboratory figure with little data and no distance to a real server.
- The owner's consent message carries the whole text built from the current policy, but no link to full terms (BR-69): there is no approved terms text to link to (L-04).
- Home screens differ from the design as listed in [12](12-ui-ux-architecture.md) §4.

## 8. Remaining work before R1 can launch

| Item | Needs |
|---|---|
| Role verification (BR-04) and company entity (BR-01), both R1, **not built** | A decision to build |
| Turnstile, scheduled audit sealing, data export and anonymising, remaining monitoring controls | A decision to build |
| Routine dependency updates | Approval to download |
| Independent security review | A person who did not build it |
| Restore of a hosted backup, with Storage and contract hashes | Hosted projects |
| Real messaging, staging, production, domain | Accounts and the owner's approval |
| Legal wording and questions L-01 to L-08; VAT rate and D-86 | Lawyer, accountant |

## 9. Open decisions

D-07, D-13, D-18, D-44, D-86.

## 10. Recommended next step

Approve the local part of 5A. Then decide whether to build BR-04 and BR-01 and the missing protections of §8 before any hosted environment.
