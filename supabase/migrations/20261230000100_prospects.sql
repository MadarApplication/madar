-- Module 2.9: referrals and external threads (BR-33, 34, 64, 65, 75).

-- An owner we have heard of and do not yet work for: named by a referrer (REF) or found in an
-- advert elsewhere (EXT). Neither is a client request, so neither carries an acknowledgment or a
-- protection, and neither is proof of ownership or of a right to any money (BR-34).
create table app.prospects (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,
  kind text not null check (kind in ('referral', 'thread')),
  state text not null default 'new'
    check (state in ('new', 'contacted', 'agreed', 'refused', 'duplicate', 'converted')),
  referrer_contact_id uuid references app.contacts (id),
  type_id uuid not null references app.property_types (id),
  area_id uuid not null references app.areas (id),
  operation text check (operation in ('sale', 'rent')),
  area_m2 numeric(12, 2) check (area_m2 > 0),
  -- The owner stays on this row and not in contacts, so that it can be erased (BR-65).
  owner_name text check (length(owner_name) between 2 and 120),
  owner_phone text check (owner_phone ~ '^\+[1-9]\d{7,14}$'),
  found_where text check (length(found_where) between 2 and 200),
  -- Only a web address: it is shown to staff as a link.
  link text check (length(link) between 8 and 1000 and link ~ '^https?://'),
  notes text check (length(notes) between 1 and 500),
  -- The record that already had this owner's number: the first proven source wins (BR-33).
  first_ref text,
  property_id uuid unique references app.properties (id),
  added_by uuid references app.staff (id),
  version int not null default 1,
  created_at timestamptz not null default now(),
  check ((kind = 'referral') = (referrer_contact_id is not null)),
  check ((state = 'duplicate') = (first_ref is not null)),
  check ((state = 'converted') = (property_id is not null)),
  -- Nothing about the owner is kept once they refuse, or where another record came first.
  check (state not in ('refused', 'duplicate')
    or num_nonnulls(owner_name, owner_phone, found_where, link, notes) = 0)
);
create index prospects_phone on app.prospects (owner_phone);
create index prospects_list on app.prospects (kind, created_at);
create index prospects_area on app.prospects (area_id);
create index prospects_type on app.prospects (type_id);
create index prospects_referrer on app.prospects (referrer_contact_id);
create index prospects_added on app.prospects (added_by);

-- What happened and who did it, with no name, number or free text.
create table app.prospect_events (
  id bigint generated always as identity primary key,
  prospect_id uuid not null references app.prospects (id),
  state text not null,
  staff_id uuid references app.staff (id),
  at timestamptz not null default now()
);
create index prospect_events_of on app.prospect_events (prospect_id);
create index prospect_events_staff on app.prospect_events (staff_id);
select app.make_insert_only('app.prospect_events');

do $$
declare t text;
begin
  foreach t in array array['prospects', 'prospect_events'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

alter table app.message_types drop constraint message_types_audience_check;
alter table app.message_types add constraint message_types_audience_check
  check (audience in ('login', 'seeker', 'owner', 'broker', 'staff', 'referrer'));
insert into app.message_types (code, audience, channels, valid_for, requested, params) values
  ('referral_received', 'referrer', '{whatsapp}', '7 days', true, '{ref}');

-- The record that already holds this number, if any. Two submissions of one number wait for each
-- other here, so only one of them can be first.
create function app.number_already_from(p_phone text) returns text
language plpgsql set search_path = '' as $$
begin
  if p_phone is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('app.owner:' || p_phone, 0));
  return coalesce(
    (select x.ref_no from app.property_private y
      join app.contacts c on c.id = y.owner_contact_id
      join app.properties x on x.id = y.property_id
      where c.phone_e164 = p_phone order by x.created_at limit 1),
    (select p.ref_no from app.prospects p where p.owner_phone = p_phone
      order by p.created_at limit 1));
end $$;

create function app.may_see_prospect(p app.prospects) returns boolean
language sql stable set search_path = '' as $$
  select case p.kind
    when 'referral' then app.allowed_in('lead.read', p.area_id)
    else app.allowed_in('property.create', p.area_id) end
$$;

-- The visitor gets the same answer whether or not the owner's number was already known.
create function api.submit_referral(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_type uuid := (select id from app.property_types where code = p_data ->> 'type');
  v_area uuid := (select id from app.areas where code = p_data ->> 'area');
  v_owner text := p_data ->> 'ownerPhone';
  v_first text;
  v_contact uuid;
  v_id uuid;
  v_ref text;
begin
  -- Before the form's key is taken, so that sending it again is not answered as received.
  if v_type is null or v_area is null or v_owner is null
     or (p_data ->> 'ownerAware')::boolean is not true then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION_FAILED');
  end if;
  v_code := app.accept_submission(p_data);
  if v_code = 'repeat' then return jsonb_build_object('ok', true); end if;
  if v_code is not null then return jsonb_build_object('ok', false, 'code', v_code); end if;
  v_first := app.number_already_from(v_owner);
  v_contact := app.contact_for(p_data ->> 'phone', p_data ->> 'name');
  v_ref := app.next_ref('REF');
  insert into app.prospects (ref_no, kind, state, referrer_contact_id, type_id, area_id, operation,
      area_m2, owner_name, owner_phone, first_ref)
    values (v_ref, 'referral', case when v_first is null then 'new' else 'duplicate' end,
      v_contact, v_type, v_area, p_data ->> 'operation', (p_data ->> 'areaM2')::numeric,
      case when v_first is null then p_data ->> 'ownerName' end,
      case when v_first is null then v_owner end, v_first)
    returning id into v_id;
  insert into app.prospect_events (prospect_id, state)
    select v_id, state from app.prospects where id = v_id;
  insert into app.privacy_consents (contact_id, content_version_id, purpose, channel)
    values (v_contact, (p_data ->> 'privacyVersionId')::uuid, 'service', 'web');
  -- To the referrer only. Nothing is ever sent to the owner from here (BR-65).
  perform app.queue_message('referral_received', 'whatsapp', p_data ->> 'phone', 'public',
    jsonb_build_object('ref', v_ref), v_contact, 'referral', v_id::text);
  if v_first is null then
    perform app.notify(app.staff_with('lead.assign', v_area), 'referral.received', 'referral', v_id::text);
  end if;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function api.submit_referral(jsonb) to service_role;

create function app.prospect_row(p app.prospects) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'refNo', p.ref_no, 'state', p.state, 'version', p.version,
    'type', t.name_ar, 'typeCode', t.code, 'areaId', a.id, 'areaName', a.name_ar,
    'operation', p.operation, 'areaM2', p.area_m2, 'ownerName', p.owner_name,
    'ownerPhone', p.owner_phone, 'foundWhere', p.found_where, 'link', p.link, 'notes', p.notes,
    'firstRef', p.first_ref, 'propertyId', p.property_id, 'createdAt', p.created_at,
    'referrer', (select jsonb_build_object('name', c.name, 'phone', c.phone_e164)
      from app.contacts c where c.id = p.referrer_contact_id),
    'can', jsonb_build_object(
      'decide', case p.kind when 'referral' then app.allowed_in('lead.write', p.area_id)
        else app.allowed_in('property.create', p.area_id) end,
      'draft', p.state = 'agreed' and app.allowed_in('property.create', p.area_id)))
  from app.property_types t, app.areas a where t.id = p.type_id and a.id = p.area_id
$$;

create function api.list_prospects(p_kind text, p_open boolean default true, p_page int default 1,
  p_size int default 25, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_size int := least(greatest(p_size, 1), 100);
  v_result jsonb;
begin
  if not authz.has_permission(case p_kind when 'referral' then 'lead.read' else 'property.create' end) then
    return app.refuse('FORBIDDEN', 'prospect.list', p_kind, null);
  end if;
  with found as (
    select p.id, p.created_at from app.prospects p
    where p.kind = p_kind and app.may_see_prospect(p)
      -- One record by its id, whatever its state.
      and case when p_id is null then (p.state in ('new', 'contacted', 'agreed')) = p_open
        else p.id = p_id end)
  select jsonb_build_object('ok', true, 'total', (select count(*) from found),
    'items', coalesce((select jsonb_agg(app.prospect_row(p) order by x.created_at desc, x.id) from (
      select * from found order by created_at desc, id
      limit v_size offset (greatest(p_page, 1) - 1) * v_size) x
      join app.prospects p on p.id = x.id), '[]'))
    into v_result;
  perform app.write_audit('prospect.list', p_kind, null);
  return v_result;
end $$;

create function api.decide_prospect(p_prospect uuid, p_version int, p_outcome text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p app.prospects;
begin
  if not (authz.has_permission('lead.write') or authz.has_permission('property.create')) then
    return app.refuse('FORBIDDEN', 'prospect.decide', 'prospect', p_prospect::text);
  end if;
  select * into p from app.prospects where id = p_prospect for update;
  if p.id is null or not app.may_see_prospect(p) then
    return app.refuse('NOT_FOUND', 'prospect.decide', 'prospect', p_prospect::text);
  end if;
  if p.kind = 'referral' and not app.allowed_in('lead.write', p.area_id) then
    return app.refuse('FORBIDDEN', 'prospect.decide', p.kind, p.id::text);
  end if;
  if p.version <> p_version then
    return app.refuse('STALE_VERSION', 'prospect.decide', p.kind, p.id::text);
  end if;
  if not coalesce(case p_outcome
      when 'contacted' then p.state = 'new'
      when 'agreed' then p.state in ('new', 'contacted')
      when 'refused' then p.state in ('new', 'contacted', 'agreed') end, false) then
    return app.refuse('VALIDATION_FAILED', 'prospect.decide', p.kind, p.id::text);
  end if;
  update app.prospects set state = p_outcome, version = version + 1,
    -- BR-65: a refusal erases the owner in the same step.
    owner_name = case when p_outcome <> 'refused' then owner_name end,
    owner_phone = case when p_outcome <> 'refused' then owner_phone end,
    link = case when p_outcome <> 'refused' then link end,
    notes = case when p_outcome <> 'refused' then notes end,
    -- Free text, which may name the person or their page.
    found_where = case when p_outcome <> 'refused' then found_where end
    where id = p.id;
  insert into app.prospect_events (prospect_id, state, staff_id)
    values (p.id, p_outcome, authz.staff_id());
  perform app.write_audit('prospect.decide', p.kind, p.id::text,
    p_detail => jsonb_build_object('outcome', p_outcome));
  return jsonb_build_object('ok', true, 'id', p.id);
end $$;

create function api.add_thread(p_key uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := authz.staff_id();
  v_hash text := encode(sha256(convert_to(p_data::text, 'UTF8')), 'hex');
  v_before app.idempotency_keys;
  v_type uuid := (select id from app.property_types where code = p_data ->> 'type');
  v_area uuid := (p_data ->> 'areaId')::uuid;
  v_first text;
  v_id uuid;
  v_result jsonb;
begin
  if not app.allowed_in('property.create', v_area) then
    return app.refuse('FORBIDDEN', 'thread.add', 'thread', null);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.idempotency:' || v_me || p_key, 0));
  select * into v_before from app.idempotency_keys where account_id = authz.actor_id() and key = p_key;
  if found then
    if v_before.request_hash = v_hash then return v_before.response; end if;
    return app.refuse('KEY_REUSED', 'thread.add', 'thread', null);
  end if;
  if v_type is null then
    return app.refuse('VALIDATION_FAILED', 'thread.add', 'thread', null);
  end if;
  v_first := app.number_already_from(p_data ->> 'ownerPhone');
  insert into app.prospects (ref_no, kind, state, type_id, area_id, owner_name, owner_phone,
      found_where, link, notes, first_ref, added_by)
    values (app.next_ref('EXT'), 'thread', case when v_first is null then 'new' else 'duplicate' end,
      v_type, v_area,
      case when v_first is null then p_data ->> 'ownerName' end,
      case when v_first is null then p_data ->> 'ownerPhone' end,
      case when v_first is null then p_data ->> 'foundWhere' end,
      case when v_first is null then p_data ->> 'link' end,
      case when v_first is null then p_data ->> 'notes' end, v_first, v_me)
    returning id into v_id;
  insert into app.prospect_events (prospect_id, state, staff_id)
    select v_id, state, v_me from app.prospects where id = v_id;
  perform app.write_audit('thread.add', 'thread', v_id::text);
  v_result := jsonb_build_object('ok', true, 'id', v_id, 'firstRef', v_first);
  insert into app.idempotency_keys values (authz.actor_id(), p_key, v_hash, v_result);
  return v_result;
end $$;

-- After the owner agreed: a draft property that says where it came from, and then goes through the
-- same two reviews as any other. A property from a thread cannot be published (BR-75).
create function api.draft_from_prospect(p_prospect uuid, p_key uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p app.prospects;
  v_source text;
  v_made jsonb;
begin
  if not authz.has_permission('property.create') then
    return app.refuse('FORBIDDEN', 'prospect.convert', 'prospect', p_prospect::text);
  end if;
  select * into p from app.prospects where id = p_prospect for update;
  if p.id is null or not app.may_see_prospect(p) then
    return app.refuse('NOT_FOUND', 'prospect.convert', 'prospect', p_prospect::text);
  end if;
  if p.state = 'converted' then
    return jsonb_build_object('ok', true, 'id', p.property_id);
  end if;
  if p.state <> 'agreed' then
    return app.refuse('VALIDATION_FAILED', 'prospect.convert', p.kind, p.id::text);
  end if;
  -- BR-33: a number typed here for the first time must not already be someone else's.
  if p_data ->> 'ownerPhone' is distinct from p.owner_phone
     and app.number_already_from(p_data ->> 'ownerPhone') is not null then
    return app.refuse('OWNER_NUMBER_KNOWN', 'prospect.convert', p.kind, p.id::text);
  end if;
  v_source := case p.kind when 'referral' then 'referrer' else 'external' end;
  v_made := api.create_property(p_key, p_data || jsonb_build_object('source', v_source));
  if not (v_made ->> 'ok')::boolean then return v_made; end if;
  -- create_property records a collector as the source of what they add. The first proven source
  -- here is the referrer or the advert.
  update app.properties set source = v_source, source_staff_id = null
    where id = (v_made ->> 'id')::uuid;
  update app.prospects set state = 'converted', property_id = (v_made ->> 'id')::uuid,
    version = version + 1 where id = p.id;
  insert into app.prospect_events (prospect_id, state, staff_id)
    values (p.id, 'converted', authz.staff_id());
  perform app.write_audit('prospect.convert', p.kind, p.id::text,
    p_detail => jsonb_build_object('source', v_source));
  return v_made;
end $$;

grant execute on function api.list_prospects(text, boolean, int, int, uuid),
  api.decide_prospect(uuid, int, text), api.add_thread(uuid, jsonb),
  api.draft_from_prospect(uuid, uuid, jsonb)
to authenticated;
