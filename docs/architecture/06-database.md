# 06 — Database Design

**Design only. No migration has been written or executed.** SQL below is illustrative.

## 1. Conventions

- Schema `app` holds tables and is **not exposed**. Schema `api` holds views and functions and is the only exposed one.
- Primary key `id uuid`. Human number `ref_no` as `PREFIX-YYYY-000101`, unique. Test data uses a `DEMO-` prefix.
- `ref_no` is sequential, so it reveals volume. Public URLs use a random `public_slug`.
- Money: `bigint` piastres. Time: `timestamptz` in UTC, displayed in `Africa/Cairo`.
- States are `text` with `CHECK`, which is easier to change than enums. Configurable lists are reference tables.
- Phones are stored in E.164 form after server normalisation, including Arabic digits.
- Every foreign key is indexed. Default `ON DELETE RESTRICT`.

**Mutability classes**

| Class | Meaning |
|---|---|
| **I** | Insert-only. `UPDATE`, `DELETE`, `TRUNCATE` blocked by trigger and by missing grants |
| **S** | State row. Changed only through functions; every change audited; never deleted |
| **E** | Contains personal data; can be anonymised |
| **M** | Ordinary mutable row |

## 2. ERD

### 2.1 Identity and property

```mermaid
erDiagram
  accounts ||--o| contacts : "is person"
  accounts ||--o{ account_roles : holds
  accounts ||--o{ company_members : "acts for"
  companies ||--o{ company_members : has
  account_roles ||--o{ role_verifications : "checked by"
  staff ||--o{ staff_roles : has
  staff ||--o{ staff_areas : covers
  areas ||--o{ staff_areas : ""
  areas ||--o{ properties : in
  properties ||--|| property_private : "internal data"
  contacts ||--o{ property_private : owns
  properties ||--|{ components : contains
  properties ||--o{ facilities : shares
  properties ||--o{ scopes : offers
  scopes ||--|{ scope_components : covers
  components ||--o{ scope_components : ""
  scopes ||--o{ listings : advertised
  listings ||--o{ listing_media : shows
  properties ||--o{ property_reviews : verified
  properties ||--o{ property_source_changes : ""
  properties ||--o{ owner_consents : ""
  properties ||--o{ representations : ""
  prospects }o--o| properties : "may become"
```

### 2.2 Demand and evidence

```mermaid
erDiagram
  contacts ||--o{ requests : makes
  contacts ||--o{ leads : makes
  listings ||--o{ leads : receives
  requests ||--o{ leads : "may lead to"
  leads ||--o{ activities : ""
  requests ||--o{ activities : ""
  leads ||--o{ acknowledgments : ""
  leads ||--o{ prior_knowledge_claims : ""
  leads ||--o{ viewings : ""
  viewings ||--o| attendance_records : ""
  contacts ||--o{ protections : "protected"
  properties ||--o{ protections : "on"
  leads ||--o| protections : starts
  protections ||--o{ objections : ""
  leads ||--o{ offers : "R3"
  content_versions ||--o{ acknowledgments : "text shown"
  otp_challenges ||--o| acknowledgments : confirms
```

### 2.3 Deal and money

```mermaid
erDiagram
  leads ||--o{ documented_agreements : ""
  documented_agreements ||--o| deals : creates
  policy_versions ||--o{ deals : pinned
  scopes ||--o{ deals : on
  deals ||--o{ deal_stage_events : ""
  deals ||--|{ scope_locks : holds
  components ||--o{ scope_locks : ""
  deals ||--o{ deal_parties : has
  deals ||--o{ contract_versions : has
  documents ||--o{ contract_versions : file
  deal_parties ||--o| commission_lines : "0 or 1"
  agreements ||--o{ commission_lines : evidence
  acknowledgments ||--o{ commission_lines : evidence
  broker_terms ||--o{ commission_lines : evidence
  commission_lines ||--o{ commission_line_history : ""
  commission_lines ||--o{ commission_events : ""
  contract_versions ||--o{ commission_events : "refers to"
  commission_lines ||--o{ receipts : ""
  receipts ||--o| receipts : reverses
  deals ||--o{ deal_costs : ""
  commission_lines ||--o{ settlement_decisions : ""
  properties ||--o{ claims : ""
```

## 3. Table catalogue

### Identity and reference
| Table | Prefix | Class | Key columns and constraints |
|---|---|---|---|
| `accounts` | ACC | S | `auth_user_id` unique, `login_key` unique (ADR-004), `kind` external or staff, `contact_id`, `status` |
| `contacts` | — | E | `phone_e164` unique while not anonymised, `name`, `verified_at`, `anonymised_at` |
| `account_roles` | — | S | unique (`account_id`, `role`): seeker, owner, broker, referrer; `verification_status`. Trigger: only on `kind=external` |
| `verification_requests` | VR | I | What a person asked for (broker, referrer, company) and typed. Built after 5A in place of `role_verifications` |
| `verification_decisions` | — | I | One per request: verdict, reason, broker registration expiry, reviewer |
| `privacy_requests` | PR | I | A customer asked for their data to be anonymised |
| `privacy_decisions` | — | I | One per request: erased or refused, with counts only |
| `companies` | CO | S | Name, commercial register no. unique, tax card, as first given. The verification state belongs to each request |
| `company_members` | — | S | unique (`account_id`, `company_id`, `capacity`) |
| `staff` | STF | S | `account_id` unique, `active`, `deactivated_at`, `version` |
| `staff_roles` | — | S | unique (`staff_id`, `role`), granted by |
| `staff_areas` | — | M | unique (`staff_id`, `area_id`) |
| `staff_handovers` | — | I | From, to, record, time (BR-62). Arrives in 2.7 with the first thing to hand over |
| `areas` | — | M | Name, segment flags, active. In R1 the list changes by migration; the settings screen is R3 (C-16) |
| `property_types` | — | M | Code, name, segment, order, active. Since 2.4 also which measures and details the type asks for |
| `lead_sources` | — | M | Code, label, active. Arrives in 2.7; the values come from the inbox section of the spec |
| `policy_versions` | — | I | `version_no` unique, values, `effective_at`, issued by |
| `content_versions` | — | I | Kind (ack, owner consent, privacy, terms), text, language, version |
| `ref_counters` | — | S | (`prefix`, `year`) primary key, last number |

### Property and supply
| Table | Prefix | Class | Key columns and constraints |
|---|---|---|---|
| `properties` | P | S | Type (which gives the segment), area, name for the team, details of the type, `state`, review `round`, `version`, `source`, `source_staff_id`, `source_at`, `added_by` |
| `property_private` | — | E | `property_id` primary key, address, plot, owner contact, location point |
| `property_source_changes` | — | I | Old and new source of an approved request |
| `property_source_requests` | — | S | New source, reason, requested by, decided by; CHECK the two differ, one open request per property |
| `property_editors` | — | S | Who changed the details since the last verification. They may not review |
| `property_reviews` | — | I | `round`, `step` 1 or 2, reviewer, checklist, decision; unique (`property_id`, `round`, `step`) and unique (`property_id`, `round`, `reviewer_id`) for approvals |
| `components` | C | S | Name, kind, area m², height, power kVA. *Proposed (D-25): number of loading doors, frontage in metres; both are in the prototype's specification form* |
| `facilities` | F | M | Name, capacity, usage right |
| `scopes` | SC | S | Operation sale or rent, whole or named parts, asking price and the day it was asked (D-46) |
| `scope_components` | — | M | Primary key (`scope_id`, `component_id`); both must belong to one property |
| `listings` | L | S | Scope, price, `status` (BR-58), `public_slug` unique, public specs, `availability_confirmed_at` |
| `listing_status_events` | — | I | From, to, cause, actor |
| `listing_media` | — | M | Public copy of one photo: checksum, size, dimensions, `pending`, `ready` or `removed` (BR-30, D-52) |
| `prospects` | REF, EXT | E | Referrals and adverts found elsewhere in one table: referrer, type, area, owner name and number (erasable), link, state, first record with the same number, property made from it |
| `prospect_events` | — | I | State, staff member, time. No name or number |
| `owner_consents` | — | S | Property, state: not requested, agreed, verbal, refused; sent text version, rate, expiry |
| `agreements` | AG | S | Owner contact, property or all, operation, rate, `starts_at`, `ends_at`, `state` active, revoked, voided, expired |
| `agreement_events` | — | I | Evidence: exact text, phone, time, channel, code or reply; revoke; void |
| `representations` | REP | S | Broker, owner, property, confirmation. No staff member when the broker added the property (4.6). No expiry date of its own (D-153) |
| `broker_terms` | BT | S | Broker, property or request, fee type, rate, accepted by and at, state |
| `owner_checks` | — | I | A reviewer's call to the owner (T-07). Added in 2.5. `owner_consents` also covers verbal and refused; `messages.type_version` records the text version (BR-48) |
| `site_access` | ACC | S | One for each property: the owner's account, person, days, hours, last day, stopped |
| `site_access_logs` | — | I | Use of access |
| `availability_checks` | — | S | Due, assigned to, result (BR-60, 76) |

### Demand and evidence
| Table | Prefix | Class | Key columns and constraints |
|---|---|---|---|
| `requests` | RQ | S | Contact, operation, types, areas, size range, budget, activity, start, `phone_verified_at`, source |
| `leads` | LD | S | Contact, listing (nullable until matched), stage, assignee, source, `next_follow_up_at`, `source_staff_id`, `closer_staff_id` |
| `activities` | ACT | I | Request or lead, kind, text, staff |
| `acknowledgments` | ACK | I | Lead, exact text, rate shown, VAT text, example, phone, channel, method, `state`. Completion is a **new row** that points to the pending one |
| `prior_knowledge_claims` | — | S | Lead, statement, state, reviewer, reason |
| `protections` | — | S | Contact, property, `starts_at`, `duration_months` pinned, `ends_at`, `state` provisional, active, lapsed, expired, removed |
| `objections` | OBJ | S | Protection, by, reason, decision |
| `viewings` | VW | S | Request, listing, time, meeting point, state, cancel reason, attempts; one open per request |
| `viewing_codes` | — | E | The code of an open viewing, deleted when it closes. Read only by the sender |
| `attendance_records` | — | I | Viewing (unique), recorded by, method, ACK used, time |
| `offers` | OF | S | Lead, round, by, value, months, state (R3) |
| `documented_agreements` | — | I | Lead, value, months, both approval dates, document or message |
| `privacy_consents` | — | I | Contact, text version, purpose, channel, time |

Built in 2.7 (`20261229000600_requests.sql`). Names differ from the plan above in places: `lead_activities` (not `activities`), `next_follow_up_on`, `provisional_until` on a protection, plus `close_reasons` and `public_submissions` (idempotency and rate limit). `objections`, `offers` and agreements are not built. Acknowledgments and activities are insert only.

Built in 2.8 (`20261229000700_viewings.sql`): viewings, their codes and attendance. The code is kept as written because it is sent after the viewing is saved; a hash of six digits would protect little. No staff function, audit row or stored message holds it. Clients choosing between times is R2.

Built in 4.1 (`20270103000100_client_portal.sql`): `viewing_proposals` (request, one to five times, place, state; one open per request), and the activity kinds `asked_time`, `chose_time` and `client_cancelled`. A viewing made from a proposal carries the staff member who offered it.

Built in 4.2 (`20270103000200_owner_portal.sql`): `owner_releases` (what an owner is told about one request, written by staff, deleted when the client is anonymised), `owner_times` and `owner_feedback` (both insert only), and four activity kinds. An owner is the account whose contact is on a verified property (D-128).

Built in 4.3 (`20270103000300_owner_property.sql`): no new table. A property, a paper and an upload now have exactly one adder, a staff member (`added_by`, `uploaded_by`) or an external account (`added_by_account`, `uploaded_by_account`), and a property may record how many buildings it has. The places where a missing adder would have changed an answer were redefined, because a comparison with no adder answers neither yes nor no (D-133).

Built in 4.4 (`20270103000400_claims.sql`): `objections`, `completion_reports` (insert only) with `completion_report_outcomes`, `claims` with `claim_evidence`, and `identity_reveals`. A claim has two states until its decision is built (R3): open and withdrawn, and one open claim per request and property. An open claim holds the client's deal (BR-25), and an open claim or objection holds the client's erasure. Content versions and owner consents record whether their text has the identity reveal clause (D-138 to D-142).

Built in 4.5 (`20270103000500_site_access.sql`): `site_access` and `site_access_logs` (insert only). The functions that set, move, offer or choose a viewing time and that record attendance check the permission (D-143 to D-145). Erasure now clears the responsible person and the text of objections and claims (D-147, D-148).

### Deal and money
| Table | Prefix | Class | Key columns and constraints |
|---|---|---|---|
| `deals` | DEAL | S | Lead, scope, operation, stage, owner, confirmer, `policy_version_id`, `documented_agreement_id` or `offer_id` (exactly one), first payment document |
| `deal_stage_events` | — | I | From, to, actor, reason, deal owner at that time (also written when the owner changes) |
| `scope_locks` | — | S | Component, deal, `locked_at`, `expires_on`, `released_at`, reason |
| `deal_parties` | — | S | Deal, contact or company, capacity, brought by, evidence reference, source and closer staff; unique (`deal_id`, `capacity`) |
| `contract_versions` | — | I | Deal, version, value kind, value, document, SHA-256, uploaded and reviewed by, reviewed at, session note, lease end date |
| `commission_lines` | FEE | S | Party (unique), evidence reference, base, rate, net, VAT, gross, collected, state, approved event, flag |
| `commission_line_history` | — | I | Full previous values, cause, contract version |
| `commission_events` | — | I | Line, kind, actor, document, `contract_version_id`, two BR-40 confirmations |
| `receipts` | RC | I | Line, amount, date, method, proof, invoice no., `reverses_receipt_id` unique, reason, requested by, approved by |
| `money_back_requests` | — | S | Receipt, amount copied from it, reason, requested by, state. Approval inserts the reversing `receipts` row |
| `settlement_decisions` | — | I | Line or deal, decision, amount, reason, by (D-03) |
| `deal_costs` | — | I | Kind, amount, entered by; correction by reversing row |
| `completion_reports` | — | I | Property, reported by owner, details; may open a claim (BR-19) |
| `claims` | CLM | S | Property, protection, opened by, state, decision, amount, decided by |
| `claim_evidence` | — | I | Claim, record type and ID; identity-reveal log (BR-63) |
| `ad_spend` | — | M | Month, area, amount |

As built in module 3.2: `deals` holds the first payment proof (document, amount, date paid, who, when), who confirmed and when, the contract version that was current then, and an early end (date and reason). `properties.sold_deal_id` closes a sold property. Ended locks are released by a job every minute, and when a deal is made; listings follow in the same step.

As built in module 3.3: `commission_lines` (one per party, with a key to each evidence record and to the contract version used; states expected, awaiting approval, cancelled) and the insert-only `commission_line_history`. Deferred triggers on every record that can change a line call one function, `app.recalculate_deal`. Collection and approval columns arrived in 3.4.

As built in module 3.4: `commission_events` (approvals and dropped approvals, with the contract version and its hash), `receipts` (receipts, reversals and refunds, insert-only), `money_back_requests` and `settlement_decisions`. A line has a version, the approval in force, what is collected, and whether it waits for a settlement. Line states: expected, awaiting approval, due, partly collected, collected, cancelled.

Built in 3.1 (`20261231000100_deals.sql`): `documented_agreements`, `deals`, `deal_stage_events`, `scope_locks` and `deal_parties`. `confirmer` and the first payment document arrive with 3.2. A document may also belong to a request.

### Platform
| Table | Prefix | Class | Key columns and constraints |
|---|---|---|---|
| `documents` | DOC | I | Property or deal (exactly one), kind, size, type, SHA-256, uploaded by, the version it replaces (one successor at most). The id is also the name of the file in Storage |
| `document_uploads` | — | I | Permission to send one file, given before its first byte. Its id becomes the id of the document |
| `document_scans` | — | I | Document, verdict (clean, infected, locked), finding, engine, date of the signatures. The state of a document is worked out from these rows and never stored |
| `audit_log` | AUD | I | Actor, roles, action, record, request ID, result |
| `audit_seal_copies` | — | I | Which seals were copied outside the database (D-120) |
| `audit_checks` | — | I | The daily check of the seal chain |
| `audit_seals`, `audit_seal_items` | — | I | Batch hash that includes the previous seal, and the rows each seal covers (ADR-010) |
| `second_factor_attempts` | — | S | Account, time; limits authenticator guesses. Cleared on success |
| `otp_challenges` | — | S | Purpose, phone, code HMAC, expiry, attempts, context, state |
| `otp_sends` | — | I | Phone, device, IP hash; drives the limits. The cost is on the message |
| `message_types` | — | S | Who gets it, on which channels, for how long it is worth sending, and the exact list of values. A constraint forbids client details to owners and brokers, and the exact address to everyone |
| `messages` | — | E | Type, channel, recipient, contact, values, record, reserve, cost, state, attempts, provider ID, reason. Login codes too, without the code. **Still missing:** the version of the template, needed by BR-48 before 2.5 |
| `message_events` | — | I | Message, state, reason, time. No personal data |
| `webhook_events` | — | S | Provider and event key unique, received, processed. **The content is removed once processed** and the key after 30 days (proposed). It was planned as insert-only, but it holds phones and texts |
| `message_replies` | — | E | Sender, Meta's ID of the sender, the message that was answered, button, text, time. No meaning is read into it before 2.7 |
| `message_stops` | — | E | Phones and addresses that asked us to stop |
| `outbox` | — | S | Topic, payload with IDs only, sent at |
| `idempotency_keys` | — | S | (actor, key) unique, request hash, response |
| `notifications` | — | M | In-app notices: kind, record and read time. Ids only, never a text |
| `utm_touches` | — | I | First and last touch, linked to request or lead |
| `job_runs` | — | I | Job, started, finished, rows affected |

## 4. Critical constraints

```sql
-- BR-28: one active lock per component
create unique index scope_locks_one_active
  on app.scope_locks (component_id) where released_at is null;

-- BR-13 / BR-61: one live protection per client per property
create unique index protections_one_live
  on app.protections (contact_id, property_id)
  where state in ('provisional','active');

-- BR-45: a version number is used once per deal
alter table app.contract_versions
  add constraint contract_versions_no unique (deal_id, version_no),
  add constraint contract_value_positive check (value_piastres > 0),
  add constraint contract_hash check (sha256 ~ '^[0-9a-f]{64}$');

-- BR-53 / BR-55
alter table app.commission_lines
  add constraint line_party_once unique (deal_party_id),
  add constraint line_has_evidence check (
    num_nonnulls(acknowledgment_id, protection_id, agreement_id, broker_terms_id) >= 1),
  add constraint line_gross check (gross_piastres = net_piastres + vat_piastres),
  add constraint line_collected check (collected_piastres between 0 and gross_piastres);

-- BR-56: a receipt is reversed at most once; recorder and approver differ
alter table app.receipts
  add constraint receipt_reversed_once unique (reverses_receipt_id),
  add constraint receipt_amount check (amount_piastres > 0),
  add constraint reversal_two_people check (
    reverses_receipt_id is null
    or (reason is not null and approved_by is not null and approved_by <> requested_by));

-- BR-24: also checked inside the functions, using the pinned deal row
alter table app.deals
  add constraint deal_two_people check (confirmed_by is null or confirmed_by <> owner_id),
  add constraint deal_one_origin check (num_nonnulls(documented_agreement_id, offer_id) = 1);
```

**"Current contract version"** is the highest `version_no` of the deal, not a mutable flag. That keeps the table truly insert-only.

`line_gross` holds for both VAT modes: when VAT is *included*, net is derived from gross.

Rules that need a function or trigger because they span tables:

| Rule | Enforcement |
|---|---|
| BR-02 one login is external or staff | Trigger on `account_roles` and `staff` |
| BR-27 sale scope covers every component | Deferred constraint trigger and `create_deal` |
| BR-26 default component | `create_property` inserts it; a deferred trigger rejects a property with none |
| BR-29, 73 adder ≠ reviewers, step 1 ≠ step 2 | `review_property` plus unique constraint |
| BR-24, 52 approver not a participant | `approve_line` |
| BR-25 no cancel with entitlement | `cancel_deal` |
| Component edits under an active lock | Trigger on `components` |

## 5. State machines

Stage *names* come from the spec. **Allowed transitions are proposed** (C-42), because the spec does not list them.

```mermaid
stateDiagram-v2
  direction LR
  state "Deal" as D {
    [*] --> preliminary
    preliminary --> documentation
    preliminary --> cancelled
    documentation --> completed
    documentation --> not_completed
    documentation --> cancelled
  }
```

```mermaid
stateDiagram-v2
  direction LR
  [*] --> expected
  expected --> pending_approval : completed + contract + first payment + session proof
  pending_approval --> due : independent approval
  due --> partly_collected : receipt
  partly_collected --> collected : gross reached
  collected --> partly_collected : approved reversal
  partly_collected --> due : all receipts reversed
  due --> collected : full receipt
  pending_approval --> expected : new contract version
  due --> expected : new contract version, nothing collected
  expected --> cancelled : evidence no longer valid
  pending_approval --> cancelled : evidence no longer valid
  due --> cancelled : evidence no longer valid
```

After a recalculation the line returns to `expected`, and moves on to `pending_approval` immediately if the conditions still hold. A line with any net receipt is never recalculated: it is flagged for settlement.

| Protection | Trigger |
|---|---|
| → provisional | LD recorded, ACK pending |
| → active | ACK complete; term counted from the **first request**. An ACK after the 7 days starts a new term from that day (D-54) |
| provisional → lapsed | 7 days without an ACK |
| active → expired | End date; existing deals keep their right |
| any live → removed | Prior knowledge accepted, or objection upheld |

## 6. Transactional functions

Each one: derive actor → check permission and `aal2` → lock → validate → write → audit → outbox.

| Function | Locks | Rejects with |
|---|---|---|
| `create_staff`, `update_staff`, `deactivate_staff`, `reopen_staff`, `change_staff_phone`, `reset_staff_authenticator` | One lock for all staff commands | `SELF_CHANGE`, `PHONE_IN_USE`, `AREA_REQUIRED`, `STALE_VERSION`, `STAFF_INACTIVE`, `STAFF_ACTIVE`, `STAFF_HAS_OPEN_WORK` |
| `submit_viewing_request` | Contact + property | Never on code failure |
| `verify_otp` | Challenge row `FOR UPDATE` | Wrong, expired, attempts used |
| `record_attendance` | Viewing | `ACK_PENDING`, wrong code |
| `review_property` | Property | `SAME_REVIEWER`, `REVIEWER_IS_ADDER`, `REVIEWER_IS_EDITOR`, `STALE_VERSION` |
| `create_deal` | Property, components in ID order | `COMPONENT_LOCKED`, `SALE_SCOPE_PARTIAL` |
| `change_deal_stage`, `confirm_completion`, `cancel_deal` | Deal | `INVALID_TRANSITION`, `TWO_PERSON_RULE`, `HAS_ENTITLEMENT` |
| `add_contract_version` | Deal, its lines | `VALUE_NOT_REVIEWED` |
| `approve_line` | Deal, line | `TWO_PERSON_RULE`, `CONFIRMATIONS_MISSING`, `CONDITIONS_NOT_MET` |
| `record_receipt` | Line | `STALE_CONTRACT_VERSION`, `AMOUNT_OUT_OF_RANGE` |
| `request_reversal` | Receipt | `ALREADY_REVERSED`, `REQUEST_OPEN`. Writes a request only; the balance does not change |
| `decide_money_back` | Line, receipt, request | `SAME_PERSON`, `ALREADY_REVERSED`. Decides the request. The approver may be neither the requester nor the person who recorded the original receipt |
| `settle_line` | Deal, line | `TWO_PERSON_RULE`, `STALE_VERSION` (D-03) |
| `recalculate_deal_lines` | Deal, lines | Internal only |

A refused attempt must still be audited (S5), but raising an error would roll the audit row back. These functions therefore **return** a refusal result and commit the audit row; the API turns it into 403 or 409.

Lock order is always property → deal → line → receipt, which prevents deadlocks between these functions.

## 7. RLS

- RLS is enabled and forced on every `app` table. Default: no access.
- Helpers: `authz.actor_id()`, `authz.staff_id()`, `authz.has_permission(text)`, `authz.in_area(uuid)`, `authz.is_aal2()`.
- Permissions are read from the database, not from token claims, so removing a role takes effect at once.
- **RLS filters rows, not columns.** Sensitive columns live in their own tables (`contacts`, `property_private`), and owner or broker reads go through `api` functions with fixed output columns.

| Data | Anonymous | Seeker | Owner / broker | Staff |
|---|---|---|---|---|
| `api.public_listings` | Read | Read | Read | Read |
| `contacts` | — | Own | Own | By area; collector sees only owners they entered |
| `property_private` | — | — | Own property | By area |
| `leads`, `requests` | — | Own | Function without identity or budget | By area or assignment |
| `deals` and money | — | — | — in R1 | By permission |
| `audit_log` | — | — | — | `audit.read` |
| `documents` and both buckets | — | — | — | Only through functions that check the property or deal |

## 8. Deletion and retention

No hard deletion of ACK, attendance, documents, audit, lines or receipts (spec, technical rules). A refusal erases the owner of a referral or advert at once (BR-65). Nothing erases one that nobody closes: no period is set (L-03). Login codes are removed after 24 hours. An attendance code is deleted when its viewing is attended or cancelled, so a past viewing that nobody closes keeps its code; send counters after the lawyer-approved period. Replies and recipients of messages are personal data and have no period yet: L-03. Other periods depend on L-03 too.

On a customer’s request, `privacy_decisions` records an erasure that anonymises the contact and the mutable copies (names on requests and properties, message recipients and replies, codes) and disables the account. Insert-only rows and evidence keep what they hold; the national ID card of an erased person is kept and never opened again (D-113).

## 9. Indexes beyond keys

`leads (assignee_id, next_follow_up_at)` for overdue lists; `leads (area_id, stage)`; `listings (status, segment, operation, area_id, price)` partial on published; `protections (state, ends_at)`; `scope_locks (expires_on)` where active; `commission_lines (state)`; `audit_log (record_type, record_id, at)`; `outbox (id)` where unsent.
