# 24 — Module 2.4 Report: Properties, Two Reviews and Notifications

Built on 29 December 2026 on the branch `feat/2.4-properties`, on the development machine only. **The owner approved it on 29 December 2026**, together with D-46 to D-49 and the six details in §3.

Nothing was created or changed in Cloudflare, Supabase or Meta. All properties, people and papers in the tests and previews are invented and marked "تجربة".

> **Correction, 30 December 2026 (found in 2.5):** `test:supabase` did not run the `properties`, `listings` or `requests` files, so what this report says CI proved on a real Supabase with those files was not run at the time. They run since [29](29-module-2.5-report.md), and the rules held.

## 1. Completed work

- **A property from the field to verified.** A collector adds it on a phone as a draft. The team completes the details and uploads the papers. It is then checked by a system reviewer and by a sales manager, who must be two different people.
- **Parts and offers.** Every property has at least one part. An offer covers the whole property or, for rent only, chosen parts. A sale is always the whole.
- **Private data stands apart.** Address, plot, map point and owner never appear in a list. A collector sees the owner only on properties they entered.
- **Duplicates are shown, not blocked.** The same plot or the same owner number, within the same area, is named on the record.
- **Source of a property** with its date. A change is a request with a reason, and someone else decides it.
- **Notifications** in the workspace, with the number of unread ones. They also show the alerts of 2.3, which nobody could see before.
- **Home page** now lists the properties that wait for the person.
- **Audit log** explains property events in words, without ever holding the content of private fields.

## 2. Files

| Where | What |
|---|---|
| `supabase/migrations/20261229000400_properties.sql` | Tables, rules and commands |
| `packages/contracts/src/properties.ts`, `notifications.ts` | Shapes of requests and answers |
| `apps/api/src/modules/properties`, `notifications` | Endpoints |
| `apps/web/app/components/property-*.tsx` | List, record, forms and windows |
| `apps/web/app/components/notifications.tsx` | Bell and page |
| `apps/web/app/staff/(workspace)/` | `properties`, `collect`, `reviews`, `notifications` |
| `supabase/tests/properties.test.ts`, `apps/api/test/properties.test.ts`, `apps/api/test-supabase/properties.test.ts`, `apps/web/e2e/site.spec.ts` | Tests |

## 3. Decisions

**Built this way and waiting for the owner**, in [03](03-open-decisions.md):

| ID | Built |
|---|---|
| D-46 | The owner's asking price belongs to the offer, with the day it was asked |
| D-47 | Two more kinds of file: the paper of someone acting for the owner, and photos |
| D-48 | Alerts of the system go to top management |
| D-49 | Which details each type asks for. The set for a mall unit is ours, because the prototype has none |

**Smaller details that the specification leaves open, also waiting:**

1. Whoever changed the details since the last verification may not review them. Otherwise the reviewer would check their own work.
2. Reopening a verified property needs a reason and starts both reviews again. Changing the price does not.
3. A change of source cannot be approved by the person who would gain from it.
4. Each reviewer confirms the ownership paper, the owner's name, the licence (checked or not needed), and the authority paper when someone represents the owner.
5. A collector changes only properties they entered, except for the price, which they may update anywhere in their area. Top management can read properties, because it approves their source.
6. **Offers can be added or removed at any time, also during the reviews and after verification, without a new review.** The reviews check the property and its owner, not what is offered. If an offer should reopen the property, say so.

**Different from the prototype:** the record opens on a page of its own and not in a side panel, because it holds more than a panel can show. The separate "street" field is gone: the address covers it.

## 4. Database changes

New: `properties`, `property_private`, `components`, `facilities`, `scopes`, `scope_components`, `property_editors`, `property_reviews`, `property_source_requests`, `property_source_changes`, `idempotency_keys`, `notifications`. Reviews and source changes can only be added to.

Changed: `property_types` says which measures and details a type needs. `documents` accepts two more kinds, and its gate now asks the property. Row-level security is on and forced for every new table, and nobody reads one directly.

## 5. Business rules

| Rule | How it holds |
|---|---|
| BR-26 | A trigger rejects a property without a part, and an offer that does not match its parts |
| BR-27 | A constraint: a sale is the whole property |
| BR-29, BR-73 | Two approvals by two people, neither of whom added or changed it. Checked per person, whatever their roles |
| BR-30 | Private table, never in a list. Tested by searching every list for seeded values |
| BR-61 | Same plot or same owner is shown. An existing client's name is never revealed |
| BR-64 | An owner's number is kept only when the person confirms that the owner was told |
| BR-67 | The reviewer approves exact papers. A new paper during a review stops the approval |
| BR-72 | Collector by area, on a phone. See the limitation below |
| BR-74 | Dated source, request, approval by someone else, and the old one is kept |

**Partly built:** BR-29 also needs publishing, and BR-30 public photos. Both belong to 2.6.

## 6. Tests

Run on the development machine on the final code:

| Suite | Result |
|---|---|
| Database, on the real migrations | 131 passed |
| API and background worker | 88 passed |
| Contracts, web units, shared components, messaging | 36, 33, 122 and 25 passed |
| Browser | 44 passed |
| Types, lint, format, build, script size (largest 66 KB) | Clean |

The tests on a real Supabase (`apps/api/test-supabase`) cannot run on this machine. They run in CI, and the branch is merged only if they pass.

**A review found one hole, now closed.** If the ownership paper was replaced while the approval window was open, the ticks stayed and the new paper was sent as seen. The window now starts again when a paper changes.

**CI also showed a fault from Phase 1.** A request id with ten digits in a row was taken for a phone number and replaced in the log, so that an error could not be traced by it. Fixed and tested.

Database setup now needs more than the default ten seconds on a busy computer, so the test time limits were raised.

**CI caught one fault that this machine could not show.** Adding a property failed on the real Supabase: the local test database is PostgreSQL 19 and Supabase runs 17, where the deferred check of the parts runs with the rights of the signed-in user. The check now runs with its owner's rights, and a local test refuses any deferred trigger without them.

One browser test walks the whole way with four people (collector, system reviewer, sales manager, top management): field entry on a phone with the location, papers and a photo, a return with notes, both reviews, a paper replaced while the approval window is open, a price change, reopening, dividing the property, a facility, a rent offer for one part and its removal, a change of source, and the audit entries. It also checks accessibility and width in Arabic and English.

Six rules were broken on purpose, one at a time: the adder reviewing, an editor reviewing, a partial sale, a collector changing another person's property, a paper arriving after approval, and an owner who was not told. A test failed each time.

**Screens** (all data invented): [field entry](module-2.4/field-entry-phone.png), [draft on a phone](module-2.4/record-draft-phone.png), [home](module-2.4/home.png), [approval](module-2.4/approve.png), [notifications](module-2.4/notifications-phone.png), [verified record](module-2.4/record-verified.png), [parts](module-2.4/parts.png), [list](module-2.4/list.png), [record in English](module-2.4/record-english.png).

## 7. Known limitations

- **Photos are private originals.** No copy for the public exists yet. Copies without location data, and their review, come with listings in 2.6.
- **BR-72 lets a collector update availability.** Nothing is published yet, so there is no availability to update before 2.6. The price can be updated now.
- **A part has no lock yet.** Locks belong to deals (3.1).
- The map point comes from the phone at the property, or stays empty. There is no map.
- Duplicates by plot depend on how the plot was written. Small differences are ignored, others are not.
- Notifications arrive within a minute and only inside the workspace. They are not sent by WhatsApp or email.
- Seeing who may review does not check that enough people exist. With one manager, a property they add waits for another one.
- The owner's consent and the commission agreement are 2.5. A verified property is not a published one.

## 8. Security concerns

- **T-07 is only partly closed.** The owner's number cannot be a staff work number, and the same number on several properties of one area is shown, not across areas. The check by a call to the owner comes with consent in 2.5.
- A photo can show a sign or a street, and staff in the area can see the original. The review before publishing is in 2.6.
- An owner's name and number are personal data without a retention period (L-03). They have no stored consent of their own yet, only the word of the person who entered them.
- Two people who agree to cheat can still verify a false property. Both names stay on record.

## 9. Remaining tasks

1. Your answer on D-46 to D-49 and on the six details in §3.
2. L-02 from the lawyer (is "موافق" on WhatsApp enough evidence?), **before 2.5**.
3. The number for Madar's WhatsApp.
4. Prototype v1.6, if it exists (D-13).

## 10. Recommended next step

Module 2.6: listings and the public site. It depends only on this module. Module 2.5 (consent and agreements) waits for the lawyer's answer on L-02, and goes first if that answer is already there.
