# 12 — UI/UX Architecture

## 1. Applications

| App | Users | Layout |
|---|---|---|
| Public site | Visitors, seekers, referrers | SSR, mobile first |
| Staff workspace | Madar staff | Sidebar, desktop first; collector screens are mobile first |
| Portals (R2) | Owner, client, broker | Light shell inside the public site |

## 2. Route map

| Screen ID | Route | Prototype | Rel. |
|---|---|---|---|
| PUB-HOME | `/` | pu-home | R1 |
| PUB-SEARCH | `/listings` | pu-home | R1 |
| PUB-LISTING | `/listings/{slug}` | pu-prop | R1 |
| PUB-VIEWING | Dialog or sheet on the listing | ACK dialog | R1 |
| PUB-REQUEST | `/request` | pu-rq | R1 |
| PUB-REFER | `/refer` | br-ref | R1 |
| PUB-LEGAL | `/legal/{kind}` | — | R1 |
| PUB-LOGIN | `/login` | Login dialog | R1 |
| ST-LOGIN | `/login` (staff host) | — | R1 |
| ST-HOME | `/` | ad-home | R1 |
| ST-INBOX | `/inbox`, `/leads/{id}` | ad-inbox | R1 |
| ST-SALES | `/sales` | ad-sales | R1 |
| ST-VIEWINGS | `/viewings` | ad-leads | R1 |
| ST-PROPERTIES | `/properties`, `/properties/{id}` | ad-add | R1 |
| ST-COLLECT | `/collect` | v1.6, not supplied | R1 |
| ST-REVIEW | `/reviews` | ad-verify | R1 |
| ST-CONSENT | Panel in the property | v1.6, not supplied | R1 |
| ST-DEALS | `/deals`, `/deals/{id}` | ad-deals | R1 |
| ST-FINANCE | `/finance` | ad-fees | R1 |
| ST-PROTECTION | `/protections` | ad-protected | R1: list and prior-knowledge decisions (BR-51). R2: objections |
| ST-CLAIMS | `/claims` | ad-protected | R2 open, R3 decide |
| ST-STAFF | `/staff` | — | R1, built in 2.1 |
| ST-AUDIT | `/audit` | ad-audit | R1, built in 2.2 |
| ST-POLICY | `/policy` | ad-policy | R3. In R1 values change by an audited command (C-16) |
| OW-PORTAL | `/owner/*` | ow-* | R2 |
| CL-PORTAL | `/client/*` | cl-* | R2 |
| BR-PORTAL | `/broker/*` | br-* | R2, R3 |

## 3. The staff shell

**Menu.** Grouped by work: **الشغل اليومي** (home, inbox, viewings, sales), **العقارات** (properties, field entry, reviews), **الصفقات والفلوس** (deals, finance, protection), **الإدارة** (staff, audit). Items come from the permissions in `GET /me`, and an empty group disappears. A collector sees field entry and the properties of their area. A section that is not built yet is plain text with a note, never a dead link.

**A property opens on a page of its own**, unlike the staff record: it holds papers, photos, offers, parts and the history of its reviews. Its next step stands at the top, or the name of who it waits for.

| Screen | Menu | A record |
|---|---|---|
| From 1180 px | 248 px, can be collapsed to icons. The choice is remembered in that browser | Beside the list, which stays usable |
| 860 to 1179 px | Icons, can be opened | From the bottom |
| Below 860 px | A bar at the bottom with the built pages, and "القائمة" for the rest | From the bottom |

**Top strip:** the collapse button, the path to the page and the bell with the number of unread notifications. **Account menu:** name, roles, language, log out.

**Not there yet, on purpose:** search across records by reference or phone, and the dark theme switch (D-32). A control appears when it can really do something.

Moving between pages does not load the site again. The state of a list lives in the address, so "back" brings a filtered list as it was.

**Added in 2.9:** `/refer` for visitors. Referrals are a panel under the requests in `/inbox`, and adverts a panel under the add form in `/collect`.

**Added in 2.8:** `/viewings` for the team.

**Added in 2.7:** `/inbox` and `/inbox/{id}` for the team; `/request` and the viewing form on a listing page for visitors.

## 4. Home screens answer "what must I do now?"

| Role | First block | Then |
|---|---|---|
| Sales | Overdue follow-ups | Today's viewings, open leads |
| Coordinator | Unassigned and pending ACKs, with the days left before protection lapses | Viewings to schedule |
| Reviewer | Oldest properties waiting | Returned items |
| Finance | Lines awaiting approval | Due but uncollected |
| Manager | What waits for their decision: second reviews, completions to confirm, unassigned and late requests | Four weekly numbers per area and person, the request map, money |
| Collector | Add a property | Own items and consent state |

Erasure requests have their own screens, `/data-requests`, for `privacy.manage`; a customer asks from their account page.

Verification (BR-04) has its own screens, `/verifications`, for whoever holds `role.verify`, and not inside staff management, which needs `staff.manage`. A customer sees their roles and companies on the public `/account` page.

Built in 5A, with these differences: top management sees the manager's blocks; weekly numbers are totals, and the split by area and person stays on the sales page; a pending acknowledgement shows the date it lapses, not the days left.

## 5. Metric definitions

| Metric | Definition | Source |
|---|---|---|
| Verified properties | Second approval recorded in the period | `property_reviews` |
| Qualified requests | Leads whose first qualification falls in the period | `audit_log`, `leads` |
| Viewings | Attendance recorded | `attendance_records` |
| Deals | Moved to completed in the period | `deal_stage_events` |
| Expected commission | Net of lines in expected or awaiting approval with nothing collected; those with money are counted apart | `commission_lines` |
| Approved, uncollected | Remaining on due and partly collected lines | `commission_lines` |
| Collected | Receipts minus reversals and refunds, by the date of each movement | `receipts` |
| Conversion | Completed deals ÷ requests, both in the selected period, as the spec defines. Proposed second figure: by month of request (C-54) | `leads`, `deals` |
| Days to close | Average from request to completion. Proposed addition: median (C-54) | `leads`, `deal_stage_events` |
| Cost per deal | Entered advert spend ÷ completed deals; "—" when zero deals | `ad_spend`, `deals` |

Net and gross amounts are always labelled. Zero data shows "لسه مفيش بيانات", never an invented figure.

## 6. Key flows

**Viewing request (mobile).** Listing with the price and "المعاينة ببلاش" → sheet: phone, privacy consent, full disclosure → send code → code. "الرسالة ماوصلتش؟" gives WhatsApp, resend, or continue without. After success: what happens next and who will call. An optional "أعرف العقار ده قبل كده" link opens the declaration (BR-51).

**Field entry (collector).** One question group per step, camera first, location from the phone, large targets. The draft is kept on the device and shows clearly whether it has reached the server. Contact data in the draft is cleared after sending.

**Request.** The table and the board are two views of the same requests, and the address keeps which one. Opening a request keeps the list beside it. The next step is one button, and when it is blocked the same place says why and offers what unblocks it. Example: "attendance" with a pending acknowledgment offers to complete it (BR-17). A call, a WhatsApp message, a visit or a note is logged from the same place, with the next follow-up, and does not change the stage.

**Viewings.** What waits comes first: past viewings without attendance, and today's viewings whose acknowledgment is still pending (BR-17). Then the week with a count on each day, and the chosen day, or the whole week at once. A viewing opens beside them.

**As built in 2.8:** a viewing opens its request's page, where it is set, changed, cancelled and attended. The home page of the team does not list today's viewings.

**Deal page.** The record header has the evidence ring, the stage, the contract value and one next step. Then: agreement, contract versions, commission lines, receipts, costs, history. Only the next valid action is a primary button. When the person may not take it, the same place names the missing condition and who can supply it.

**Approval.** The contract is open beside the form. The two BR-40 confirmations start empty and are never pre-ticked. The dialog names the approver and the version.

**Staff record.** Reading happens in the side panel. Editing, a new number (D-27) and a return to work (D-27) are forms in a drawer. A reset and a deactivation are questions in a dialog. The panel stays open and shows the new state after each one.

## 7. State matrix

Every data screen uses the shared components for: loading (in the shape of the result), empty (nothing yet, and nothing found, are different), error (retry and request ID), success (a message that blocks nothing), validation, turned off (with the reason), no permission (who can help), offline (what was typed stays). `/design` shows each one.

## 8. Tables

- **Sort, filters, search and page live in the address.** Every value in it is checked against what the list offers, so a mistyped address still shows a list.
- The server sorts, filters and pages. The one exception is the staff list, which the API sends whole because it is as long as the team.
- Column choice is remembered in the browser it was made in. The first column names the record and cannot be hidden. Saving it with the account would need an API change, so it is left until someone asks for it.
- On a phone each row is a block with its labels, and sorting moves to a menu.
- When a record is open beside a table, only the columns that still fit are shown.
- Selection exists only for assigning requests. **Money and approvals never get bulk actions.**
