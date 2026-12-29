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
| ST-AUDIT | `/audit` | ad-audit | R1 |
| ST-POLICY | `/policy` | ad-policy | R3. In R1 values change by an audited command (C-16) |
| OW-PORTAL | `/owner/*` | ow-* | R2 |
| CL-PORTAL | `/client/*` | cl-* | R2 |
| BR-PORTAL | `/broker/*` | br-* | R2, R3 |

## 3. Staff navigation

Grouped by work: **الشغل اليومي** (home, inbox, viewings, sales), **العقارات** (properties, field entry, reviews), **الصفقات والفلوس** (deals, finance, protection), **الإدارة** (staff, audit). Items come from `GET /me/permissions`; empty groups disappear. A collector sees field entry and their own properties only.

The top bar has breadcrumbs, search by reference number or phone (within the caller's scope), notifications and the user menu.

## 4. Home screens answer "what must I do now?"

| Role | First block | Then |
|---|---|---|
| Sales | Overdue follow-ups | Today's viewings, open leads |
| Coordinator | Unassigned and pending ACKs, with the days left before protection lapses | Viewings to schedule |
| Reviewer | Oldest properties waiting | Returned items |
| Finance | Lines awaiting approval | Due but uncollected |
| Manager | Four weekly numbers per area and person | Money, conversion |
| Collector | Add a property | Own items and consent state |

## 5. Metric definitions

| Metric | Definition | Source |
|---|---|---|
| Verified properties | Second approval recorded in the period | `property_reviews` |
| Qualified requests | Leads whose first qualification falls in the period | `audit_log`, `leads` |
| Viewings | Attendance recorded | `attendance_records` |
| Deals | Moved to completed in the period | `deal_stage_events` |
| Expected commission | Net of lines in expected or awaiting approval | `commission_lines` |
| Approved, uncollected | Remaining on due and partly collected lines | `commission_lines` |
| Collected | Receipts minus reversals, by receipt date | `receipts` |
| Conversion | Completed deals ÷ requests, both in the selected period, as the spec defines. Proposed second figure: by month of request (C-54) | `leads`, `deals` |
| Days to close | Average from request to completion. Proposed addition: median (C-54) | `leads`, `deal_stage_events` |
| Cost per deal | Entered advert spend ÷ completed deals; "—" when zero deals | `ad_spend`, `deals` |

Net and gross amounts are always labelled. Zero data shows "لسه مفيش بيانات", never an invented figure.

## 6. Key flows

**Viewing request (mobile).** Listing with the price and "المعاينة ببلاش" → sheet: phone, privacy consent, full disclosure → send code → code. "الرسالة ماوصلتش؟" gives WhatsApp, resend, or continue without. After success: what happens next and who will call. An optional "أعرف العقار ده قبل كده" link opens the declaration (BR-51).

**Field entry (collector).** One question group per step, camera first, location from the phone, large targets. The draft is kept on the device and shows clearly whether it has reached the server. Contact data in the draft is cleared after sending.

**Deal page.** Header with stage and evidence strip. Then: agreement, contract versions, commission lines, receipts, costs, history. Only the next valid action is shown in gold. Blocked actions explain which condition is missing.

**Approval.** The contract is open beside the form. The two BR-40 confirmations start empty and are never pre-ticked. The dialog names the approver and the version.

## 7. State matrix

Every data screen implements the shared components for: loading (skeleton in the final layout), empty (first use and no results are different), error (retry + request ID), success, validation, disabled (with a reason), no permission (who can help), offline (typed data kept). Storybook-style fixtures on the showcase page cover each one.

## 8. Tables

Server-side paging, filtering and sorting. Filters live in the URL so a view can be shared. Column choice is saved per user. On mobile each row becomes a labelled block. Bulk actions: assigning leads only; never money or approvals.
