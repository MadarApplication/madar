    # 16 — Implementation Roadmap

Nothing below starts without the owner's approval. Order is by dependency. No dates are given, because outside parties (lawyer, accountant, Meta) set the critical path.

## 1. Engineering phases and product releases

| Engineering phase (master prompt) | Contents | Product release |
|---|---|---|
| 0 Discovery | These documents | — |
| 1 Foundation | Repository, spikes, auth, design system | R1 |
| 2 Core modules | Supply, demand, evidence, **messaging core** | R1 |
| 3 Critical workflows | Deals, commission, receipts | R1 |
| 4A WhatsApp journeys | Remaining R1 messages | R1 |
| 5A Readiness | Review, restore test, **R1 launch**. The local part was approved on 31 December 2026: [35](35-phase-5a-report.md). BR-01 and BR-04 followed, approved on 31 December 2026: [36](36-role-verification-report.md). Data copy and anonymising built: [37](37-privacy-report.md) | R1 |
| 4B Portals | Owner, client, broker; objections, outside-completion reports, opening claims by hand. Started on 2 January 2027 before R1 launch, behind a switch; launch still waits for R1. Client portal built: [38](38-module-4.1-report.md). Owner portal built: [39](39-module-4.2-report.md). Owner adds a property built: [40](40-module-4.3-report.md). Objections, claims and identity reveal built: [41](41-module-4.4-report.md). Site access built: [42](42-module-4.5-report.md) | R2 |
| 5B Readiness | R2 launch | R2 |
| 4C Expansion | Offers, claim decision path, video, settings screen, automation | R3 |

Two changes from the prompt (D-19): messaging core moves from Phase 4 to Phase 2, and Phase 5 runs before the portals. The spec requires both.

## 2. Phase 1 — Foundation

1. **Spikes first:** vinext gates (ADR-002), session creation (ADR-004), refusal-with-audit pattern and RLS through RPC (ADR-003), scan container (ADR-011). Each ends in a written result.
2. Monorepo, strict TypeScript, lint rules, CI, environments.
3. Base migrations: roles, helpers, audit, policy, outbox.
4. Code login, sessions, staff TOTP, permissions.
5. Design tokens, components, shell, showcase page.

**Status:** built locally, all four spikes answered; see [17-phase-1-report.md](17-phase-1-report.md). The owner approved the design on 28 December 2026.

**New design:** the same day the owner adopted a new visual direction, in stages UI-0 to UI-5 ([19](19-ui-audit-and-direction.md) §7). UI-1 was approved on 29 December 2026: [20-ui-1-report.md](20-ui-1-report.md). UI-2 was authorised the same day, on the development machine only, and was approved on 29 December 2026: [21-ui-2-report.md](21-ui-2-report.md). Module 2.2 was authorised with it, on the development machine only.

**Exit:** a staff member logs in with two factors and sees navigation for their role; the showcase page is approved.

## 3. Phase 2 — Core modules, one review each

| # | Module | Depends on |
|---|---|---|
| 2.1 | Reference data, areas, staff management. **Approved on 28 December 2026:** [18-module-2.1-report.md](18-module-2.1-report.md) | 1 |
| 2.2 | Documents and scanning. Also: audit log screen (D-37). **Approved on 29 December 2026:** [22-module-2.2-report.md](22-module-2.2-report.md) | 1 |
| 2.3 | Messaging core: WhatsApp and email transport, webhooks, queue (no SMS: D-43). **Approved:** [23-module-2.3-report.md](23-module-2.3-report.md) | 1 |
| 2.4 | Properties, components, scopes, source, two-step review. Also: notifications (D-37). **Approved on 29 December 2026:** [24-module-2.4-report.md](24-module-2.4-report.md) | 2.1, 2.2 |
| 2.5 | Owner consent, agreements, broker terms, representation entered by staff. Approved on 30 December 2026: [29](29-module-2.5-report.md) | 2.3, 2.4 |
| 2.6 | Listings and public site. Approved: [25](25-module-2.6-report.md) | 2.4 |
| 2.7 | Requests, leads, ACK, protection, inbox. Also: request hand-over on deactivation (BR-62). Approved on 30 December 2026: [26](26-module-2.7-report.md) | 2.3, 2.6 |
| 2.8 | Viewings and attendance. Approved on 30 December 2026: [27](27-module-2.8-report.md) | 2.7 |
| 2.9 | Referrals and external threads. Approved on 30 December 2026: [28](28-module-2.9-report.md) | 2.4, 2.7 |

## 4. Phase 3 — Deals and money

| # | Module | Needs decisions |
|---|---|---|
| 3.1 | Documented agreement, deal, component locks. Also: deal hand-over on deactivation (BR-62). Approved: [report](30-module-3.1-report.md) | D-06, D-08 |
| 3.2 | Contract versions, completion. Approved: [report](31-module-3.2-report.md) | D-15 |
| 3.3 | Commission engine. Approved: [report](32-module-3.3-report.md) | D-01, D-02, D-04, D-05 |
| 3.4 | Approval, receipts, reversal, settlement. Approved: [report](33-module-3.4-report.md) | D-03, D-15, D-17 |
| 3.5 | Economics, sales dashboard, incentive data export | D-12. Approved: [report](34-module-3.5-report.md) |

This phase carries the highest risk and gets the concurrency suite.

## 5. Risk register

| Risk | Effect | Response |
|---|---|---|
| Law 151 requires a permit, or hosting in Egypt | Blocks launch, or invalidates managed Supabase | Ask the lawyer now; keep standard Postgres and avoid needless vendor features |
| WhatsApp is the only way to receive a code (D-43). Meta refuses the template, blocks the number or is down | No new login, for customers and staff | Verify the business early; use a number for nothing else; email as a second way (D-44) |
| Meta rejects consent templates | No ACK or owner consent by message | A link to a page with the text; coordinator; paper |
| vinext gap | Rework of the web runtime | Gate and OpenNext fallback |
| Session exchange unsupported or changed | Rework of login | Option B |
| Too few staff for separation of duties | Deals cannot be approved | D-15 before launch |
| Prototype v1.6 differs from our screens | Rework of two screens | D-13 |
| Policy changes during the build | Rework | Versioned policy; settled rules changed only by a new spec version |

## 6. Definition of done for a module

Schema and RLS, functions, endpoints in OpenAPI, permissions in the matrix, screens with all states in RTL and mobile, tests for its BR rows, documentation updated, and a report with actual test output.
