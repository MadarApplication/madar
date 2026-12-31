# 36 — Companies and role verification (BR-01, BR-04)

Built on 31 December 2026 on the branch `feat/5a-role-verification`, on the development machine and CI only. No hosted database was touched. Approved by the owner on 31 December 2026, with D-103 to D-109.

## 1. Completed work

- A customer's page: ask to be a registered broker or a referrer, link to a company by a capacity, and see the state and the reason of a rejection.
- A queue for whoever holds `role.verify`: upload the papers, compare them with what was typed, approve or reject.
- A role that is pending, rejected or past its registration grants nothing.

## 2. Files

`supabase/migrations/20261231000800_role_verification.sql`, `packages/contracts/src/verification.ts`, `apps/api/src/modules/verification/routes.ts`, `apps/web/app/components/public-account.tsx`, `verification-list.tsx` and `verification-record.tsx`, their pages, and tests. Screens with demo data: [the customer's page](module-5a-roles/account.png), [on a phone](module-5a-roles/account-phone.png), [the queue](module-5a-roles/verifications.png), [one request](module-5a-roles/verification.png).

## 3. Architecture decisions

- A request and its decision are two insert-only records. One decision per request is enforced by its key.
- A paper is a document like any other, with the same scan. The document commands answer for these papers with their own check and keep their old answer for everything else.
- A company is one record by its register number. It carries what the first approved papers showed; what each person typed stays on their own request.
- An approval names the papers the reviewer saw, and is refused if a newer copy has arrived.

## 4. Database changes

One migration: `companies`, `company_members`, `verification_requests`, `verification_decisions`; documents may belong to a verification and have four new kinds. Not applied to any hosted database.

## 5. Business rules

BR-01, BR-02 (staff are refused), BR-04. The choices the specification does not make are D-103 to D-109 in [03](03-open-decisions.md).

## 6. Tests and results

| Check | Result |
|---|---|
| Type check, lint, format, build, bundle limit | Pass |
| Messaging, contracts, UI, database, web, API | 25, 36, 122, 229, 35, 94 pass |
| Browser journey: request, paper, decision, result | Pass on this machine; all journeys pass in CI (PR #31) |
| Two decisions at once on a real Supabase | Pass in CI (PR #31); exactly one decision is taken |

## 7. Known limitations

- Customers do not upload papers, and are not messaged about a decision: they see it on their page.
- The public header still offers “sign in” to someone who has signed in; the page is linked from the footer. There is no sign-out on the public site.
- Nothing yet depends on a verified role or a company, because the portals are R2.
- A deal party cannot be a company, and protection stays per phone (D-16).
- A reviewer cannot withdraw an approval, and a broker cannot renew until the registration has ended.
- National ID scans are stored. Erasing a person keeps them (see [37](37-privacy-report.md)).

## 8. Remaining work

The other items of [35](35-phase-5a-report.md) §8.

## 9. Open decisions

D-103 to D-109.

## 10. Recommended next step

Approve with D-103 to D-109, then the missing protections of [35](35-phase-5a-report.md) §8.
