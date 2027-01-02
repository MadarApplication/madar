# 02 — Conflict Register

Nothing here has been silently resolved. **"Working default"** is what the design documents assume so that Phase 0 could be completed. It is not a decision. Decisions are collected in [03-open-decisions.md](03-open-decisions.md).

Severity: **Critical** = changes money or legal evidence. **High** = changes schema or scope. **Medium** = changes behaviour. **Low** = wording or clean-up.

## A. Conflicts inside the main specification

| ID | Sev. | Conflict | Working default | Decision |
|---|---|---|---|---|
| C-01 | Critical | **Revoking an owner agreement after the deal.** BR-71: revocation does not affect lines of deals made before it. BR-44, T12 and S2: cancelling the seller's agreement after approval makes the line "cancelled". | Two different events. `revoked` (owner withdraws; no effect on existing deals, BR-71) and `voided` (Madar finds the evidence invalid; line cancelled, S2/T12). | D-01 |
| C-02 | Critical | **Which rate binds the client.** BR-12 pins the policy at *deal creation*. BR-47: nobody is charged a rate they did not see, and BR-48 stores the rate shown in the ACK. If policy changes between ACK and deal, the two differ. The same applies to the owner's agreement rate and the broker's accepted rate. | Each line uses the rate in *its own evidence record* (ACK, agreement, broker terms). The deal pins the policy version for everything else. S4 still passes. | D-02 |
| C-03 | Critical | **Partly collected line + new contract version.** BR-43 covers "uncollected" and "collected" lines only. BR-55 later added "partly collected". | Treated as collected: amount frozen, flagged "needs settlement decision", further collection blocked. | D-03 |
| C-04 | Critical | **Collection total: net or gross.** BR-55: receipts must equal the *gross*. T17: 1 EGP from 625,000 leaves 624,999, which is the *net*. With 14% VAT added the gross is 712,500 and the remainder 712,499. | BR-55 wins. T17 is rewritten with a gross figure. | D-04 (accountant) |
| C-05 | Critical | **Manual change to a commission.** Section 1.3 and `commission_lines` allow an edit with a reason. BR-39/44/46 say lines come only from evidence, and BR-43 says the contract value is the only base. No role, limit or approval effect is defined. | No manual edit is exposed. The column exists but stays unused. | D-05 |
| C-06 | High | **"Existing deal" at protection expiry (BR-20).** Default column: "accepted offer or later". Acceptance test 20 uses "preliminary agreement". R1 has no offers at all. | An existing deal is one at "preliminary agreement" or later, or an accepted offer once offers exist. | D-06 |
| C-07 | High | **Is the entitlement rule configurable?** The introduction and the Settings entity list it as configurable. BR-11 and BR-42 forbid it. | Not configurable. | — (BR-42 is explicit) |
| C-08 | High | **Source of a deal.** Section 3.1: "created from an accepted offer only". BR-22: documented agreement in R1. | BR-22 plus the v1.1 amendment, which states that it overrides older text. | — |
| C-09 | High | **Finance approval release.** Roles table says R3. BR-52 and the v1.1 amendment say R1. | R1. | — |
| C-10 | High | **Broker property in R1.** BR-35 needs the owner's code before a broker unit is published, but the flow is R2. Broker fees and "registered broker" sources are active in R1. | R1 has broker records and `broker_terms`. Staff may enter a broker unit, but it cannot be published until representation is confirmed by the owner's code, sent by staff. | D-07 |
| C-11 | High | **Selling a leased property.** BR-59 keeps the rent lock until the contract ends. BR-27/28 require a sale to lock *all* components. So a property leased through Madar cannot be sold through Madar for the whole lease. | Implemented as written: blocked. | D-08 |
| C-12 | Medium | **Can "leave a request" (RQ) proceed without a code?** BR-16 says the code never stops a request, but its text concerns the ACK. The last test says RQ "sends a code before registering". | RQ is stored on submit and marked "phone unverified" until the code is entered. | D-09 |
| C-13 | Medium | **Listing states.** Entity table has 3, BR-58 has 7, the appendix proposes an 8th. | BR-58's 7. "Pending review" belongs to the *property verification* state, because the property exists before any listing does. | D-10 |
| C-14 | Medium | **Login.** BR-03 is mobile code only. BR-68 requires a non-SMS second factor for staff. | BR-03 for external users. Staff: mobile code + authenticator app (TOTP). | D-11 |
| C-15 | Medium | **Deletion vs evidence.** BR-65 and Law 151 require deletion. BR-37/38 forbid it. | Personal data lives in erasable tables; audit and evidence hold references only. ACK evidence keeps the phone under a legal-basis hold, subject to the lawyer. | L-03 |
| C-16 | Medium | **Settings screen is R3** but values must be changeable from R1. | R1 changes values through an audited command run by an authorised person; the screen comes in R3. | — |
| C-17 | Low | T15 (old browser data is wiped) must be "rewritten on the server", but has no server meaning. | Marked not applicable. | — |
| C-18 | Low | T9 expects BR-24 in one table and BR-52 in another. | Any 403. The body carries a stable error code. | — |

## B. Specification vs appendix v1.2

The appendix is subordinate: items marked "مقترح" need approval.

| ID | Sev. | Conflict or proposal | Working default | Decision |
|---|---|---|---|---|
| C-19 | High | BR-39 "signed agreement" vs BR-69 "signature not required". Appendix: active agreement = code, message or signed contract. | Appendix proposal (consistent with BR-69). | D-10 |
| C-20 | High | BR-73 (system reviewer verifies) vs BR-29 (two reviewers). Appendix: system reviewer first, sales manager second. | Appendix proposal. | D-10 |
| C-21 | High | Roles table lacks data collector and system reviewer. | Added with the appendix's permissions. | D-10 |
| C-22 | High | **Incentives deduct an "external broker share"**, but BR-06 says Madar pays no broker, so no such share exists. | Incentives are not calculated. | D-12 |
| C-23 | High | Incentives reward the collector for obtaining owner consent (4% of the owner line), while the same person requests the code on site. This is a direct motive to fake consent. | Controls in [09-security-threat-model.md](09-security-threat-model.md) (T-07). | D-12 |
| C-24 | Medium | Prototype economics uses a 10% staff incentive; the appendix uses 4% / 4% / 8% and tiers. | Neither is hardcoded; deal economics takes a manually entered, versioned figure. | D-12 |
| C-25 | Medium | `source_staff` and `closer_staff` must be recorded "before negotiation", but `deal_parties` only exists after a deal is created. | Recorded on the lead, copied to the deal party. | D-10 |

## C. Specification vs prototype

The specification wins on every row.

| ID | Sev. | Prototype behaviour | Correct behaviour |
|---|---|---|---|
| C-26 | High | **The file supplied is v1.5; the appendix requires v1.6**, which adds the data collector and owner consent screens. | Screens designed from BR-69–76 until v1.6 arrives (D-13). |
| C-27 | High | Says the address and owner data "reach you after the viewing request and qualification". | The spec gives no such permission: the seeker never sees the owner's identity (roles table) and messages use a public meeting point. Address after qualification is an open gap (D-14). |
| C-28 | High | Broker fees screen shows a rent-based fee. | No rent fee line until decided (BR-10). |
| C-29 | Medium | VAT hardcoded at 14%, added. | Versioned policy value set by the accountant (BR-53). |
| C-30 | Medium | Protection covers one listing in the demo path. | Whole property (BR-13). |
| C-31 | Medium | Shows an unverified listing ("يحتاج تحقق") to a client. | Never published before verification (BR-29). |
| C-32 | Medium | Public cards show street names and exact industrial zones. | Public area is a controlled value. Street precision needs a rule because one street plus frontage can identify a unit (D-14). |
| C-33 | Medium | Attendance code has 4 digits; the spec gives no length. | 6 digits, attempt-limited. |
| C-34 | Low | "Leave a request" offers only two areas. | Three areas (v1.2). |
| C-35 | Low | Property source list differs from BR-74. | See C-36. |

## D. Gaps: the documents do not say

| ID | Sev. | Gap | Working default | Decision |
|---|---|---|---|---|
| C-36 | High | BR-74 lists four sources (collector, marketing, owner, sales) and omits referrer (BR-33), registered broker, and external thread (BR-75). | Seven values. | D-10 |
| C-37 | High | "Participant" in a deal is never defined beyond owner and confirmer. | Owner and confirmer, as BR-24 states. Wider list recommended. | D-15 |
| C-38 | High | **Deadlock.** With no finance role, top management approves. If the only executive ran or confirmed the deal, nobody can approve. | System blocks and explains. Minimum staffing stated in D-15. | D-15 |
| C-39 | High | Settlement decision (BR-25, BR-43) has no owner, form or effects. | Entity designed; the command is disabled until defined. | D-03 |
| C-40 | High | Protection identifies a client by phone. A company can return with a colleague's phone and avoid it. | Phone only, as BR-61 states; same-company match shown as a warning. | D-16 |
| C-41 | Medium | Commission while a prior-knowledge declaration (BR-51) is under review. | Line approval blocked until the review is closed. | D-17 |
| C-42 | Medium | Allowed stage transitions are not listed. | Proposed state machine in [06-database.md](06-database.md) §5. | D-10 |
| C-43 | Medium | Owner consent has a term but no default length. | No default; the value must be set before the first request. | D-18 |
| C-44 | Medium | Rounding of fractions of a pound is undefined. | Integer piastres, half-up, once per line. | D-04 (accountant) |
| C-45 | Medium | Listing state after a lease ends. | Moves to paused until availability is confirmed. | D-10 |
| C-46 | Medium | Who manages staff accounts (BR-62), and who may confirm completion. | Top management; sales manager, coordinator or top management, never the deal owner. | D-15 |
| C-47 | Medium | "One party per capacity" does not fit co-owned property. | One party with a representative; co-owners in the document set. | L-06 |
| C-53 | High | BR-66 asks for a daily message cost cap with an alert. It does not say whether sending **stops** at the cap. If it stops, staff login stops too, because staff also need a mobile code: an attack on public forms could lock the whole team out. | Public sending stops at the cap, with separate reserves: public traffic can never use the staff share. See [10-messaging-whatsapp.md](10-messaging-whatsapp.md) §6. | D-10 |
| C-54 | Low | The conversion rate is "deals ÷ requests" without saying which period each side belongs to. Deals close months after the request, so a monthly figure can mislead. | The spec's formula, both counted in the selected period. **Proposed addition:** a second figure that follows the requests created in one month. Same for days to close: the spec's average, with the median as an addition. | D-10 |
| C-55 | Medium | Prototype `cl-home` says owners see activity, area and size range. BR-21 and spec 2.1 say client type, activity and source. | Follow the specification. | D-127 |

## E. Owner's master prompt vs specification

| ID | Sev. | Conflict | Proposal | Decision |
|---|---|---|---|---|
| C-48 | High | The prompt puts WhatsApp in **Phase 4**. The spec needs SMS and WhatsApp in **R1**; login, ACK and owner consent depend on them. | Build the messaging core in Phase 2 and finish WhatsApp journeys before the first launch. | D-19 |
| C-49 | High | The prompt puts portals (Phase 4) before production readiness (Phase 5). The spec forbids launching portals before R1 runs live. | Run Phase 5 twice: once for R1 and again after the portals. | D-19 |
| C-50 | High | The approved stack names only Meta for messaging. The spec's primary channel is **SMS**, so a provider is missing. | Closed: the owner decided against SMS on 29 December 2026. | D-20, D-43 |
| C-51 | High | The prompt allows OTP over WhatsApp. Meta requires fixed-text authentication templates for codes, which cannot carry the rate and link required by BR-48/69. | See [10-messaging-whatsapp.md](10-messaging-whatsapp.md) §3. | D-21 |
| C-52 | Medium | The stack has no malware scanner; BR-67 requires one. | See ADR-011. | D-22 |
