# 37 — A person's own data and its anonymising

Built on 31 December 2026 on the branch `feat/5a-privacy`, on the development machine and CI only. No hosted database was touched then. The owner approved it with D-110 to D-115 on 1 January 2027; the migration had by then gone to the Preview project with the rest of `main`.

## 1. Completed work

- A customer downloads their own data as a file and asks for it to be erased, from their account page.
- Top management sees each request with what would be anonymised, what stays and what stands in the way, then erases or refuses with a reason.
- Erasing removes the name and number from the contact and from the copies the system may change, closes the account and removes its login. The same number later is a new person.
- **Evidence is not erased.** Acknowledgments, agreements, consents, verification requests, follow-up notes, the count of codes sent, the messages an acknowledgment, consent or representation points to with their replies, broker terms, owner checks, messages agreeing a deal, statements of prior knowledge, stop requests, deals, receipts and uploaded papers, national ID cards among them, keep what they hold.

## 2. Files

`supabase/migrations/20261231000900_privacy.sql`, `packages/contracts/src/privacy.ts`, `apps/api/src/modules/privacy/routes.ts`, `apps/web/app/components/public-privacy.tsx`, `data-request-list.tsx`, `data-request-record.tsx`, their pages, and tests. Screens with demo data: [the customer's panel](module-5a-privacy/my-data.png), [a request that cannot be erased yet](module-5a-privacy/data-request-blocked.png), [a request ready to decide](module-5a-privacy/data-request.png).

## 3. Architecture decisions

- The person proves who they are by logging in with their number, so staff never search people by phone.
- The check for open business and the erasure run in one transaction, holding the locks that a new client request and a new role request take. Saving a property's owner does not take the first of them.
- Insert-only protection has no bypass.
- The login service holds only a random address. If removing a login fails it is logged; the closed account is refused either way.

## 4. Database changes

One migration: `privacy_requests`, `privacy_decisions`, the permission `privacy.manage`. Not applied to any hosted database.

## 5. Business rules

The specification asks for compliance with Law 151/2020 and the separation of erasure from evidence is a lawyer's question (L-03). The choices made meanwhile are D-110 to D-115 in [03](03-open-decisions.md).

## 6. Tests and results

| Check | Result |
|---|---|
| Type check, lint, format, build, bundle limit | Pass |
| Messaging, contracts, UI, database, web, API | 25, 36, 122, 231, 35, 98 pass |
| Every text column searched after erasing one client through the API | Only `verification_requests.claimed_name` and `otp_sends.phone_e164` |
| The same after erasing everyone outside the staff, on the data of the property, deal and consent journeys | Number and name remain only in the listed evidence; properties still open |
| Blockers | All ten appear in a test |
| Browser journey: copy, request, blocked, erase, signed out | Pass on this machine and in CI (PR #33) |
| Two decisions at once and login removal on a real Supabase | Pass in CI (PR #33) |

## 7. Known limitations

- The wide test erases with the function directly, past the blockers, on demo data made by the database journeys. It searches for names too, but a name shared by two records cannot tell them apart.
- The screens checked after it are properties; request and deal screens are not reopened.
- A name or number typed into a free-text field about someone else (a property's description, a staff note) is not found (ADR, free text).
- Files already in storage are not examined or changed.
- A person who cannot receive a code on their number cannot ask through the product.
- No message tells the person the outcome.
- No retention period is set and nothing is deleted on a schedule (D-115), although a setting for it had been proposed.

## 8. Risks

Using this on real data before the lawyer answers L-03 risks keeping what should go, or refusing what must be done.

## 9. Open decisions

None for the owner: D-110 to D-115 are approved. What waits for the lawyer stays as listed in them.

## 10. Recommended next step

Turnstile.

## 11. Change made with the approval

Approving D-113, the owner asked for the identity card of an erased person to be closed. Migration `20270101000100_erased_identity_papers.sql` does it: the card is kept and listed, its state reads `erased`, and opening it is refused with `DOCUMENT_ERASED` and recorded. Other verification papers (commercial register, tax card, broker registration) open as before. The API test opens the card before the erasure and is refused after it. Not yet applied to the Preview or to Production.
