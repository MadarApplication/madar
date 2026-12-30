# 29 — Module 2.5: Owner consent, agreements and brokers

Built on 30 December 2026 on the branch `feat/2.5-consent`, on the development machine only. **Approved by the owner on 30 December 2026, with D-67 to D-71.** The lawyer has not answered L-02, so the evidence design (D-21) is a default.

## 1. Completed work

- A consent panel on the property record: send the terms by WhatsApp, record a spoken or refused answer, record a signed paper, end an agreement (BR-69 to BR-71).
- «موافق» from the owner's number, quoting that message, makes an agreement. «مش موافق» records a refusal. «إلغاء» on the same message withdraws it.
- A broker's unit: the owner confirms the broker from their own number, then sale fee terms can be recorded (BR-35, BR-10).
- Publishing needs a recorded owner answer, replacing the publisher's tick of D-50.
- The owner is told the day and hour of a viewing (D-57).
- A reviewer can record a call to the owner (T-07).

## 2. Files

`supabase/migrations/20261230000300_consent.sql`, `packages/contracts/src/consent.ts`, `apps/api/src/modules/consent/routes.ts`, `apps/web/app/components/property-consent.tsx`, three texts in `packages/messaging/src/catalogue.ts`, and their tests. A screen with demo data: [the panel](module-2.5/staff-consent.png).

## 3. Architecture decisions

- A consent belongs to a property, an operation and a number. A sale consent does not cover a rent offer, and a changed number cancels what was said.
- The question (`owner_consents`) and what allows a commission (`agreements`) are separate, so a spoken answer can never become a line.
- Expiry is decided by time in every read; the minute job only records it.
- There is no code to type: the owner answers with a button (D-21), so staff cannot answer for them.
- `revoked` and `voided` are two actions, because D-01 is open.

## 4. Database changes

One migration: `owner_consents`, `agreements`, `agreement_events` (insert only), `representations`, `broker_terms`, `owner_checks` (insert only); a `consent_months` policy key with no default; a version on message types; three message types. Publishing and the reply reader of 2.7 are replaced. Not applied to any hosted database.

## 5. Business rules

BR-10 (sale only), BR-35, BR-48 (text and template version kept), BR-69, BR-70, BR-71, BR-75. BR-39's owner line itself is Phase 3; BR-63's identity reveal is R2.

## 6. Tests and results

| Check | Result |
|---|---|
| Type check, lint, format, build, bundle limit | Pass |
| Messaging, contracts, UI | 25, 36, 122 pass |
| Database | 178 pass |
| Web, API | 34, 93 pass |
| Browser journeys, this machine | 45 pass |
| CI on pull request #13 | All four jobs pass |

**Found in review and fixed before merging:** the owner’s viewing message was skipped by the client’s own announcement before it could be sent, and the test hid it; a signed paper used the `authority` kind and could not be added to a verified property (there is now a kind `owner_agreement`, outside the two reviews); a negotiated rate on paper was shown as a changed rate.

**Found and fixed:** `test:supabase` ran only the login, documents and messages files. The properties, listings and requests tests against a real Supabase had never run in CI, so earlier reports that relied on them (two requests at once, two attendance codes, two referrals) overstated what was proven. They run now; two of the three files had a mistake in the test itself, and the rules they check held.

## 7. Known limitations

- A confirmed representation has no expiry and nobody can end it, although [06](06-database.md) plans an expiry.
- After a withdrawal or an expiry the panel shows «مفيش رد», which does not say that the owner cancelled.
- No WhatsApp is connected: nothing has reached a real owner, and Meta has not seen the three texts.
- Nothing can be sent until top management sets the consent term (D-18), the tax treatment (D-04) and the reviewed wording (L-04).
- The message has no link to the full terms, which BR-69 asks for.
- Broker terms attach to a property, not yet to a request.
- There is no list of all agreements; each is seen on its property.
- A signed paper for all of an owner's properties is reachable only from a property with that number.
- Expiry and a changed number tell nobody (D-68).

## 8. Security concerns

- A message goes to a number that only staff have vouched for (D-67).
- Staff can record "verbal" without proof. It allows publication and never a commission.
- A broker's registration number is typed, not verified (BR-04).
- T-07 is reduced, not closed: a collector who enters a friend's number can still pass until someone calls.

## 9. Remaining tasks

D-07, D-18, L-02, the terms link, the WhatsApp connection.

## 10. Recommended next step

Phase 3 (deals and money), after its decisions: D-01 to D-06, D-08, D-12, D-15, D-17.
