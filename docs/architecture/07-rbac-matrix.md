# 07 — RBAC Matrix

Roles grant permissions. Three further checks always apply: **area or ownership scope**, **second factor for staff (`aal2`)**, and **person-level separation of duties**. A person with several roles gets the union of permissions, but never escapes a separation rule.

## 1. External roles

| Capability | Visitor | Seeker | Owner | Registered broker | Referrer |
|---|---|---|---|---|---|
| Search and view public listings | ✔ | ✔ | ✔ | ✔ | ✔ |
| Request a viewing, leave a request | with a code | ✔ | ✔ | ✔ | ✔ |
| Refer a property by owner number | with a code | ✔ | ✔ | ✔ | ✔ |
| Own viewings; choose a time | — | R2 | — | — | — |
| Add a property | — | — | R2 | R2, with owner's code | ✖ |
| Incoming requests, without identity | — | — | R2 | R2, own units | ✖ |
| Object, report outside completion | — | — | R2 | ✖ | ✖ |
| Site access control | — | — | R2 | ✖ | ✖ |
| Offers | — | R3 | R3 | ✖ (BR-36) | ✖ |
| Client identity or budget | — | own only | ✖ | ✖ | ✖ |
| Owner identity | ✖ | ✖ | own only | represented owner | the number they gave |

"✖" means an explicit rule forbids it. A role that is not verified (BR-04) grants nothing beyond a visitor.

## 2. Internal roles

Codes: `coordinator` (منسق), `sales`, `sales_manager`, `finance`, `executive` (الإدارة العليا), and, **pending D-10**, `data_collector` (جامع بيانات) and `system_reviewer` (مسؤول السيستم).

`system_reviewer` is a *business* role. It gives no technical administration, and the name should not be read as "system administrator".

A = own area or assigned records. ✔ = all. — = none.

| Permission | coordinator | sales | sales_manager | finance | executive | data_collector | system_reviewer |
|---|---|---|---|---|---|---|---|
| `lead.read` | ✔ | A | ✔ | — | ✔ | ✖ | — |
| `lead.write` | ✔ | A | ✔ | — | — | ✖ | — |
| `lead.assign` | ✔ | — | ✔ | — | ✔ | ✖ | — |
| `lead.qualify` | ✔ | — | ✔ | — | — | ✖ | — |
| `ack.complete` | ✔ | — | — | — | — | ✖ | — |
| `viewing.schedule` | ✔ | A | ✔ | — | — | ✖ | — |
| `attendance.record` | ✔ | A | ✔ | — | — | ✖ | — |
| `property.create` | — | A | ✔ | — | — | A | — |
| `property.update` | — | A | ✔ | — | — | A (state, price) | ✔ |
| `property.review_first` | — | — | — | — | — | ✖ | ✔ |
| `property.review_second` | — | — | ✔ | — | — | ✖ | — |
| `property.source_approve` | — | — | ✔ | — | ✔ | ✖ | — |
| `consent.request` | — | A | ✔ | — | — | A | — |
| `agreement.manage` | — | — | ✔ | — | ✔ | ✖ | — |
| `listing.publish` | — | — | ✔ | — | — | ✖ | — |
| `deal.read` | ✔ | A | ✔ | ✔ | ✔ | ✖ | — |
| `deal.manage` | — | A | ✔ | — | — | ✖ | — |
| `deal.confirm` | ✔ | — | ✔ | — | ✔ | ✖ | — |
| `contract.upload` | — | A | ✔ | — | — | ✖ | — |
| `agreement.void` | — | — | — | — | ✔ | ✖ | ✖ |
| `commission.read` | — | A | ✔ | ✔ | ✔ | ✖ | ✖ |
| `commission.approve` | — | — | — | ✔ | conditional | ✖ | ✖ |
| `receipt.record` | — | — | — | ✔ | conditional | ✖ | ✖ |
| `receipt.reverse_approve` | — | — | — | ✔ | ✔ | ✖ | ✖ |
| `economics.write` | — | A | ✔ | ✔ | ✔ | ✖ | — |
| `protection.decide` | — | — | — | — | ✔ | ✖ | — |
| `claim.open` | ✔ | — | ✔ | — | ✔ | ✖ | — |
| `claim.decide` | — | — | — | — | ✔ | ✖ | — |
| `settlement.decide` | — | — | — | — | ✔ (D-03) | ✖ | — |
| `policy.issue` | — | — | — | — | ✔ | ✖ | — |
| `staff.manage` | — | — | — | — | ✔ | ✖ | — |
| `audit.read` | — | — | — | — | ✔ | ✖ | — |
| `report.sales` | own | own | ✔ | ✔ | ✔ | ✖ | — |
| `report.ad_spend` | — | — | ✔ | — | ✔ | ✖ | — |
| `role.verify` | ✔ | — | ✔ | — | ✔ | ✖ | ✔ |
| `privacy.manage` | — | — | — | — | ✔ | ✖ | — |

**Traceable to the spec:** the roles tables, BR-52, 72, 73 and the appendix. **Filled in by me because the documents are silent (confirm in D-10, D-15):** `deal.confirm` holders, `staff.manage`, `agreement.manage`, `role.verify`, `privacy.manage` (D-110), `property.source_approve`, `claim.open`, coordinator access to deals, sales read access to commission lines. `deal.confirm` holders were approved with D-15 before module 3.2.

**Documents have no permission of their own.** Whoever may see or change the property or deal may do the same with its papers. Properties answer since 2.4, deals from 3.1, and until then nobody opens the papers of a deal. A request takes the written agreement of its two sides (3.1): `deal.manage` adds it, and whoever reads the request or its deal opens it. Papers of a deal itself arrive with 3.2.

**As built in 2.4, for properties:**
- **Reading** needs `property.update` or `property.source_approve` in the area. Top management therefore reads properties and changes none.
- **A data collector** edits, submits and sees the owner and papers only of properties they entered. They may change the price of any property in their area (BR-72).
- **Reviews** are refused to whoever added the property or changed it since it was last verified, and the second one to whoever did the first.

**"Conditional" for the executive (BR-52):** allowed only if no active finance user exists, or finance took part in that deal. The executive must still be a non-participant.

## 3. Separation of duties

Checked per person, per record, inside the database function. Role is irrelevant.

| Record | Person who did this | Cannot do this | Rule |
|---|---|---|---|
| Property | Added it | Either review | BR-73, 24 |
| Property | First review | Second review | BR-29 |
| Property | Changed the details or papers since the last verification | Either review | Proposed in 2.4 |
| Property source | Asked for the change | Approve it | BR-74 |
| Property source | Would become the source | Approve it | Proposed in 2.4 |
| Deal | Runs it | Confirm completion | BR-24 |
| Deal | Runs it or confirmed it | Approve its lines | BR-24, 52 |
| Receipt | Recorded or requested the reversal | Approve the reversal | BR-56 |
| Claim | Opened it | Refer or decide it | Spec 3.4 |
| Staff account | Owns it | Change its roles or areas, deactivate it, reset its authenticator | D-26 |

Changing the deal owner does not clear history: a **former** deal owner still counts as a participant. Otherwise a reassignment one minute before approval would defeat the rule. `deal_stage_events` keeps past owners.

## 4. Enforcement layers

1. Navigation is built from `GET /me/permissions`, for convenience only.
2. The API middleware rejects a missing permission.
3. The database function checks permission, scope, `aal2` and separation again.
4. RLS limits what rows can be read at all.

An automated test walks every endpoint with every role and compares the result with this table. It fails when an endpoint is added without an access rule (`apps/api/test/staff.test.ts`).
