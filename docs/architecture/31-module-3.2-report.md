# 31 — Module 3.2: Contract versions and completion

Built on 30 December 2026 on the branch `feat/3.2-contracts`, on the development machine only. The confirmer part of D-15 was approved before it started. **Approved by the owner on 30 December 2026, with D-78 to D-83.** D-78, D-81 and D-83 were built after that approval, in `20261231000300_completion_decisions.sql`; sections 7 and 9 describe the module before it.

## 1. Completed work

- In documentation, staff upload the contract and record a version of it: the value read on it, a confirmation that they checked it, the lease end for a rent, and an optional note on the signing session (BR-43, BR-45).
- They record the proof of the first payment (BR-11).
- A coordinator, sales manager or top management who never ran the deal confirms completion (BR-24, D-15). The confirmation names the contract version they saw.
- A completed lease holds its parts until the end date; its listing shows rented. A job releases ended leases every minute, and an early end can be recorded (BR-59).
- A completed sale marks the listing sold, expires the other listings of the property, and closes the property to every change (BR-41, BR-59).

## 2. Files

`supabase/migrations/20261231000200_completion.sql`, `packages/contracts/src/deals.ts`, `apps/api/src/modules/deals/routes.ts`, `apps/api/src/jobs.ts`, `apps/web/app/components/deal-completion.tsx`, and their tests. Screens with demo data: [papers](module-3.2/staff-deal-papers.png), [confirmation](module-3.2/staff-deal-confirm.png), [completed](module-3.2/staff-deal-completed.png), [sold property](module-3.2/staff-property-sold.png).

## 3. Architecture decisions

- Contract versions are insert only; the current one is the highest number. Its hash is copied from the stored document.
- The sold mark is checked in the guards that property, listing and consent commands already pass through. The sale screens hide what they would refuse.
- Completion, a new contract version and cancellation lock the property and the deal, and compare the deal's version, so only one of two at once succeeds.
- Releasing ended locks and moving the listings is one function, used by the job and when a deal is made.

## 4. Database changes

One migration: table `contract_versions`; payment, confirmation and early-end columns on `deals`; `properties.sold_deal_id`; a new lock release reason and listing event cause; a rented listing counts as the offer's live listing. Not applied to any hosted database.

## 5. Business rules

BR-11 (the contract and the payment proof; entitlement itself waits for approval in 3.4), BR-23 (completed), BR-24, BR-41, BR-43 (value and review; no lines to recalculate yet), BR-45, BR-59, D-15 (confirmer part).

## 6. Tests and results

| Check | Result |
|---|---|
| Type check, lint, format, build, bundle limit | Pass |
| Messaging, contracts, UI | 25, 36, 122 pass |
| Database | 193 pass |
| Web, API | 34, 93 pass |
| Browser journeys, this machine | 45 pass |
| Concurrency on a real Supabase | Passed on pull request #17 (all four jobs passed on the first run) |

## 7. Known limitations

- No commission line or amount (3.3), no approval or entitlement (3.4). BR-40's confirmations belong to the approver.
- The payment proof has no amount or date of its own (D-83).
- The client's request stays at the deal stage after completion (D-81).
- A sold property cannot be sold again from the same record (D-80).
- A sales manager who never owned a deal can record its contract and then confirm it (D-78).
- The lease screens (end date, "leased until", ending early) were not driven in a browser. The browser journey covers a sale; the lease rules are tested in the database.

## 8. Remaining work

Modules 3.3 to 3.5.

## 9. Open decisions

D-78 to D-83 in [03](03-open-decisions.md). D-01, D-02, D-04 and D-05 are needed before 3.3.

## 10. Recommended next step

Review and approve 3.2 with D-78 to D-83, then answer D-01, D-02, D-04 and D-05 before module 3.3.
