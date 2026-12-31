# 34 — Module 3.5: Deal economics, the sales dashboard and incentive data

Built on 31 December 2026 on the branch `feat/3.5-economics`, on the development machine only. D-12 was approved before it started. **Approved by the owner on 31 December 2026, with D-95 to D-102.**

## 1. Completed work

- Each deal shows its commission revenue (net), the direct costs staff enter, the contribution and what was actually collected. A wrong cost is reversed, never edited.
- A sales page: the four numbers (verified properties, qualified requests, viewings, deals) by month or the last 7 days, per person and per area; expected, approved-uncollected and collected commission; conversion, days to close and advert cost per deal.
- Advert spend by month and area, typed by managers.
- Incentive data for finance as two files: every collection, reversal and refund of a month with who did what, and the properties first published in it. No percentage and no amount owed (D-12).

## 2. Files

`supabase/migrations/20261231000600_economics_reports.sql`, `apps/api/src/modules/reports/routes.ts`, `packages/contracts/src/reports.ts`, `apps/web/app/components/sales-dashboard.tsx`, `deal-economics.tsx` and `csv.ts`, and their tests. Screens with demo data: [the sales page](module-3.5/staff-sales.png), [by person](module-3.5/staff-sales-people.png), [conversion](module-3.5/staff-sales-money.png), [adverts](module-3.5/staff-sales-adverts.png), [on a phone](module-3.5/staff-sales-phone.png), [a deal's economics](module-3.5/staff-deal-economics.png).

## 3. Architecture decisions

- Figures are counted from the records each time. Nothing is stored as a total that could drift.
- Days and months are Cairo's. Reversals and refunds are dated the day they are agreed. A receipt's date is typed, so one recorded late changes an earlier month; the export carries both dates.
- People, areas and totals come from one list of events. Requests with no assignee are in the totals and areas but in no person's row.
- The database filters by scope: coordinators and sales see their own work, and no money without `commission.read`.

## 4. Database changes

One migration: `deal_costs` (insert only), `ad_spend`, and the permission `report.ad_spend` for the sales manager and top management. Not applied to any hosted database.

## 5. Business rules

Specification 1.3 (dashboard and deal economics), the appendix on incentives as data only; BR-06, BR-34; D-12; C-54.

## 6. Tests and results

| Check | Result |
|---|---|
| Type check, lint, build, bundle limit | Pass |
| Messaging, contracts, UI | 25, 36, 122 pass |
| Database | 220 pass |
| Web, API | 35, 93 pass |
| Browser journeys, this machine | 45 pass |
| Concurrency on a real Supabase | Runs in CI only |

## 7. Known limitations

- Incentives are not calculated, and the appendix's rates, targets and fake-advert deduction are not stored anywhere.
- The property's kind of source is not pinned on a deal, so the export shows the kind as it is now. The staff member credited is the pinned one.
- “Closer” in the export is whoever ran the deal when it completed; the party record has no closer of its own.
- Open requests, overdue follow-ups, upcoming viewings, and expected and uncollected money are as of now, whatever period is chosen.
- Cost per deal needs a whole month and covers the whole company; there is none per area.
- The role home pages of [12](12-ui-ux-architecture.md) are not built. The page has numbers and tables, no charts.
- Reversing a cost is tested in the database, not driven in the browser.

## 8. Remaining work

This is the last module of Phase 3.

## 9. Open decisions

D-95 to D-102 in [03](03-open-decisions.md). Still open from before: the VAT rate and D-86 with the accountant.

## 10. Recommended next step

Review and approve 3.5 with D-95 to D-102. Nothing further is started before that.
