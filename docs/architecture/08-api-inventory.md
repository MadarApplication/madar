# 08 — API Endpoint Inventory

Base path `/api/v1`. Contracts are written as Zod schemas in `packages/contracts` before any handler, and OpenAPI is generated from them.

## 1. Conventions

| Topic | Rule |
|---|---|
| Success | `{ "data": …, "meta": { "requestId", "page"? } }` |
| Error | `{ "error": { "code", "message", "fields"?, "requestId" } }`. `code` is stable; `message` is Arabic and safe to show |
| Status | 400 malformed, 401 no session, 403 forbidden or separation of duties, 404 missing **or outside the caller's scope**, 409 state conflict, 422 validation, 429 limit |
| Lists | Cursor pagination, `limit` max 100, whitelisted `sort` and filters |
| Money | String of piastres plus `currency: "EGP"` |
| Idempotency | `Idempotency-Key` required where marked **I**. Same key + same body returns the first result; a different body returns 409 |
| Concurrency | Edits to state rows send `version`; a stale value returns 409 |
| Commands | Money and approvals are named actions, never a generic `PATCH` of a status |

## 2. Endpoints

`public` = no session. `self` = the caller's own data. Otherwise the staff permission from [07-rbac-matrix.md](07-rbac-matrix.md).

### Identity
| Endpoint | Access | Rel. | Notes |
|---|---|---|---|
| `POST /otp/send` | public | R1 | Limits by phone, device, IP. Same reply whether the phone exists or not |
| `POST /otp/verify` | public | R1 | Purpose-bound; may create a session |
| `POST /session/refresh` | self | R1 | |
| `POST /session/logout` | self | R1 | |
| `POST /staff/session/totp/setup` | self | R1 | Starts adding an authenticator. Refused when one already works. Added in Phase 1 |
| `POST /staff/session/totp` | self | R1 | Raises the session to `aal2` |
| `GET /me` | self | R1 | |
| `GET /me/permissions` | self | R1 | |
| `GET /me/account` | self, customers | R1, built | Own roles and companies with what was decided |
| `POST /me/companies` | self, customers | R1, built | Link by capacity; the same answer whether the company is known |
| `POST /me/roles` | self, customers | R1, built | Broker or referrer; five requests a day with companies |
| `GET /role-verifications` | `role.verify` | R1, built | Waiting or decided, 25 a page |
| `GET /role-verifications/{id}` | `role.verify` | R1, built | With the papers; audited |
| `POST /role-verifications/{id}/decide` | `role.verify` | R1, built | Company requests too. Approval needs the clean papers |
| `GET /me/data` | self, customers | R1, built | Their own copy; audited; five a day |
| `GET /me/privacy` | self, customers | R1, built | Where their erasure request stands |
| `POST /me/erasure-request` | self, customers | R1, built | One waiting at a time |
| `GET /privacy-requests` | `privacy.manage` | R1, built | Waiting or decided |
| `GET /privacy-requests/{id}` | `privacy.manage` | R1, built | What goes, what stays, what stands in the way |
| `POST /privacy-requests/{id}/decide` | `privacy.manage` | R1, built | Erase or refuse with a reason |
| `GET /staff` | `staff.manage` | R1 | The whole team, without paging, sorting or filters: the list is as long as the team |
| `POST /staff` | `staff.manage` | R1 | 409 when the number is already known (D-11) |
| `PATCH /staff/{id}` | `staff.manage` | R1 | Name, roles and areas, with `version` |
| `POST /staff/{id}/deactivate` | `staff.manage` | R1 | 409 until open work is handed over. Ends every session |
| `POST /staff/{id}/authenticator/reset` | `staff.manage` | R1 | Ends every session; the next login adds a new authenticator. Added in 2.1 |
| `POST /staff/{id}/phone` | `staff.manage` | R1 | New work number, with `version`. Ends every session, and the next login adds a new authenticator (D-27) |
| `POST /staff/{id}/reopen` | `staff.manage` | R1 | Brings a deactivated person back with a number, name, roles and areas chosen again (D-27) |

`GET /health` answers without a session. `GET /openapi.json` exists only outside production.

### Reference and policy
| Endpoint | Access | Rel. | Notes |
|---|---|---|---|
| `GET /reference` | public | R1 | Areas and property types. Request sources come in 2.7, for staff only |
| `GET /policy/current` | self | R1 | |
| `POST /policy/versions` | `policy.issue` | R1 | Numeric values only; settled rules are not fields. In R1 this is an audited command run by top management; the screen comes in R3 (C-16) |
| `GET /content/{kind}/current` | public | R1 | The text to show before consent. Added in Phase 1 |
| `GET /content/{kind}/{version}` | public | R1 | Full text behind the link in messages |

### Public site
| Endpoint | Access | Rel. | Notes |
|---|---|---|---|
| `GET /public/listings` | public | R1 | Fixed columns |
| `GET /public/listings/{slug}` | public | R1 | Unavailable: state + similar items |
| `GET /public/counts` | public | R1 | Listings on offer, by segment |
| `GET /public/photos/{id}` | public | R1 | Only while its listing is published |
| `GET /public/listings/{slug}/disclosure` | public | R1, with 2.7 | Rate, payer, due time, VAT, example |
| `POST /public/listings/{slug}/viewing-requests` | public | R1 **I**, built in 2.7 | Lead, provisional protection and WhatsApp message in one step; prior knowledge is a field (D-21: no code) |
| `POST /public/requests` | public | R1 **I**, built in 2.7 | General request |
| `GET /public/terms` | public | R1, built in 2.7 | Rates and VAT of the policy in force |
| `POST /public/referrals` | public | R1 **I**, built in 2.9 | The same answer whether or not the number is known |

### Properties and supply
| Endpoint | Access | Rel. | Notes |
|---|---|---|---|
| `GET /properties` | `property.update` or `property.source_approve` | R1 | Pages by number. `waiting=1` brings what waits for the caller. Never holds address, plot or owner |
| `POST /properties` | `property.create` | R1 **I** | Creates the default component; possible duplicates are on the record |
| `GET /properties/{id}` | `property.update` or `property.source_approve` | R1 | With what the caller may do now, and why not |
| `PATCH /properties/{id}` | `property.update` | R1 | Draft or returned only |
| `PUT /properties/{id}/components` | `property.update` | R1 | Parts and facilities together. 409 `COMPONENT_LOCKED` while a deal holds a part |
| `POST /properties/{id}/scopes` | `property.update` | R1 | Partial sale rejected |
| `POST /properties/{id}/scopes/{scopeId}/price` | `property.update` | R1 | Added in 2.4. Allowed at any time |
| `POST /properties/{id}/scopes/{scopeId}/remove` | `property.update` | R1 | Added in 2.4 |
| `POST /properties/{id}/submit` | `property.create` | R1 | |
| `POST /properties/{id}/reopen` | `property.update` | R1 | Added in 2.4. Needs a reason and starts both reviews again |
| `POST /properties/{id}/reviews` | `property.review_first` or `property.review_second` | R1 | |
| `POST /properties/{id}/source-changes` | `property.update` | R1 | |
| `POST /source-changes/{id}/decide` | `property.source_approve` | R1 | Approve or refuse, by someone else |
| `POST /properties/{id}/owner-consent/send` | `consent.request` | R1 **I** | |
| `GET /properties/{id}/consent` | `property.update` or `property.source_approve` | R1 | Added in 2.5. No code to verify: the owner replies by button (D-21) |
| `POST /properties/{id}/owner-consent/record` | `consent.request` | R1 | Verbal or refused |
| `POST /properties/{id}/owner-checks` | `property.review_first` or `property.review_second` | R1 | Added in 2.5 (T-07) |
| `POST /properties/{id}/agreements` | `agreement.manage` | R1 | Signed paper. As built in 2.5 |
| `POST /properties/{id}/agreements/{agreementId}/end` | `agreement.manage` | R1 | `revoked` or `voided` (D-01) |
| `POST /properties/{id}/representations` | `agreement.manage` | R1 | Sends the owner the question (D-07, D-21) |
| `POST /properties/{id}/broker-terms` | `agreement.manage` | R1 | Sale only (BR-10) |
| `POST /properties/{id}/broker-terms/{termsId}/withdraw` | `agreement.manage` | R1 | |
| `GET /external-leads` | `property.create` | R1 | |
| `POST /external-leads` | `property.create` | R1 | |
| `GET /prospects?kind=` | `lead.read` for referrals, `property.create` for adverts | R1, built in 2.9 | |
| `POST /threads` | `property.create` | R1 **I**, built in 2.9 | An advert found elsewhere (BR-75) |
| `POST /prospects/{id}/property` | `property.create` | R1 **I**, built in 2.9 | Draft property, after the owner agreed |
| `POST /prospects/{id}/outcome` | `lead.write` or `property.create` | R1, built in 2.9 | A refusal erases the owner (BR-65) |
| `GET /availability-checks` | `property.update` | R3 | |
| `POST /availability-checks/{id}/complete` | `property.update` | R3 | |

### Listings
| Endpoint | Access | Rel. | Notes |
|---|---|---|---|
| `GET /properties/{id}/listings` | `property.update` or `property.source_approve` | R1 | With the public preview and what blocks publishing |
| `POST /properties/{id}/listings` | `property.update` | R1 | One live listing per offer, verified properties only |
| `POST /listings/{id}/price` | `property.update`, also a collector | R1 | The price the public sees (D-46) |
| `POST /listings/{id}/photos?documentId=` | `property.update` | R1 | Body is the reduced JPEG; draft or paused only (D-52) |
| `POST /listings/{id}/photos/{photoId}/remove` | `property.update` | R1 | |
| `GET /listing-photos/{id}` | staff who may see the property | R1 | |
| `GET /documents/{id}/content` | as for opening the document | R1 | Photos only, audited; used to make the public copy |
| `POST /listings/{id}/publish` | `listing.publish` | R1 | Carries the version seen and the owner's agreement (D-50) |
| `POST /listings/{id}/pause` | `listing.publish` or `property.update` | R1 | |
| `POST /listings/{id}/confirm` | `listing.publish` or `property.update` | R1 | Still available (BR-72) |

### CRM and evidence
| Endpoint | Access | Rel. | Notes |
|---|---|---|---|
| `GET /leads` | `lead.read` | R1, built in 2.7 | The inbox. General and listing requests; referrals have their own list (`GET /prospects`) |
| `GET /lead-assignees` | `lead.assign` or `staff.manage` | R1, built in 2.7 | |
| `POST /leads` | `lead.write` | R1 **I** | Manual entry |
| `GET /leads/{id}` | `lead.read` | R1 | |
| `POST /leads/{id}/close` | `lead.write` | R1, built in 2.7 | With a reason (D-39). Follow-up is set with an activity |
| `POST /staff/{id}/hand-over` | `staff.manage` | R1, built in 2.7 | Open requests to another person (BR-62) |
| `POST /leads/{id}/assign` | `lead.assign` | R1 | |
| `POST /leads/{id}/qualify` | `lead.qualify` | R1 | |
| `POST /leads/{id}/activities` | `lead.write` | R1 | |
| `POST /leads/{id}/acknowledgment/send` | `ack.complete` | R1 | Full disclosure |
| `POST /leads/{id}/acknowledgment/complete` | `ack.complete` | R1 | Reply, code or paper, with evidence |
| `POST /leads/{id}/prior-knowledge` | `protection.decide` | R1, built in 2.7 | |
| `GET /protections` | `lead.read` | R1, built in 5A | Only requests the person may see; pending claims first; audited |
| `POST /objections/{id}/decide` | `protection.decide` | R2, built in 4.4 | Keep or remove, with a reason the owner does not see (D-138) |
| `GET /disputes` | `protection.decide`, `claim.open` or `claim.decide` | R2, built in 4.4 | Objections, waiting reports and claims |
| `POST /completion-reports/{id}/close` | `claim.open` | R2, built in 4.4 | With no claim, with a reason |
| `POST /claims/{id}/withdraw` | `claim.decide` | R2, built in 4.4 | Not by whoever opened it (D-139) |
| `GET /viewings` | `viewing.schedule` or `attendance.record` | R1, built in 2.8 | A week and what waits |
| `GET /leads/{id}/viewings` | `lead.read` | R1, built in 2.8 | |
| `POST /leads/{id}/viewings` | `viewing.schedule` | R1, built in 2.8 | |
| `POST /viewings/{id}/change` | `viewing.schedule` | R1, built in 2.8 | New time or place, and a new code |
| `POST /viewings/{id}/cancel` | `viewing.schedule` | R1, built in 2.8 | With a reason (D-40) |
| `POST /viewings/{id}/attendance` | `attendance.record` | R1 **I**, built in 2.8 | 409 `ACK_PENDING`, 422 wrong code, 429 after three |

### Deals and finance
| Endpoint | Access | Rel. | Notes |
|---|---|---|---|
| `GET /leads/{id}/deals` | `deal.read` | R1, built in 3.1 | Agreements and deals of one request |
| `POST /leads/{id}/documented-agreements` | `deal.manage` | R1, built in 3.1 | |
| `POST /deals` | `deal.manage` | R1 **I**, built in 3.1 | Locks components |
| `GET /deals` | `deal.read` | R1, built in 3.1 | |
| `GET /deals/{id}` | `deal.read`; amounts also need `commission.read` | R1, built in 3.1 | Includes, since 3.3, each party’s line with its history, or why there is none. Commission amounts are returned only to callers who also hold `commission.read`; a coordinator sees the deal without them |
| `PUT /deals/{id}/parties` | `deal.manage` | R1 | |
| `POST /deals/{id}/move-to-documentation` | `deal.manage` | R1, built in 3.1 | |
| `POST /deals/{id}/contract-versions` | `contract.upload` | R1 | Value review required; a repeat is refused by the deal version |
| `POST /deals/{id}/payment-proof` | `contract.upload` | R1 | |
| `POST /deals/{id}/confirm-completion` | `deal.confirm` | R1 **I** | Never someone who runs or ran the deal; names the contract version seen |
| `POST /deals/{id}/not-completed` | `deal.manage` | R1, built in 3.1 | |
| `POST /deals/{id}/cancel` | `deal.manage` | R1 **I**, built in 3.1 | |
| `POST /deals/{id}/early-termination` | `deal.manage` | R1 | Releases a rent lock |
| `GET /deals/{id}/economics` | `commission.read` | R1, built in 3.5 | |
| `POST /deals/{id}/costs` | `economics.write` | R1 **I**, built in 3.5 | |
| `POST /deal-costs/{id}/reversals` | `economics.write` | R1, built in 3.5 | A reversing row with its reason |
| `GET /commission-lines` | `commission.read` | R1, built in 3.4 | By tab: approval, collection, settlement, money going back |
| `GET /commission-lines/{id}/history` | `commission.read` | Not built | The history is part of `GET /deals/{id}` |
| `POST /commission-lines/{id}/approve` | `commission.approve` | R1 **I** | Two confirmations + version ID |
| `POST /commission-lines/{id}/receipts` | `receipt.record` | R1 **I** | Version ID, proof, invoice no. |
| `POST /receipts/{id}/reversals` | `receipt.record` | R1 **I** | Creates a request; no money moves yet |
| `POST /money-back-requests/{id}/decision` | `receipt.reverse_approve` | R1 **I** | Reversals and refunds. Neither the requester nor the original recorder; built in 3.4 |
| `POST /commission-lines/{id}/settlement` | `settlement.decide` | R1 **I**, built in 3.4 | D-03. Version and reason |
| `GET /finance/overdue` | `commission.read` | R3 | |
| `POST /claims` | `claim.open` | R2, built in 4.4 | From a report or by hand, on a protected request; the decision path is R3 (spec 3.4) |
| `POST /claims/{id}/refer` | `claim.decide` | R3 | |
| `POST /claims/{id}/decide` | `claim.decide` | R3 | |
| `POST /claims/{id}/reveal-identity` | `claim.decide` | R2, built in 4.4 | Logged; needs the agreement clause (BR-63, D-142) |

### Documents, messaging, reporting, audit
| Endpoint | Access | Rel. | Notes |
|---|---|---|---|
| `POST /documents/uploads` | self | R1 | The body is the file. Permission is checked on the target record before the first byte. **Until 3.2 every deal answers 404** |
| `POST /documents/{id}/finalize` | self | R1 | Scans. `scanning` in the answer means: try again later |
| `GET /documents/{id}` | self | R1 | State and details without the content |
| `GET /documents/{id}/url` | self | R1 | 60-second link, audited |
| `GET /messages` | `lead.read` | R1 | State only, never codes. **Comes with 2.7:** a message is shown on its request, and there are no requests yet |
| `GET /webhooks/whatsapp` | Meta challenge | R1 | 404 while the provider is not in use |
| `POST /webhooks/whatsapp` | HMAC signature | R1 | Up to 3 MB. Stores and answers 200 |
| `POST /webhooks/resend` | Svix signature, 5 minutes | R1 | Replaces `/webhooks/sms` (D-43) |
| `GET /reports/sales` | `report.sales` | R1, built in 3.5 | Own work only for coordinator and sales; money only with `commission.read` |
| `PUT /reports/ad-spend` | `report.ad_spend` | R1, built in 3.5 | Managers only |
| `GET /reports/incentive-data` | `report.sales` and `commission.read`, both over everything | R1, built in 3.5 | D-12: facts only; audited |
| `GET /home` | self, second factor | R1, built in 5A | The blocks of the home screen, chosen by role inside the database; audited when a client is named |
| `GET /audit` | `audit.read` | R1 | No write or delete exists. Newest first, up to 100 at a time, with filters |
| `GET /notifications` | self | R1 | Newest first, with the number of unread ones |
| `POST /notifications/read` | self | R1 | Added in 2.4. Up to one notice, so later ones stay unread |

### R2 and R3 portals
| Endpoint | Access | Rel. | Notes |
|---|---|---|---|
| `GET /owner/properties` | owner | R2 | |
| `POST /owner/properties` | self | R2 **I**, built in 4.3 | The number is the session's. Makes a draft; five unverified at most (D-137) |
| `GET /owner/leads` | owner | R2 | Client type, activity, source only |
| `POST /owner/leads/{id}/slots` | owner | R2 | |
| `GET /owner/protections` | owner | R2 | No identity |
| `POST /owner/protections/{ref}/objection` | owner | R2, built in 4.4 | By the request number the owner was shown. Once |
| `POST /owner/properties/{id}/completion-report` | owner | R2, built in 4.4 | Opens no claim; one waiting per property |
| `GET /owner/disputes` | owner | R2, built in 4.4 | Their objections and reports, and what was revealed to them |
| `GET /owner/agreement` | owner | R2 | |
| `GET /owner/site-access` | owner | R2, built in 4.5 | Each property's permission and its use, without the client |
| `PUT /owner/properties/{id}/site-access` | owner | R2, built in 4.5 | Person, days, hours, last day. Keeps a stop in place |
| `POST /owner/properties/{id}/site-access/state` | owner | R2, built in 4.5 | Stop at once, or resume |
| `GET /owner/portal` | self | R2, built in 4.2 | Own verified properties, released requests without identity, protections, agreements. Replaces the four reads planned above |
| `POST /owner/leads/{id}/times` | self | R2, built in 4.2 | One to five times, no text. Replaces `slots` |
| `POST /owner/viewings/{id}/feedback` | self | R2, built in 4.2 | Once, after attendance |
| `GET /owner/submissions` | self | R2, built in 4.3 | What this account sent and is not yet verified. No reviewers' notes |
| `POST /owner/properties/{id}/parts` | self | R2, built in 4.3 | Once, while a draft and whole |
| `POST /owner/properties/{id}/uploads` | self | R2, built in 4.3 | A photo, ownership paper or licence, scanned like any file |
| `POST /leads/{id}/owner-release` | `lead.qualify` | R2, built in 4.2 | Client type and activity for the owner |
| `GET /client/portal` | self | R2, built in 4.1 | Own requests, offered times and viewings, with the own attendance code |
| `POST /client/proposals/{id}/choose` | self | R2, built in 4.1 | One of the offered times; makes the viewing |
| `POST /client/viewings/{id}/cancel` | self | R2, built in 4.1 | Before its time |
| `POST /client/requests/{id}/ask-time` | self | R2, built in 4.1 | Once after each offer or viewing |
| `POST /leads/{id}/viewing-times` | `viewing.schedule` | R2, built in 4.1 | Offer 1 to 5 times |
| `GET /broker/portal` | verified broker | R2, built in 4.6 | Their units, the interest in them without identity, and their deals. Replaces `GET /broker/properties` and `GET /broker/deals` |
| `POST /broker/properties` | verified broker | R2 **I**, built in 4.6 | Anyone else gets 403. The owner is asked at once (BR-35) |
| `GET /me/referrals` | self | R2, built in 4.6 | Own referrals and whether the person is a registered broker. Replaces `GET /referrer/referrals` |
| `GET /owner/representations` | self | R2, built in 4.6 | Brokers waiting for this number's word |
| `POST /owner/representations/{id}/code` | self | R2, built in 4.6 | The code a yes needs |
| `POST /owner/representations/{id}/answer` | self | R2, built in 4.6 | Yes with the code, or no |
| `GET /broker/fees` | broker | R3 | |
| `GET /broker/opportunities` | broker | R3 | |
| `POST /leads/{id}/offers` | seeker or owner | R3 | No broker access |
| `POST /offers/{id}/accept` | seeker or owner | R3 | |

Asked for by specification 2.1 to 2.3 and not in this table yet, to be added with their modules: the owner's home, feedback after a viewing; the client's matching properties (D-125). Every portal route answers 404 while the portals are switched off.

There are **no** endpoints to delete or edit audit rows, ACKs, documents, lines or receipts, to pay a broker or referrer, or to change a settled rule. A contract test asserts their absence.
