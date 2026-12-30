# 30 — Module 3.1: Documented agreements, deals and component locks

Built on 30 December 2026 on the branch `feat/3.1-deals`, on the development machine only. D-06 and D-08 were approved before it started. **Approved by the owner on 30 December 2026, with D-72 to D-77.**

## 1. Completed work

- On a request about a listing, staff write down a documented agreement: value, months for a lease, the day each side agreed, and a message or a clean document (BR-22).
- A deal is opened from it. Its parts are locked together, or not at all (BR-28). A sale takes the whole property (BR-27).
- Every published listing that shares a locked part becomes reserved. When the deal ends it returns to paused, and a person publishes it again.
- Stages: preliminary agreement, documentation, fell through, cancelled. A reason is required to end a deal (BR-23, BR-25).
- Parties are recorded with what Madar held about each when the deal was made (BR-20).
- Deals list, deal record, and the agreement panel on the request.
- Deactivating a deal owner needs a hand-over first (BR-62). The deal and its request move together, and the history keeps the former owner.

## 2. Files

`supabase/migrations/20261231000100_deals.sql`, `packages/contracts/src/deals.ts`, `apps/api/src/modules/deals/routes.ts`, `apps/web/app/components/deal-list.tsx`, `deal-record.tsx`, `lead-deals.tsx`, `agreement-facts.tsx`, and their tests. Screens with demo data: [agreement](module-3.1/staff-agreement.png), [deal](module-3.1/staff-deal.png), [deals](module-3.1/staff-deals.png), [on a phone](module-3.1/staff-deal-phone.png).

## 3. Architecture decisions

- One partial unique index on locked components is the guarantee of BR-28. Commands also lock the property row first, then the request, then the components, so two commands wait for each other and cannot deadlock.
- A lease end is decided by the date when a deal is made, not by a job.
- The written agreement is a document of the request, not of the property, so that readers of the property do not learn who the client is.
- A trigger guards locked parts and their offers, and the two commands that reshape them answer with a refusal (CC-03).
- BR-25 asks one function, `app.deal_has_entitlement`. It answers no until module 3.3 has lines.

## 4. Database changes

One migration: `documented_agreements` and `deal_stage_events` (insert only), `deals`, `scope_locks`, `deal_parties`; documents may belong to a request; a kind `agreement_evidence`; two listing event causes. Replaced: the document gate and its four commands, the publish blockers, the hand-over, and `complete_acknowledgment`. Not applied to any hosted database.

## 5. Business rules

BR-12 (the policy version is pinned), BR-20, BR-22 (agreement path; offers are R3), BR-23 (four of five stages), BR-25 (reason and history; no entitlement exists yet), BR-27, BR-28, BR-59 (an ended lock frees its parts; only when a deal is made; nothing sets the end date yet), BR-62, D-06, D-08.

## 6. Tests and results

| Check | Result |
|---|---|
| Type check, lint, format, build, bundle limit | Pass |
| Messaging, contracts, UI | 25, 36, 122 pass |
| Database | 188 pass |
| Web, API | 34, 93 pass |
| Browser journeys, this machine | 45 pass |
| Concurrency on a real Supabase (CC-01, CC-02, CC-03, CC-09) | 3 pass on pull request #15 |

On pull request #15 all four jobs passed after reruns. One browser test matched a price twice and was made exact. One run failed because the runner's database port was taken and a staff login timed out; the same commit passed when run again.

## 7. Known limitations

- No contract version, payment proof, completion or early termination: module 3.2. The screen says so.
- No commission line or amount: module 3.3.
- Parties cannot be edited (`PUT /deals/{id}/parties`). Attribution matters when lines exist, so it moves to 3.3. A client has no source employee recorded yet (C-25).
- Papers cannot be attached to a deal itself. They arrive with the contract in 3.2.
- A pending acknowledgment cannot be sent again once the request is in a deal. Staff can still record it, and a reply to the first message still completes it.

- An ended lock is released only when the next deal is made. Publishing, the parts commands and a reserved listing do not look at the end date. Module 3.2, which sets that date, must release ended locks itself.
- Who closed a party (C-25) is not recorded anywhere yet, so it is left empty on the parties.
- The agreed value of a lease is the rent of one month, as the contract versions of the specification keep it.

## 8. Remaining work

3.2 (contracts and completion, needs D-15), 3.3 (commissions, needs D-01, D-02, D-04, D-05), 3.4, 3.5.

## 9. Risks and assumptions

See D-72 to D-77 in the [open decisions](03-open-decisions.md). The one to look at first is D-73: a deal can be opened while the property is back under review.

## 10. Recommended next module

3.2, after D-15: who may confirm that a deal is complete. It was not started.
