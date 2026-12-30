# 28 — Module 2.9: Referrals and external threads

Built on 30 December 2026 on the branch `feat/2.9-referrals`, on the development machine only. **Approved by the owner on 30 December 2026, with D-60 to D-66.**

> **Correction, 30 December 2026 (found in 2.5):** `test:supabase` did not run the `properties`, `listings` or `requests` files, so what this report says CI proved on a real Supabase with those files was not run at the time. They run since [29](29-module-2.5-report.md), and the rules held.

## 1. Completed work

- A public form, `/refer`, where a person names an owner who has a property (specification §1.1). It says that a referral is not authority to represent and earns nothing.
- Referrals appear in the inbox, under the requests. Staff record what the owner said: spoken to, agreed or refused.
- Adverts found elsewhere are kept beside the field-entry form (BR-75).
- After the owner agrees, a draft property is added from the referral or advert. Its source is set by the database, and it goes through the usual two reviews.
- The first record of a number wins (BR-33). A refusal erases the owner's details (BR-65).

## 2. Files

`supabase/migrations/20261230000100_prospects.sql`, `packages/contracts/src/prospects.ts`, `apps/api/src/modules/prospects/routes.ts`, `apps/web/app/(public)/refer/page.tsx`, `apps/web/app/components/prospect-list.tsx`, and their tests. Screens with demo data: [a referral](module-2.9/staff-referral.png), [an advert](module-2.9/staff-adverts.png), [the form on a phone](module-2.9/refer-phone.png).

## 3. Architecture decisions

- Referrals and adverts share one table, not the two of the first plan: they have the same states and the same rules about the owner's number.
- The owner's name and number stay on that row and not among contacts, so that they can be erased.
- A repeat is stored without the owner's details at all.

## 4. Database changes

One migration: `prospects`, `prospect_events` (insert only), five functions, and the `referral_received` message type with a new audience, `referrer`. Not applied to any hosted database.

## 5. Business rules

BR-33, BR-34 (nothing holds or pays money), BR-64, BR-65, BR-72, BR-74, BR-75 (publishing an advert's property was already refused since 2.6).

## 6. Tests and results

| Check | Result |
|---|---|
| Type check, lint, format, build, bundle limit | Pass |
| Messaging, contracts, UI | 25, 36, 122 pass |
| Database | 164 pass |
| Web, API | 34, 93 pass |
| Browser journeys, this machine | 45 pass |
| CI on the pull request (real Supabase, two referrals at once) | All four jobs pass |

Four rules were broken on purpose, one at a time: the repeat check, the erasure, the limit on who sees referrals and the publishing block. A test failed each time.

## 7. Known limitations

- No WhatsApp is connected, so no referrer receives the number.
- A referral has no assignee or follow-up date, unlike the specification’s inbox (D-66).
- A property can still be added by hand for a referred number (D-65). Closed later the same day.
- "Owner agreed" here is not the consent to the commission (BR-69, BR-70): that is 2.5.
- A referral cannot be edited or handed to a named person.
- Nothing removes an advert that nobody closes: no period is set (L-03).
- A converted record keeps the owner's number, which is also on the property.
- Publishing an advert's property needs its source changed by the two-person request of 2.4; owner consent is 2.5.

## 8. Security concerns

- The referrer's number is not verified (D-60), and there is no bot check.
- Staff can still choose the sources "referrer" and "external" by hand (D-61). Closed later the same day.
- Collecting numbers from public adverts waits for the lawyer (L-07): use demo data only until then.

## 9. Remaining tasks

D-04, D-39, D-60 to D-66, L-02, L-07, the WhatsApp connection, D-44 before launch.

## 10. Recommended next step

2.5 (owner consent), once the lawyer has answered L-02.
