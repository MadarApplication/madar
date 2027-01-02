# 15 — Requirements Traceability Matrix

One row per rule, 76 rows. Names refer to: tables and functions in [06-database.md](06-database.md), modules in [04-system-architecture.md](04-system-architecture.md), endpoints in [08-api-inventory.md](08-api-inventory.md), permissions in [07-rbac-matrix.md](07-rbac-matrix.md), screen IDs in [12-ui-ux-architecture.md](12-ui-ux-architecture.md), tests in [14-testing-strategy.md](14-testing-strategy.md).

This table was generated and checked by script. The script confirms that every table, module, named function, job, endpoint, permission and screen here exists in the document it refers to, that the permissions match the endpoint inventory, and that the release matches the rule inventory. Tests T, S, CC and AT-43 to AT-76 are defined in the testing document. **AT-01 to AT-42 are defined in the spec's own rules table**, so the script checks only their numbering. The script proves that names agree, not that the design is correct. "none" means the rule is met by the *absence* of a path, which a test asserts.

RLS applies to every table listed; the authorization column shows the additional permission or condition.

| BR | Database | Service / function | API | Authorization | Frontend | Tests | Rel. |
|---|---|---|---|---|---|---|---|
| BR-01 | `accounts`<br>`companies`<br>`company_members` | identity | `POST /me/companies` | self | `/account` | AT-01 | R1 |
| BR-02 | `accounts`<br>`account_roles`<br>`staff` | identity | `GET /me/permissions` | self; trigger: one login is external or staff | ST-LOGIN | AT-02 | R1 |
| BR-03 | `otp_challenges` | identity | `POST /otp/send`<br>`POST /otp/verify` | public, rate limited | PUB-LOGIN | AT-03 | R1 |
| BR-04 | `account_roles`<br>`verification_requests`<br>`verification_decisions`<br>`companies` | identity | `POST /me/roles`<br>`POST /role-verifications/{id}/decide` | role.verify | `/verifications` | AT-04 | R1 |
| BR-05 | `deal_parties`<br>`broker_terms` | finance: recalculate_deal_lines | `PUT /deals/{id}/parties` | deal.manage | ST-DEALS | AT-05, T3, T4 | R1 |
| BR-06 | `commission_lines` | finance | none: no broker payout path exists | absence test | ST-FINANCE | AT-06 | R1 |
| BR-07 | `staff_roles`<br>`account_roles` | identity | none: role absent from role list | absence test | ST-STAFF | AT-07 | R1 |
| BR-08 | `commission_lines`<br>`contract_versions`<br>`policy_versions` | finance: recalculate_deal_lines | `GET /deals/{id}`<br>`GET /commission-lines` | deal.read; amounts: commission.read | ST-DEALS<br>ST-FINANCE | AT-08, T1, T2 | R1 |
| BR-09 | `commission_lines`<br>`contract_versions`<br>`policy_versions` | finance: recalculate_deal_lines | `GET /deals/{id}`<br>`GET /commission-lines` | deal.read; amounts: commission.read | ST-DEALS<br>ST-FINANCE | AT-09, T14 | R1 |
| BR-10 | `broker_terms`<br>`commission_lines` | finance: recalculate_deal_lines | `POST /broker-terms` | agreement.manage | ST-DEALS | AT-10, T3, T4 | R1 |
| BR-11 | `commission_events`<br>`contract_versions`<br>`documents` | finance: approve_line | `POST /commission-lines/{id}/approve`<br>`POST /deals/{id}/payment-proof` | contract.upload; commission.approve + non-participant | ST-FINANCE | AT-11, T8, T10 | R1 |
| BR-12 | `policy_versions`<br>`deals`<br>`commission_lines` | deals: create_deal | `POST /deals`<br>`POST /policy/versions` | deal.manage; policy.issue | ST-DEALS | AT-12, S4 | R1 |
| BR-13 | `leads`<br>`protections`<br>`acknowledgments` | protection: submit_viewing_request, lapse job | `POST /public/listings/{slug}/viewing-requests`<br>`GET /protections` | public; lead.read | PUB-VIEWING<br>ST-PROTECTION | AT-13, CC-10 | R1 |
| BR-14 | `protections`<br>`policy_versions` | protection | `GET /protections` | lead.read | ST-PROTECTION | AT-14 | R1 |
| BR-15 | `otp_challenges`<br>`otp_sends` | identity: verify_otp | `POST /otp/send`<br>`POST /otp/verify` | public, rate limited | PUB-VIEWING | AT-15, CC-08 | R1 |
| BR-16 | `leads`<br>`acknowledgments`<br>`documents` | protection | `POST /viewing-requests/{id}/continue-without-code`<br>`POST /leads/{id}/acknowledgment/complete` | ack.complete | PUB-VIEWING<br>ST-VIEWINGS | AT-16 | R1 |
| BR-17 | `viewings`<br>`acknowledgments` | viewings: record_attendance | `POST /viewings/{id}/attendance` | attendance.record | ST-VIEWINGS | AT-17 | R1 |
| BR-18 | `viewings`<br>`attendance_records` | viewings: record_attendance | `POST /viewings/{id}/attendance` | attendance.record | ST-VIEWINGS | AT-18 | R1 |
| BR-19 | `completion_reports`<br>`claims`<br>`objections` | claims; protection | `POST /owner/properties/{id}/completion-report`<br>`POST /owner/protections/{ref}/objection`<br>`POST /claims` | owner; claim.open | OW-PORTAL<br>ST-CLAIMS | AT-19 | R2 |
| BR-20 | `protections`<br>`deals` | protection: expiry job | `GET /protections` | lead.read | ST-PROTECTION | AT-20 | R2; data and expiry job R1 |
| BR-21 | `requests`<br>`leads`<br>`contacts` | crm: owner lead function | `GET /owner/leads`<br>`GET /broker/properties` | owner or broker, fixed columns | OW-PORTAL<br>BR-PORTAL | AT-21 | R1; portal screens R2 |
| BR-22 | `documented_agreements`<br>`deals`<br>`offers` | deals: create_deal | `POST /leads/{id}/documented-agreements`<br>`POST /deals` | deal.manage | ST-DEALS | AT-22 | R1 |
| BR-23 | `deals`<br>`deal_stage_events` | deals: change_deal_stage | `POST /deals/{id}/move-to-documentation`<br>`POST /deals/{id}/not-completed`<br>`POST /deals/{id}/cancel` | deal.manage | ST-DEALS | AT-23 | R1 |
| BR-24 | `deals`<br>`deal_stage_events`<br>`commission_events` | deals: confirm_completion; finance: approve_line | `POST /deals/{id}/confirm-completion`<br>`POST /commission-lines/{id}/approve` | deal.confirm, commission.approve + non-participant | ST-DEALS<br>ST-FINANCE | AT-24, T7, T9, S5 | R1 |
| BR-25 | `deals`<br>`commission_lines`<br>`claims`<br>`settlement_decisions` | deals: cancel_deal | `POST /deals/{id}/cancel`<br>`POST /commission-lines/{id}/settlement` | deal.manage; settlement.decide | ST-DEALS | AT-25 | R1 |
| BR-26 | `properties`<br>`components`<br>`scopes`<br>`scope_components`<br>`listings` | properties | `POST /properties`<br>`PUT /properties/{id}/components` | property.create; property.update | ST-PROPERTIES | AT-26, CC-03 | R1 |
| BR-27 | `scopes`<br>`scope_components` | properties; deals: create_deal | `POST /properties/{id}/scopes` | property.update | ST-PROPERTIES | AT-27 | R1 |
| BR-28 | `scope_locks`<br>`components`<br>`deals` | deals: create_deal | `POST /deals` | deal.manage | ST-DEALS | AT-28, CC-01, CC-02 | R1 |
| BR-29 | `property_reviews`<br>`documents` | properties: review_property | `POST /properties/{id}/reviews`<br>`POST /listings/{id}/publish` | property.review_first, property.review_second (different people); listing.publish | ST-REVIEW | AT-29, T24, CC-11 | R1 |
| BR-30 | `property_private`<br>`listings`<br>`listing_media` | listings: public view | `GET /public/listings`<br>`GET /public/listings/{slug}` | public, fixed columns | PUB-HOME<br>PUB-LISTING | AT-30 | R1 |
| BR-31 | `site_access`<br>`site_access_logs` | viewings | `PUT /owner/properties/{id}/site-access`<br>`POST /viewings/{id}/attendance` | owner | OW-PORTAL | AT-31 | R2 |
| BR-32 | `account_roles`<br>`role_verifications` | identity; properties | `POST /broker/properties` | verified broker | BR-PORTAL | AT-32 | R2 |
| BR-33 | `prospects`<br>`properties` | prospects | `POST /public/referrals`<br>`GET /prospects` | public; lead.read | PUB-REFER | AT-33 | R1 |
| BR-34 | `prospects`<br>`role_verifications`<br>`representations` | prospects | none: no referrer payout path exists | absence test | PUB-REFER | AT-34 | R1 |
| BR-35 | `representations` | consent | `POST /properties/{id}/representations` | agreement.manage | ST-PROPERTIES | AT-35 | R2; entered by staff R1 |
| BR-36 | `offers`<br>`leads` | deals | `POST /leads/{id}/offers` | seeker or owner; broker refused | BR-PORTAL | AT-36 | R2; offers R3 |
| BR-37 | `audit_log` | audit | `GET /audit` | audit.read; no write grants | ST-AUDIT | AT-37 | R1 |
| BR-38 | `acknowledgments`<br>`attendance_records`<br>`documents`<br>`receipts` | documents; protection | none: no edit or delete endpoint exists | absence test; insert-only triggers | ST-DEALS | AT-38 | R1 |
| BR-39 | `deal_parties`<br>`commission_lines`<br>`agreements`<br>`acknowledgments` | finance: recalculate_deal_lines | `GET /deals/{id}` | deal.read; amounts: commission.read | ST-DEALS | AT-39, T1, T5 | R1 |
| BR-40 | `commission_events`<br>`contract_versions` | finance: approve_line | `POST /commission-lines/{id}/approve` | commission.approve | ST-FINANCE | AT-40, T10 | R1 |
| BR-41 | `deals`<br>`contract_versions`<br>`commission_lines`<br>`receipts` | deals; finance | `POST /deals`<br>`POST /commission-lines/{id}/receipts` | deal.manage; receipt.record | ST-DEALS<br>ST-FINANCE | AT-41, T6, T13 | R1 |
| BR-42 | `policy_versions` | reference | `POST /policy/versions` | policy.issue; numeric fields only | ST-POLICY | AT-42 | R1; settings screen R3 |
| BR-43 | `contract_versions`<br>`commission_lines`<br>`commission_line_history` | deals: add_contract_version | `POST /deals/{id}/contract-versions` | contract.upload | ST-DEALS | AT-43, T6, T11, CC-05, CC-06 | R1 |
| BR-44 | `agreements`<br>`acknowledgments`<br>`broker_terms`<br>`commission_lines` | finance: recalculate_deal_lines | `POST /agreements/{id}/void`<br>`POST /broker-terms/{id}/withdraw`<br>`POST /leads/{id}/acknowledgment/complete` | agreement.manage; ack.complete | ST-DEALS | AT-44, T12, S2, S3 | R1 |
| BR-45 | `contract_versions`<br>`commission_events`<br>`receipts` | deals; finance | `POST /deals/{id}/contract-versions`<br>`POST /commission-lines/{id}/receipts` | contract.upload; receipt.record | ST-DEALS<br>ST-FINANCE | AT-45, S1 | R1 |
| BR-46 | `deal_parties`<br>`commission_lines` | finance: recalculate_deal_lines | `GET /deals/{id}` | deal.read; amounts: commission.read | ST-DEALS | AT-46, S6 | R1 |
| BR-47 | `content_versions`<br>`policy_versions`<br>`acknowledgments` | protection | `GET /public/listings/{slug}/disclosure` | public | PUB-VIEWING | AT-47, T16 | R1 |
| BR-48 | `acknowledgments`<br>`messages`<br>`content_versions` | protection; messaging | `POST /otp/send`<br>`GET /content/{kind}/{version}` | public | PUB-VIEWING | AT-48 | R1 |
| BR-49 | `content_versions` | listings | `GET /public/listings/{slug}` | public | PUB-LISTING<br>PUB-REQUEST | AT-49 | R1 |
| BR-50 | `acknowledgments`<br>`messages` | protection; messaging | `POST /leads/{id}/acknowledgment/send`<br>`POST /leads/{id}/acknowledgment/complete` | ack.complete | ST-VIEWINGS | AT-50 | R1 |
| BR-51 | `prior_knowledge_claims`<br>`protections` | protection | `POST /public/listings/{slug}/viewing-requests`<br>`POST /leads/{id}/prior-knowledge` | public; protection.decide | PUB-VIEWING<br>ST-PROTECTION | AT-51 | R1 |
| BR-52 | `staff_roles`<br>`commission_events`<br>`receipts` | finance: approve_line, record_receipt | `POST /commission-lines/{id}/approve`<br>`POST /commission-lines/{id}/receipts` | commission.approve, receipt.record | ST-FINANCE | AT-52, T9, S5, S7 | R1 |
| BR-53 | `commission_lines`<br>`policy_versions` | finance | `GET /commission-lines` | commission.read | ST-FINANCE | AT-53 | R1 |
| BR-54 | `receipts` | finance: record_receipt | `POST /commission-lines/{id}/receipts` | receipt.record | ST-FINANCE | AT-54 | R1 |
| BR-55 | `receipts`<br>`commission_lines` | finance: record_receipt | `POST /commission-lines/{id}/receipts` | receipt.record | ST-FINANCE | AT-55, T17, S11, CC-04, CC-09 | R1 |
| BR-56 | `receipts`<br>`money_back_requests` | finance: decide_money_back | `POST /receipts/{id}/reversals`<br>`POST /money-back-requests/{id}/decision` | receipt.record; receipt.reverse_approve | ST-FINANCE | AT-56, S9, CC-07 | R1 |
| BR-57 | `commission_lines`<br>`policy_versions` | finance: overdue job | `GET /finance/overdue` | commission.read | ST-FINANCE | AT-57 | R3 |
| BR-58 | `listings`<br>`listing_status_events` | listings; deals: confirm_completion | `POST /listings/{id}/publish`<br>`POST /listings/{id}/pause`<br>`GET /public/listings/{slug}` | listing.publish; property.update | ST-PROPERTIES<br>PUB-LISTING | AT-58, T18 | R1 |
| BR-59 | `scope_locks`<br>`contract_versions` | deals: lock release job | `POST /deals/{id}/early-termination` | deal.manage | ST-DEALS | AT-59 | R1 |
| BR-60 | `availability_checks`<br>`listings` | listings: availability job | `GET /availability-checks` | property.update | ST-COLLECT | AT-60 | R3 |
| BR-61 | `contacts`<br>`property_private`<br>`protections` | crm; properties | `POST /properties`<br>`POST /leads` | property.create; lead.write | ST-INBOX<br>ST-PROPERTIES | AT-61 | R1 |
| BR-62 | `staff`<br>`staff_roles`<br>`staff_areas`<br>`staff_handovers` | identity | `GET /staff`<br>`POST /staff`<br>`PATCH /staff/{id}`<br>`POST /staff/{id}/deactivate`<br>`POST /staff/{id}/hand-over` | staff.manage | ST-STAFF | AT-62 | R1 |
| BR-63 | `agreements`<br>`claim_evidence` | claims | `POST /claims/{id}/reveal-identity` | claim.decide | ST-CLAIMS | AT-63 | R1 clause; R2 action |
| BR-64 | `privacy_consents`<br>`content_versions` | identity | `POST /otp/send`<br>`POST /public/requests`<br>`POST /leads` | public | PUB-VIEWING<br>PUB-LEGAL | AT-64 | R1 |
| BR-65 | `prospects` | prospects | `POST /prospects/{id}/outcome` | lead.write; property.create | ST-INBOX<br>ST-COLLECT | AT-65 | R1 |
| BR-66 | `otp_sends`<br>`messages` | identity; messaging: within_budget | `POST /otp/send` | public, rate limited | PUB-LOGIN | AT-66, S8 | R1 |
| BR-67 | `documents`<br>`document_uploads`<br>`document_scans` | documents | `POST /documents/uploads`<br>`POST /documents/{id}/finalize`<br>`GET /documents/{id}`<br>`GET /documents/{id}/url` | self + target record permission | ST-PROPERTIES<br>ST-DEALS | AT-67, S10 | R1 |
| BR-68 | `staff`<br>`accounts` | identity | `POST /staff/session/totp` | staff, aal2 | ST-LOGIN | AT-68 | R1 |
| BR-69 | `agreements`<br>`agreement_events`<br>`owner_consents` | consent | `POST /properties/{id}/owner-consent/send`, WhatsApp webhook | consent.request | ST-CONSENT | AT-69, T20, T21 | R1 |
| BR-70 | `owner_consents`<br>`agreements` | agreements | `POST /properties/{id}/owner-consent/record` | consent.request | ST-CONSENT | AT-70, T22 | R1 |
| BR-71 | `agreements`<br>`agreement_events` | consent: expiry job, reply | `POST /properties/{id}/agreements/{agreementId}/end` | agreement.manage | ST-CONSENT | AT-71 | R1 |
| BR-72 | `staff_roles`<br>`staff_areas`<br>`properties` | identity; properties | `POST /properties`<br>`PATCH /properties/{id}` | property.create, property.update; area scope | ST-COLLECT | AT-72, T19, T23 | R1 |
| BR-73 | `properties`<br>`property_reviews` | properties: review_property | `POST /properties/{id}/submit`<br>`POST /properties/{id}/reviews` | property.create; property.review_first, property.review_second; not the adder | ST-REVIEW | AT-73, T19, T24 | R1 |
| BR-74 | `properties`<br>`property_source_changes` | properties | `POST /properties/{id}/source-changes`<br>`POST /source-changes/{id}/decide` | property.update; property.source_approve (different people) | ST-PROPERTIES | AT-74 | R1 |
| BR-75 | `prospects` | prospects | `GET /prospects`<br>`POST /threads` | property.create | ST-COLLECT | AT-75 | R1 |
| BR-76 | `availability_checks`<br>`staff_areas` | listings: availability job | `POST /availability-checks/{id}/complete` | property.update | ST-COLLECT | AT-76 | R3 |

## Coverage notes

- T15 has no server equivalent (C-17), so it maps to no rule.
- BR-20, 31, 32, 35 and 36 are "م2" in the spec's own table, but their tables exist from R1.
- BR-21 is enforced from R1 even though the owner and broker endpoints that exercise it arrive in R2. In R1 the same rule covers messages sent to owners.
- Where the release column shows two releases, the first is when the rule starts to apply and the note says what arrives later.
- BR-42: in R1 top management changes values through an audited command; the settings screen is R3 (C-16).
- BR-25: a completed deal is never cancelled; lines are cancelled only by a settlement decision (D-92).
- Tables not listed above support the platform (queues, counters, jobs), CRM work, or economics rather than a numbered rule.

## Where 2.6 proves its rules

| Rule | Tests |
|---|---|
| BR-29, BR-30, BR-58, BR-72 | `supabase/tests/properties.test.ts` (listings), `apps/api/test/listings.test.ts`, `apps/api/test-supabase/listings.test.ts`, `apps/web/e2e/site.spec.ts` |
| BR-49 | `apps/web/app/(public)/listings/[slug]/page.tsx`; the wording has no test of its own |

## Where 2.5 proves its rules

| Rule | Tests |
|---|---|
| BR-35, BR-10, BR-69, BR-70, BR-71, D-57, T-07 | `supabase/tests/properties.test.ts` (owner consent) |
| BR-32, BR-35, BR-36, D-108, D-149 to D-153 | `supabase/tests/broker.test.ts`, `apps/api/test/broker.test.ts`, `apps/api/test-supabase/requests.test.ts` |
| BR-69 through a signed webhook on real Supabase | `apps/api/test-supabase/requests.test.ts` |
| The screens | `apps/web/e2e/site.spec.ts` (a listing goes public) |

## Where 2.9 proves its rules

| Rule | Tests |
|---|---|
| BR-33, BR-65, BR-72, BR-75, BR-74 | `supabase/tests/properties.test.ts` (referrals and adverts) |
| D-61, D-65 | `supabase/tests/properties.test.ts` (referrals and adverts) |
| BR-33 with two referrals at once | `apps/api/test-supabase/requests.test.ts` |
| BR-64, BR-34, the screens | `apps/web/e2e/site.spec.ts` (`referralsAndAdverts`) |

## Where 2.8 proves its rules

| Rule | Tests |
|---|---|
| BR-17, BR-18, D-40, D-41 | `supabase/tests/properties.test.ts` (viewings and attendance) |
| BR-18 with the right code sent twice at once | `apps/api/test-supabase/requests.test.ts` |
| The screens | `apps/web/e2e/site.spec.ts` (`viewings`) |

## Where 2.7 proves its rules

| Rule | Tests |
|---|---|
| BR-13, BR-48, BR-50, BR-51, BR-62, BR-64, D-04 | `supabase/tests/properties.test.ts` (requests) |
| BR-47 | `apps/web/e2e/site.spec.ts` (`askAndAnswer`) |
| BR-13 with two requests at once, BR-50 through a signed webhook | `apps/api/test-supabase/requests.test.ts` |

