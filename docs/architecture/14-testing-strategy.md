# 14 — Testing Strategy

## 1. Principle

The spec is explicit: a passing prototype test does not prove a server rule. Every rule marked for R1 is tested **against the API or the database, with no interface**.

| Layer | Tool | Covers |
|---|---|---|
| Unit | Vitest | Formatting, schemas, mappers, adapters |
| Database | pgTAP or Vitest on local Supabase | Constraints, functions, immutability |
| RLS | Same, one session per role | Rows and functions visible to each role |
| API | Vitest with Hono in workerd | Contracts, permissions, errors |
| Concurrency | Parallel real connections | Locks, codes, receipts |
| Component | axe and Playwright on `/design` | States, keyboard, both directions, languages and themes, 360 to 1920 px |
| Words and colours | Vitest | Both catalogues complete, no Arabic left in English, contrast of every pair in both themes |
| End to end | Playwright | Main journeys, mobile and desktop |

**Since Phase 1** database and API tests run the real migrations on PGlite, an embedded PostgreSQL. They need nothing installed and finish in seconds. **PGlite is PostgreSQL 19 and Supabase runs 17**, so what happens at commit and with permissions is proved only on the real Supabase in CI: module 2.4 passed here and failed there on a deferred trigger. PGlite has one connection and its `auth` is a small stand-in, so a second suite, `test:supabase`, covers login, access through the Data API and the races on a **real Supabase**. Browser tests imitate Supabase Auth. CI runs both.

**Since 2.3** both message adapters pass the same contract tests against answers copied from the providers' documentation, the background worker has its own workerd project, and `test:supabase` also covers races between dispatchers, consumers and the budget. **No test talks to Meta or Resend.** That the real services behave as documented is shown by the first real message, not by CI.

Important tests are themselves tested: one rule at a time is broken on purpose, and a test must fail.

Database tests never use a mock. Time-based rules take the clock as a parameter inside tests, so "day 8" is exact.

## 2. Test IDs

- `AT-nn` = acceptance test for `BR-nn`. For BR-01–42 the scenario is the one in the spec's rules table. For BR-43–76 it is defined in section 5.
- `T1–T24` and `S1–S11` keep the spec's and appendix's numbers.

## 3. Spec tests

| ID | Scenario | Expected |
|---|---|---|
| T1 | Sale 50,000,000, buyer ACK complete, owner's own broker | Buyer 625,000 only |
| T2 | Plus active seller agreement | 625,000 + 625,000 |
| T3 | Buyer ACK + accepted broker terms | 625,000 + 125,000 |
| T4 | Direct buyer + broker | No line |
| T5 | Buyer ACK pending | No buyer line |
| T6 | Contract saved without value review | Rejected |
| T7 | Deal owner confirms completion | Rejected |
| T8 | No first payment proof | Line stays expected |
| T9 | Confirmer approves | Rejected |
| T10 | Independent approval | Person, time, version and session proof stored |
| T11 | Both approved, new version at 45,000,000 | 562,500 each, approvals dropped, history kept |
| T12 | Seller agreement **voided** after approval | Seller line cancelled, buyer line untouched. Wording depends on D-01 |
| T13 | Collect buyer after the change | Collected. Gross amount depends on D-04 |
| T14 | Rent, ACK complete, owner agreement active | Two lines |
| T15 | Old browser data | **Not applicable to a server** (C-17) |
| T16 | Disclosure before the code button | Rate, payer, example, VAT |
| T17 | Collect 1 EGP | Partly collected. The spec expects a remainder of **624,999**, which is net − 1. The working default is gross − 1. **Depends on D-04** (C-04) |
| T18 | Completion | Listing rented or sold, out of search |
| T19 | Collector adds a property | Pending review, not public |
| T20 | A reply that is not from that number, on that message (was: wrong code, D-21) | No consent |
| T21 | «موافق» from that number on that message (D-21) | Active agreement |
| T22 | Verbal consent | No agreement |
| T23 | Collector opens deals | 403 |
| T24 | Reviewer first, sales manager second | Published |
| S1 | Collect against version 1 after version 2 | 409, no receipt |
| S2 | Seller agreement cancelled after approval | As T12 |
| S3 | ACK pending → complete, complete → removed | Line created, then cancelled unless collected |
| S4 | Policy rate changed, then new contract version | Pinned rate used |
| S5 | Owner or confirmer calls approval directly | 403 and audited |
| S6 | Generated properties and parties | Correct without code changes |
| S7 | Uninvolved salesperson approves | 403 |
| S8 | Code limits per IP and device | 429 |
| S9 | Reversal instead of edit | New row, original unchanged |
| S10 | HTML in inputs | Shown as text |
| S11 | Zero or over-remaining | Rejected |

Two unnumbered tests are also kept: a request on one listing is stored on that listing, and "leave a request" really sends a code.

## 4. Concurrency tests

Each runs 50 rounds with real parallel connections.

| ID | Race | Invariant |
|---|---|---|
| CC-01 | Two deals on overlapping scopes | Exactly one succeeds |
| CC-02 | Two deals whose component order is reversed | One succeeds, no deadlock |
| CC-03 | Deal vs re-splitting the property | Never a deal on a missing component |
| CC-04 | Two receipts that together exceed the remainder | Collected ≤ gross |
| CC-05 | Approval vs new contract version | No approval left on an old version |
| CC-06 | Receipt vs new contract version | Receipt fails, or line is flagged |
| CC-07 | Double approval, double reversal | One row |
| CC-08 | Four parallel wrong codes | At most three attempts counted |
| CC-09 | Same idempotency key twice | One effect |
| CC-10 | ACK completed while the lapse job runs | One valid final state |
| CC-11 | Two reviewers, same step | One accepted |

## 5. Acceptance tests defined here (BR-43–76)

| ID | Expected |
|---|---|
| AT-43 | New value recalculates uncollected lines; a collected line is unchanged and flagged |
| AT-44 | Changing one party's record changes only that party's line |
| AT-45 | Receipt or approval naming an old version is rejected |
| AT-46 | Same as S6 |
| AT-47 | Disclosure API returns all six items; ACK is refused if its disclosure version is missing |
| AT-48 | Stored text and rate equal what was sent, byte for byte |
| AT-49 | Free-search text present in server HTML of both pages |
| AT-50 | Completing without a disclosure reference is rejected |
| AT-51 | Accepted: no protection, no client line, request continues. Rejected: protection continues, client told why |
| AT-52 | Executive approves only when finance is absent or took part |
| AT-53 | Net + VAT = gross in both VAT modes |
| AT-54 | Receipt without an invoice number is rejected |
| AT-55 | As T17 and S11 |
| AT-56 | Reversal approved by its requester or by the original recorder is rejected; an approved reversal reopens the line's remainder |
| AT-57 | Due for 31 days appears in the list |
| AT-58 | As T18; old link shows "unavailable" with similar items |
| AT-59 | Lock released at contract end and on early termination; sale lock never released |
| AT-60 | No confirmation for 30 days pauses the listing |
| AT-61 | Same phone maps to one contact; duplicate property is reported |
| AT-62 | Deactivation with open work returns 409. *Open:* 2.1 proves only the gate, because requests (2.7) and deals (3.1) do not exist yet |
| AT-63 | Identity reveal without the clause or without a claim is rejected; each use is logged |
| AT-64 | No contact row without a consent row |
| AT-65 | Refused owner's name and phone are gone from every table |
| AT-66 | As S8, plus cost cap alert, requests still saved at the cap, and **staff can still log in when the public reserve is empty** |
| AT-67 | Script text is harmless; wrong type, oversize and test-virus files are blocked. *Files done in 2.2, against a real ClamAV and Storage in CI* |
| AT-68 | Staff session without TOTP gets 403 everywhere |
| AT-69 | Consent stores text, phone, time, channel |
| AT-70 | Verbal or refused gives no owner line; state never appears in client responses |
| AT-71 | New rate needs new consent; withdrawal leaves earlier deals unchanged |
| AT-72 | Collector is refused on every request, client, deal and commission endpoint |
| AT-73 | Adder reviewing their own property is rejected |
| AT-74 | Source change without approval has no effect |
| AT-75 | Thread cannot become a listing without contact, review and consent state |
| AT-76 | Check assigned to the area's collector |

## 6. Standing safety tests

1. **Endpoint × role matrix** generated from the RBAC file; a new endpoint without an entry fails the build.
2. **Leak scanner:** seeds unique marker names, phones, budgets and addresses, calls every public, owner and broker endpoint, and searches the raw responses.
3. **Immutability:** tries `UPDATE` and `DELETE` on every insert-only table as every role.
4. **Absent features:** no path pays a broker or referrer; no setting for BR-11, 13, 24, 39.
5. **Migrations** run from zero, and against a copy of the previous release with generated data.

## 7. Release gate for R1

All of T1–T24 except T15, S1–S11, CC-01–11, the R1 `AT` tests, a restore rehearsal, LCP under 2.5 s on simulated 4G, no serious axe findings, and an independent security review. Coverage percentage is reported but is not a gate; untested *rules* are.

Where the measurable items stand after phase 5A ([35](35-phase-5a-report.md)): the restore rehearsal (`scripts/restore-rehearsal.sh`, database only) and LCP on simulated 4G (laboratory figure, server on the same machine) run in CI. The independent security review has not been done.
