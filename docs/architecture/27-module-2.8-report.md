# 27 — Module 2.8: Viewings and attendance

Built on 30 December 2026 on the branch `feat/2.8-viewings`, on the development machine only. **Approved by the owner on 30 December 2026, with D-56 to D-59.**

> **Correction, 30 December 2026 (found in 2.5):** `test:supabase` did not run the `properties`, `listings` or `requests` files, so what this report says CI proved on a real Supabase with those files was not run at the time. They run since [29](29-module-2.5-report.md), and the rules held.

## 1. Completed work

- A coordinator sets a viewing for a qualified request: date, time in Cairo, and a public meeting point.
- The client is sent the appointment with a six-digit attendance code. No staff member sees the code.
- Change (new code) and cancel (with a reason). Cancelling returns the request to "qualified". Closing a request cancels its viewing.
- Attendance is recorded with the code, from the day of the viewing, only when the acknowledgment is complete. Three wrong codes lock the viewing until it is set again.
- A general request is tied to a listing by its first viewing; protection and the acknowledgment message start then (D-41).
- The viewings page: what waits, then a week.
- Fixed while reviewing: the reason for cancelling a viewing, and for closing a request (2.7), was preselected. Both now have to be chosen.

## 2. Files

`supabase/migrations/20261229000700_viewings.sql`, `packages/contracts/src/viewings.ts`, `packages/messaging/src/catalogue.ts`, `apps/api/src/modules/viewings/routes.ts`, `apps/web/app/staff/(workspace)/viewings/page.tsx`, `apps/web/components/viewing-list.tsx`, `lead-viewing.tsx`, `viewing-text.ts`, and their tests. Screens: [the panel](module-2.8/staff-viewing.png), [the week](module-2.8/staff-viewings.png), [on a phone](module-2.8/staff-viewings-phone.png), with demo data.

## 3. Architecture decisions

- The rules are in the database functions; the API and screens only call them.
- The code sits in its own locked table and is added to the message when it is handed to the sender.
- A wrong code is answered, not raised, so that the count of tries is kept.

## 4. Database changes

One migration: `viewings`, `viewing_codes`, `attendance_records` (insert only), six functions, a trigger on closing a request, and a new message type. Not applied to any hosted database.

## 5. Business rules

BR-17 and BR-18; D-40 (attendance from the day of the viewing, cancel with a reason); D-41. The cancel reasons are a proposed list (D-39).

## 6. Tests and results

| Check | Result |
|---|---|
| Type check, lint, format, build, bundle limit | Pass |
| Messaging, contracts, UI | 25, 36, 122 pass |
| Database | 157 pass |
| Web, API | 34, 93 pass |
| Browser journeys, this machine | 45 pass |
| CI, real Supabase (includes the code sent twice at once) | Pass |

Four rules were broken on purpose, one at a time: the acknowledgment lock, the day check, the limit of three tries and the secrecy of the code. A test failed each time.

## 7. Known limitations

- No WhatsApp is connected, so no client has received a code. The browser test reads it from the test database.
- No other way to record attendance without the code (D-56).
- The owner is not told (D-57), and the client is not told of a cancellation.
- A viewing confirmation is sent even to a person who sent "إيقاف" (D-59).
- A past viewing that nobody closes keeps its code.
- A paused listing keeps its viewing, with a warning on the request.
- The home page of the team does not list today's viewings.
- Not built: clients choosing a time, site access for owners (both R2), referrals, offers, deals.

## 8. Security concerns

- Whoever can read the database can read the code of an open viewing.
- Setting a viewing again resets the three tries. Each time is audited, and only the client receives the new code.
- The meeting point goes in a message; staff must not write the exact address there (D-14). Nothing enforces this.

## 9. Remaining tasks

D-04, D-39, D-56 to D-59, L-02 before 2.5, the WhatsApp connection, D-44 before launch.

## 10. Recommended next step

2.5 (owner consent) after the lawyer's answer (L-02), or 2.9 (referrals) if that answer is not ready.
