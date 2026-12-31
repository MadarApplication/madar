# 33 — Module 3.4: Approval, receipts, reversal and settlement

Built on 31 December 2026 on the branch `feat/3.4-approval-receipts`, on the development machine only. D-17 was approved before it started. **Approved by the owner on 31 December 2026, with D-88 to D-94.**

## 1. Completed work

- A line is approved by finance, with the contract in view and the two confirmations of BR-40. Top management does it only when no finance person is free (D-88). Whoever took part in the deal cannot.
- No approval while VAT is not set (D-04) or a claim of prior knowledge waits (D-17, all lines of the deal).
- Receipts carry the contract version, a proof, the e-invoice number and a method. Partial amounts are taken; zero and more than the rest are refused.
- A reversal is asked by one person and agreed by another. Nothing is edited or deleted.
- A line with money on it is never recalculated. It waits for top management: keep, collect the difference, refund the difference or cancel (D-03).
- A list of the lines that wait, by what they wait for.
- Fixed from 3.3: an agreement given after the first one could re-price a line of an earlier deal (BR-71).

## 2. Files

`supabase/migrations/20261231000500_approval_receipts.sql`, `apps/api/src/modules/commissions/routes.ts`, `packages/contracts/src/deals.ts`, `apps/web/app/components/deal-money.tsx` and `commission-list.tsx`, and their tests. Screens with demo data: [the list](module-3.4/staff-commissions.png), [approval](module-3.4/staff-commission-approve.png), [after a collection](module-3.4/staff-commission-collected.png).

## 3. Architecture decisions

- The engine compares what the evidence says with what the line holds, apart from approval and collection. So an approval drops only when something owed really changes.
- Every money command locks property, deal, the deal's commission lock, then the line: the order the engine uses.
- Money going back is one flow for reversals and refunds: a request, then a second person.
- Approval, receipt, decision and settlement commands need an idempotency key.

## 4. Database changes

One migration: `commission_events`, `receipts`, `money_back_requests`, `settlement_decisions`, new columns and states on `commission_lines`, the document kind `receipt_proof`, and `settlement.decide` for top management. Not applied to any hosted database.

## 5. Business rules

BR-11, BR-24, BR-25, BR-40, BR-43, BR-45, BR-52, BR-54, BR-55, BR-56, BR-71; D-03, D-04, D-17, D-78.

## 6. Tests and results

| Check | Result |
|---|---|
| Type check, lint, build, bundle limit | Pass |
| Messaging, contracts, UI | 25, 36, 122 pass |
| Database, with T8 to T10, T13, T17, S5, S7, S9, S11, AT-43, AT-45, AT-52, AT-54, AT-56 | 215 pass |
| Web, API | 34, 93 pass |
| Browser journeys, this machine | 45 pass. In CI a demo screen width test failed twice at 360px, on different pages; it measured before the layout settled and now waits for it |
| Concurrency on a real Supabase (CC-04 to CC-07, CC-09) | Passed on pull request #22; not run on this machine |

## 7. Known limitations

- Settlement, reversal and refund screens are not driven in the browser; their rules are tested in the database.
- A line is worked on its deal's page. The list only finds it.
- No overdue list (BR-57, expansion) and no printed or e-invoice link (BR-54, expansion).
- A receipt proof that was uploaded and not used stays on the deal.
- A new finance person is not told by a notification that a line waits.

## 8. Remaining work

Module 3.5.

## 9. Open decisions

D-88 to D-94 in [03](03-open-decisions.md). The VAT rate and D-86 are still to be confirmed with the accountant: the 14% here is demo data.

## 10. Recommended next step

Review and approve 3.4 with D-88 to D-94, then module 3.5.
