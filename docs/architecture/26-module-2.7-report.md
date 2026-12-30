# 26 — Module 2.7 Report: Requests, Acknowledgment, Protection and Inbox

Built on 29 December 2026 on the branch `feat/2.7-requests`, on the development machine only. **Approved by the owner on 30 December 2026, with D-21, D-09, D-54 and D-55.**

Nothing was created or changed in Cloudflare, Supabase or Meta, and no message was sent to anyone. Every person in the tests and screens is invented.

> **Correction, 30 December 2026 (found in 2.5):** `test:supabase` did not run the `properties`, `listings` or `requests` files, so what this report says CI proved on a real Supabase with those files was not run at the time. They run since [29](29-module-2.5-report.md), and the rules held.

## 1. Completed work

- **A visitor can ask to see a property.** The commission is on the screen before the button. The request is saved with a temporary protection and a WhatsApp message is queued.
- **A visitor can leave a general request** («سيب طلبك»), also from «عايز حاجة شبهه», an empty search and a withdrawn listing.
- **Acknowledgment:** completed by the client's reply «موافق», or recorded by a coordinator with a note.
- **Protection:** temporary for 7 days, then 12 months once acknowledged.
- **Inbox** and request page: follow-ups, qualifying, assigning, closing with a reason, deciding a prior-knowledge claim, recording a request taken by phone or in person.
- **Hand-over** of open requests before an account is stopped.
- **«ابدأ»** undoes a stop of messages.
- **Home page:** «إزاي بنشتغل» and «هتدفع إيه», with figures from the policy in force.

## 2. Files

| Where | What |
|---|---|
| `supabase/migrations/20261229000600_requests.sql` | Tables, rules and commands |
| `packages/contracts/src/requests.ts`, `packages/messaging/src/catalogue.ts` | Shapes and the message |
| `apps/api/src/modules/requests` | Endpoints |
| `apps/web/app/components/{lead-list,lead-record,new-lead}.tsx`, `staff/(workspace)/inbox` | Staff screens |
| `apps/web/app/components/public-request-forms.tsx`, `(public)/request`, listing and home pages | Public screens |

## 3. Decisions and trade-offs

- **D-21 is built as recommended** (approved on 30 December 2026). The specification (§1.2) asks for one code. Here the visitor reads the full disclosure on screen, then approves by replying on WhatsApp. No code is typed.
- **D-39:** the reasons for a lost request are our proposed list. Your own words are still needed.
- **D-54 (new):** an approval after the 7 days starts a new protection.
- **D-55 (new):** a paper or phone approval is a written note, with no file.
- **D-41:** linking a general request to a listing waits for viewings (2.8).

## 4. Database changes

One migration, not applied to any hosted database: close reasons, requests, leads, activities, acknowledgments, protections, prior-knowledge claims and public submissions, plus one message type. Visitors can read the disclosure and the public terms; only the server can save their forms. The demo seed gained an acknowledgment text and a 14% VAT that are **examples only**.

## 5. Business rules

| Rule | How |
|---|---|
| BR-13, BR-48 | A request opens a lead and a temporary protection; one live protection per client and property |
| BR-47, BR-53 | The disclosure is computed from the policy and shown uncollapsed; a changed figure refuses the submit |
| BR-50 | Only the same number, replying to that message, completes it |
| BR-51 | A claim goes to top management; accepting removes the protection |
| BR-62 | An account with open requests cannot be stopped until they are handed over |
| BR-64 | Privacy consent is required, also for a request taken by phone |
| D-04 | With no VAT value or acknowledgment text, no viewing can be asked for online |
| D-09 | A general request is saved with the number marked unconfirmed |

## 6. Tests and actual results

| Check | Result |
|---|---|
| Database (PGlite) | 150 passed |
| API | 93 passed |
| Web units, UI, contracts, messaging | 34, 122, 36 and 25 passed |
| Browser, on a production build | 45 passed |
| Types, lint, format, bundle | Clean; largest script 66 KB compressed |
| Real Supabase and PostgreSQL 17 | In CI: two simultaneous requests make one lead and one protection; a signed reply completes it |

The browser journey covers a viewing request with a prior-knowledge claim, a general request, the inbox, recording the acknowledgment, qualifying, manual entry, closing, assigning, deciding the claim, a notice that leads to its request, the hand-over before stopping an account, and both staff screens in English at three widths.

Four rules were broken on purpose. Three failed a test each. The fourth, a request by phone without informing the client, passed every test; a test was added and now fails as it should.

A review before merging found two faults, now fixed: the example on the viewing form showed the total with VAT as if it were the commission, and a request taken by phone was stored as industrial when no area said otherwise.

One full browser run failed once in the sign-in journey of the staff. It passed alone and in the next full run; the cause was not captured.

Screens: [viewing form](module-2.7/viewing-form.png), [sent, on a phone](module-2.7/listing-request-phone.png), [general request on a phone](module-2.7/request-phone.png), [cost section](module-2.7/home-cost.png), [inbox](module-2.7/staff-inbox.png), [request page](module-2.7/staff-request.png), [request page on a phone](module-2.7/staff-request-phone.png).

## 7. Known limitations

- **No WhatsApp is connected.** The reply was tested only with imitated Meta messages, and the template is not approved by Meta.
- **Online viewing requests stay off in production** until VAT (D-04) and the acknowledgment text (L-04) exist.
- Not clicked in a browser test: sending the message again. Its database rule has no test of its own either.
- The browser test uses one account that is both coordinator and top management. Who may do each act is tested in the database.
- The inbox filters by open or closed and by "mine" only. No search.
- A general request is not matched to listings. No suggesting a property (2.9).
- The home page of the team does not list waiting requests.

## 8. Security concerns

- The forms have rate limits but no bot check. A limit at the edge comes with deployment.
- A wrong number typed by a visitor receives the message once. The protection stays temporary unless that number replies.
- The lawyer has not confirmed that a WhatsApp reply is enough evidence (L-02).

## 9. Remaining tasks

The WhatsApp connection (needs the new number), D-04 and L-04 before online requests, L-02 before 2.5, D-44 before launch.

## 10. Recommended next step

2.8: viewings and attendance.
