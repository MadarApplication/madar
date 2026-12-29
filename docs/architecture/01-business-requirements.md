# 01 — Business Requirements Summary and BR Inventory

Status: **Phase 0 draft, awaiting owner approval**. Sources are listed in [00-README.md](00-README.md).

Release names used in every document:

| Name | Spec term | Scope |
|---|---|---|
| **R1** | المرحلة 1 | Everything needed for the first deal and to protect its commission |
| **R2** | المرحلة 2 | Owner, client and broker portals |
| **R3** | المرحلة 3 | Automation and expansion |

"Phase 0–5" always means the owner's *engineering* phases. The mapping is in [16-roadmap.md](16-roadmap.md).

## 1. What Madar is

A B2B platform for **non-residential** property in Egypt: factories, warehouses, industrial land, shops, showrooms and mall units. R1 covers **sale and rent** only. Assignment (التنازل) is excluded and must not be visible in the UI. Launch areas are 10th of Ramadan (industrial), Nasr City (commercial) and Fifth Settlement (both).

Madar earns a commission only from a party for whom it holds **independent evidence**. So the product is mainly an *evidence system with a CRM attached*: the acknowledgment, protection, owner consent, attendance, contract and receipt records are what make revenue enforceable.

## 2. The revenue chain

```mermaid
flowchart LR
  A[Verified property<br/>two reviewers] --> B[Published listing]
  B --> C[Viewing request LD<br/>+ acknowledgment ACK]
  C --> D[Protection<br/>provisional or active]
  D --> E[Qualification, viewing,<br/>attendance code]
  E --> F[Documented agreement]
  F --> G[Deal + component locks<br/>+ pinned policy]
  G --> H[Contract version<br/>value reviewed + SHA-256]
  H --> I[Completion confirmed<br/>by a different person]
  I --> J[First payment proof]
  J --> K[Independent approval<br/>of each line]
  K --> L[Receipts + invoice no.]
```

A missing link stops the chain. No code path may create a due amount from a signature alone (BR-11).

## 3. The six rule clusters that carry the risk

1. **Evidence-based lines (BR-39, 44, 46).** A deal never creates commission lines automatically. Client line: completed ACK or active protection. Owner line: active agreement *and* the client came through Madar. Broker line: accepted terms *and* Madar brought the client. No evidence means no line, and the reason is shown.
2. **Entitlement (BR-11, 24, 40, 52).** Contract signed in a Madar-run session with a commission clause, first payment proof, and approval by finance or top management who did not take part.
3. **Contract versions (BR-43, 45).** The reviewed contract value is the only calculation base. A new version recalculates uncollected lines, drops their approvals and keeps history.
4. **Protection (BR-13, 14, 20, 61).** Starts at the first documented interaction, covers the whole property, is provisional while the ACK is pending, lapses after 7 days, and lasts 12 months pinned per client.
5. **Component locks (BR-26, 27, 28, 59).** One active deal per physical component, enforced atomically in the database.
6. **Confidentiality (BR-21, 30, 36, 63).** Owners and brokers never see client identity or budget. The public never sees address, plot or owner.

### Worked amounts (from the spec's tests)

| Case | Lines (net, before VAT) |
|---|---|
| Sale 50,000,000; Madar brought buyer; owner has own broker | Buyer 625,000 only (T1) |
| Same, seller has an active agreement | 625,000 + 625,000 (T2) |
| Buyer ACK + registered broker with accepted terms | 625,000 + broker fee 125,000 (T3) |
| Buyer came directly + broker | None (T4) |
| New contract version at 45,000,000 | 562,500 + 562,500; approvals dropped (T11) |
| Rent 40,000 per month, quarter month | 10,000 per party with evidence (BR-09) |

## 4. Non-functional requirements

| Item | Requirement |
|---|---|
| Backup | Daily, stored separately, restore rehearsed before launch |
| Availability | 99.5% monthly |
| Speed | Public page opens in under 2.5 s on 4G |
| SEO | Server-rendered public pages, sitemap, WhatsApp link preview (image, title, price) |
| Funnel | UTM kept from first visit to deal |
| Environments | Development, staging and production separated; no production data in staging |
| Inbox | Every source creates an inbox record within one minute |

## 5. BR inventory

"R1 server" follows the spec's own table for BR-01–42 and its `[أول صفقة]` / `[التوسع]` tags for BR-47–76. Rules are binding in every release even when their screen comes later.

### Accounts and access
| BR | Rule | Release |
|---|---|---|
| BR-01 | An account is a person; a company is a separate entity linked by capacity (representative, owner, employee) | R1 |
| BR-02 | One account may hold several external roles; Madar staff accounts are fully separate | R1 |
| BR-03 | Login by mobile code only, no password | R1 |
| BR-04 | Verification per role: phone, commercial register and tax card, broker registration, national ID | R1 |

### Commercial model and commission
| BR | Rule | Release |
|---|---|---|
| BR-05 | Two cases only: direct owner (non-exclusive) or registered broker offering an owner's unit | R1 |
| BR-06 | Whoever brought the client takes the commission; Madar never pays brokers | R1 |
| BR-07 | "Madar-assigned broker" role is abolished | R1 |
| BR-08 | Sale: 1.25% of the final contract value, only on each party with independent evidence | R1 |
| BR-09 | Rent: a number of monthly rents, starting at a quarter month; not based on contract length | R1 |
| BR-10 | Registered broker fee on sale: 0.25%, if terms accepted and Madar brought the buyer; no rent fee until decided | R1 |
| BR-11 | Entitlement needs all three: contract signed in a Madar session with the clause, first payment proof, independent approval | R1 |
| BR-12 | Commission terms are pinned to the deal at creation | R1 |

### Protection and acknowledgment
| BR | Rule | Release |
|---|---|---|
| BR-13 | LD is always recorded; protection is active if ACK is complete, else provisional for 7 days; it covers the whole property | R1 |
| BR-14 | Protection length is configurable (12 months) and pinned per client | R1 |
| BR-15 | 6-digit code, 5 minutes, 3 attempts, 3 codes per phone per hour. By WhatsApp only (D-43) | R1 |
| BR-16 | The code never blocks a request; the ACK can be completed later by a coordinator | R1 |
| BR-17 | Attendance is locked until the ACK is complete | R1 |
| BR-18 | A separate attendance code is given by the client on site | R1 |
| BR-19 | Owner can report an outside completion (becomes a claim) and object to a protection | R2 |
| BR-20 | Protection expiry does not remove Madar's right in an existing deal | R2 (data in R1) |

### Requests and deals
| BR | Rule | Release |
|---|---|---|
| BR-21 | RQ = client spec; LD = link to a listing; owner and broker see LD only, without identity or budget | R1 |
| BR-22 | Only Madar creates deals: from an accepted offer (R3) or a documented agreement on an LD (R1) | R1 |
| BR-23 | Five stages: preliminary agreement, documentation, completed, not completed, cancelled | R1 |
| BR-24 | Two-person rule for completion and for approval | R1 |
| BR-25 | No cancellation with approved, collected or claimed entitlement except by settlement decision | R1 |
| BR-26 | Property → components → scopes → listings; at least one default component | R1 |
| BR-27 | Sale is for the whole property only; rent may be partial | R1 |
| BR-28 | Overlapping scopes are alternatives; a deal locks every shared component atomically | R1 |
| BR-29 | No publishing before ownership and representative checks by two different reviewers | R1 |
| BR-30 | Address, plot and owner data are never public, including in video | R1 |
| BR-31 | Site access permission: separate from marketing, with days, hours and expiry; owner can stop it instantly | R2 |

### Brokers and referrers
| BR | Rule | Release |
|---|---|---|
| BR-32 | Only a registered broker lists units and represents owners | R2 |
| BR-33 | A referrer only submits an owner's number; the first proven source wins | R1 |
| BR-34 | No payment to referrers until legal advice; each status has its own record | R1 |
| BR-35 | Broker representation is proven by the owner's code, not paper | R2 |
| BR-36 | A broker does not negotiate, accept offers or see the client | R2 |

### Audit and commission engine
| BR | Rule | Release |
|---|---|---|
| BR-37 | Every action is logged (actor, role, time, record); the log cannot be edited or deleted | R1 |
| BR-38 | ACKs, attendance evidence and documents are immutable | R1 |
| BR-39 | Each line has its own reason and evidence; no automatic lines | R1 |
| BR-40 | The approver personally confirms the session and the clause, with the contract in view | R1 |
| BR-41 | Sale follows the same stages, documents and collection as rent | R1 |
| BR-42 | Settled rules (BR-11, 13, 24, 39) are never settings toggles | R1 |
| BR-43 | Contract value is recorded and reviewed with each version and is the only base | R1 |
| BR-44 | Lines are built from real evidence records; a record change recalculates only its party's line | R1 |
| BR-45 | Each contract version is a separate record; approval and collection point to its ID and hash | R1 |
| BR-46 | The commission engine is generic; nothing hardcoded | R1 |

### Disclosure (v1.1)
| BR | Rule | Release |
|---|---|---|
| BR-47 | Before the code button, uncollapsed: rate, base, payer, due time, VAT treatment, EGP example | R1 |
| BR-48 | The code message has the rate and a link; the ACK stores the exact text and rate shown | R1 |
| BR-49 | Property page and "leave a request" say search and viewing are free | R1 |
| BR-50 | Completing a pending ACK shows the same data | R1 |
| BR-51 | Client may declare prior knowledge; management reviews; acceptance removes protection and the client line | R1 |

### Roles and money (v1.1)
| BR | Rule | Release |
|---|---|---|
| BR-52 | Server role check per action; approval and collection by finance, or top management if there is no finance or finance took part | R1 |
| BR-53 | Each line shows net, VAT and gross | R1 |
| BR-54 | Each collection has an invoice; e-invoice number typed manually | R1 (auto link: expansion) |
| BR-55 | Partial collection allowed; zero, negative or over-remaining rejected | R1 |
| BR-56 | Refund or correction is a reversing record with a reason and a second person's approval | R1 |
| BR-57 | Due and overdue beyond a period (30 days) appears in a finance follow-up list | Expansion |

### Listing lifecycle and operations (v1.1)
| BR | Rule | Release |
|---|---|---|
| BR-58 | Listing states: draft, published, paused, reserved, rented, sold, expired; completion updates it and removes it from search | R1 |
| BR-59 | Rent lock ends at contract end or early termination; after sale the property closes | R1 |
| BR-60 | Availability reconfirmed periodically (30 days) or the listing pauses | Expansion |
| BR-61 | Client identified by mobile; property by area, plot and owner mobile; duplicates shown; first active protection wins | R1 rule; auto detection: expansion |
| BR-62 | Staff screen; deactivation requires handing over open requests and deals | R1 |
| BR-63 | Owner agreement allows revealing a protected client's identity at claim time only | R1 |

### Privacy and security (v1.1)
| BR | Rule | Release |
|---|---|---|
| BR-64 | Privacy policy and explicit consent before collecting any number (Law 151/2020) | R1 |
| BR-65 | An owner number from a referrer is for first contact only; if refused, delete or anonymise | R1 |
| BR-66 | Code limits per phone, device and IP; daily message cost cap with alert | R1 |
| BR-67 | User text shown as text and validated on the server; uploads have type, size and virus checks | R1 |
| BR-68 | Staff log in with a second factor that is not SMS | R1 |

### v1.2
| BR | Rule | Release |
|---|---|---|
| BR-69 | Owner agreement may be a code or message consent; signature not required | R1 |
| BR-70 | Four consent states visible to staff only; verbal or refused means no owner line | R1 |
| BR-71 | A changed rate requires new consent; consent ends by its term or by message; earlier deals unaffected | R1 |
| BR-72 | Data collector role per area, mobile entry, no access to requests, clients, deals or commissions | R1 |
| BR-73 | Collector's property is "pending review"; the adder cannot verify it | R1 |
| BR-74 | Every property has a dated source; changing it needs a record and approval | R1 |
| BR-75 | Listings found elsewhere are internal "threads" and are never published before contact and consent | R1 |
| BR-76 | Periodic availability checks are assigned to the area's collector | Expansion |

**Count: 76 rules, BR-01 to BR-76, no gaps.**

## 6. What must not be built

- Residential property, assignment, partial sale.
- Any payment to a broker or referrer.
- "Field researcher" (الباحث الميداني): undefined in the spec.
- Every item in the spec's "display only" list: persona switcher, visible codes, simulate buttons, path tracker, phase badges, invented statistics.
- Toggles for BR-11, 13, 24 or 39.
