# 39 — Module 4.2: the owner portal

Built on 2 January 2027 on the branch `feat/owner-portal`, on the development machine. The second module of R2. **Launch still waits for R1** (C-49). Approved on 2 January 2027 with D-128 to D-132.

## 1. Completed work

- Someone signed in with the number on a verified property sees five screens: **الرئيسية** (what waits on them, and four counts), **عقاراتي**, **الطلبات الواردة**, **العملاء المحميون** and **اتفاقي**.
- A request appears only after staff write the client type and activity for the owner.
- The owner sends up to three viewing times from the form. Staff see them filled into the form, add the meeting point and offer them to the client.
- After an attended viewing the owner answers whether they agreed. It is information only.
- The client's "what the owner sees" line now shows exactly what staff wrote, and nothing before that.
- A client's copy of their data includes what owners were told; anonymising the client deletes it.
- The same release switch, `PORTALS`.

Not in this module: adding a property (4.3), objections, completion reports and identity reveal (4.4), site access (4.5).

## 2. Screens, with demo data

| Screen | Wide | Phone |
|---|---|---|
| Home | [view](module-4.2/owner-home.png) | [view](module-4.2/owner-home-phone.png) |
| Properties | [view](module-4.2/owner-properties.png) | [view](module-4.2/owner-properties-phone.png) |
| Incoming requests | [sending times](module-4.2/owner-requests.png), [answered](module-4.2/owner-answered.png) | [asked how it went](module-4.2/owner-answer-phone.png) |
| Protected clients | [view](module-4.2/owner-protections.png) | [view](module-4.2/owner-protections-phone.png) |
| Agreement | [view](module-4.2/owner-agreement.png) | [view](module-4.2/owner-agreement-phone.png) |
| Staff | [writing for the owner](module-4.2/staff-owner-release.png), [the owner's times](module-4.2/staff-owner-times.png) | — |

The agreement shown was written by the test backend from the text that was sent to the owner; the journey itself takes the owner's answer by telephone.

## 3. Database changes

One migration, `20270103000200_owner_portal.sql`: three tables, four commands and reads (`owner_portal`, `owner_send_times`, `owner_feedback`, `release_to_owner`), four activity kinds, and new versions of `lead_viewings`, `client_request` and `export_my_data`. Merging applies it to the preview.

## 4. Security

- Every owner function takes the person from the session and starts from their own verified properties. Anyone else's request or viewing answers 404.
- No owner answer holds the client's name, number, budget, own words, the attendance code or staff notes. A test checks for each.
- A former owner loses access when the number on the property changes.
- Owner routes exist on the public site only; writing for the owner on the staff site only.

## 5. Tests

| Check | Result |
|---|---|
| Type check, lint, build, bundle limit | Pass |
| Messaging, contracts, UI, database, web | 25, 36, 122, 236, 35 pass |
| API, with seven new tests for the owner portal | 124 pass |
| Real Supabase (Data API) | Runs in CI only |
| Browser, on this machine, with the owner journey | 44 of 45 pass; the home page once took 2.6 s against a limit of 2.5 s, and the same test passed alone at 1.1 s |

## 6. Open, and what is not done

- D-128 to D-132 in [03](03-open-decisions.md).
- No message tells an owner that a request arrived; they see it when they sign in.
- The API test writes the waiting acknowledgment itself, because its database publishes no commission policy.
- Not tried on the preview yet.
