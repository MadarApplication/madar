# 32 — Module 3.3: Commission engine

Built on 30 December 2026 on the branch `feat/3.3-commissions`, on the development machine only. D-01 to D-05 were approved before it started. **Approved by the owner on 30 December 2026, with D-84 to D-87.**

## 1. Completed work

- Each party of a deal has one commission line when evidence supports it, or a stated reason why it has none (BR-39).
- The rate is the one in the party's own evidence (D-02). The amount comes only from the current contract version (BR-43), with VAT and the total (BR-53, D-04).
- Lines follow their evidence by themselves: acknowledgment, prior-knowledge claim, owner agreement, broker terms, contract versions, the deal's stage, and a new policy that sets VAT. Each change keeps the previous one in the line's history.
- Only top management can void an owner's agreement, also after a sale (D-01).
- Two faults of 3.2 are fixed: a sold property refused the voiding of its owner's agreement, and a request closed as won refused the acknowledgment and the claim of its own deal.

## 2. Files

`supabase/migrations/20261231000400_commission.sql`, `packages/contracts/src/deals.ts` and `permissions.ts`, `apps/web/app/components/deal-commission.tsx` and `property-consent.tsx`, and their tests. Screen with demo data: [commission lines](module-3.3/staff-deal-commission.png).

## 3. Architecture decisions

- One function works out all lines of a deal and writes only what changed.
- Deferred database triggers call it, so a new command cannot forget to. They run at the end of the transaction, one deal at a time. A job every minute covers a VAT rate whose policy takes effect later.
- Amounts are exact decimals in piastres, rounded half up.

## 4. Database changes

One migration: `commission_lines`, `commission_line_history`, the permission `agreement.void`, and the triggers. Existing deals are worked out by the migration. Not applied to any hosted database.

## 5. Business rules

BR-08, BR-09, BR-10, BR-39, BR-43, BR-44, BR-46, BR-53, BR-71; D-01, D-02, D-04, D-05.

## 6. Tests and results

| Check | Result |
|---|---|
| Type check, lint, format, build, bundle limit | Pass |
| Messaging, contracts, UI | 25, 36, 122 pass |
| Database, with T1, T2, T3, T5, T11, T12, T14, S3, S4, AT-53 | 202 pass |
| Web, API | 34, 93 pass |
| Browser journeys, this machine | 45 pass |
| Concurrency on a real Supabase | Passed on pull request #20 (all four jobs on the first run), with the acknowledgment and contract race run three times |

## 7. Known limitations

- No approval, entitlement, receipt or settlement (3.4). So BR-25 still finds no entitlement, and nothing is flagged as collected (AT-43).
- No list of lines and no finance queue: both moved to 3.4. Lines are seen on the deal.
- A withdrawn or expired agreement can be voided in the database, but the property screen offers the button only on the one in force.
- If the client never completes the acknowledgment, there is no line for the owner or the broker either (D-84).
- VAT shows as not set until a policy version sets it. The disclosure to clients already needs it.
- Approval cases T8, T9, T10 and collection T13, T17 belong to 3.4.

## 8. Remaining work

Modules 3.4 and 3.5.

## 9. Open decisions

D-84 to D-87 in [03](03-open-decisions.md). D-17 and the VAT rate are needed before or during 3.4.

## 10. Recommended next step

Review and approve 3.3 with D-84 to D-87, then module 3.4.
