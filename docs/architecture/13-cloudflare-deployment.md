# 13 — Cloudflare Deployment Strategy

No Cloudflare or Supabase resource was created, changed or inspected during Phase 0.

## 1. Compatibility findings

| Topic | Finding | Consequence |
|---|---|---|
| Next.js | [vinext recommended for new apps](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/), [documentation still says beta](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/) | ADR-002 spike |
| `next/image` | [No optimisation without a configured optimizer](https://developers.cloudflare.com/workers/static-assets/migration-guides/vercel-to-workers/nextjs/) | Variants produced at upload |
| Hono | Runs natively on Workers | No adapter |
| supabase-js | Uses `fetch`; [documented on Workers](https://developers.cloudflare.com/workers/databases/third-party-integrations/supabase/) | Default data path |
| Direct Postgres | [Hyperdrive with the direct connection string](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/supabase/); [session advisory locks unsupported](https://developers.cloudflare.com/hyperdrive/reference/supported-databases-and-features/) | Alternative only |
| Node APIs | Partial through `nodejs_compat`. No file system or native modules, so `sharp` and ClamAV cannot run in a Worker | Container for scanning |
| Hashing | Web Crypto digests need the whole buffer | Node's `crypto` hashes the file while it streams through the API (2.2) |
| Queues | At least once; [retry delay up to 24 h](https://developers.cloudflare.com/queues/platform/limits/); [DLQ messages kept 4 days without a consumer](https://developers.cloudflare.com/queues/configuration/dead-letter-queues/) | Idempotent consumers; the DLQ has its own consumer |
| Schedules | UTC | Jobs compute Cairo dates, including daylight saving |

Rule: a new dependency must pass a test **inside workerd**, not only in Node.

## 2. Deployables

| Worker | Hostname (example) | Bindings |
|---|---|---|
| `madar-web-public` | `madar.example` | Service binding to API |
| `madar-web-staff` | `staff.madar.example` | Service binding to API |
| `madar-api` | `/api/*` on both hosts | Secrets, queue producers |
| `madar-worker` | none | Queue consumers, schedules, scan container; later R2. *Built in 2.3* as a second entry of `apps/api` (`src/worker.ts`, `wrangler.worker.jsonc`), so that both share the gateways. It gets no login key |

Cloudflare Access in front of the staff hostname is recommended as an extra gate. It does not replace BR-68.

## 3. Environments

| | Development | Preview / staging | Production |
|---|---|---|---|
| Supabase | Local, Docker | Separate project | Separate project |
| Data | Generated `DEMO-` | Generated `DEMO-` | Real |
| Messages | Written to a local log | Allow-listed numbers only | Live |
| Deploy | — | On merge to `main` | Manual approval |

Per-pull-request previews use the staging API and are not indexed by search engines. **Production data is never copied down.** A startup check refuses to run if the environment name and the Supabase project do not match.

### The preview, as configured

`scripts/deploy-preview.sh` deploys `madar-api-preview`, `madar-worker-preview` (queues `madar-messages-preview` and `madar-messages-failed-preview`) and the site twice, as `madar-web-preview` and `madar-staff-preview`, on `workers.dev` until a domain is bought. Since D-117 `.github/workflows/deploy-preview.yml` runs it after CI passes on `main`: migrations first, then the Workers, then a smoke test. Its GitHub environment `preview` accepts only `main` and holds `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `PREVIEW_DATABASE_URL` and the three preview addresses. The database URL reaches the preview database only; no account-wide Supabase token is stored. The Cloudflare token can edit every Worker of the account, so where production Workers live must be settled before they are created. Addresses are passed at deployment and keys are set as secrets: `SUPABASE_SECRET_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `OTP_HMAC_KEY` and `MESSAGE_ALLOW_LIST` on the API, `SUPABASE_SECRET_KEY` and `MESSAGE_ALLOW_LIST` on the worker. It has no file scanner, so uploaded files stay closed. The worker copies audit seals to the bucket `madar-audit-seals-preview`, which has no public address and keeps objects for 30 days.

## 4. Configuration

| Name | Kind | Used by |
|---|---|---|
| `APP_ENV`, `PUBLIC_BASE_URL`, `STAFF_BASE_URL` | Variable | All |
| `SUPABASE_URL` | Variable | API, worker |
| `SCANNER_ADDRESS` | Variable, development only. Any other environment refuses to start with it until the scan container has a private binding | API |
| `SUPABASE_PUBLISHABLE_KEY` | Secret (never sent to the browser) | API |
| `SUPABASE_SECRET_KEY` | Secret | API code module, worker |
| `OTP_HMAC_KEY`, `REQUEST_TOKEN_KEY` | Secret | API |
| `WHATSAPP_PROVIDER`, `EMAIL_PROVIDER` | Variable. `log` prints messages. Refused in production; in staging only for the allow list (D-116) | API, worker |
| `MESSAGE_ALLOW_LIST` | Secret. Required for a real provider outside production, refused in production | API, worker |
| `META_ACCESS_TOKEN` | Secret | API, worker |
| `META_APP_SECRET`, `META_VERIFY_TOKEN` | Secret | API |
| `META_PHONE_NUMBER_ID`, `WHATSAPP_COST_PIASTRES`, `EMAIL_FROM` | Variable | API, worker |
| `RESEND_API_KEY` | Secret, limited to sending | API, worker |
| `RESEND_WEBHOOK_SECRET` | Secret | API |
| `TURNSTILE_SITE_KEY` | Variable, public. Needed outside development | API |
| `TURNSTILE_SECRET` | Secret. Needed outside development | API |
| `BACKUP_ENCRYPTION_KEY` | Secret | Worker |

All are validated with Zod at start. HMAC keys carry a key ID so that they can be rotated.

## 5. Pipeline

*Built in `.github/workflows/ci.yml` and run on every pull request. The steps on a real Supabase (`pnpm --filter @madar/api test:supabase`) joined in 2.1, with a real Storage and ClamAV since 2.2. Nothing deploys.*

Pull request: install from lockfile → lint, types, format → unit → local Supabase, migrations from zero, database and RLS tests → API tests in workerd → build (vinext and `next build`) → bundle size and secret scan → Playwright and axe.

Merge to `main`, after CI passes there: staging migration → deploy → smoke tests (D-117).

Production: manual approval → backup → migration → deploy → smoke tests. Migrations are forward only and follow *expand, deploy, contract*, so the previous Worker version keeps working and a code rollback stays safe.

## 6. Scheduled jobs

| Job | Frequency | Rule |
|---|---|---|
| Outbox to queue; stuck, late and repeated messages; waiting webhook events | 1 min | One-minute inbox promise. *Built in 2.3* |
| Used login codes | 1 min | Removed after 24 hours. *Built in 2.3* |
| Scans that did not finish | 1 min, up to 5 files | BR-67. *Built in 2.3* |
| Lapse provisional protections | 15 min | BR-13 |
| Expire protections, agreements, listings | Hourly | BR-20, 58, 71 |
| Release ended rent locks | Daily | BR-59 |
| Anonymise refused owners | Daily | BR-65 |
| Database dump and Storage copy to R2 | Daily | Backup |
| Export audit head hash | Daily | BR-37 |
| Availability tasks, overdue list | Daily | BR-57, 60, 76 (expansion) |

## 7. Backup and recovery

Supabase daily backup **plus** an encrypted dump and Storage copy in R2, because [database backups do not include Storage objects](https://supabase.com/docs/guides/platform/backups). With daily backups up to 24 hours of deals could be lost. **Recommendation:** enable point-in-time recovery for production, at extra cost. A full restore into an empty project, with a check of contract hashes, must succeed before launch.

## 8. Location and law

The Supabase region is chosen once and is hard to move. Choose it after L-01, and by measured latency from Egypt to candidate regions. A legal requirement to host inside Egypt would invalidate managed Supabase and reopen ADR-003, 004 and 011. That is the largest single risk to the stack.

## 9. Availability

The 99.5% target allows about 3.6 hours of downtime in a 30-day month. Health checks: `/api/v1/health` (process) and a deeper check that reads the database, used by an outside monitor.
