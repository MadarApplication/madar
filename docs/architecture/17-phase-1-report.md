# 17 — Phase 1 Report: Foundation

Built 28 December 2026, **on the development machine only**. No cloud resource was created or changed, and nothing was deployed. The owner approved it the same day and authorised module 2.1, local only.

## 1. Completed work

| Exit criterion | State |
|---|---|
| A staff member logs in with two factors and sees navigation for their role | **Met**, in a browser, against a real local Supabase |
| The owner approves the showcase page | **Met.** `/design` and `/design/home` on the staff site; see the [README](../../README.md) |

| Spike | Result |
|---|---|
| vinext (ADR-002) | Adopted. `next/font` failed its gate and is replaced by our own font files |
| Refusal with audit, row security through functions (ADR-003) | Works |
| Session creation (ADR-004) | Option A works |
| Scan container (ADR-011) | Works locally. Not tried on Cloudflare |

Login was built before its spike was proven, which is not the order in the roadmap. Memory on the machine did not allow a real Supabase at first. The spike then passed without changing the design.

## 2. Files

| Folder | Contents |
|---|---|
| `supabase` | 5 migrations, local settings, demo privacy text, database tests |
| `apps/api` | API: login, sessions, second factor, profile, areas, texts |
| `apps/web` | Public site, staff site, design pages, browser tests |
| `packages` | Shared schemas and permissions, message texts, design system |
| Root | Lint, types, formatting, CI workflow, public file check, README |
| `docs/architecture` | Results and changes in 00, 03, 04, 05, 06, 08, 09, 10, 11, 13, 14, 16, and this report |

## 3. Architecture decisions changed since Phase 0

| Change | Why | Where |
|---|---|---|
| Audit rows are sealed in batches, not chained one by one | A chain on insert makes all audited work wait in one line and can deadlock | ADR-010 |
| Visitor addresses are forwarded to Supabase | Its login limits are per address, and all our calls come from the server | ADR-004 |
| Limit on authenticator guesses per person | Supabase has none | ADR-004 |
| `POST /staff/session/totp/setup`, `GET /content/{kind}/current` | Needed by the login screens | 08 |
| No `packages/config`; `apps/worker` arrives in 2.3 | Both would be empty | ADR-001 |
| Illustrations stand in for missing photographs; larger home page headline | The owner asked for a more professional design | 11, D-25 |

## 4. Database

19 tables in the private schema `app`: accounts and staff, areas, policy and texts, codes and attempts, audit and its seals, outbox, reference numbers. Every table has forced row security. All five migrations ran from zero on a real Supabase. `idempotency_keys` and `job_runs` arrive with their first use.

## 5. Business rules

| State | Rules |
|---|---|
| Working | BR-02 (staff and customer logins never mix), BR-03, BR-15 (codes), BR-68 (second factor) |
| Database part only | BR-37 (audit), BR-42 (settled rules cannot become settings), BR-64 (consent before any contact), BR-66 (limits and budget; the alert has no recipient yet) |
| Permissions defined, nothing to protect yet | BR-72 (collector) |
| Shown in the design, not enforced | BR-08, 09, 30, 39, 40, 47 |

## 6. Checks

| Check | Result |
|---|---|
| Real Supabase: login, second factor, access around our API, races | 10 passed |
| Database on embedded PostgreSQL | 34 passed |
| API in Node, and in the Workers runtime | 27 and 2 passed |
| Contracts, messages, colour contrast | 23, 3 and 26 passed |
| Browser: login, roles, content policy, accessibility, server rendering, phone and desktop | 11 passed |
| Rules broken on purpose | 19 on the embedded database: 17 caught at first, all 19 after two tests were strengthened. 3 lock removals on the real one: all caught |
| Loading on simulated 4G with a slow phone, server on the same machine | Largest paint 0.8 to 1.2 s; layout shift 0.004 |
| Lint, types, formatting, build, `next build`, public files | Clean |
| Known vulnerabilities | 1 moderate, in a ZIP reader (`fflate`) inside vinext's image tool, which we do not use. No fix from vinext yet |

**Not run:** the CI workflow (it passed later the same day, after the repository was created), address forwarding on a cloud project, a screen reader, real phones, Safari and Firefox.

## 7. Known limits

- No screen resets a lost authenticator. Until 2.1 it needs a database administrator.
- No job yet seals the audit log or removes old codes. Scheduled jobs arrive in 2.3.
- The logo is set in type until the owner supplies a file. The privacy text is a placeholder (L-04).
- The home page design has invented listings, and its search does nothing.

## 8. Security

- **Turnstile is not built.** It is required before the public site opens (T-09, T-11).
- The latest audit seal is not yet exported outside the database, so an administrator could rebuild the whole chain.
- Each cloud project needs the same switches as `supabase/config.toml`, and "IP address forwarding".
- `pnpm build` copies the local settings file into `dist/madar_api`. `dist` is ignored by Git and must never be shared.
- An unknown number on the staff login gets the same answer as a real one, so the page does not reveal who works at Madar.
- Staff phone numbers are stored without a consent record, because the basis is employment. The lawyer should confirm this.

## 9. Remaining before module 2.1

1. ~~The owner's verdict on the design, D-24 and D-25.~~ Approved 28 December 2026.
2. ~~A remote repository, so that CI runs.~~ Done after approval: a private GitHub repository, and the first CI run passed. The real Supabase suite was added to CI in 2.1.

## 10. Recommended next step

Start module 2.1: areas and staff management, including resetting a lost authenticator.
