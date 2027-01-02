# 38 — Module 4.1: the client portal

Built on 2 January 2027 on the branch `feat/client-portal`, on the development machine. The first module of R2, started before R1 launches by the owner's choice. **Launch still waits for R1** (C-49). The owner approved it on 2 January 2027 with D-121 to D-127.

## 1. Completed work

- A customer signs in with their number and sees **طلباتي** and **معايناتي**: where each request stands, what they asked for, and what an owner is told about it.
- Staff offer one to five viewing times on a qualified request; the customer picks one, which makes the viewing as if staff had set it.
- The customer reads their attendance code, cancels before the time, or asks for a new time. Staff get a notice.
- A release switch, `PORTALS`: on locally and on the preview, off when absent. While off, portal routes and pages answer 404 and no link shows.

## 2. The split of R2

| Module | Content |
|---|---|
| **4.1** (this) | Release switch, client requests and viewings |
| 4.2 | Owner: properties, incoming requests without identity, proposing times, feedback after a viewing, protected clients, agreement |
| 4.3 | Owner adds a property |
| 4.4 | Objections, completion reports, claims opened by hand |
| 4.5 | Site access and its log |
| 4.6 | Broker portal, the owner's code, deals, referrals |

## 3. Screens, with demo data

[Requests and offered times](module-4.1/client-requests.png), [on a phone](module-4.1/client-requests-phone.png), [a viewing with its code](module-4.1/client-viewings.png), [on a phone](module-4.1/client-viewings-phone.png), [staff offering times](module-4.1/staff-offer-times.png).

## 4. Database changes

One migration, `20270103000100_client_portal.sql`: the table `viewing_proposals`, three activity kinds, and five functions. The work inside `schedule_viewing` moved to `app.place_viewing`, shared with the customer's choice. Merging applies it to the preview.

## 5. Security

- The database takes the person from the session. Another customer's request, proposal or viewing answers 404.
- The attendance code is returned to its own customer only. It is not in staff answers or the audit log.
- Portal routes exist on the public site only; offering times on the staff site only.

## 6. Tests

| Check | Result |
|---|---|
| Type check, lint, build, bundle limit | Pass |
| Messaging, contracts, UI, database, web | 25, 36, 122, 236, 35 pass |
| API, with six new tests for the portal and the switched-off state | 117 pass |
| Browser, on this machine, desktop and phone, with the customer journey | 45 pass |

## 7. Open, and what is not done

- D-121 to D-127 in [03](03-open-decisions.md). **D-127 must be answered before 4.2.**
- Matching properties (D-125) is not built.
- No message tells a customer that times were offered (D-123); staff tell them.
- The public header still says "تسجيل الدخول" to someone signed in, as before this module.
- On the preview, checked without signing in: both portal pages load, `GET /client/portal` answers 401 and the reference says the portals are on. A customer journey was not tried there: it needs a made-up customer and the login code from the live log.
