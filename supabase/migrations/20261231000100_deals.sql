-- Module 3.1: the documented agreement, the deal and the locks on its components (BR-22, BR-23,
-- BR-27, BR-28, BR-59, BR-62; D-06, D-08). Contract versions and completion are module 3.2.

-- ---------------------------------------------------------------- the paper behind an agreement

-- A document may now belong to a request: the written agreement, before any deal exists. It is not
-- filed under the property, where everyone who reads the property would learn who the client is.
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'app.documents'::regclass
    and contype = 'c' and pg_get_constraintdef(oid) like '%num_nonnulls%' loop
    execute format('alter table app.documents drop constraint %I', c);
  end loop;
end $$;
alter table app.documents
  add column lead_id uuid references app.leads (id),
  add constraint documents_one_record check (num_nonnulls(property_id, deal_id, lead_id) = 1),
  drop constraint documents_kind_check,
  add constraint documents_kind_check check (kind in ('ownership', 'licence', 'contract',
    'payment_proof', 'authority', 'photo', 'owner_agreement', 'agreement_evidence'));
create index documents_lead on app.documents (lead_id) where lead_id is not null;
alter table app.document_uploads add column lead_id uuid references app.leads (id);
create index document_uploads_lead on app.document_uploads (lead_id);

-- ---------------------------------------------------------------- tables

create table app.documented_agreements (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references app.leads (id),
  value_piastres bigint not null check (value_piastres > 0),
  -- The length of a lease. A sale has none.
  months int check (months between 1 and 600),
  client_agreed_on date not null,
  owner_agreed_on date not null,
  -- BR-22: a document or a message.
  document_id uuid references app.documents (id),
  message_channel text check (message_channel in ('whatsapp', 'email', 'other')),
  message_on date,
  message_text text check (length(message_text) between 10 and 2000),
  recorded_by uuid not null references app.staff (id),
  recorded_at timestamptz not null default now(),
  check (num_nonnulls(document_id, message_text) = 1),
  check (num_nonnulls(message_channel, message_on, message_text) in (0, 3))
);
create index documented_agreements_lead on app.documented_agreements (lead_id);
create index documented_agreements_document on app.documented_agreements (document_id);
create index documented_agreements_staff on app.documented_agreements (recorded_by);
select app.make_insert_only('app.documented_agreements');

create table app.deals (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('DEAL'),
  lead_id uuid not null references app.leads (id),
  property_id uuid not null references app.properties (id),
  scope_id uuid not null references app.scopes (id),
  operation text not null check (operation in ('sale', 'rent')),
  -- BR-23. `completed` is reached in module 3.2.
  stage text not null default 'preliminary' check (stage in
    ('preliminary', 'documentation', 'completed', 'not_completed', 'cancelled')),
  owner_id uuid not null references app.staff (id),
  documented_agreement_id uuid unique references app.documented_agreements (id),
  -- Offers arrive in R3.
  offer_id uuid,
  -- BR-12: the terms of the day the deal was made.
  policy_version_id uuid not null references app.policy_versions (id),
  end_reason text check (length(end_reason) between 3 and 500),
  version int not null default 1,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  constraint deal_one_origin check (num_nonnulls(documented_agreement_id, offer_id) = 1)
);
create unique index deals_one_live_per_lead on app.deals (lead_id)
  where stage in ('preliminary', 'documentation');
create index deals_lead on app.deals (lead_id);
create index deals_property on app.deals (property_id);
create index deals_scope on app.deals (scope_id);
create index deals_owner on app.deals (owner_id);
create index deals_policy on app.deals (policy_version_id);

create table app.deal_stage_events (
  id bigint generated always as identity primary key,
  deal_id uuid not null references app.deals (id),
  from_stage text,
  to_stage text not null,
  actor_id uuid not null references app.staff (id),
  reason text,
  -- Also written when only the owner changes, so former owners stay participants (BR-24).
  owner_id uuid not null references app.staff (id),
  at timestamptz not null default now()
);
create index deal_stage_events_deal on app.deal_stage_events (deal_id);
create index deal_stage_events_actor on app.deal_stage_events (actor_id);
create index deal_stage_events_owner on app.deal_stage_events (owner_id);
select app.make_insert_only('app.deal_stage_events');

create table app.scope_locks (
  id bigint generated always as identity primary key,
  component_id uuid not null references app.components (id),
  deal_id uuid not null references app.deals (id),
  locked_at timestamptz not null default now(),
  -- BR-59: the last day of a lease, set with the signed contract in module 3.2.
  expires_on date,
  released_at timestamptz,
  release_reason text check (release_reason in ('not_completed', 'cancelled', 'expired'))
);
-- BR-28: one active lock for each component. This index is the guarantee.
create unique index scope_locks_one_active on app.scope_locks (component_id) where released_at is null;
create index scope_locks_deal on app.scope_locks (deal_id);
create index scope_locks_component on app.scope_locks (component_id);
create index scope_locks_expiry on app.scope_locks (expires_on) where released_at is null;

-- Who is on the deal, and what Madar held about each at the moment it was made (BR-20, BR-39).
create table app.deal_parties (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references app.deals (id),
  capacity text not null check (capacity in ('client', 'owner', 'broker')),
  contact_id uuid not null references app.contacts (id),
  evidence jsonb not null default '{}',
  source_staff_id uuid references app.staff (id),
  closer_staff_id uuid references app.staff (id),
  unique (deal_id, capacity)
);
create index deal_parties_contact on app.deal_parties (contact_id);
create index deal_parties_source on app.deal_parties (source_staff_id);
create index deal_parties_closer on app.deal_parties (closer_staff_id);

do $$
declare t text;
begin
  foreach t in array array['documented_agreements', 'deals', 'deal_stage_events', 'scope_locks',
    'deal_parties'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

alter table app.listing_status_events
  drop constraint listing_status_events_cause_check,
  add constraint listing_status_events_cause_check check (cause in
    ('publish', 'pause', 'property_reopened', 'offer_removed', 'deal_reserved', 'deal_released'));

-- ---------------------------------------------------------------- who may see what

create function app.may_see_deal(p_permission text, d app.deals) returns boolean
language sql stable set search_path = '' as $$
  select case authz.permission_scope(p_permission)
    when 'all' then true
    when 'area' then d.owner_id = authz.staff_id()
      or coalesce(authz.in_area((select area_id from app.properties where id = d.property_id)), false)
    else false end
$$;

drop function app.refuse_document_command(text, text, uuid, uuid, uuid, text, boolean);
drop function app.document_gate(uuid, uuid, text, boolean);

-- Null means yes. Papers of a deal open in module 3.2.
create function app.document_gate(
  p_property uuid, p_deal uuid, p_lead uuid, p_kind text, p_write boolean)
returns text language plpgsql stable set search_path = '' as $$
declare
  p app.properties;
  l app.leads;
begin
  if p_lead is not null then
    select * into l from app.leads where id = p_lead;
    if l.id is null or not (
      (authz.has_permission('lead.read') and app.may_see_lead('lead.read', l))
      or exists (select 1 from app.deals d where d.lead_id = l.id and app.may_see_deal('deal.read', d))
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
    when p_kind = 'owner_agreement' then
      case when not app.allowed_in('agreement.manage', p.area_id) then 'FORBIDDEN' end
    when not app.allowed_in('property.update', p.area_id) then 'FORBIDDEN'
    when p_kind not in ('ownership', 'licence', 'authority', 'photo') then 'FORBIDDEN'
    when not app.takes_papers(p.state, p_kind) then 'PROPERTY_LOCKED' end;
end $$;

create function app.refuse_document_command(
  p_action text, p_record_type text, p_record_id uuid,
  p_property uuid, p_deal uuid, p_lead uuid, p_kind text, p_write boolean) returns jsonb
language plpgsql set search_path = '' as $$
declare v_code text;
begin
  v_code := case
    when authz.staff_id() is null or not authz.is_aal2() then 'FORBIDDEN'
    when num_nonnulls(p_property, p_deal, p_lead) = 0 then 'NOT_FOUND'
    else app.document_gate(p_property, p_deal, p_lead, p_kind, p_write) end;
  if v_code is null then return null; end if;
  return app.refuse(v_code, p_action, p_record_type, p_record_id::text);
end $$;

create or replace function api.begin_document_upload(
  p_record_type text, p_record_id uuid, p_kind text, p_replaces uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_property uuid := case when p_record_type = 'property' then p_record_id end;
  v_deal uuid := case when p_record_type = 'deal' then p_record_id end;
  v_lead uuid := case when p_record_type = 'lead' then p_record_id end;
  v_refusal jsonb := app.refuse_document_command(
    'document.upload', p_record_type, p_record_id, v_property, v_deal, v_lead, p_kind, true);
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  -- Only the latest version of the same paper can be replaced.
  if p_replaces is not null and not exists (
    select 1 from app.documents d where d.id = p_replaces and d.kind = p_kind
      and d.property_id is not distinct from v_property and d.deal_id is not distinct from v_deal
      and d.lead_id is not distinct from v_lead
      and not exists (select 1 from app.documents n where n.replaces_id = d.id)) then
    return app.refuse('STALE_VERSION', 'document.upload', p_record_type, p_record_id::text);
  end if;
  insert into app.document_uploads (property_id, deal_id, lead_id, kind, replaces_id, uploaded_by)
    values (v_property, v_deal, v_lead, p_kind, p_replaces, authz.staff_id()) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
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

create or replace function api.get_document(p_document uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d app.documents;
  v_refusal jsonb;
begin
  select * into d from app.documents where id = p_document;
  v_refusal := app.refuse_document_command(
    'document.read', 'document', p_document, d.property_id, d.deal_id, d.lead_id, d.kind, false);
  if v_refusal is not null then return v_refusal; end if;
  return jsonb_build_object('ok', true,
    'id', d.id, 'refNo', d.ref_no, 'kind', d.kind, 'mediaType', d.media_type, 'size', d.size_bytes,
    'sha256', d.sha256, 'state', app.document_state(d.id), 'uploadedAt', d.uploaded_at,
    'uploadedBy', (select c.name from app.staff s join app.accounts a on a.id = s.account_id
      join app.contacts c on c.id = a.contact_id where s.id = d.uploaded_by),
    'replacesId', d.replaces_id,
    'replacedById', (select n.id from app.documents n where n.replaces_id = d.id));
end $$;

create or replace function api.open_document(p_document uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d app.documents;
  v_refusal jsonb;
  v_state text := app.document_state(p_document);
begin
  select * into d from app.documents where id = p_document;
  v_refusal := app.refuse_document_command(
    'document.open', 'document', p_document, d.property_id, d.deal_id, d.lead_id, d.kind, false);
  if v_refusal is not null then return v_refusal; end if;
  if v_state <> 'available' then
    return app.refuse(case v_state when 'scanning' then 'DOCUMENT_NOT_READY' else 'DOCUMENT_BLOCKED' end,
      'document.open', 'document', p_document::text);
  end if;
  perform app.write_audit('document.open', 'document', p_document::text);
  return jsonb_build_object('ok', true, 'refNo', d.ref_no, 'mediaType', d.media_type);
end $$;

-- ---------------------------------------------------------------- listings follow the locks

create function app.scope_locked(p_scope uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.scope_components sc join app.scope_locks k
    on k.component_id = sc.component_id and k.released_at is null where sc.scope_id = p_scope)
$$;

-- Every published listing that shares a locked component is reserved, not only the deal's own
-- (BR-28). One that no lock holds any more goes back to paused, and is published again by a person,
-- through every check of publishing.
create function app.follow_locks(p_property uuid) returns void
language sql set search_path = '' as $$
  with moved as (
    update app.listings l
      set state = case when l.state = 'published' then 'reserved' else 'paused' end,
        version = version + 1
    where l.property_id = p_property
      and (l.state = 'published' and app.scope_locked(l.scope_id)
        or l.state = 'reserved' and not app.scope_locked(l.scope_id))
    returning l.id, l.state)
  insert into app.listing_status_events (listing_id, from_state, to_state, cause, staff_id)
  select id, case state when 'reserved' then 'published' else 'reserved' end, state,
    case state when 'reserved' then 'deal_reserved' else 'deal_released' end, authz.staff_id()
  from moved
$$;

create or replace function app.publish_blockers(p_listing uuid) returns text[]
language sql stable set search_path = '' as $$
  select array_remove(array[
    case when p.state <> 'verified' then 'not_verified' end,
    case when not s.active then 'offer_removed' end,
    case when app.scope_locked(s.id) then 'component_locked' end,
    case when l.price_piastres is null then 'no_price' end,
    case when app.consent_state(p.id, s.operation) = 'not_requested' then 'owner_consent' end,
    case when p.source = 'external' and app.consent_state(p.id, s.operation) <> 'agreed'
      then 'owner_agreement' end,
    case when p.source = 'broker' and not app.representation_confirmed(p.id)
      then 'representation' end], null)
  from app.listings l join app.properties p on p.id = l.property_id join app.scopes s on s.id = l.scope_id
  where l.id = p_listing
$$;

-- A part under a deal keeps its shape, and the offers that hold it stay (CC-03). The property row
-- is locked by every property command before this runs, and create_deal locks the same row.
create function app.guard_locked_parts() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'components' then
    if exists (select 1 from app.scope_locks k where k.component_id = old.id and k.released_at is null) then
      raise exception 'COMPONENT_LOCKED' using errcode = 'P0001';
    end if;
  elsif old.active and not new.active and app.scope_locked(old.id) then
    raise exception 'COMPONENT_LOCKED' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger guard_locked_parts before update on app.components
  for each row execute function app.guard_locked_parts();
create trigger guard_locked_scope before update of active on app.scopes
  for each row execute function app.guard_locked_parts();

create function app.locked_property(p_property uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.scope_locks k join app.components c on c.id = k.component_id
    where c.property_id = p_property and k.released_at is null)
$$;

-- The two property commands that reshape parts answer with a refusal, not with the error above.
alter function api.set_property_parts(uuid, int, jsonb, jsonb) rename to set_property_parts_base;
alter function api.set_property_parts_base(uuid, int, jsonb, jsonb) set schema app;
revoke execute on function app.set_property_parts_base(uuid, int, jsonb, jsonb) from authenticated;
alter function api.remove_scope(uuid, uuid) rename to remove_scope_base;
alter function api.remove_scope_base(uuid, uuid) set schema app;
revoke execute on function app.remove_scope_base(uuid, uuid) from authenticated;

create function api.set_property_parts(p_property uuid, p_version int, p_components jsonb, p_facilities jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_refusal jsonb := app.refuse_property_command('property.parts', p_property, 'property.update', true, p_version);
begin
  if v_refusal is not null then return v_refusal; end if;
  if app.locked_property(p_property) then
    return app.refuse('COMPONENT_LOCKED', 'property.parts', 'property', p_property::text);
  end if;
  return app.set_property_parts_base(p_property, p_version, p_components, p_facilities);
end $$;

create function api.remove_scope(p_property uuid, p_scope uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_refusal jsonb := app.refuse_property_command('scope.remove', p_property, 'property.update', true);
begin
  if v_refusal is not null then return v_refusal; end if;
  if app.scope_locked(p_scope) then
    return app.refuse('COMPONENT_LOCKED', 'scope.remove', 'property', p_property::text);
  end if;
  return app.remove_scope_base(p_property, p_scope);
end $$;

-- ---------------------------------------------------------------- commands

create function app.takes_deals(p_staff uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.staff s join app.staff_roles r on r.staff_id = s.id
    join app.role_permissions p on p.role = r.role
    where s.id = p_staff and s.active and p.permission = 'deal.manage')
$$;

-- The shared start of a command on a request's deal. Null when the caller may go on.
create function app.refuse_agreement_command(p_action text, p_lead uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  l app.leads;
  v_code text;
begin
  select * into l from app.leads where id = p_lead;
  v_code := case
    when not authz.has_permission('deal.manage') then 'FORBIDDEN'
    when l.id is null or not app.may_see_lead('deal.manage', l) then 'NOT_FOUND'
    when l.stage in ('deal', 'closed') then 'LEAD_CLOSED'
    -- BR-22: a request about one listing. A general request has no property yet.
    when l.listing_id is null then 'LEAD_WRONG_STAGE' end;
  if v_code is null then return null; end if;
  return app.refuse(v_code, p_action, 'lead', p_lead::text);
end $$;

create function api.record_agreement(p_lead uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_agreement_command('deal.agreement', p_lead);
  v_operation text;
  v_months int := (p_data ->> 'months')::int;
  v_client date := (p_data ->> 'clientAgreedOn')::date;
  v_owner date := (p_data ->> 'ownerAgreedOn')::date;
  v_said date := (p_data ->> 'messageOn')::date;
  v_document uuid := (p_data ->> 'documentId')::uuid;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_state text;
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  select s.operation into v_operation from app.leads l join app.listings li on li.id = l.listing_id
    join app.scopes s on s.id = li.scope_id where l.id = p_lead;
  if (v_months is null) <> (v_operation = 'sale') or greatest(v_client, v_owner, v_said) > v_today then
    return app.refuse('VALIDATION_FAILED', 'deal.agreement', 'lead', p_lead::text);
  end if;
  if v_document is not null then
    if not exists (select 1 from app.documents d where d.id = v_document and d.lead_id = p_lead
        and d.kind = 'agreement_evidence') then
      return app.refuse('VALIDATION_FAILED', 'deal.agreement', 'lead', p_lead::text);
    end if;
    v_state := app.document_state(v_document);
    if v_state <> 'available' then
      return app.refuse(case v_state when 'scanning' then 'DOCUMENT_NOT_READY' else 'DOCUMENT_BLOCKED' end,
        'deal.agreement', 'lead', p_lead::text);
    end if;
  end if;
  insert into app.documented_agreements (lead_id, value_piastres, months, client_agreed_on,
      owner_agreed_on, document_id, message_channel, message_on, message_text, recorded_by)
    values (p_lead, (p_data ->> 'value')::bigint, v_months, v_client, v_owner, v_document,
      p_data ->> 'messageChannel', v_said, btrim(p_data ->> 'messageText'), authz.staff_id())
    returning id into v_id;
  insert into app.lead_activities (lead_id, kind, staff_id) values (p_lead, 'stage', authz.staff_id());
  perform app.write_audit('deal.agreement', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- What Madar holds about each party today, kept on the deal. Missing evidence never stops a deal; it
-- means that no commission line can be made for that party later (BR-39).
create function app.pin_parties(p_deal uuid) returns void
language sql set search_path = '' as $$
  with d as (
    select d.*, l.contact_id as client_id, x.owner_contact_id, p.source, p.source_staff_id,
      app.owner_phone(d.property_id) as owner_phone
    from app.deals d join app.leads l on l.id = d.lead_id
    join app.properties p on p.id = d.property_id
    join app.property_private x on x.property_id = d.property_id
    where d.id = p_deal)
  insert into app.deal_parties (deal_id, capacity, contact_id, evidence, source_staff_id, closer_staff_id)
  select d.id, 'client', d.client_id, jsonb_strip_nulls(jsonb_build_object(
      'acknowledgment', (select a.ref_no from app.acknowledgments a
        where a.lead_id = d.lead_id and a.state = 'completed' order by a.at desc limit 1),
      'protection', (select jsonb_build_object('startsAt', r.starts_at, 'endsAt', r.ends_at)
        from app.protections r where r.contact_id = d.client_id and r.property_id = d.property_id
          and r.state = 'active' limit 1))), null::uuid, null::uuid
  from d
  union all
  select d.id, 'owner', d.owner_contact_id, jsonb_strip_nulls(jsonb_build_object(
      'agreement', (select g.ref_no from app.agreements g where g.owner_phone = d.owner_phone
        and g.operation = d.operation and g.state = 'active' and g.ends_at > now()
        and (g.property_id = d.property_id or g.property_id is null)
        order by g.property_id nulls last limit 1))), d.source_staff_id, null
  from d where d.owner_contact_id is not null
  union all
  select d.id, 'broker', r.broker_contact_id, jsonb_strip_nulls(jsonb_build_object(
      'representation', r.ref_no,
      'terms', (select t.ref_no from app.broker_terms t
        where t.representation_id = r.id and t.state = 'active'))), d.source_staff_id, null
  from d cross join lateral (select * from app.representations r
    where r.property_id = d.property_id and r.state = 'confirmed' order by r.created_at desc limit 1) r
  where d.source = 'broker'
$$;

-- BR-59: a lease that has ended frees its parts, whether or not any job has run.
create function app.release_ended_locks(p_property uuid) returns void
language sql set search_path = '' as $$
  update app.scope_locks k set released_at = now(), release_reason = 'expired'
  from app.components c
  where c.id = k.component_id and c.property_id = p_property and k.released_at is null
    and k.expires_on < (now() at time zone 'Africa/Cairo')::date
$$;

create function api.create_deal(p_agreement uuid, p_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a app.documented_agreements;
  l app.leads;
  s app.scopes;
  v_refusal jsonb;
  v_property uuid;
  v_hash text := p_agreement::text;
  v_before app.idempotency_keys;
  v_code text;
  v_owner uuid;
  v_id uuid;
  v_result jsonb;
begin
  if not authz.has_permission('deal.manage') then
    return app.refuse('FORBIDDEN', 'deal.create', 'deal', null);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.idempotency:' || authz.staff_id() || p_key, 0));
  select * into v_before from app.idempotency_keys where account_id = authz.actor_id() and key = p_key;
  if found then
    if v_before.request_hash = v_hash then return v_before.response; end if;
    return app.refuse('KEY_REUSED', 'deal.create', 'deal', null);
  end if;
  select * into a from app.documented_agreements where id = p_agreement;
  if a.id is null then return app.refuse('NOT_FOUND', 'deal.create', 'deal', null); end if;
  -- Property first, then the request, then the components: the one order everything here follows.
  select property_id into v_property from app.leads where id = a.lead_id;
  perform 1 from app.properties where id = v_property for update;
  select * into l from app.leads where id = a.lead_id for update;
  v_refusal := app.refuse_agreement_command('deal.create', a.lead_id);
  if v_refusal is not null then
    -- A request already in a deal answers that the deal exists, which is what the caller can act on.
    return v_refusal;
  end if;
  select sc.* into s from app.listings li join app.scopes sc on sc.id = li.scope_id
    where li.id = l.listing_id;
  perform 1 from app.components c join app.scope_components x on x.component_id = c.id
    where x.scope_id = s.id order by c.id for update of c;
  perform app.release_ended_locks(v_property);
  v_code := case
    when exists (select 1 from app.deals d where d.documented_agreement_id = a.id) then 'AGREEMENT_USED'
    when exists (select 1 from app.viewings w where w.lead_id = l.id and w.state = 'scheduled')
      then 'VIEWING_STILL_OPEN'
    when not s.active then 'UNAVAILABLE'
    -- BR-27: a sale takes the whole property.
    when s.operation = 'sale' and (not s.whole or exists (select 1 from app.components c
      where c.property_id = v_property and c.active and not exists (select 1 from app.scope_components x
        where x.scope_id = s.id and x.component_id = c.id))) then 'SALE_SCOPE_PARTIAL'
    when app.scope_locked(s.id) then 'COMPONENT_LOCKED' end;
  if v_code is not null then
    return app.refuse(v_code, 'deal.create', 'lead', l.id::text);
  end if;
  v_owner := case when app.takes_deals(l.assignee_id) then l.assignee_id else authz.staff_id() end;
  insert into app.deals (lead_id, property_id, scope_id, operation, owner_id,
      documented_agreement_id, policy_version_id)
    values (l.id, v_property, s.id, s.operation, v_owner, a.id, (app.current_policy()).id)
    returning id into v_id;
  insert into app.scope_locks (component_id, deal_id)
    select x.component_id, v_id from app.scope_components x where x.scope_id = s.id
    order by x.component_id;
  perform app.pin_parties(v_id);
  insert into app.deal_stage_events (deal_id, to_stage, actor_id, owner_id)
    values (v_id, 'preliminary', authz.staff_id(), v_owner);
  update app.leads set stage = 'deal', next_follow_up_on = null, version = version + 1 where id = l.id;
  insert into app.lead_activities (lead_id, kind, staff_id) values (l.id, 'stage', authz.staff_id());
  perform app.follow_locks(v_property);
  if v_owner <> authz.staff_id() then
    perform app.notify(array[v_owner], 'deal.assigned', 'deal', v_id::text);
  end if;
  perform app.write_audit('deal.create', 'deal', v_id::text);
  v_result := jsonb_build_object('ok', true, 'id', v_id);
  insert into app.idempotency_keys values (authz.actor_id(), p_key, v_hash, v_result);
  return v_result;
end $$;

-- The shared start of a command on a deal. Returns a refusal, or null with property and deal locked.
create function app.refuse_deal_command(p_action text, p_deal uuid, p_version int) returns jsonb
language plpgsql set search_path = '' as $$
declare
  d app.deals;
  v_code text;
begin
  perform 1 from app.properties p where p.id = (select property_id from app.deals where id = p_deal)
    for update;
  select * into d from app.deals where id = p_deal for update;
  v_code := case
    when not authz.has_permission('deal.manage') then 'FORBIDDEN'
    when d.id is null or not app.may_see_deal('deal.read', d) then 'NOT_FOUND'
    when not app.may_see_deal('deal.manage', d) then 'FORBIDDEN'
    when d.version <> p_version then 'STALE_VERSION' end;
  if v_code is null then return null; end if;
  return app.refuse(v_code, p_action, 'deal', p_deal::text);
end $$;

create function api.move_deal_to_documentation(p_deal uuid, p_version int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_refusal jsonb := app.refuse_deal_command('deal.documentation', p_deal, p_version);
begin
  if v_refusal is not null then return v_refusal; end if;
  update app.deals set stage = 'documentation', version = version + 1
    where id = p_deal and stage = 'preliminary';
  if not found then
    return app.refuse('INVALID_TRANSITION', 'deal.documentation', 'deal', p_deal::text);
  end if;
  insert into app.deal_stage_events (deal_id, from_stage, to_stage, actor_id, owner_id)
    select id, 'preliminary', stage, authz.staff_id(), owner_id from app.deals where id = p_deal;
  perform app.write_audit('deal.documentation', 'deal', p_deal::text);
  return jsonb_build_object('ok', true, 'id', p_deal);
end $$;

-- BR-25 asks here. Module 3.3 makes commission lines and answers for them.
create function app.deal_has_entitlement(p_deal uuid) returns boolean
language sql stable set search_path = '' as $$ select false $$;

create function api.end_deal(p_deal uuid, p_version int, p_outcome text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_action text := case p_outcome when 'cancelled' then 'deal.cancel' else 'deal.not_completed' end;
  v_refusal jsonb := app.refuse_deal_command(v_action, p_deal, p_version);
  d app.deals;
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into d from app.deals where id = p_deal;
  v_code := case
    when p_outcome not in ('cancelled', 'not_completed')
      or coalesce(length(btrim(p_reason)), 0) not between 3 and 500 then 'VALIDATION_FAILED'
    when d.stage not in ('preliminary', 'documentation') then 'INVALID_TRANSITION'
    when app.deal_has_entitlement(p_deal) then 'HAS_ENTITLEMENT' end;
  if v_code is not null then return app.refuse(v_code, v_action, 'deal', p_deal::text); end if;
  update app.deals set stage = p_outcome, end_reason = btrim(p_reason), ended_at = now(),
    version = version + 1 where id = p_deal;
  insert into app.deal_stage_events (deal_id, from_stage, to_stage, actor_id, reason, owner_id)
    values (p_deal, d.stage, p_outcome, authz.staff_id(), btrim(p_reason), d.owner_id);
  update app.scope_locks set released_at = now(), release_reason = p_outcome
    where deal_id = p_deal and released_at is null;
  -- The client is still a client: the request goes back to being worked.
  update app.leads set stage = 'qualified', version = version + 1 where id = d.lead_id and stage = 'deal';
  insert into app.lead_activities (lead_id, kind, body, staff_id)
    values (d.lead_id, 'stage', btrim(p_reason), authz.staff_id());
  perform app.follow_locks(d.property_id);
  perform app.write_audit(v_action, 'deal', p_deal::text,
    p_detail => jsonb_build_object('reason', btrim(p_reason)));
  return jsonb_build_object('ok', true, 'id', p_deal);
end $$;

-- A client's pending acknowledgment can still be completed once the request is in a deal. Without
-- this the reservation would close the only way to hold their agreement (BR-16).
create or replace function api.complete_acknowledgment(p_lead uuid, p_method text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  v_code text;
  v_pending uuid;
begin
  select * into l from app.leads where id = p_lead for update;
  v_code := case
    when not authz.has_permission('ack.complete') then 'FORBIDDEN'
    when l.id is null or not app.may_see_lead('lead.read', l) then 'NOT_FOUND'
    when l.stage = 'closed' then 'LEAD_CLOSED' end;
  if v_code is not null then return app.refuse(v_code, 'ack.complete', 'lead', p_lead::text); end if;
  select id into v_pending from app.acknowledgments where lead_id = p_lead and state = 'pending'
    order by at desc limit 1;
  if p_method not in ('paper', 'staff_whatsapp', 'coordinator_phone') or coalesce(length(p_note), 0) < 3
     or v_pending is null or app.ack_state(p_lead) = 'completed' then
    return app.refuse('VALIDATION_FAILED', 'ack.complete', 'lead', p_lead::text);
  end if;
  perform app.complete_ack(v_pending, p_method, p_note, authz.staff_id());
  perform app.write_audit('ack.complete', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', p_lead);
end $$;

-- BR-51: the claim decides whether the client may ever have a commission line, so a deal must not
-- close the way to decide it.
create or replace function api.decide_prior_knowledge(p_lead uuid, p_accept boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  v_code text;
begin
  select * into l from app.leads where id = p_lead for update;
  v_code := case
    when not authz.has_permission('protection.decide') then 'FORBIDDEN'
    when l.id is null or not app.may_see_lead('lead.read', l) then 'NOT_FOUND'
    when l.stage = 'closed' then 'LEAD_CLOSED' end;
  if v_code is not null then return app.refuse(v_code, 'prior.decide', 'lead', p_lead::text); end if;
  update app.prior_knowledge_claims set state = case when p_accept then 'accepted' else 'refused' end,
    reason = p_reason, decided_by = authz.staff_id(), decided_at = now()
    where lead_id = p_lead and state = 'pending';
  if not found then return app.refuse('NOT_FOUND', 'prior.decide', 'lead', p_lead::text); end if;
  if p_accept then
    update app.protections set state = 'removed' where contact_id = l.contact_id
      and property_id = l.property_id and state in ('provisional', 'active');
  end if;
  update app.leads set version = version + 1 where id = p_lead;
  perform app.write_audit('prior.decide', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', p_lead);
end $$;

-- ---------------------------------------------------------------- reads

create function app.deal_row(d app.deals) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'refNo', d.ref_no, 'stage', d.stage, 'operation', d.operation,
    'propertyId', d.property_id, 'propertyRef', p.ref_no, 'areaName', a.name_ar,
    'whole', s.whole, 'scopeName', s.name,
    'client', (select l.given_name from app.leads l where l.id = d.lead_id),
    'value', g.value_piastres::text, 'months', g.months,
    'ownerId', d.owner_id, 'owner', app.staff_name(d.owner_id), 'createdAt', d.created_at)
  from app.properties p join app.areas a on a.id = p.area_id
  join app.scopes s on s.id = d.scope_id
  left join app.documented_agreements g on g.id = d.documented_agreement_id
  where p.id = d.property_id
$$;

create function api.list_deals(
  p_open boolean default true, p_mine boolean default false, p_page int default 1, p_size int default 25)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not authz.has_permission('deal.read') then
    return app.refuse('FORBIDDEN', 'deal.list', 'deal', null);
  end if;
  with found as (
    select d.id, d.created_at from app.deals d
    where app.may_see_deal('deal.read', d)
      and (d.stage in ('preliminary', 'documentation')) = p_open
      and (not p_mine or d.owner_id = authz.staff_id()))
  select jsonb_build_object('ok', true, 'total', (select count(*) from found),
    'deals', coalesce((select jsonb_agg(app.deal_row(d) order by x.created_at desc, x.id) from (
      select * from found order by created_at desc, id
      limit least(greatest(p_size, 1), 100)
      offset (greatest(p_page, 1) - 1) * least(greatest(p_size, 1), 100)) x
      join app.deals d on d.id = x.id), '[]'))
    into v_result;
  perform app.write_audit('deal.list', 'deal', null);
  return v_result;
end $$;

create function app.agreement_view(g app.documented_agreements) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', g.id, 'value', g.value_piastres::text, 'months', g.months,
    'clientAgreedOn', g.client_agreed_on, 'ownerAgreedOn', g.owner_agreed_on,
    'documentId', g.document_id, 'messageChannel', g.message_channel, 'messageOn', g.message_on,
    'messageText', g.message_text, 'recordedBy', app.staff_name(g.recorded_by), 'recordedAt', g.recorded_at)
$$;

create function api.read_deal(p_deal uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d app.deals;
begin
  select * into d from app.deals where id = p_deal;
  if not authz.has_permission('deal.read') then
    return app.refuse('FORBIDDEN', 'deal.read', 'deal', p_deal::text);
  end if;
  if d.id is null or not app.may_see_deal('deal.read', d) then
    return app.refuse('NOT_FOUND', 'deal.read', 'deal', p_deal::text);
  end if;
  perform app.write_audit('deal.read', 'deal', p_deal::text);
  return app.deal_row(d) || jsonb_build_object(
    'ok', true, 'version', d.version, 'leadId', d.lead_id, 'endReason', d.end_reason,
    'endedAt', d.ended_at,
    'agreement', (select app.agreement_view(g) from app.documented_agreements g
      where g.id = d.documented_agreement_id),
    'parties', (select coalesce(jsonb_agg(jsonb_build_object('capacity', x.capacity,
        'name', case x.capacity
          when 'client' then (select given_name from app.leads where id = d.lead_id)
          -- As staff wrote it for this property, not as our record of the number knows them.
          when 'owner' then (select owner_name from app.property_private where property_id = d.property_id)
          else (select r.broker_name from app.representations r where r.property_id = d.property_id
            and r.broker_contact_id = x.contact_id order by r.created_at desc limit 1) end,
        'evidence', x.evidence,
        'since', case when x.capacity = 'client' then jsonb_strip_nulls(jsonb_build_object(
          'acknowledgment', (select k.ref_no from app.acknowledgments k
            where k.lead_id = d.lead_id and k.state = 'completed' and not x.evidence ? 'acknowledgment'
            order by k.at desc limit 1),
          'priorKnowledge', (select k.state from app.prior_knowledge_claims k
            where k.lead_id = d.lead_id))) else '{}'::jsonb end,
        'sourceStaff', app.staff_name(x.source_staff_id),
        'closerStaff', app.staff_name(x.closer_staff_id))
        order by array_position(array['client', 'owner', 'broker'], x.capacity)), '[]')
      from app.deal_parties x where x.deal_id = d.id),
    'parts', (select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'locked', k.released_at is null,
        'until', k.expires_on) order by c.position), '[]')
      from app.scope_locks k join app.components c on c.id = k.component_id where k.deal_id = d.id),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('from', e.from_stage, 'to', e.to_stage,
        'by', app.staff_name(e.actor_id), 'owner', app.staff_name(e.owner_id), 'reason', e.reason,
        'at', e.at) order by e.id desc), '[]')
      from app.deal_stage_events e where e.deal_id = d.id),
    'can', jsonb_build_object(
      'document', d.stage = 'preliminary' and authz.has_permission('deal.manage')
        and app.may_see_deal('deal.manage', d),
      'end', d.stage in ('preliminary', 'documentation') and authz.has_permission('deal.manage')
        and app.may_see_deal('deal.manage', d)));
end $$;

-- What a request screen needs: its agreements, its deals, and whether another may be recorded.
create function api.lead_deals(p_lead uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  v_manage boolean;
begin
  select * into l from app.leads where id = p_lead;
  if not authz.has_permission('deal.read') then
    return app.refuse('FORBIDDEN', 'deal.list', 'lead', p_lead::text);
  end if;
  if l.id is null or not (app.may_see_lead('deal.read', l)
      or exists (select 1 from app.deals d where d.lead_id = l.id and app.may_see_deal('deal.read', d))) then
    return app.refuse('NOT_FOUND', 'deal.list', 'lead', p_lead::text);
  end if;
  v_manage := authz.has_permission('deal.manage') and app.may_see_lead('deal.manage', l)
    and l.listing_id is not null and l.stage not in ('deal', 'closed');
  return jsonb_build_object('ok', true,
    'operation', (select s.operation from app.listings li join app.scopes s on s.id = li.scope_id
      where li.id = l.listing_id),
    'canRecord', v_manage,
    'agreements', (select coalesce(jsonb_agg(app.agreement_view(g)
        || jsonb_build_object('dealId', (select d.id from app.deals d where d.documented_agreement_id = g.id),
          'canOpenDeal', v_manage and not exists (select 1 from app.deals d
            where d.documented_agreement_id = g.id)) order by g.recorded_at desc), '[]')
      from app.documented_agreements g where g.lead_id = l.id),
    'deals', (select coalesce(jsonb_agg(app.deal_row(d) order by d.created_at desc), '[]')
      from app.deals d where d.lead_id = l.id and app.may_see_deal('deal.read', d)));
end $$;

-- ---------------------------------------------------------------- hand-over (BR-62)

create or replace function app.staff_open_work(p_staff uuid) returns int
language sql stable set search_path = '' as $$
  select (select count(*) from app.leads where assignee_id = p_staff and stage not in ('deal', 'closed'))::int
    + (select count(*) from app.deals where owner_id = p_staff
        and stage in ('preliminary', 'documentation'))::int
$$;

alter function api.hand_over_work(uuid, uuid) rename to hand_over_leads;
alter function api.hand_over_leads(uuid, uuid) set schema app;
revoke execute on function app.hand_over_leads(uuid, uuid) from authenticated;

create function api.hand_over_work(p_staff uuid, p_to uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_staff_command('staff.hand_over', p_staff);
  v_deals uuid[];
  v_result jsonb;
begin
  if v_refusal is not null then return v_refusal; end if;
  select coalesce(array_agg(id), '{}') into v_deals from (
    select id from app.deals where owner_id = p_staff and stage in ('preliminary', 'documentation')
    order by id for update) x;
  if cardinality(v_deals) > 0 and (p_to = p_staff or not app.takes_deals(p_to)) then
    return app.refuse('CANNOT_RUN_DEALS', 'staff.hand_over', 'staff', p_staff::text);
  end if;
  v_result := app.hand_over_leads(p_staff, p_to);
  if not (v_result ->> 'ok')::boolean then return v_result; end if;
  -- The request of each deal goes with it, and the history keeps who held it before.
  update app.leads set assignee_id = p_to, version = version + 1
    where assignee_id = p_staff and id in (select lead_id from app.deals where id = any (v_deals));
  update app.deals set owner_id = p_to, version = version + 1 where id = any (v_deals);
  insert into app.deal_stage_events (deal_id, from_stage, to_stage, actor_id, reason, owner_id)
    select id, stage, stage, authz.staff_id(), 'hand_over', p_to from app.deals where id = any (v_deals);
  perform app.notify(array[p_to], 'deal.assigned', 'deal', id::text) from app.deals where id = any (v_deals);
  return v_result || jsonb_build_object('deals', cardinality(v_deals));
end $$;

grant execute on function
  api.set_property_parts(uuid, int, jsonb, jsonb), api.remove_scope(uuid, uuid),
  api.hand_over_work(uuid, uuid), api.record_agreement(uuid, jsonb), api.create_deal(uuid, uuid),
  api.move_deal_to_documentation(uuid, int), api.end_deal(uuid, int, text, text),
  api.list_deals(boolean, boolean, int, int), api.read_deal(uuid), api.lead_deals(uuid)
to authenticated;
