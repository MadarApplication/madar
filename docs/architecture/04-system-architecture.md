# 04 — System Architecture

Decisions and alternatives are in [05-adrs.md](05-adrs.md).

## 1. Context

```mermaid
flowchart TB
  V[Visitor / seeker] --> WEB
  O[Owner - R2 portal] --> WEB
  B[Broker / referrer] --> WEB
  S[Madar staff] --> WEB
  WEB[Madar platform]
  WEB --> META[Meta WhatsApp Cloud API]
  META -->|signed webhooks| WEB
  WEB --> RS[Resend email]
  RS -->|signed webhooks| WEB
  ETA[E-invoice system] -.manual number in R1.- S
```

## 2. Containers

```mermaid
flowchart LR
  subgraph Cloudflare
    W1[web-public<br/>Next.js SSR]
    W2[web-staff<br/>Next.js]
    API[api<br/>Hono /api/v1]
    WK[worker<br/>queue consumers + schedules]
    Q[(Queues + DLQ)]
    R2[(R2 backups)]
    SC[malware scan container]
  end
  subgraph Supabase
    AUTH[Auth]
    PG[(PostgreSQL<br/>app / api schemas)]
    ST[(Storage<br/>private + public)]
  end
  W1 -->|service binding| API
  W2 -->|service binding| API
  API --> AUTH
  API -->|RPC with user JWT| PG
  API -->|signed URLs| ST
  API --> Q
  Q --> WK
  WK --> PG
  WK --> SC
  WK --> EXT[Meta / Resend]
  WK --> R2
```

`web-public` and `web-staff` are two deployments of one `apps/web` codebase using route groups, on separate hostnames. *Phase 1 runs both hostnames from one local Worker, which picks the site by hostname and hides `/staff` on the public one. Splitting it into two deployments is a configuration step when the cloud environments are created.* Browser calls go to `/api/v1/*` on the same origin. During SSR the web app uses a service binding, which avoids a public network hop.

**Next.js holds no business logic.** It renders, validates form shape with shared schemas, and calls the API.

## 3. API modules

| Module | Responsibility | Main rules |
|---|---|---|
| `identity` | Codes, sessions, accounts, companies, role verification, staff | BR-01–04, 15, 52, 62, 66, 68 |
| `reference` | Areas, types, policy and text versions | BR-12, 42 |
| `properties` | Property, components, scopes, verification, source, duplicates, external threads, referrals | BR-26, 27, 29, 33, 61, 72–75 |
| `agreements` | Owner consent, agreements, representation, broker terms | BR-35, 63, 69–71 |
| `listings` | Listing lifecycle, public search | BR-30, 49, 58, 60 |
| `crm` | RQ, LD, inbox, distribution, activities | BR-13, 21, 61 |
| `protection` | ACK, protection, prior knowledge, objections | BR-13–17, 47–51 |
| `viewings` | Scheduling, attendance, site access | BR-17, 18, 31 |
| `deals` | Deal lifecycle, locks, contract versions, economics | BR-22–25, 28, 40, 41, 43, 45, 59 |
| `finance` | Lines, approval, receipts, reversal, settlement | BR-08–11, 39, 44, 46, 52–57 |
| `claims` | Outside completion, claims | BR-19, 63 |
| `documents` | Upload, scan, signed access | BR-38, 67 |
| `messaging` | Templates, sending, webhooks, opt-in | Messages section, BR-48, 66 |
| `audit` | Reading the log | BR-37 |
| `reporting` | Dashboards, funnel | Section 1.3 |

Dependency direction: `finance → deals → protection, agreements → properties, crm → identity, reference`. No cycles. `messaging`, `documents` and `audit` are leaf services.

Request layers: `route → middleware (request ID, session, permission, rate limit, validation) → service → repository or RPC → presenter`. The presenter maps to an explicit response schema, so a new database column can never leak by default.

## 4. Critical sequences

### 4.1 Viewing request with one code

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API
  participant D as Database
  participant M as WhatsApp
  C->>A: POST /viewing-requests (listing, phone, privacy consent)
  A->>D: save LD + pending ACK + provisional protection
  A->>D: create challenge (hash, 5 min, purpose=ack)
  A->>M: code, or disclosure with a button (D-21)
  Note over A,M: provider failure does not undo the LD (BR-16)
  C->>A: POST /otp/verify
  A->>D: atomic attempt count and check
  alt correct
    D->>D: ACK complete, protection active from first request time
    A-->>C: session cookie
  else third wrong attempt
    D->>D: challenge cancelled
    A-->>C: alternatives
  end
```

The LD is written **before** the code is sent. That is what makes "the code never blocks a request" true even when the provider is down.

### 4.2 Deal creation under concurrency

```mermaid
sequenceDiagram
  participant S1 as Staff 1
  participant S2 as Staff 2
  participant D as Database
  S1->>D: create_deal(scope A)
  S2->>D: create_deal(overlapping scope B)
  D->>D: S1 locks the property row
  Note over D: S2 waits
  D->>D: S1 inserts deal + component locks, commits
  D->>D: S2 resumes, unique index conflict, full rollback
  D-->>S2: 409 COMPONENT_LOCKED (attempt audited)
```

### 4.3 New contract version after approval (T11, S1)

1. Staff uploads the file; the hash is computed on the server.
2. `add_contract_version` requires the "I reviewed the value" confirmation (T6).
3. In one transaction: the version becomes current, uncollected lines are recalculated using the pinned terms, approvals fall, line history is written, audit is written.
4. A collection request that names the old version or old approval gets `409 STALE_CONTRACT_VERSION`; no receipt is created.

## 5. Failure behaviour

| Failure | Behaviour |
|---|---|
| WhatsApp down | Requests are saved and can go on without a code (BR-16). Nobody new can log in (D-43, D-44). Queued messages wait and try again; an alert is raised |
| Resend down | The queue tries again with growing pauses, then marks the message failed and raises an alert |
| Queue down | Outbox keeps rows; the sweep sends them later |
| Database down | 503 with a retry message; nothing is reported as saved |
| Scanner down | Files stay "scanning"; nothing is promoted |
| Scheduled job missed | Jobs work on "all rows past due", so the next run catches up. Reads also compare the time, so a late job never makes an expired protection look active |

## 6. Observability

Structured JSON logs with request ID, actor ID, route, duration and error code. Phones, names, codes and tokens are redacted at the logger. Alerts: message cost cap (BR-66), DLQ not empty, job not run, repeated 403 on finance endpoints, audit chain mismatch.
