# Madar — Architecture and Decisions

**Status: Phase 0 approved by the owner on 28 December 2026.** Phase 1 is authorised for **local development only**: no cloud or production resource may be created or changed. Decisions approved so far: D-10, D-11, D-19, D-22 to D-27, D-29 to D-42; later D-09, D-21, D-28 and D-44 to D-71 (D-43 was decided by the owner). Every other open decision stays open ([03](03-open-decisions.md)).

**Phase 1 and its design were approved on 28 December 2026, and module 2.1 was authorised, local only.** Phase 1 results and what is still unproven: [17-phase-1-report.md](17-phase-1-report.md).

## Read first

1. [03-open-decisions.md](03-open-decisions.md): what needs your answer
2. [02-conflict-register.md](02-conflict-register.md): where the documents disagree
3. [05-adrs.md](05-adrs.md): the technical choices

## Deliverables

| # | Requested | Document |
|---|---|---|
| 1 | Business requirements summary | [01](01-business-requirements.md) §1–4 |
| 2 | BR inventory | [01](01-business-requirements.md) §5 |
| 3 | Requirements traceability matrix | [15](15-traceability-matrix.md) |
| 4 | Conflict register | [02](02-conflict-register.md) |
| 5 | Unresolved decisions | [03](03-open-decisions.md) |
| 6 | System architecture | [04](04-system-architecture.md) |
| 7 | Architecture Decision Records | [05](05-adrs.md) |
| 8 | Database ERD | [06](06-database.md) §2 |
| 9 | Proposed schema | [06](06-database.md) §3–9 |
| 10 | RBAC matrix | [07](07-rbac-matrix.md) |
| 11 | API endpoint inventory | [08](08-api-inventory.md) |
| 12 | Security threat model | [09](09-security-threat-model.md) |
| 13 | WhatsApp integration design | [10](10-messaging-whatsapp.md) |
| 14 | Design System specification | [11](11-design-system.md) |
| 15 | UI/UX architecture | [12](12-ui-ux-architecture.md) |
| 16 | Cloudflare deployment strategy | [13](13-cloudflare-deployment.md) |
| 17 | Testing strategy | [14](14-testing-strategy.md) |
| 18 | Implementation roadmap | [16](16-roadmap.md) |
| — | Phase 1 report | [17](17-phase-1-report.md) |
| — | Module 2.1 report | [18](18-module-2.1-report.md) |
| — | UI audit and design direction, approved on 28 December 2026 with D-29 to D-37 | [19](19-ui-audit-and-direction.md) |
| — | UI-1 report, approved on 29 December 2026 | [20](20-ui-1-report.md) |
| — | UI-2 report, approved on 29 December 2026 with D-38 to D-42 | [21](21-ui-2-report.md) |
| — | Module 2.2 report, approved on 29 December 2026 with D-28 | [22](22-module-2.2-report.md) |
| — | Module 2.3 report, approved on 29 December 2026 | [23](23-module-2.3-report.md) |
| — | Module 2.4 report, approved on 29 December 2026 with D-46 to D-49 | [24](24-module-2.4-report.md) |
| — | Module 2.6 report, approved on 29 December 2026 with D-50 to D-53 | [25](25-module-2.6-report.md) |
| — | Module 2.7 report, approved on 30 December 2026 with D-21, D-09, D-54 and D-55 | [26](26-module-2.7-report.md) |
| — | Module 2.8 report, approved on 30 December 2026 with D-56 to D-59 | [27](27-module-2.8-report.md) |
| — | Module 2.9 report, approved on 30 December 2026 with D-60 to D-66 | [28](28-module-2.9-report.md) |
| — | Phase 5A, local part, approved on 31 December 2026 | [35](35-phase-5a-report.md) |
| — | Companies and role verification (BR-01, BR-04), approved | [36](36-role-verification-report.md) |
| — | A person’s own data and its anonymising, waiting for approval | [37](37-privacy-report.md) |
| — | Module 4.1, client portal (R2), approved on 2 January 2027 with D-121 to D-127 | [38](38-module-4.1-report.md) |
| — | Module 4.2, owner portal (R2), approved 2 January 2027 | [39](39-module-4.2-report.md) |
| — | Module 4.3, the owner adds a property (R2), approved | [40](40-module-4.3-report.md) |
| — | Module 4.4, objections, claims and identity reveal (R2), approved | [41](41-module-4.4-report.md) |
| — | Module 4.5, site access and its log (R2) | [42](42-module-4.5-report.md) |
| — | Module 4.6, broker portal (R2), waiting for approval | [43](43-module-4.6-report.md) |

## Sources read

The workspace was empty and had no `/docs`. The sources were found in `E:\RealState Project`, read in full and left unchanged.

| File | Role | SHA-256 (first 16) |
|---|---|---|
| `مدار – مستند التسليم للتطوير v1.2.pdf` (29 pages) | Source of truth | `fd9e8f33afe2d7a7` |
| `مدار – ملحق التسليم 1.2.pdf` (4 pages) | Clarifications and proposals | `2a32435f73d8bd40` |
| `index_v1.5.html` | UI reference | `39cb63768693fc41` |

**Missing:** the appendix refers to prototype **v1.6**. The supplied file is v1.5 by name and by its internal version, and lacks the data collector and owner consent screens (C-26).

## Precedence

Main specification → appendix → prototype. Conflicts are recorded, never silently resolved. "Working default" means an assumption, not a decision.

## Evidence quality

- Vendor statements link to their documentation. Some were read through documentation search extracts rather than whole pages.
- Legal points come from law firm summaries. They are prompts for the lawyer, not legal conclusions.
- Items marked **Spike** in the ADRs are unproven unless their "Phase 1 result" says otherwise.
- Prototype logic was read from source code; its test results were not re-run.
