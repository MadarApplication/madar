# 05 — Architecture Decision Records

ADRs were **approved with Phase 0** on 28 December 2026. Items marked "Spike" still need proof in Phase 1. Each states a recommendation ("Decision"), reason, alternatives, trade-offs and risks. "Verified" marks facts checked in vendor documentation during Phase 0. "Spike" marks assumptions to prove at the start of Phase 1, before anything is built on them.

---

## ADR-001 — Modular monolith in a pnpm monorepo

- **Decision:** `apps/web` (Next.js), `apps/api` (Hono), `apps/worker` (queue consumer and schedules), `packages/contracts` (Zod schemas, inferred types, OpenAPI), `packages/ui` (design system), `packages/messaging` (channel adapters), `packages/config`, `supabase/migrations`.
- **Phase 1 result:** `packages/config` was not created, because the shared settings are four files in the root. `apps/worker` arrives with its first consumer in module 2.3. Until then it would be an empty program.
- **Reason:** One team, one database, strong transactional coupling between deals, evidence and money.
- **Change from the suggested structure:** `validators` and `types` merge into `contracts`. Types are inferred from the Zod schemas, so two extra packages would only re-export them.
- **Alternatives:** Microservices (distributed transactions on money: rejected). Hono inside Next.js (couples the API to the web runtime: rejected).
- **Trade-offs:** Module boundaries rely on lint rules, not network isolation.
- **Risks:** Erosion of boundaries. Mitigation: a module imports another only through its `index.ts`, enforced by ESLint.

## ADR-002 — Next.js runtime on Workers: vinext first, OpenNext as fallback

- **Decision:** Start with **vinext**, gated by a spike. Fall back to OpenNext if a gate fails.
- **Reason (verified):** Cloudflare [recommends vinext for new Next.js applications and positions OpenNext for maintaining existing ones](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/). The same documentation [still labels vinext beta](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/), while [Cloudflare's blog announces 1.0](https://blog.cloudflare.com/vinext-nextjs-on-vite/). The sources disagree on maturity.
- **Why the risk is acceptable:** The web app is thin. It has no database access, no server actions and no business logic. It uses SSR, layouts, metadata and client components.
- **Spike pass criteria:** SSR listing page with metadata and JSON-LD; `next/font` with Cairo; RTL shell; HttpOnly cookie pass-through; service binding to the API; CSP with nonces; sitemap; Playwright green in workerd; p75 LCP under 2.5 s on simulated 4G.
- **Phase 1 result: adopted.** Measured on the built Workers running locally in workerd:

| Gate | Result |
|---|---|
| Server-rendered Arabic HTML, metadata, JSON-LD, sitemap, robots | Pass |
| A page whose data and metadata come from the API during rendering, through the service binding | Pass, on the privacy page. The property page follows the same path in 2.6 |
| `next/font` with Cairo | **Fail:** vinext loads the font from Google's servers in the browser. Replaced by our own font files, preloaded. No visitor data leaves our domain |
| RTL shell; two sites split by hostname | Pass |
| HttpOnly cookies through the service binding to the API | Pass |
| Content policy with a new nonce for each request, no violations | Pass |
| Playwright against workerd | Pass |
| Largest paint under 2.5 s on simulated 4G and a phone four times slower | Pass: 0.8 to 1.2 s median of five. The server was on the same machine, so a real network adds to this |
| `next build` fallback | Pass. It runs in CI |

- **Reversibility:** Standard Next.js APIs only, and CI also runs `next build` so OpenNext stays available.
- **Known limitation (verified):** without an optimizer, `next/image` [serves the original file](https://developers.cloudflare.com/workers/static-assets/migration-guides/vercel-to-workers/nextjs/). Image variants are therefore produced at upload time.
- **Alternatives:** OpenNext first (closer to stock Next.js, but no longer the recommended path). Vercel (outside the approved infrastructure).
- **Trade-offs:** We gain the path Cloudflare develops, and accept a younger runtime with fewer answers available when something breaks.
- **Risks:** A Next.js feature behaves differently or is missing. Mitigation: the gates above and the OpenNext fallback.

## ADR-003 — Data access: supabase-js, RLS, and atomic Postgres functions

- **Decision:**
  1. Tables live in a non-exposed schema `app`. Only schema `api` is exposed.
  2. Hono calls Supabase with the **user's own JWT**, so `auth.uid()` is the real actor and RLS applies.
  3. Every multi-step command is one Postgres function in `api`, called by RPC. It derives the actor from the JWT, checks permission and separation of duties, writes, audits and emits outbox events in one transaction.
  4. The secret key is used only for code challenges, webhooks and scheduled jobs, and only on functions granted to that role alone.
- **Phase 1 result: the pattern works.** A function returns `{ok: false, code}` instead of raising an error, so the refusal and its audit row commit together (`app.refuse`). Proven on embedded PostgreSQL and through a real local Supabase Data API: the refusal reached the caller, and its audit row was kept.
- **Reason:** `supabase-js` sends each statement as a separate request, so it cannot hold a transaction. Money and locks need one. If a user takes their token and calls the Supabase REST endpoint directly, bypassing Hono, the same rules still hold.
- **Alternatives:** Hyperdrive with `pg`. [Verified as supported](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/supabase/), using transaction pooling. It would give TypeScript transactions, but every query would run as one database user, so RLS identity must be set manually per transaction. Its query cache would also have to be off for financial reads. Kept as the documented alternative.
- **Trade-offs:** Critical rules are written in PL/pgSQL, which is less familiar than TypeScript. Accepted for about 25 commands; ordinary reads and simple writes stay in TypeScript.
- **Risks:** Logic split between two languages. Rule: *a business rule lives in exactly one place*. TypeScript validates shape; the database decides.

## ADR-004 — One-time codes: own challenge ledger, Supabase session

- **Problem:** The same code must log the visitor in *and* sign the acknowledgment (spec 1.2). It must allow 3 attempts, last 5 minutes, respect limits per phone, device and IP, and carry disclosure text. Codes are also needed for owner consent and representation, where there is no login.
- **Decision:** `otp_challenges` is the single source of truth. The API checks the code; on success the server creates a Supabase session. The Supabase phone provider and public sign-up are disabled.
- **Reason:** One ledger covers login, acknowledgment, owner consent and representation with the same limits and the same evidence.
- **Session creation options for the spike:**

| | A. Own code + server-side token exchange | B. Supabase phone OTP + Send SMS hook |
|---|---|---|
| Flow | Admin `generateLink`, then `verifyOtp` with the hashed token, both on the server | Supabase generates the code; the hook calls our sender |
| 3 attempts per code | Enforced by us | Not a documented Supabase setting; its limits are [per IP](https://supabase.com/docs/guides/auth/rate-limits) |
| Disclosure text | Free | The hook must look up a pre-written challenge |
| Bypass | None: phone endpoint disabled | The public `/verify` endpoint sidesteps our counter |
| Unknown | Needs an internal placeholder email per user; community reports mention repeat-login problems | Behaviour with the WhatsApp channel |

- **Recommendation:** A. **Pass criteria:** 50 consecutive logins for one user, refresh and revocation work, `aal2` works for staff, no token reaches browser JavaScript.
- **Phase 1 result: option A adopted.** Proven against a real local Supabase (Auth 2.200.0, PostgreSQL 17):

| Criterion | Result |
|---|---|
| 50 consecutive logins for one user | One user, 50 separate sessions |
| Refresh and revocation | Work; a refresh token is refused after logout |
| `aal2` for staff | Works, survives refresh, and is asked for again at the next login |
| No token reaches browser JavaScript | Cookies are HttpOnly; checked in a browser |
| Going around our API | Sign-up, anonymous sign-in, phone and email codes are all refused; `app` tables and server functions cannot be reached |

- **Found in Phase 1:** Supabase counts abandoned authenticator setups towards its limit, so the API removes them before starting a new one.
- **Found in Phase 1 (verified):** Supabase limits login calls [per IP address](https://supabase.com/docs/guides/auth/rate-limits), and all our calls leave from the server, so all customers would share one limit. The API therefore forwards the visitor's address with the secret key. "IP address forwarding" [must be switched on in the project](https://supabase.com/docs/guides/auth/rate-limits/ip-forwarding).
- **Added in 2.1:** each account has a random login key, and the internal email is built from it. Deactivation and authenticator reset change the key and unlink the login in our database first, then delete the login at Supabase. If that deletion fails, the old login, its sessions and its authenticator are already useless. Failed deletions are logged, not yet retried.
- **Second factor:** Supabase does not limit guesses per person, so our database does: five attempts in 15 minutes, cleared only by success (**proposed value**).
- **Alternatives:** Option B above. A third-party verification service was not chosen: the code message must carry our disclosure text and rate, and its exact wording is evidence.
- **Trade-offs:** We own security-sensitive code that Supabase would otherwise maintain. It needs its own tests and review.
- **Risk:** If A fails, use B with a server-only key and an additional gate, and record the weaker guarantee.

## ADR-005 — Staff identity and second factor

- **Decision:** Staff sign in with a mobile code on a work number, then TOTP. Staff permissions require `aal2`. A login identity is either external or staff, never both, enforced by a database constraint.
- **Reason:** BR-02 and BR-68. A phone number is unique among logins, so an employee who is also a customer needs another number.
- **Alternatives:** A separate Supabase project for staff (strongest isolation, but doubles auth configuration and breaks foreign keys). Passkeys (better against phishing; add later).
- **Trade-offs:** Staff need a second number if they are also customers, and login takes two steps.
- **Risks:** Lost device. Recovery needs a second executive and is audited (built in 2.1). After a reset, whoever holds the work SIM can add the new authenticator, so the executive must confirm the request in person or by call.

## ADR-006 — Component locks

- **Decision:** Partial unique index on `scope_locks(component_id) WHERE released_at IS NULL`. Deal creation first locks the property row, then inserts locks in ID order.
- **Reason:** The row lock serialises deals and re-splitting on the same property. The index is the guarantee that holds even if a function has a bug.
- **Details:** Components cannot be changed while any lock on the property is active. Rent locks store `expires_on`; a daily job releases them (BR-59). Expiry alone never frees a component until the job records the release.
- **Alternatives:** Advisory locks (invisible to constraints). `SERIALIZABLE` everywhere (retry burden).
- **Trade-offs:** Deals on one property run one after another, even when their components do not overlap. Volume per property is tiny, so this costs nothing in practice.
- **Risks:** If the daily release job stops, an ended lease keeps blocking its component. Mitigation: `job_runs` monitoring and an alert. The failure is safe: it blocks a deal and never allows a double one.

## ADR-007 — Money

- **Decision:** `bigint` piastres; rates as `numeric(9,6)`; computed once in SQL; JSON sends amounts as **strings**. Net, VAT and gross are stored, not recomputed.
- **Reason:** No floating point, and no drift between displayed and stored values.
- **Alternatives:** `numeric(14,2)` pounds (exact, but JavaScript clients tend to turn it into floating point). A money library in TypeScript only (does not protect the database).
- **Trade-offs:** Every display and import must convert piastres. One shared formatter does this.
- **Risks:** A factor-of-100 mistake at a boundary. Mitigation: a distinct TypeScript type for piastres and column names that end in `_piastres`.
- **Pending:** Rounding and VAT mode (D-04).

## ADR-008 — Commission engine lives in the database

- **Decision:** One function, `app.recalculate_deal_lines(deal_id, reason, party_id?)`, is the only writer of `commission_lines`. The preview endpoint uses the same calculation function.
- **Reason:** Recalculation is triggered by contract versions, ACK changes, agreement changes and broker terms, and must commit with them (BR-43, 44).
- **Alternatives:** Pure TypeScript engine (easier unit tests, but race windows between reading evidence and writing lines).
- **Trade-offs:** PL/pgSQL is harder to debug and fewer developers know it well.
- **Risks:** A wrong change affects every open deal. Mitigation: line history keeps previous values, and the full amount tables run in CI before any migration.
- **Test approach:** Data-driven tables plus generated cases (S6) run against a real Postgres.

## ADR-009 — Versioned policy and texts

- **Decision:** `policy_versions` and `content_versions` are insert-only. Exactly one version is current. Deals, protections, ACKs, agreements and lines store the version they used.
- **Settled rules are not stored as settings** (BR-42). There is no key for the entitlement rule, protection start, two-person rule or evidence rule.
- **Reason:** BR-12, 14, 45 and 48 need the exact rate, term and wording that applied at the time.
- **Alternatives:** Editable settings with an audit trail (old values must be reconstructed, which is weak evidence). Values in code (every change needs a deployment).
- **Trade-offs:** Correcting a typo creates a new version. More joins in reports.
- **Risks:** A wrong version is issued and pinned to new records. Mitigation: preview before issue, a future `effective_at`, and top management only.

## ADR-010 — Immutable evidence, erasable identity

- **Decision:** Names and phones live in `contacts`. Audit rows and events carry IDs, never personal values. Evidence tables reject `UPDATE` and `DELETE` by trigger and by missing grants. Erasure anonymises `contacts`.
- **Reason:** Reconciles BR-37/38 with BR-65 and Law 151.
- **Alternatives:** Hard deletion (destroys evidence of commission). Encrypting each person's data and deleting the key (strong, but complex key management; can be added later).
- **Trade-offs:** Reading history needs a join to `contacts`, and an anonymised person appears as a reference number.
- **Risks:** Someone types a name or phone into a free-text note, which anonymising will not find. Mitigation: a warning on note fields and a search step in the erasure procedure.
- **Exception:** An ACK or agreement stores the phone it was confirmed from, because that is the evidence. Retention is L-03.
- **Honest limit:** A database superuser can still alter rows. Mitigation: sealed batches. A job hashes new audit rows together with the previous seal (`audit_seals`), and `api.verify_audit_log()` reports the first broken seal. The background worker seals every minute and checks the whole chain once a day, and management is told if it is broken. The worker also writes each seal to a locked R2 bucket outside the database and compares the newest one every minute (D-120).
- **Changed in Phase 1:** the plan was a hash on every row. Each audited transaction would then wait for the one before it, and that shared lock could deadlock with deal locks. The cost of batches: a row can be altered unnoticed until it is sealed, so the job must run often.

## ADR-011 — Files

- **Decision:** Supabase Storage with private buckets. Upload goes to `quarantine`; the server checks size, magic bytes and SHA-256; a malware scan runs; the file is then promoted. Staff read through signed URLs of 60 seconds, and each issue is audited. Public listing images are re-encoded variants with metadata (GPS) removed, in a separate public bucket.
- **Reason:** BR-38 and BR-67 need unchangeable, checked files, and BR-30 forbids leaking a location through a photo.
- **Alternatives:** R2 as the main store (cheaper delivery, but access rules would live outside Supabase and be written twice).
- **Built in 2.6 (D-52, waiting):** there is no public bucket. The public copy lives in the private store under its own id and is served by the API only while the listing is published, so that pausing hides it at once.
- **Backup (verified):** [Supabase database backups exclude Storage objects](https://supabase.com/docs/guides/platform/backups). A nightly copy goes to **R2**. This is the documented justification for R2.
- **Phase 1 result: ClamAV in a container works.** Version 1.5.5 found the standard test virus, passed a clean 20 MB file, and was ready 13 seconds after start. It used 1.2 to 1.6 GB of memory, so it needs Cloudflare's [`standard-1` size](https://developers.cloudflare.com/containers/platform-details/limits/) (4 GB). The image arrived with signatures 15 days old, so it must update them at start. **Not tried:** running it on Cloudflare, scan time, and the start-up delay there.
- **Scanner options:** ClamAV in a container (recommended: files stay in our accounts), or a third-party API (sends contracts to an outsider).
- **Trade-offs:** A document is unusable until the scan finishes. The UI shows this state.
- **Risks:** The scanner is down and uploads pile up, or its signatures are old. Mitigation: files stay in quarantine, staff see the delay, and signature age is monitored.
- **As built in module 2.2:**
  - **The file goes through our API** and not straight to Supabase, so the type, size and SHA-256 are taken from the bytes themselves while they pass. It is never held whole in memory.
  - **`finalize` scans inside the request.** A 20 MB file took 2.4 seconds in CI to be stored, scanned and kept. If the scanner is away the file stays closed, and the next call tries again. A job that retries by itself comes with the queues of 2.3.
  - **Only the answer `OK` of ClamAV counts as clean.** Signatures older than 7 days count as "scanner unavailable".
  - **What stops a change to a stored file:** the code has no command to overwrite or delete one, uploads refuse an existing name, and the hash in the database shows any difference. An administrator of the Supabase project could still replace the object, and the hash would show it.
  - **An infected or locked file stays in quarantine** and has no link.
  - **A copy in a cache lives as long as the link.** Supabase sends the end of the link as `Expires` and ignores the cache setting of the file (read in its source for v1.112.34, and tested in CI). Its CDN exists only in the cloud, so this has to be checked again on staging.
  - **Photos of a property (2.4)** go through the same door as papers and stay private. Only images are accepted. The public copies, re-encoded and without location, come with listings in 2.6, because nothing is public before that.
  - **Not built yet:** public photo copies (2.6), the nightly copy to R2 and the container on Cloudflare. The last two need cloud resources.

## ADR-012 — Asynchronous work: outbox + Cloudflare Queues

- **Decision:** Commands write to `outbox` in the same transaction. A dispatcher moves rows to Queues; a one-minute schedule sweeps leftovers. Consumers are idempotent by key.
- **Reason:** Queues [deliver at least once](https://developers.cloudflare.com/queues/reference/delivery-guarantees/), and messages that exhaust retries are [deleted unless a dead-letter queue exists](https://developers.cloudflare.com/queues/configuration/dead-letter-queues/). An event must not be lost if the queue is down when a deal commits.
- **Alternatives:** Sending directly to the queue after commit (events are lost if the Worker stops in between). Supabase cron with `pgmq` only (fewer parts, but the approved stack names Cloudflare Queues).
- **Built in 2.3.** Three details differ from the plan. The dispatcher runs once a minute, with no faster path yet: no command queues a message before 2.5, and that module can add one. Events from providers are kept in a table and processed right after the answer, with the minute job as the safety net, so they need no queue of their own. The number of attempts is counted in the database (five), and the queue for failed messages only catches what the database could not record.
- **Trade-offs:** One more table and up to a minute of delay.
- **Risks:** Duplicate messages to customers. Mitigation: idempotency keys, and the "sending" mark in [10-messaging-whatsapp.md](10-messaging-whatsapp.md) §7.
- **Login codes** are sent directly from the request, not queued, because queue delay can occasionally exceed a minute.

## ADR-013 — Messaging adapters

- **Decision:** `MessageChannel` interface with adapters for WhatsApp (Meta) and email (Resend). SMS was removed by D-43. Business modules request a *message type*; a type lists the channels it may use.
- **Built in 2.3** in `packages/messaging`, without the providers' libraries: each adapter is one request, and theirs would add code to every Worker.
- **Three answers, not two:** taken, refused, or **unknown**. Meta has no protection against duplicates, so a message without a clear answer is never sent again. Resend has one (`Idempotency-Key`, 24 hours), so there it is tried again.
- **Reason:** The owner asked for replaceable providers.
- **Alternatives:** Calling Meta and Resend directly from each module (faster to start, expensive to change). One aggregator for both channels (single contract, but adds cost and a second party that sees client numbers).
- **Trade-offs:** The interface covers only what both channels share; template details stay inside each adapter.
- **Risks:** Provider differences leak through the interface, such as delivery reports that never arrive. Mitigation: one contract test suite that each adapter must pass.

## ADR-014 — Same-origin sessions

- **Decision:** `/api/*` on the site's own domain routes to the API Worker. Tokens stay in `__Host-` cookies: HttpOnly, Secure, SameSite=Lax. State-changing requests also need a matching `Origin` and a custom header. The staff app uses a separate hostname, so staff and customer sessions never share cookies.
- **Alternatives:** Tokens in browser storage (stealable by script injection: rejected).
- **Reason:** Browser scripts can never read a token, and no cross-origin setup is needed.
- **Trade-offs:** Requires request-forgery protection, and a mobile app would later need another way to sign in.
- **Risks:** A routing mistake exposes the staff app on the public host. Mitigation: each Worker rejects unknown hostnames, checked by a smoke test.

## ADR-015 — Public data path

- **Decision:** Public endpoints read only from `api.public_listings`, built from an explicit column list. It has no path to `property_private`. Responses are cached at the edge and purged when a listing changes.
- **Reason:** BR-30 becomes structural instead of a filter someone can forget.
- **Alternatives:** RLS on the main tables plus column selection in the API (one forgotten column leaks an address).
- **Trade-offs:** A new public field needs a migration. That friction is intended.
- **Built in 2.6:** one function, `app.public_view`, lists the public fields, and every public answer and the staff preview are made from it. Responses are **not** cached at the edge yet, so there is nothing to purge. Caching comes with deployment, together with purging.
- **Risks:** Edge cache shows a listing after it is paused. Mitigation: purge on change, a short maximum age, and a live state check when a viewing is requested. Free text can still contain an address, so the second reviewer checks it.

## ADR-016 — State management in the web app

- **Decision:** TanStack Query for server data, React Hook Form with the shared Zod schemas for forms, URL parameters for filters. Zustand only for UI state that crosses routes (sidebar, wizard draft).
- **Reason:** One owner per kind of state. Server data copied into Zustand becomes stale and dangerous on financial screens. No optimistic updates on money or approvals.
- **Alternatives:** Everything in Zustand or Redux (manual cache handling). Server components only (weak for dense, interactive staff screens).
- **Trade-offs:** Three tools to learn. Money actions feel slightly slower because they wait for the server.
- **Risks:** Stale lists after a command. Mitigation: query keys are defined once per module, and each command lists what it invalidates.
