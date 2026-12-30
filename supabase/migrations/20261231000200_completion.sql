-- Module 3.2: contract versions, the first payment proof and completion (BR-24, BR-43, BR-45, BR-59;
-- D-15: a coordinator, a sales manager or top management confirms, and never someone who ran the
-- deal). Commission lines and approvals are modules 3.3 and 3.4.

-- ---------------------------------------------------------------- tables

-- BR-45: each version is its own record. The current one is the highest number.
create table app.contract_versions (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references app.deals (id),
  version_no int not null check (version_no > 0),
  value_kind text not null check (value_kind in ('sale_final', 'monthly_rent')),
  value_piastres bigint not null check (value_piastres > 0),
  document_id uuid not null unique references app.documents (id),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  -- The last day of a lease. A sale has none.
  ends_on date,
  -- That Madar ran the signing session, in the words of who recorded it (BR-11, BR-40).
  session_note text check (length(session_note) between 3 and 500),
  uploaded_by uuid not null references app.staff (id),
  -- BR-43: whoever records the value says that they read it on the contract.
  reviewed_by uuid not null references app.staff (id),
  reviewed_at timestamptz not null default now(),
  unique (deal_id, version_no),
  check ((ends_on is null) = (value_kind = 'sale_final'))
);
create index contract_versions_uploaded_by on app.contract_versions (uploaded_by);
create index contract_versions_reviewed_by on app.contract_versions (reviewed_by);
select app.make_insert_only('app.contract_versions');
alter table app.contract_versions enable row level security;
alter table app.contract_versions force row level security;

alter table app.deals
  add column payment_document_id uuid references app.documents (id),
  add column payment_recorded_by uuid references app.staff (id),
  add column payment_recorded_at timestamptz,
  add column confirmed_by uuid references app.staff (id),
  add column confirmed_at timestamptz,
  add column completed_contract_id uuid references app.contract_versions (id),
  add column terminated_on date,
  add column termination_reason text check (length(termination_reason) between 3 and 500),
  -- BR-24, also checked against former owners in the function.
  add constraint deal_two_people check (confirmed_by is null or confirmed_by <> owner_id),
  add constraint deal_completed check ((stage = 'completed') = (confirmed_by is not null));
create index deals_payment_document on app.deals (payment_document_id);
create index deals_payment_by on app.deals (payment_recorded_by);
create index deals_confirmed_by on app.deals (confirmed_by);
create index deals_completed_contract on app.deals (completed_contract_id);

-- BR-59: a sold property is closed. A new owner is a new record.
alter table app.properties add column sold_deal_id uuid references app.deals (id);
create index properties_sold_deal on app.properties (sold_deal_id);

alter table app.scope_locks
  drop constraint scope_locks_release_reason_check,
  add constraint scope_locks_release_reason_check check
    (release_reason in ('not_completed', 'cancelled', 'expired', 'early_termination'));

-- A rented listing is still the listing of its offer.
drop index app.listings_one_live;
create unique index listings_one_live on app.listings (scope_id)
  where state in ('draft', 'published', 'paused', 'reserved', 'rented');

alter table app.listing_status_events
  drop constraint listing_status_events_cause_check,
  add constraint listing_status_events_cause_check check (cause in ('publish', 'pause',
    'property_reopened', 'offer_removed', 'deal_reserved', 'deal_released', 'deal_completed'));

-- ---------------------------------------------------------------- a sold property

-- Every command on a property, its offers, listings and papers starts here.
alter function app.refuse_property_command(text, uuid, text, boolean, int)
  rename to refuse_property_command_open;

create function app.refuse_property_command(
  p_action text, p_property uuid, p_permission text, p_facts boolean, p_version int default null)
returns jsonb language plpgsql set search_path = '' as $$
declare v_refusal jsonb :=
  app.refuse_property_command_open(p_action, p_property, p_permission, p_facts, p_version);
begin
  if v_refusal is not null then return v_refusal; end if;
  if exists (select 1 from app.properties where id = p_property and sold_deal_id is not null) then
    return app.refuse('PROPERTY_SOLD', p_action, 'property', p_property::text);
  end if;
  return null;
end $$;

alter function app.refuse_consent_command(text, uuid, text) rename to refuse_consent_command_open;

create function app.refuse_consent_command(p_action text, p_property uuid, p_permission text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_refusal jsonb := app.refuse_consent_command_open(p_action, p_property, p_permission);
begin
  if v_refusal is not null then return v_refusal; end if;
  if exists (select 1 from app.properties where id = p_property and sold_deal_id is not null) then
    return app.refuse('PROPERTY_SOLD', p_action, 'property', p_property::text);
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------- the papers of a deal

create or replace function app.document_gate(
  p_property uuid, p_deal uuid, p_lead uuid, p_kind text, p_write boolean)
returns text language plpgsql stable set search_path = '' as $$
declare
  p app.properties;
  l app.leads;
  d app.deals;
begin
  if p_deal is not null then
    select * into d from app.deals where id = p_deal;
    if d.id is null or not authz.has_permission('deal.read') or not app.may_see_deal('deal.read', d)
      then return 'NOT_FOUND'; end if;
    return case
      when not p_write then null
      when p_kind not in ('contract', 'payment_proof') or not authz.has_permission('contract.upload')
        or not app.may_see_deal('contract.upload', d) then 'FORBIDDEN'
      when d.stage not in ('documentation', 'completed')
        or (p_kind = 'payment_proof' and d.stage = 'completed') then 'INVALID_TRANSITION' end;
  end if;
  if p_lead is not null then
    select * into l from app.leads where id = p_lead;
    if l.id is null or not (
      (authz.has_permission('lead.read') and app.may_see_lead('lead.read', l))
      or exists (select 1 from app.deals x where x.lead_id = l.id and app.may_see_deal('deal.read', x))
    ) then return 'NOT_FOUND'; end if;
    return case
      when not p_write then null
      when p_kind <> 'agreement_evidence' or not authz.has_permission('deal.manage')
        or not app.may_see_lead('deal.manage', l) then 'FORBIDDEN'
      when l.stage in ('deal', 'closed') then 'LEAD_CLOSED' end;
  end if;
  select * into p from app.properties where id = p_property;
  return case
    when p.id is null or not app.can_read_property(p.area_id) then 'NOT_FOUND'
    -- The papers name the owner, and a collector knows only the owners they entered.
    when p_kind <> 'photo' and app.only_collects() and p.added_by <> authz.staff_id() then 'FORBIDDEN'
    when not p_write then null
    when p.sold_deal_id is not null then 'PROPERTY_SOLD'
    when p_kind = 'owner_agreement' then
      case when not app.allowed_in('agreement.manage', p.area_id) then 'FORBIDDEN' end
    when not app.allowed_in('property.update', p.area_id) then 'FORBIDDEN'
    when p_kind not in ('ownership', 'licence', 'authority', 'photo') then 'FORBIDDEN'
    when not app.takes_papers(p.state, p_kind) then 'PROPERTY_LOCKED' end;
end $$;

create or replace function api.register_document(p_upload uuid, p_media_type text, p_size int, p_sha256 text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u app.document_uploads;
  v_state text;
begin
  select * into u from app.document_uploads where id = p_upload;
  if u.property_id is not null and not exists (select 1 from app.documents d where d.id = p_upload) then
    select p.state into v_state from app.properties p where p.id = u.property_id for update;
    if not app.takes_papers(v_state, u.kind) then
      return app.refuse('PROPERTY_LOCKED', 'document.upload', 'document', p_upload::text);
    end if;
  end if;
  if u.deal_id is not null and not exists (select 1 from app.documents d where d.id = p_upload) then
    select d.stage into v_state from app.deals d where d.id = u.deal_id for update;
    if v_state not in ('documentation', 'completed')
       or (u.kind = 'payment_proof' and v_state = 'completed') then
      return app.refuse('INVALID_TRANSITION', 'document.upload', 'document', p_upload::text);
    end if;
  end if;
  insert into app.documents
    (id, property_id, deal_id, lead_id, kind, replaces_id, uploaded_by, media_type, size_bytes, sha256)
    select u.id, u.property_id, u.deal_id, u.lead_id, u.kind, u.replaces_id, u.uploaded_by,
      p_media_type, p_size, p_sha256
    where u.id is not null on conflict do nothing;
  if found then
    if u.property_id is not null and u.kind <> 'photo' then
      insert into app.property_editors values (u.property_id, u.uploaded_by) on conflict do nothing;
    end if;
    -- The fingerprint is written here too, so that sealing the log also seals the file.
    perform app.write_audit('document.upload', 'document', p_upload::text,
      p_detail => jsonb_build_object('kind', d.kind, 'size', d.size_bytes, 'sha256', d.sha256),
      p_actor => s.account_id)
      from app.documents d join app.staff s on s.id = d.uploaded_by where d.id = p_upload;
  end if;
  if exists (select 1 from app.documents d where d.id = p_upload and d.sha256 = p_sha256) then
    return jsonb_build_object('ok', true, 'id', p_upload);
  end if;
  -- Someone else replaced the same document a moment ago.
  return app.refuse('STALE_VERSION', 'document.upload', 'document', p_upload::text);
end $$;

-- ---------------------------------------------------------------- locks and listings

create or replace function app.follow_locks(p_property uuid) returns void
language sql set search_path = '' as $$
  with before as (
    select l.id, l.state from app.listings l where l.property_id = p_property
      and (l.state = 'published' and app.scope_locked(l.scope_id)
        or l.state in ('reserved', 'rented') and not app.scope_locked(l.scope_id))
  ), moved as (
    update app.listings l
      set state = case when b.state = 'published' then 'reserved' else 'paused' end,
        version = version + 1
    from before b where l.id = b.id
    returning l.id, b.state as was, l.state as now
  )
  insert into app.listing_status_events (listing_id, from_state, to_state, cause, staff_id)
  select id, was, now, case now when 'reserved' then 'deal_reserved' else 'deal_released' end,
    authz.staff_id()
  from moved
$$;

-- BR-59. The listings follow in the same step, so that a release is never left half done.
create or replace function app.release_ended_locks(p_property uuid) returns void
language plpgsql set search_path = '' as $$
begin
  update app.scope_locks k set released_at = now(),
      release_reason = case when d.terminated_on is null then 'expired' else 'early_termination' end
    from app.components c, app.deals d
    where c.id = k.component_id and c.property_id = p_property and d.id = k.deal_id
      and k.released_at is null and k.expires_on < (now() at time zone 'Africa/Cairo')::date;
  if found then perform app.follow_locks(p_property); end if;
end $$;

create function api.sweep_locks() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_property uuid;
  v_count int := 0;
begin
  for v_property in
    select distinct c.property_id from app.scope_locks k join app.components c on c.id = k.component_id
    where k.released_at is null and k.expires_on < (now() at time zone 'Africa/Cairo')::date
    order by 1
  loop
    perform 1 from app.properties where id = v_property for update;
    perform app.release_ended_locks(v_property);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

create or replace function api.create_listing(p_property uuid, p_scope uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_property_command('listing.create', p_property, 'property.update', true);
  s app.scopes;
  v_code text;
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into s from app.scopes where id = p_scope and property_id = p_property and active;
  v_code := case
    when s.id is null then 'NOT_FOUND'
    when (select state from app.properties where id = p_property) <> 'verified' then 'NOT_VERIFIED'
    when exists (select 1 from app.listings l where l.scope_id = p_scope
      and l.state in ('draft', 'published', 'paused', 'reserved', 'rented')) then 'LISTING_EXISTS' end;
  if v_code is not null then
    return app.refuse(v_code, 'listing.create', 'property', p_property::text);
  end if;
  insert into app.listings (property_id, scope_id, price_piastres, price_at, created_by)
    values (p_property, p_scope, s.price_piastres, s.price_at, authz.staff_id()) returning id into v_id;
  perform app.write_audit('listing.create', 'property', p_property::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- ---------------------------------------------------------------- commands

drop function app.refuse_deal_command(text, uuid, int);

-- Returns a refusal, or null with the property and the deal locked.
create function app.refuse_deal_command(
  p_action text, p_deal uuid, p_version int, p_permission text default 'deal.manage')
returns jsonb language plpgsql set search_path = '' as $$
declare
  d app.deals;
  v_code text;
begin
  perform 1 from app.properties p where p.id = (select property_id from app.deals where id = p_deal)
    for update;
  select * into d from app.deals where id = p_deal for update;
  v_code := case
    when not authz.has_permission(p_permission) then 'FORBIDDEN'
    when d.id is null or not app.may_see_deal('deal.read', d) then 'NOT_FOUND'
    when not app.may_see_deal(p_permission, d) then 'FORBIDDEN'
    when d.version <> p_version then 'STALE_VERSION' end;
  if v_code is null then return null; end if;
  return app.refuse(v_code, p_action, 'deal', p_deal::text);
end $$;

-- A paper of this deal, of this kind, that nobody replaced. Returns why it will not do, or null.
create function app.deal_paper_problem(p_deal uuid, p_document uuid, p_kind text) returns text
language sql stable set search_path = '' as $$
  select case
    when not exists (select 1 from app.documents d where d.id = p_document and d.deal_id = p_deal
      and d.kind = p_kind and not exists (select 1 from app.documents n where n.replaces_id = d.id))
      then 'VALIDATION_FAILED'
    when app.document_state(p_document) = 'scanning' then 'DOCUMENT_NOT_READY'
    when app.document_state(p_document) <> 'available' then 'DOCUMENT_BLOCKED' end
$$;

create function api.add_contract_version(p_deal uuid, p_version int, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_deal_command('deal.contract', p_deal, p_version, 'contract.upload');
  d app.deals;
  v_document uuid := (p_data ->> 'documentId')::uuid;
  v_value bigint := (p_data ->> 'value')::bigint;
  v_ends date := (p_data ->> 'endsOn')::date;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_code text;
  v_no int;
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into d from app.deals where id = p_deal;
  v_code := case
    when d.stage not in ('documentation', 'completed') then 'INVALID_TRANSITION'
    -- A lease that already let its parts go is over. A new one is a new deal.
    when d.stage = 'completed' and d.operation = 'rent' and not exists (
      select 1 from app.scope_locks k where k.deal_id = p_deal and k.released_at is null)
      then 'INVALID_TRANSITION'
    when p_data ->> 'valueReviewed' is distinct from 'true' then 'VALUE_NOT_REVIEWED'
    when (v_ends is null) <> (d.operation = 'sale') or v_ends < v_today then 'VALIDATION_FAILED'
    else app.deal_paper_problem(p_deal, v_document, 'contract') end;
  if v_code is null and exists (select 1 from app.contract_versions where document_id = v_document)
    then v_code := 'VALIDATION_FAILED'; end if;
  if v_code is not null then return app.refuse(v_code, 'deal.contract', 'deal', p_deal::text); end if;
  select coalesce(max(version_no), 0) + 1 into v_no from app.contract_versions where deal_id = p_deal;
  insert into app.contract_versions (deal_id, version_no, value_kind, value_piastres, document_id,
      sha256, ends_on, session_note, uploaded_by, reviewed_by)
    select p_deal, v_no, case d.operation when 'sale' then 'sale_final' else 'monthly_rent' end,
      v_value, x.id, x.sha256, v_ends, btrim(p_data ->> 'sessionNote'), x.uploaded_by, authz.staff_id()
    from app.documents x where x.id = v_document
    returning id into v_id;
  -- A later version moves the end of a running lease, unless it was ended early.
  if d.stage = 'completed' and d.operation = 'rent' and d.terminated_on is null then
    update app.scope_locks set expires_on = v_ends where deal_id = p_deal and released_at is null;
  end if;
  update app.deals set version = version + 1 where id = p_deal;
  perform app.write_audit('deal.contract', 'deal', p_deal::text,
    p_detail => jsonb_build_object('version', v_no, 'value', v_value));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function api.record_payment_proof(p_deal uuid, p_version int, p_document uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_deal_command('deal.payment_proof', p_deal, p_version, 'contract.upload');
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  v_code := case
    when (select stage from app.deals where id = p_deal) <> 'documentation' then 'INVALID_TRANSITION'
    else app.deal_paper_problem(p_deal, p_document, 'payment_proof') end;
  if v_code is not null then
    return app.refuse(v_code, 'deal.payment_proof', 'deal', p_deal::text);
  end if;
  update app.deals set payment_document_id = p_document, payment_recorded_by = authz.staff_id(),
    payment_recorded_at = now(), version = version + 1 where id = p_deal;
  perform app.write_audit('deal.payment_proof', 'deal', p_deal::text);
  return jsonb_build_object('ok', true, 'id', p_deal);
end $$;

-- BR-24, D-15: whoever runs the deal, or ran it before a hand-over, does not confirm it.
create function app.ran_deal(p_deal uuid, p_staff uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.deals where id = p_deal and owner_id = p_staff)
    or exists (select 1 from app.deal_stage_events where deal_id = p_deal and owner_id = p_staff)
$$;

create function app.current_contract(p_deal uuid) returns app.contract_versions
language sql stable set search_path = '' as $$
  select * from app.contract_versions where deal_id = p_deal order by version_no desc limit 1
$$;

-- What completion does to the property and its listings.
create function app.close_offer(p_deal uuid) returns void
language plpgsql set search_path = '' as $$
declare
  d app.deals;
  c app.contract_versions;
begin
  select * into d from app.deals where id = p_deal;
  select * into c from app.contract_versions where id = d.completed_contract_id;
  -- The deal's own listing says what happened. After a sale no other listing may stay on offer.
  with before as (
    select l.id, l.state, case
        when l.scope_id <> d.scope_id then 'expired'
        when d.operation = 'sale' then 'sold'
        else 'rented' end as next
    from app.listings l where l.property_id = d.property_id
      and l.state in ('draft', 'published', 'paused', 'reserved', 'rented')
      and (d.operation = 'sale' or l.scope_id = d.scope_id)
  ), moved as (
    update app.listings l set state = b.next, version = version + 1
    from before b where l.id = b.id
    returning l.id, b.state as was, b.next
  )
  insert into app.listing_status_events (listing_id, from_state, to_state, cause, staff_id)
  select id, was, next, 'deal_completed', authz.staff_id() from moved;
  if d.operation = 'sale' then
    update app.properties set sold_deal_id = p_deal, version = version + 1 where id = d.property_id;
  else
    update app.scope_locks set expires_on = c.ends_on where deal_id = p_deal and released_at is null;
  end if;
end $$;

create function api.confirm_completion(p_deal uuid, p_version int, p_contract uuid, p_key uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb;
  d app.deals;
  c app.contract_versions;
  v_hash text := p_deal::text || ':' || p_contract::text;
  v_before app.idempotency_keys;
  v_code text;
  v_result jsonb;
begin
  if not authz.has_permission('deal.confirm') then
    return app.refuse('FORBIDDEN', 'deal.complete', 'deal', p_deal::text);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.idempotency:' || authz.staff_id() || p_key, 0));
  select * into v_before from app.idempotency_keys where account_id = authz.actor_id() and key = p_key;
  if found then
    if v_before.request_hash = v_hash then return v_before.response; end if;
    return app.refuse('KEY_REUSED', 'deal.complete', 'deal', p_deal::text);
  end if;
  v_refusal := app.refuse_deal_command('deal.complete', p_deal, p_version, 'deal.confirm');
  if v_refusal is not null then return v_refusal; end if;
  select * into d from app.deals where id = p_deal;
  c := app.current_contract(p_deal);
  v_code := case
    when d.stage <> 'documentation' then 'INVALID_TRANSITION'
    when app.ran_deal(p_deal, authz.staff_id()) then 'TWO_PERSON_RULE'
    when c.id is null then 'CONTRACT_MISSING'
    when c.id <> p_contract then 'CONTRACT_CHANGED'
    when d.payment_document_id is null then 'PAYMENT_PROOF_MISSING' end;
  if v_code is not null then return app.refuse(v_code, 'deal.complete', 'deal', p_deal::text); end if;
  update app.deals set stage = 'completed', confirmed_by = authz.staff_id(), confirmed_at = now(),
    completed_contract_id = c.id, ended_at = now(), version = version + 1 where id = p_deal;
  insert into app.deal_stage_events (deal_id, from_stage, to_stage, actor_id, owner_id)
    values (p_deal, 'documentation', 'completed', authz.staff_id(), d.owner_id);
  perform app.close_offer(p_deal);
  perform app.notify(array[d.owner_id], 'deal.completed', 'deal', p_deal::text);
  perform app.write_audit('deal.complete', 'deal', p_deal::text,
    p_detail => jsonb_build_object('version', c.version_no, 'value', c.value_piastres));
  v_result := jsonb_build_object('ok', true, 'id', p_deal);
  insert into app.idempotency_keys values (authz.actor_id(), p_key, v_hash, v_result);
  return v_result;
end $$;

-- BR-59: the tenant left before the contract's end. The parts are free after that day.
create function api.end_lease_early(p_deal uuid, p_version int, p_on date, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_deal_command('deal.terminate', p_deal, p_version);
  d app.deals;
  v_until date;
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into d from app.deals where id = p_deal;
  select max(expires_on) into v_until from app.scope_locks where deal_id = p_deal and released_at is null;
  v_code := case
    when d.stage <> 'completed' or d.operation <> 'rent' or v_until is null or d.terminated_on is not null
      then 'INVALID_TRANSITION'
    when p_on is null or p_on >= v_until or coalesce(length(btrim(p_reason)), 0) not between 3 and 500
      then 'VALIDATION_FAILED' end;
  if v_code is not null then return app.refuse(v_code, 'deal.terminate', 'deal', p_deal::text); end if;
  update app.deals set terminated_on = p_on, termination_reason = btrim(p_reason),
    version = version + 1 where id = p_deal;
  update app.scope_locks set expires_on = p_on where deal_id = p_deal and released_at is null;
  insert into app.deal_stage_events (deal_id, from_stage, to_stage, actor_id, reason, owner_id)
    values (p_deal, 'completed', 'completed', authz.staff_id(), btrim(p_reason), d.owner_id);
  perform app.release_ended_locks(d.property_id);
  perform app.write_audit('deal.terminate', 'deal', p_deal::text,
    p_detail => jsonb_build_object('reason', btrim(p_reason)));
  return jsonb_build_object('ok', true, 'id', p_deal);
end $$;

-- ---------------------------------------------------------------- reads

alter function api.read_deal(uuid) rename to read_deal_base;
alter function api.read_deal_base(uuid) set schema app;
revoke execute on function app.read_deal_base(uuid) from authenticated;

create function api.read_deal(p_deal uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb := app.read_deal_base(p_deal);
  d app.deals;
  c app.contract_versions;
  v_upload boolean;
  v_block text;
begin
  if not (v_result ->> 'ok')::boolean then return v_result; end if;
  select * into d from app.deals where id = p_deal;
  c := app.current_contract(p_deal);
  v_upload := authz.has_permission('contract.upload') and app.may_see_deal('contract.upload', d);
  -- Why this person cannot confirm now, so that the screen says it instead of failing.
  v_block := case
    when d.stage <> 'documentation' or not authz.has_permission('deal.confirm') then null
    when app.ran_deal(p_deal, authz.staff_id()) then 'runs_deal'
    when c.id is null then 'no_contract'
    when d.payment_document_id is null then 'no_payment' end;
  return v_result || jsonb_build_object(
    'contracts', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'no', v.version_no,
        'value', v.value_piastres::text, 'endsOn', v.ends_on, 'sessionNote', v.session_note,
        'documentId', v.document_id, 'reviewedBy', app.staff_name(v.reviewed_by), 'at', v.reviewed_at)
        order by v.version_no desc), '[]')
      from app.contract_versions v where v.deal_id = p_deal),
    'payment', case when d.payment_document_id is not null then jsonb_build_object(
      'documentId', d.payment_document_id, 'by', app.staff_name(d.payment_recorded_by),
      'at', d.payment_recorded_at) end,
    'confirmedBy', app.staff_name(d.confirmed_by),
    'leaseUntil', (select max(k.expires_on) from app.scope_locks k where k.deal_id = p_deal),
    'terminatedOn', d.terminated_on, 'terminationReason', d.termination_reason,
    'can', (v_result -> 'can') || jsonb_build_object(
      'contract', v_upload and (d.stage = 'documentation' or d.stage = 'completed'
        and (d.operation = 'sale' or exists (select 1 from app.scope_locks k
          where k.deal_id = p_deal and k.released_at is null))),
      'payment', v_upload and d.stage = 'documentation',
      'confirm', d.stage = 'documentation' and authz.has_permission('deal.confirm') and v_block is null,
      'confirmBlock', v_block,
      'terminate', d.stage = 'completed' and d.operation = 'rent' and d.terminated_on is null
        and authz.has_permission('deal.manage') and app.may_see_deal('deal.manage', d)
        and exists (select 1 from app.scope_locks k where k.deal_id = p_deal and k.released_at is null)));
end $$;

alter function api.get_property(uuid) rename to get_property_base;
alter function api.get_property_base(uuid) set schema app;
revoke execute on function app.get_property_base(uuid) from authenticated;

create function api.get_property(p_property uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb := app.get_property_base(p_property);
begin
  if not (v_result ->> 'ok')::boolean then return v_result; end if;
  if not exists (select 1 from app.properties where id = p_property and sold_deal_id is not null) then
    return v_result || '{"sold": false}';
  end if;
  -- A closed record offers nothing to do.
  return v_result || jsonb_build_object('sold', true, 'can',
    (select jsonb_object_agg(k, case when jsonb_typeof(v) = 'boolean' then 'false' else v end)
     from jsonb_each(v_result -> 'can') as c(k, v)));
end $$;

grant execute on function
  api.create_listing(uuid, uuid), api.read_deal(uuid), api.get_property(uuid),
  api.add_contract_version(uuid, int, jsonb), api.record_payment_proof(uuid, int, uuid),
  api.confirm_completion(uuid, int, uuid, uuid), api.end_lease_early(uuid, int, date, text)
to authenticated;
grant execute on function api.sweep_locks() to service_role;
