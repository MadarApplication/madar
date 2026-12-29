# 21 — UI-2 Report: Core Screens

Built on 29 December 2026 on the branch `feat/ui-2-core-screens`, on the development machine only. **The owner approved the six screens and D-38 to D-42 on 29 December 2026.** Scope: [19](19-ui-audit-and-direction.md) §7.

These are designs that work, not modules. Every screen is under `/design` on the staff site, is marked "بيانات تجريبية", uses invented data, and does not exist in production. Nothing is saved: loading the page again brings the first state back.

| Screen | Address | Pictures |
|---|---|---|
| 1. Home, for a sales manager | `/design/today` | [Arabic](ui-2/home.png), [English](ui-2/home-english.png), [phone](ui-2/home-phone.png) |
| 2. Inbox | `/design/inbox` | [stages](ui-2/inbox.png), [with a request open](ui-2/inbox-record.png), [logging a call](ui-2/inbox-log.png), [dark](ui-2/inbox-dark.png), [phone](ui-2/inbox-phone.png) |
| 3. Viewings | `/design/viewings` | [day](ui-2/viewings.png), [week](ui-2/viewings-week.png), [phone](ui-2/viewings-phone.png) |
| 4. Properties | `/design/properties` | [with a property open](ui-2/properties.png), [phone](ui-2/properties-phone.png) |
| 5. Deals | `/design/deals` | [list](ui-2/deals.png), [one deal](ui-2/deal.png), [phone](ui-2/deal-phone.png) |
| 6. Public home | `/design/home` | [desktop](ui-2/public-home.png), [phone](ui-2/public-home-phone.png) |

## 1. Completed work

- **Home.** What waits for this person comes first, then the request map, the four weekly numbers, commissions, a 12-week chart, today's viewings, and the numbers by area and by person. Each chart can also be read as a table.
- **Inbox.** One set of requests as stages or as a table. A request opens beside the list with its next step, client, acknowledgment, protection and history. A call or a note can be logged with the next follow-up. Requests can be moved, handed over one by one or together, closed with a reason, or entered by hand.
- **Viewings.** A day or a whole week. Scheduling, changing the time, cancelling, completing the acknowledgment, and recording attendance with the code.
- **Properties.** The state of verification and the state of the listing are separate. The second review, sending back, and publishing.
- **Deals.** A list, and a page for each deal: six proofs, one next step, contract versions, commission lines, receipts, history. Confirming completion, and ending a deal with a reason.
- **Public home.** The two doors of the specification with their own types, areas and special filter, search with an empty result, how Madar works, the free viewing and cost section, "بتفتح فروع؟", and the two forms.
- **The screens work together.** An action on one shows on the others. Recording attendance moves the request, and confirming a deal changes the listing and the home figures.

## 2. Files

| Folder | Change |
|---|---|
| `packages/ui` | New: board, week strip, trend chart, trend line, request map, text area. Changed: table, figures, date styles, the street drawing, return of focus |
| `apps/web/app/staff/design/(work)` | The five staff screens |
| `apps/web/app/staff/design/work` | The invented data, the rules shown, and what each button does |
| `apps/web/app/staff/design/home` | The public home |
| `apps/web` | Counts in the menu of a demo; 12 unit tests and 19 browser tests, one of which also runs on a phone |
| Documents | 00, 03, 11, 12, 16 and this report |

No change in `apps/api`, `packages/contracts` or `supabase`. No new dependency.

## 3. Decisions made while building

| Decision | Why |
|---|---|
| One data set with a fixed "today" | Figures on the home can be checked against the lists, and pictures and tests do not change with the date |
| Two invented people: a coordinator for the inbox and viewings, a sales manager for the rest | Each screen shows what that role may do, including what it may not |
| The rules live in one file apart from the screens | When a module is built, its screen takes the server's answer in place of that file |
| Charts are plain SVG | Two small charts do not justify a library |
| The live public home is unchanged | It has no listings to show yet, and a search that finds nothing real would be a control that does nothing. It changes with module 2.6 |

## 4. Database

No change.

## 5. Business rules shown

The demo **shows** these rules in the browser. They are enforced only when the server does it, in the module of each screen.

| Rule | Where it can be seen |
|---|---|
| BR-13, BR-14 protection of 12 months from the first interaction with the listing, or 7 days | Request; home warns when a provisional one ends |
| BR-17 no attendance with a pending ACK | Viewing and request |
| BR-22 a deal comes from a documented agreement | Moving a request to "deal" is refused, with the reason |
| BR-24 completion by someone who does not run the deal | Deal page |
| BR-25 no cancellation after approval | Deal page |
| BR-29, BR-73 two reviewers, neither added the property | Property |
| BR-30 address and owner for the team only | Marked on the property. Absent from the public home |
| BR-39, BR-70 a party without evidence has no line | Deal page says why |
| BR-47 disclosure | Unchanged component |
| BR-58 state of the listing | Property, and after a deal |

**Not in the specification, and decided by the owner on 29 December 2026: D-38 to D-42** in [03](03-open-decisions.md). They cover how a request moves, reasons as a list, the states of a viewing in R1, when a general request gets its protection, and the public headline.

## 6. Checks

| Check | Result |
|---|---|
| Browser, desktop and phone | 42 runs, all pass. 20 of them are new: axe on every screen in 2 languages × 2 themes, at 3 widths in the light theme and 2 in the dark, 10 widths from 360 to 1920 px, and what the buttons do |
| Unit tests of the demo: records that agree with each other, rules, figures | 12 passed |
| Every other unit and database test | 258 in total with the 12 above, all pass |
| Lint, types, format, size of the scripts, both builds | Clean. Largest script 66 KB, limit 130 KB |
| Build with production settings | Every address under `/design` answers "not found" |

These are the results of the last full run, on the final version. An older test looked for the words of the earlier public home and failed on the first run. It was replaced by the test of the new design.

**Problems found and fixed on the way:**

- **A window opened from a menu lost the keyboard focus when it closed**, and a keyboard user went back to the top of the page. The fault was in the shared component from UI-1. The new browser tests found it.
- The 30-day figures did not agree with the weekly chart. Both now come from one count, with a test.
- A table was cut off when a record opened beside it. It now keeps only the columns that fit.
- The inbox was wider than a phone.
- A review before finishing found that a late request could not be cleared by logging a call, although §1.3 asks for a log of calls and a next follow-up. Both now exist.
- The protection of a general request was counted from its old date, so it could end on the day it began. It now counts from the link to the listing. For the same reason a request on one listing can no longer be given a viewing on another.
- On a phone, a window opened over a record did not darken it.

**Not run here:** the tests on a real Supabase, because the API and the database did not change. CI runs them on the pull request. A screen reader, real phones, Safari and Firefox belong to UI-5.

## 7. Known limits

- **Not real.** No button on these screens calls the API.
- A property has a panel and not yet a page of its own, and adding a property is not drawn. Both come with 2.4.
- The two public forms are not drawn. Their buttons say so.
- Weeks before the last one exist as figures only, so their records cannot be opened.
- VAT at 14% is an example. The rate and its rounding are still open (D-04).
- The meeting point is a public place and never the address, because D-14 is still open.
- The demo of the sales manager links into the inbox of the coordinator, because each screen has one person.
- The home exists for the sales manager only. The other roles in [12](12-ui-ux-architecture.md) §4 use the same parts.

## 8. Security

- Every name, phone number and address in the demos is invented. A unit test checks that every page under `/design` ends with "not found" in production, and I checked the same on a running build with production settings.
- The demos are reachable on the staff hostname only.
- The script files of the demos are still part of the build. Someone who knew the generated name of such a file could download it in production. It holds invented data only.
- No screen shows a BR-30 field in a public context.

## 9. Remaining

1. Your answer on each screen, and on D-38 to D-42.
2. The live public home, after your approval, with module 2.6.

## 10. Recommended next step

Module 2.2: documents, scanning and the audit log screen (D-37).
