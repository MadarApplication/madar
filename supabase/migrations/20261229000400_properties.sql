-- Module 2.4: properties, their parts and their two reviews
-- (BR-26, 27, 29, 30, 61, 72, 73, 74; decisions D-10, D-25, and D-46 to D-49 as built).

-- Which details each type asks for. `measures` belong to every component, `specs` to the property.
-- The mall unit is not in the prototype, so its details are a proposal (D-49).
alter table app.property_types
  add column measures text[] not null default '{}'
    check (measures <@ array['height', 'power', 'doors', 'frontage']),
  add column specs text[] not null default '{}'
    check (specs <@ array['activity', 'utilities', 'floor', 'fire_system', 'crane',
      'building_licence', 'corner', 'parking']);
update app.property_types t set measures = x.measures, specs = x.specs from (values
  ('factory', '{height,power}'::text[], '{activity,crane}'::text[]),
  ('warehouse', '{height,power,doors}', '{fire_system}'),
  ('industrial-land', '{frontage}', '{activity,utilities,building_licence}'),
  ('shop', '{frontage}', '{activity,floor,corner}'),
  ('showroom', '{frontage}', '{activity,floor,parking}'),
  ('mall-unit', '{frontage}', '{activity,floor}')) x (code, measures, specs) where x.code = t.code;
drop view api.property_types;
create view api.property_types with (security_invoker = true) as
  select code, name_ar, segment, position, measures, specs from app.property_types;
grant select on api.property_types to anon, authenticated;

-- ---------------------------------------------------------------- tables

create table app.properties (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('P'),
  type_id uuid not null references app.property_types (id),
  area_id uuid not null references app.areas (id),
  -- For the team. The public title belongs to the listing.
  name text not null check (length(name) between 2 and 120),
  land_m2 numeric(12, 2) check (land_m2 > 0),
  specs jsonb not null default '{}',
  state text not null default 'draft'
    check (state in ('draft', 'first_review', 'second_review', 'returned', 'verified')),
  state_at timestamptz not null default now(),
  -- One round is one pair of reviews. Sending back or reopening starts the next one.
  round int not null default 1 check (round > 0),
  version int not null default 1,
  -- BR-74. Changed only by an approved request.
  source text not null check (source in
    ('collector', 'marketing', 'owner', 'sales', 'referrer', 'broker', 'external')),
  source_staff_id uuid references app.staff (id),
  source_at timestamptz not null default now(),
  added_by uuid not null references app.staff (id),
  created_at timestamptz not null default now(),
  check ((source_staff_id is not null) = (source in ('collector', 'sales')))
);
create index properties_type on app.properties (type_id);
create index properties_area on app.properties (area_id, state);
create index properties_source_staff on app.properties (source_staff_id);
create index properties_added_by on app.properties (added_by);

-- Never public (BR-30), and never in a list.
create table app.property_private (
  property_id uuid primary key references app.properties (id),
  address text check (length(address) between 3 and 300),
  plot text check (length(plot) between 1 and 60),
  -- To find the same plot although it was written differently.
  plot_key text generated always as (nullif(regexp_replace(lower(translate(plot,
    '٠١٢٣٤٥٦٧٨٩أإآة', '0123456789اااه')), '[^0-9a-zء-ي]', '', 'g'), '')) stored,
  -- As the person who added the property wrote it. Our own record of the number may say otherwise,
  -- and that is never shown here: it would tell who a client is.
  owner_name text check (length(owner_name) between 2 and 120),
  owner_contact_id uuid references app.contacts (id),
  -- The owner knows that we have their number, and why (BR-64).
  owner_informed_at timestamptz,
  represented boolean not null default false,
  lat numeric(8, 6) check (lat between 21 and 33),
  lng numeric(9, 6) check (lng between 24 and 38),
  check ((lat is null) = (lng is null)),
  check (owner_contact_id is null or (owner_name is not null and owner_informed_at is not null))
);
create index property_private_plot on app.property_private (plot_key);
create index property_private_owner on app.property_private (owner_contact_id);

create table app.components (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('C'),
  property_id uuid not null references app.properties (id),
  position int not null,
  name text not null check (length(name) between 1 and 80),
  kind text not null check (kind in ('whole', 'building', 'floor', 'unit')),
  area_m2 numeric(12, 2) not null check (area_m2 > 0),
  height_m numeric(5, 2) check (height_m > 0),
  power_kva int check (power_kva > 0),
  loading_doors int check (loading_doors between 0 and 999),
  frontage_m numeric(7, 2) check (frontage_m > 0),
  active boolean not null default true,
  unique (id, property_id)
);
create index components_property on app.components (property_id);

create table app.facilities (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references app.properties (id),
  position int not null,
  name text not null check (length(name) between 1 and 80),
  capacity text check (length(capacity) between 1 and 80),
  usage_right text check (length(usage_right) between 1 and 160)
);
create index facilities_property on app.facilities (property_id);

create table app.scopes (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('SC'),
  property_id uuid not null references app.properties (id),
  operation text not null check (operation in ('sale', 'rent')),
  -- The whole property always covers every component, also the ones added later.
  whole boolean not null,
  name text check (length(name) between 1 and 80),
  -- What the owner asks: the full price of a sale, or one month of rent (D-46).
  price_piastres bigint check (price_piastres between 1 and 9000000000000000),
  price_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, property_id),
  -- BR-27
  constraint sale_is_whole check (operation = 'rent' or whole),
  check (whole = (name is null)),
  check ((price_piastres is null) = (price_at is null))
);
create index scopes_property on app.scopes (property_id);
create unique index scopes_one_whole on app.scopes (property_id, operation) where active and whole;

-- The two composite keys make a scope with a part of another property impossible.
create table app.scope_components (
  scope_id uuid not null,
  component_id uuid not null,
  property_id uuid not null,
  primary key (scope_id, component_id),
  foreign key (scope_id, property_id) references app.scopes (id, property_id),
  foreign key (component_id, property_id) references app.components (id, property_id)
);
create index scope_components_component on app.scope_components (component_id);

-- BR-26 and BR-27, checked when a command is finished. A deferred trigger runs at commit, outside the
-- command that caused it, and before PostgreSQL 18 with the rights of the caller. So: definer.
create function app.check_property_parts() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_property uuid := case tg_table_name when 'properties' then (to_jsonb(new) ->> 'id')
    else coalesce(to_jsonb(new), to_jsonb(old)) ->> 'property_id' end;
begin
  if not exists (select 1 from app.components c where c.property_id = v_property and c.active) then
    raise exception 'a property needs at least one component' using errcode = 'check_violation';
  end if;
  if exists (select 1 from app.scopes s where s.property_id = v_property and s.active and (
      not exists (select 1 from app.scope_components sc where sc.scope_id = s.id)
      or exists (select 1 from app.scope_components sc join app.components c on c.id = sc.component_id
        where sc.scope_id = s.id and not c.active)
      or s.whole and exists (select 1 from app.components c where c.property_id = v_property and c.active
        and not exists (select 1 from app.scope_components sc
          where sc.scope_id = s.id and sc.component_id = c.id)))) then
    raise exception 'a scope does not match its components' using errcode = 'check_violation';
  end if;
  return null;
end $$;
do $$
declare t text;
begin
  foreach t in array array['properties', 'components', 'scopes', 'scope_components'] loop
    execute format('create constraint trigger parts_are_complete after insert or update%s on app.%I
      deferrable initially deferred for each row execute function app.check_property_parts()',
      case t when 'scope_components' then ' or delete' else '' end, t);
  end loop;
end $$;

-- Whoever changed the facts since the property was last verified. They may not review it.
create table app.property_editors (
  property_id uuid not null references app.properties (id),
  staff_id uuid not null references app.staff (id),
  primary key (property_id, staff_id)
);
create index property_editors_staff on app.property_editors (staff_id);

create table app.property_reviews (
  id bigint generated always as identity primary key,
  property_id uuid not null references app.properties (id),
  round int not null,
  step int not null check (step in (1, 2)),
  reviewer_id uuid not null references app.staff (id),
  decision text not null check (decision in ('approve', 'return')),
  checklist jsonb not null,
  -- Exactly the papers this person had in front of them.
  document_ids uuid[] not null,
  notes text check (length(notes) between 3 and 1000),
  at timestamptz not null default now(),
  unique (property_id, round, step),
  check (decision = 'approve' or notes is not null)
);
create unique index property_reviews_two_people on app.property_reviews (property_id, round, reviewer_id)
  where decision = 'approve';
create index property_reviews_reviewer on app.property_reviews (reviewer_id);
select app.make_insert_only('app.property_reviews');

create table app.property_source_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references app.properties (id),
  source text not null check (source in
    ('collector', 'marketing', 'owner', 'sales', 'referrer', 'broker', 'external')),
  source_staff_id uuid references app.staff (id),
  reason text not null check (length(reason) between 3 and 500),
  requested_by uuid not null references app.staff (id),
  requested_at timestamptz not null default now(),
  state text not null default 'open' check (state in ('open', 'approved', 'refused')),
  decided_by uuid references app.staff (id),
  decided_at timestamptz,
  check ((source_staff_id is not null) = (source in ('collector', 'sales'))),
  check ((state = 'open') = (decided_by is null)),
  check ((decided_by is null) = (decided_at is null)),
  constraint source_two_people check (decided_by <> requested_by)
);
create unique index property_source_requests_open on app.property_source_requests (property_id)
  where state = 'open';
create index property_source_requests_property on app.property_source_requests (property_id);
create index property_source_requests_staff on app.property_source_requests (source_staff_id);
create index property_source_requests_requested on app.property_source_requests (requested_by);
create index property_source_requests_decided on app.property_source_requests (decided_by);

create table app.property_source_changes (
  request_id uuid primary key references app.property_source_requests (id),
  property_id uuid not null references app.properties (id),
  old_source text not null,
  old_staff_id uuid references app.staff (id),
  old_at timestamptz not null,
  new_source text not null,
  new_staff_id uuid references app.staff (id),
  at timestamptz not null default now()
);
create index property_source_changes_property on app.property_source_changes (property_id);
create index property_source_changes_old_staff on app.property_source_changes (old_staff_id);
create index property_source_changes_new_staff on app.property_source_changes (new_staff_id);
select app.make_insert_only('app.property_source_changes');

-- The same command sent twice, for example over a bad connection, has one result.
create table app.idempotency_keys (
  account_id uuid not null references app.accounts (id),
  key uuid not null,
  request_hash text not null,
  response jsonb not null,
  at timestamptz not null default now(),
  primary key (account_id, key)
);

-- Ids only, never a text: what a notice says is written by the screen that shows it.
create table app.notifications (
  id bigint generated always as identity primary key,
  staff_id uuid not null references app.staff (id),
  kind text not null check (kind ~ '^[a-z_]+\.[a-z_]+$'),
  record_type text,
  record_id text,
  detail jsonb not null default '{}',
  at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_staff on app.notifications (staff_id, id);
create index notifications_unread on app.notifications (staff_id) where read_at is null;

do $$
declare t text;
begin
  foreach t in array array['properties', 'property_private', 'components', 'facilities', 'scopes',
    'scope_components', 'property_editors', 'property_reviews', 'property_source_requests',
    'property_source_changes', 'idempotency_keys', 'notifications'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- notifications

create function app.notify(p_staff uuid[], p_kind text, p_type text, p_id text, p_detail jsonb default '{}')
returns void language sql set search_path = '' as $$
  insert into app.notifications (staff_id, kind, record_type, record_id, detail)
  select s.id, p_kind, p_type, p_id, p_detail from app.staff s where s.id = any (p_staff) and s.active
$$;

-- Active people who hold a permission for this area.
create function app.staff_with(p_permission text, p_area uuid default null) returns uuid[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(distinct s.id), '{}') from app.staff s
    join app.staff_roles sr on sr.staff_id = s.id join app.role_permissions rp on rp.role = sr.role
  where s.active and rp.permission = p_permission and (rp.scope = 'all' or exists (
    select 1 from app.staff_areas sa where sa.staff_id = s.id and sa.area_id = p_area))
$$;

-- The alerts of module 2.3 had no reader. They go to those who manage the team (D-48).
create function app.show_alert() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.notify(app.staff_with('staff.manage'), new.topic, null, null, new.payload);
  update app.outbox set sent_at = now() where id = new.id;
  return null;
end $$;
create trigger show_alert after insert on app.outbox
  for each row when (new.topic like 'alert.%') execute function app.show_alert();
select app.notify(app.staff_with('staff.manage'), o.topic, null, null, o.payload)
  from app.outbox o where o.topic like 'alert.%' and o.sent_at is null;
update app.outbox set sent_at = now() where topic like 'alert.%' and sent_at is null;

-- A scan may finish long after the person has left the page.
create function app.show_blocked_file() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.notify(array[d.uploaded_by], 'document.blocked',
    case when d.property_id is not null then 'property' else 'deal' end,
    coalesce(d.property_id, d.deal_id)::text, jsonb_build_object('verdict', new.verdict))
    from app.documents d where d.id = new.document_id;
  return null;
end $$;
create trigger show_blocked_file after insert on app.document_scans
  for each row when (new.verdict <> 'clean') execute function app.show_blocked_file();

-- ---------------------------------------------------------------- who may do what

-- Does the caller hold the permission for this area?
create function app.allowed_in(p_permission text, p_area uuid) returns boolean
language sql stable set search_path = '' as $$
  select case authz.permission_scope(p_permission)
    when 'all' then true when 'area' then authz.in_area(p_area) else false end
$$;

-- Those who approve a source must be able to read what they approve.
create function app.can_read_property(p_area uuid) returns boolean
language sql stable set search_path = '' as $$
  select app.allowed_in('property.update', p_area) or app.allowed_in('property.source_approve', p_area)
$$;

-- Someone whose only way to a property is the role of data collector (BR-72).
create function app.only_collects() returns boolean
language sql stable set search_path = '' as $$
  select not exists (select 1 from app.staff_roles sr join app.role_permissions rp on rp.role = sr.role
    where sr.staff_id = authz.staff_id() and sr.role <> 'data_collector'
      and rp.permission in ('property.update', 'property.source_approve'))
$$;

-- The checks that every property command shares, and the lock. Returns a refusal, or null.
-- `p_facts`: the command changes what the reviewers check, or adds to it.
create function app.refuse_property_command(
  p_action text, p_property uuid, p_permission text, p_facts boolean, p_version int default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  p app.properties;
  v_code text;
begin
  select * into p from app.properties where id = p_property for update;
  v_code := case
    when not authz.has_permission(p_permission) then 'FORBIDDEN'
    when p.id is null or not app.can_read_property(p.area_id) then 'NOT_FOUND'
    when not app.allowed_in(p_permission, p.area_id) then 'FORBIDDEN'
    when p_facts and app.only_collects() and p.added_by <> authz.staff_id() then 'FORBIDDEN'
    when p_version <> p.version then 'STALE_VERSION' end;
  if v_code is null then return null; end if;
  return app.refuse(v_code, p_action, 'property', p_property::text);
end $$;

-- Papers may still arrive during the first review, but not after someone approved them.
create function app.takes_papers(p_state text, p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select p_kind = 'photo' or p_state in ('draft', 'returned', 'first_review')
$$;

alter table app.documents
  drop constraint documents_kind_check,
  -- `authority`: the paper of someone who acts for the owner. `photo`: private until 2.6 (D-47).
  add constraint documents_kind_check
    check (kind in ('ownership', 'licence', 'contract', 'payment_proof', 'authority', 'photo')),
  add constraint documents_photo_is_image check (kind <> 'photo' or media_type <> 'application/pdf'),
  add constraint documents_property_fk foreign key (property_id) references app.properties (id);
alter table app.document_uploads
  add constraint document_uploads_property_fk foreign key (property_id) references app.properties (id);
create index document_uploads_property on app.document_uploads (property_id);

-- Deals answer here from module 3.1.
create or replace function app.document_gate(p_property uuid, p_deal uuid, p_kind text, p_write boolean)
returns text language plpgsql stable set search_path = '' as $$
declare p app.properties;
begin
  select * into p from app.properties where id = p_property;
  return case
    when p.id is null or not app.can_read_property(p.area_id) then 'NOT_FOUND'
    -- The papers name the owner, and a collector knows only the owners they entered.
    when p_kind <> 'photo' and app.only_collects() and p.added_by <> authz.staff_id() then 'FORBIDDEN'
    when not p_write then null
    when not app.allowed_in('property.update', p.area_id) then 'FORBIDDEN'
    when p_kind not in ('ownership', 'licence', 'authority', 'photo') then 'FORBIDDEN'
    when not app.takes_papers(p.state, p_kind) then 'PROPERTY_LOCKED' end;
end $$;

-- As before, and the property is asked again: a slow upload must not slip in behind an approval.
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
    (id, property_id, deal_id, kind, replaces_id, uploaded_by, media_type, size_bytes, sha256)
    select u.id, u.property_id, u.deal_id, u.kind, u.replaces_id, u.uploaded_by, p_media_type, p_size, p_sha256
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

-- ---------------------------------------------------------------- facts

create function app.specs_fit(p_type text, p_specs jsonb) returns boolean
language sql stable set search_path = '' as $$
  select jsonb_typeof(p_specs) = 'object' and not exists (
    select 1 from jsonb_each(p_specs) s (key, value)
    where not exists (select 1 from app.property_types t where t.code = p_type and s.key = any (t.specs))
      or case when s.key in ('activity', 'utilities', 'floor')
        then jsonb_typeof(s.value) <> 'string' or length(s.value #>> '{}') not between 1 and 120
        else jsonb_typeof(s.value) <> 'boolean' end)
$$;

-- `p` is null for a new property. A type or an area that was switched off stays where it is.
create function app.property_problem(p app.properties, p_data jsonb) returns text
language sql stable set search_path = '' as $$
  select case
    when not exists (
      select 1 from app.property_types t join app.areas a on a.id = (p_data ->> 'areaId')::uuid
      where t.code = p_data ->> 'type' and (t.active or t.id = p.type_id) and (a.active or a.id = p.area_id)
        and case t.segment when 'industrial' then a.industrial else a.commercial end)
      or not app.specs_fit(p_data ->> 'type', p_data -> 'specs')
      or p_data ->> 'ownerPhone' !~ '^\+201[0125][0-9]{8}$'
      or (p_data ->> 'ownerPhone' is null) <> (p_data ->> 'ownerName' is null)
      then 'INVALID_PROPERTY'
    when p_data ->> 'ownerPhone' is not null and (p_data ->> 'ownerInformed')::boolean is not true
      then 'OWNER_NOT_INFORMED'
    -- An employee who sells their own property does it with their private number (BR-02).
    when exists (select 1 from app.contacts c join app.accounts a on a.contact_id = c.id
      where c.phone_e164 = p_data ->> 'ownerPhone' and a.kind = 'staff') then 'OWNER_IS_STAFF' end
$$;

-- Writes everything about the property that is not one of its parts. Returns the changed fields.
create function app.write_facts(p_property uuid, p_data jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  p app.properties;
  x app.property_private;
  y app.property_private;
  v_contact uuid;
  v_type uuid := (select t.id from app.property_types t where t.code = p_data ->> 'type');
begin
  select * into p from app.properties where id = p_property;
  select * into x from app.property_private where property_id = p_property;
  if p_data ->> 'ownerPhone' is not null then
    -- No name is written to a number that we already know, and none is reported.
    insert into app.contacts (phone_e164, name) values (p_data ->> 'ownerPhone', p_data ->> 'ownerName')
      on conflict (phone_e164) where anonymised_at is null do nothing;
    select c.id into v_contact from app.contacts c where c.phone_e164 = p_data ->> 'ownerPhone';
  end if;
  insert into app.property_private as v (property_id, address, plot, owner_name, owner_contact_id,
      owner_informed_at, represented, lat, lng)
    values (p_property, p_data ->> 'address', p_data ->> 'plot', p_data ->> 'ownerName', v_contact,
      case when v_contact is not null then now() end, coalesce((p_data ->> 'represented')::boolean, false),
      (p_data -> 'location' ->> 'lat')::numeric, (p_data -> 'location' ->> 'lng')::numeric)
    on conflict (property_id) do update set address = excluded.address, plot = excluded.plot,
      owner_name = excluded.owner_name, owner_contact_id = excluded.owner_contact_id,
      owner_informed_at = case when excluded.owner_contact_id = v.owner_contact_id
        then v.owner_informed_at else excluded.owner_informed_at end,
      represented = excluded.represented, lat = excluded.lat, lng = excluded.lng
    returning * into y;
  update app.properties set type_id = v_type, area_id = (p_data ->> 'areaId')::uuid,
    name = btrim(p_data ->> 'name'), land_m2 = (p_data ->> 'landM2')::numeric, specs = p_data -> 'specs'
    where id = p_property;
  -- Names of fields only: the audit log cannot be erased.
  return (select coalesce(jsonb_agg(f.name), '[]') from app.properties n, lateral (values
      ('type', n.type_id is distinct from p.type_id), ('area', n.area_id <> p.area_id),
      ('name', n.name <> p.name), ('land', n.land_m2 is distinct from p.land_m2),
      ('specs', n.specs <> p.specs), ('address', y.address is distinct from x.address),
      ('plot', y.plot is distinct from x.plot),
      ('owner', (y.owner_name, y.owner_contact_id) is distinct from (x.owner_name, x.owner_contact_id)),
      ('represented', y.represented is distinct from x.represented),
      ('location', (y.lat, y.lng) is distinct from (x.lat, x.lng))) f (name, changed)
    where n.id = p_property and f.changed);
end $$;

create function app.touch_property(p_property uuid) returns void
language sql set search_path = '' as $$
  update app.properties set version = version + 1 where id = p_property;
  insert into app.property_editors values (p_property, authz.staff_id()) on conflict do nothing
$$;

create function api.create_property(p_key uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := authz.staff_id();
  v_hash text := encode(sha256(convert_to(p_data::text, 'UTF8')), 'hex');
  v_before app.idempotency_keys;
  v_source text := case when app.only_collects() then 'collector' else p_data ->> 'source' end;
  v_code text;
  v_id uuid;
  v_component uuid;
  v_result jsonb;
begin
  if not authz.has_permission('property.create') then
    return app.refuse('FORBIDDEN', 'property.create', 'property', null);
  end if;
  -- Two copies of the same request wait for each other here.
  perform pg_advisory_xact_lock(hashtextextended('app.idempotency:' || v_me || p_key, 0));
  select * into v_before from app.idempotency_keys where account_id = authz.actor_id() and key = p_key;
  if found then
    if v_before.request_hash = v_hash then return v_before.response; end if;
    return app.refuse('KEY_REUSED', 'property.create', 'property', null);
  end if;
  v_code := case
    when not app.allowed_in('property.create', (p_data ->> 'areaId')::uuid) then 'FORBIDDEN'
    -- The source decides who gets the incentive, so nobody names a role that they do not have.
    when v_source = 'collector' and not exists (select 1 from app.staff_roles sr
      where sr.staff_id = v_me and sr.role = 'data_collector')
      or v_source = 'sales' and not exists (select 1 from app.staff_roles sr
        where sr.staff_id = v_me and sr.role in ('sales', 'sales_manager'))
      or v_source is null then 'INVALID_PROPERTY'
    else app.property_problem(null, p_data) end;
  if v_code is not null then
    return app.refuse(v_code, 'property.create', 'property', null);
  end if;
  insert into app.properties (type_id, area_id, name, source, source_staff_id, added_by)
    select t.id, (p_data ->> 'areaId')::uuid, btrim(p_data ->> 'name'), v_source,
      case when v_source in ('collector', 'sales') then v_me end, v_me
    from app.property_types t where t.code = p_data ->> 'type' returning id into v_id;
  perform app.write_facts(v_id, p_data);
  -- BR-26: one component even when nobody divided the property.
  insert into app.components (property_id, position, name, kind, area_m2, height_m, power_kva,
      loading_doors, frontage_m)
    select v_id, 1, 'العقار كله', 'whole', c.area_m2, c.height_m, c.power_kva, c.loading_doors, c.frontage_m
    from jsonb_to_record(p_data -> 'measures') c
      (area_m2 numeric, height_m numeric, power_kva int, loading_doors int, frontage_m numeric)
    returning id into v_component;
  with s as (
    insert into app.scopes (property_id, operation, whole, price_piastres, price_at)
    select v_id, o.operation, true, o.price, case when o.price is not null then now() end
    from jsonb_to_recordset(p_data -> 'offers') o (operation text, price bigint) returning id)
  insert into app.scope_components select s.id, v_component, v_id from s;
  perform app.write_audit('property.create', 'property', v_id::text,
    p_detail => jsonb_build_object('source', v_source));
  v_result := jsonb_build_object('ok', true, 'id', v_id);
  insert into app.idempotency_keys values (authz.actor_id(), p_key, v_hash, v_result);
  return v_result;
end $$;

create function api.update_property(p_property uuid, p_version int, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_property_command('property.update', p_property, 'property.update', true, p_version);
  p app.properties;
  v_code text;
  v_changed jsonb;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into p from app.properties where id = p_property;
  v_code := case
    when p.state not in ('draft', 'returned') then 'PROPERTY_LOCKED'
    -- Otherwise a person could push a property out of their own sight, or into a stranger's area.
    when not app.allowed_in('property.update', (p_data ->> 'areaId')::uuid) then 'FORBIDDEN'
    else app.property_problem(p, p_data) end;
  if v_code is not null then
    return app.refuse(v_code, 'property.update', 'property', p_property::text);
  end if;
  v_changed := app.write_facts(p_property, p_data);
  if v_changed <> '[]' then
    perform app.touch_property(p_property);
    perform app.write_audit('property.update', 'property', p_property::text,
      p_detail => jsonb_build_object('fields', v_changed));
  end if;
  return jsonb_build_object('ok', true, 'id', p_property);
end $$;

-- ---------------------------------------------------------------- parts

-- The whole list at once. A part that is missing from it is switched off, never deleted.
create function api.set_property_parts(p_property uuid, p_version int, p_components jsonb, p_facilities jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_property_command('property.parts', p_property, 'property.update', true, p_version);
  v_keep uuid[] := array(select (c ->> 'id')::uuid from jsonb_array_elements(p_components) c
    where c ->> 'id' is not null);
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  v_code := case
    when (select p.state from app.properties p where p.id = p_property) not in ('draft', 'returned')
      then 'PROPERTY_LOCKED'
    when jsonb_array_length(p_components) not between 1 and 100 or jsonb_array_length(p_facilities) > 50
      or cardinality(v_keep) <> (select count(*) from app.components c
        where c.id = any (v_keep) and c.property_id = p_property and c.active)
      or (select count(distinct btrim(c ->> 'name')) from jsonb_array_elements(p_components) c)
        <> jsonb_array_length(p_components) then 'INVALID_PROPERTY'
    when exists (select 1 from app.components c join app.scope_components sc on sc.component_id = c.id
      join app.scopes s on s.id = sc.scope_id
      where c.property_id = p_property and c.active and c.id <> all (v_keep) and s.active and not s.whole)
      then 'COMPONENT_IN_USE' end;
  if v_code is not null then
    return app.refuse(v_code, 'property.parts', 'property', p_property::text);
  end if;
  delete from app.scope_components sc using app.components c, app.scopes s
    where c.id = sc.component_id and s.id = sc.scope_id and s.whole
      and c.property_id = p_property and c.id <> all (v_keep);
  update app.components set active = false where property_id = p_property and active and id <> all (v_keep);
  with given as (
    select x.*, i.position from jsonb_array_elements(p_components) with ordinality i (item, position)
      cross join lateral jsonb_to_record(i.item) x (id uuid, name text, kind text, area_m2 numeric,
        height_m numeric, power_kva int, loading_doors int, frontage_m numeric)
  ), changed as (
    update app.components c set position = g.position, name = btrim(g.name), kind = g.kind,
      area_m2 = g.area_m2, height_m = g.height_m, power_kva = g.power_kva,
      loading_doors = g.loading_doors, frontage_m = g.frontage_m from given g where c.id = g.id
  )
  insert into app.components (property_id, position, name, kind, area_m2, height_m, power_kva,
      loading_doors, frontage_m)
    select p_property, g.position, btrim(g.name), g.kind, g.area_m2, g.height_m, g.power_kva,
      g.loading_doors, g.frontage_m from given g where g.id is null;
  insert into app.scope_components select s.id, c.id, p_property from app.scopes s, app.components c
    where s.property_id = p_property and s.whole and s.active and c.property_id = p_property and c.active
    on conflict do nothing;
  delete from app.facilities where property_id = p_property;
  insert into app.facilities (property_id, position, name, capacity, usage_right)
    select p_property, i.position, btrim(x.name), x.capacity, x.usage_right
    from jsonb_array_elements(p_facilities) with ordinality i (item, position)
      cross join lateral jsonb_to_record(i.item) x (name text, capacity text, usage_right text);
  perform app.touch_property(p_property);
  perform app.write_audit('property.parts', 'property', p_property::text, p_detail => jsonb_build_object(
    'components', jsonb_array_length(p_components), 'facilities', jsonb_array_length(p_facilities)));
  return jsonb_build_object('ok', true, 'id', p_property);
end $$;

-- What is offered, and for how much, is not what the reviewers check. It may change at any time.
create function api.add_scope(
  p_property uuid, p_operation text, p_name text, p_components jsonb, p_price bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_property_command('scope.add', p_property, 'property.update', true);
  -- No list means the whole property.
  v_whole boolean := p_components is null;
  v_parts uuid[] := case when v_whole
    then array(select c.id from app.components c where c.property_id = p_property and c.active)
    else array(select distinct jsonb_array_elements_text(p_components)::uuid) end;
  v_code text;
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  v_code := case
    when p_operation = 'sale' and not v_whole then 'SALE_SCOPE_PARTIAL'
    when v_whole and exists (select 1 from app.scopes s where s.property_id = p_property and s.active
      and s.whole and s.operation = p_operation) then 'SCOPE_EXISTS'
    when cardinality(v_parts) = 0 or cardinality(v_parts) <> (select count(*) from app.components c
        where c.id = any (v_parts) and c.property_id = p_property and c.active)
      or not v_whole and coalesce(btrim(p_name), '') = '' then 'INVALID_PROPERTY' end;
  if v_code is not null then
    return app.refuse(v_code, 'scope.add', 'property', p_property::text);
  end if;
  insert into app.scopes (property_id, operation, whole, name, price_piastres, price_at)
    values (p_property, p_operation, v_whole, case when not v_whole then btrim(p_name) end, p_price,
      case when p_price is not null then now() end) returning id into v_id;
  insert into app.scope_components select v_id, unnest(v_parts), p_property;
  perform app.write_audit('scope.add', 'property', p_property::text,
    p_detail => jsonb_build_object('operation', p_operation, 'whole', v_whole, 'price', p_price));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- A collector may do this for every property in their area (BR-72).
create function api.set_scope_price(p_property uuid, p_scope uuid, p_price bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_property_command('scope.price', p_property, 'property.update', false);
  v_old bigint;
begin
  if v_refusal is not null then return v_refusal; end if;
  select s.price_piastres into v_old from app.scopes s
    where s.id = p_scope and s.property_id = p_property and s.active;
  if not found then return app.refuse('NOT_FOUND', 'scope.price', 'property', p_property::text); end if;
  -- The same price again is news too: someone asked the owner today.
  update app.scopes set price_piastres = p_price, price_at = now() where id = p_scope;
  perform app.write_audit('scope.price', 'property', p_property::text,
    p_detail => jsonb_build_object('from', v_old, 'to', p_price));
  return jsonb_build_object('ok', true, 'id', p_scope);
end $$;

create function api.remove_scope(p_property uuid, p_scope uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_property_command('scope.remove', p_property, 'property.update', true);
begin
  if v_refusal is not null then return v_refusal; end if;
  update app.scopes set active = false where id = p_scope and property_id = p_property and active;
  if not found then return app.refuse('NOT_FOUND', 'scope.remove', 'property', p_property::text); end if;
  perform app.write_audit('scope.remove', 'property', p_property::text);
  return jsonb_build_object('ok', true, 'id', p_scope);
end $$;

-- ---------------------------------------------------------------- two reviews (BR-29, BR-73)

-- What still has to be filled in before the reviews can start.
create function app.property_missing(p_property uuid) returns text[]
language sql stable set search_path = '' as $$
  select array_remove(array[
    case when x.address is null then 'address' end,
    case when x.owner_contact_id is null then 'owner' end,
    case when not exists (select 1 from app.scopes s where s.property_id = p_property and s.active)
      then 'offer' end,
    case when exists (select 1 from app.scopes s where s.property_id = p_property and s.active
      and s.price_piastres is null) then 'price' end], null)
  from app.property_private x where x.property_id = p_property
$$;

-- The latest of each paper. Replaced ones stay on record but nobody reviews them.
create function app.current_papers(p_property uuid) returns setof app.documents
language sql stable set search_path = '' as $$
  select d.* from app.documents d where d.property_id = p_property
    and not exists (select 1 from app.documents n where n.replaces_id = d.id)
$$;

-- Why this person may not do the review that is due. Null means that they may.
create function app.review_blocked(p app.properties) returns text
language sql stable set search_path = '' as $$
  select case
    when p.added_by = authz.staff_id() then 'REVIEWER_IS_ADDER'
    when exists (select 1 from app.property_editors e
      where e.property_id = p.id and e.staff_id = authz.staff_id()) then 'REVIEWER_IS_EDITOR'
    when p.state = 'second_review' and exists (select 1 from app.property_reviews r
      where r.property_id = p.id and r.round = p.round and r.step = 1
        and r.reviewer_id = authz.staff_id()) then 'SAME_REVIEWER' end
$$;

create function app.review_permission(p_state text) returns text
language sql immutable set search_path = '' as $$
  select case p_state when 'first_review' then 'property.review_first'
    when 'second_review' then 'property.review_second' end
$$;

create function app.move_property(p_property uuid, p_state text, p_next_round boolean default false)
returns void language sql set search_path = '' as $$
  update app.properties set state = p_state, state_at = now(), version = version + 1,
    round = round + p_next_round::int where id = p_property
$$;

create function api.submit_property(p_property uuid, p_version int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_property_command('property.submit', p_property, 'property.create', true, p_version);
  p app.properties;
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into p from app.properties where id = p_property;
  v_code := case
    when p.state not in ('draft', 'returned') then 'PROPERTY_LOCKED'
    when cardinality(app.property_missing(p_property)) > 0 then 'PROPERTY_INCOMPLETE' end;
  if v_code is not null then
    return app.refuse(v_code, 'property.submit', 'property', p_property::text);
  end if;
  perform app.move_property(p_property, 'first_review');
  perform app.write_audit('property.submit', 'property', p_property::text,
    p_detail => jsonb_build_object('round', p.round));
  perform app.notify(array(select s from unnest(app.staff_with('property.review_first', p.area_id)) s
      where s <> p.added_by and s <> authz.staff_id()
        and not exists (select 1 from app.property_editors e where e.property_id = p.id and e.staff_id = s)),
    'property.first_review', 'property', p_property::text);
  return jsonb_build_object('ok', true, 'id', p_property);
end $$;

-- To change a fact that is under review or already verified. Both reviews then start again.
create function api.reopen_property(p_property uuid, p_version int, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_property_command('property.reopen', p_property, 'property.update', true, p_version);
  p app.properties;
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into p from app.properties where id = p_property;
  v_code := case
    when p.state in ('draft', 'returned') then 'PROPERTY_NOT_LOCKED'
    -- A collector may take back what nobody has approved yet, and nothing more.
    when p.state <> 'first_review' and app.only_collects() then 'FORBIDDEN'
    when coalesce(length(btrim(p_reason)), 0) not between 3 and 500 then 'INVALID_PROPERTY' end;
  if v_code is not null then
    return app.refuse(v_code, 'property.reopen', 'property', p_property::text);
  end if;
  perform app.move_property(p_property, 'draft', true);
  perform app.write_audit('property.reopen', 'property', p_property::text,
    p_detail => jsonb_build_object('from', p.state, 'reason', btrim(p_reason)));
  if p.added_by <> authz.staff_id() then
    perform app.notify(array[p.added_by], 'property.reopened', 'property', p_property::text);
  end if;
  return jsonb_build_object('ok', true, 'id', p_property);
end $$;

create function api.review_property(
  p_property uuid, p_version int, p_decision text, p_checklist jsonb, p_documents jsonb, p_notes text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_state text := (select x.state from app.properties x where x.id = p_property);
  v_refusal jsonb;
  p app.properties;
  v_seen uuid[] := array(select jsonb_array_elements_text(p_documents)::uuid order by 1);
  v_open uuid[];
  v_kinds text[];
  v_code text;
begin
  -- Someone may be a reviewer and yet not of this step: the permission follows from the state.
  v_refusal := app.refuse_property_command('property.review', p_property,
    coalesce(app.review_permission(v_state), case when authz.has_permission('property.review_first')
      then 'property.review_first' else 'property.review_second' end), false, p_version);
  if v_refusal is not null then return v_refusal; end if;
  select * into p from app.properties where id = p_property;
  select coalesce(array_agg(d.id order by d.id), '{}'), coalesce(array_agg(d.kind), '{}')
    into v_open, v_kinds
    from app.current_papers(p_property) d where d.kind <> 'photo' and app.document_state(d.id) = 'available';
  v_code := case
    when p.state is distinct from v_state then 'STALE_VERSION'
    when p.state not in ('first_review', 'second_review') then 'PROPERTY_NOT_IN_REVIEW'
    when app.review_blocked(p) is not null then app.review_blocked(p)
    when p_decision = 'return' then
      case when coalesce(length(btrim(p_notes)), 0) not between 3 and 1000 then 'INVALID_PROPERTY' end
    -- A paper that arrived after they opened the page is one they have not seen.
    when v_seen <> v_open then 'STALE_VERSION'
    when not 'ownership' = any (v_kinds) then 'OWNERSHIP_MISSING'
    when (select x.represented from app.property_private x where x.property_id = p_property)
      and (not 'authority' = any (v_kinds) or p_checklist -> 'authority' is distinct from 'true')
      or p_checklist -> 'ownership' is distinct from 'true' or p_checklist -> 'owner' is distinct from 'true'
      or p_checklist ->> 'licence' is null or p_checklist ->> 'licence' not in ('checked', 'not_needed')
      or p_checklist ->> 'licence' = 'checked' and not 'licence' = any (v_kinds)
      then 'CHECKLIST_INCOMPLETE' end;
  if v_code is not null then
    return app.refuse(v_code, 'property.review', 'property', p_property::text);
  end if;
  insert into app.property_reviews
    (property_id, round, step, reviewer_id, decision, checklist, document_ids, notes)
  values (p.id, p.round, case p.state when 'first_review' then 1 else 2 end, authz.staff_id(), p_decision,
    p_checklist, v_seen, nullif(btrim(p_notes), ''));
  perform app.write_audit('property.review', 'property', p_property::text, p_detail => jsonb_build_object(
    'step', case p.state when 'first_review' then 1 else 2 end, 'decision', p_decision, 'round', p.round));
  if p_decision = 'return' then
    perform app.move_property(p_property, 'returned', true);
    perform app.notify(array[p.added_by], 'property.returned', 'property', p_property::text);
  elsif p.state = 'first_review' then
    perform app.move_property(p_property, 'second_review');
    perform app.notify(array(select s from unnest(app.staff_with('property.review_second', p.area_id)) s
        where s <> p.added_by and s <> authz.staff_id()
          and not exists (select 1 from app.property_editors e where e.property_id = p.id and e.staff_id = s)),
      'property.second_review', 'property', p_property::text);
  else
    perform app.move_property(p_property, 'verified');
    delete from app.property_editors where property_id = p_property;
    perform app.notify(array[p.added_by], 'property.verified', 'property', p_property::text);
  end if;
  return jsonb_build_object('ok', true, 'id', p_property);
end $$;

-- ---------------------------------------------------------------- source (BR-74)

create function api.request_source_change(p_property uuid, p_source text, p_staff uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_property_command('source.request', p_property, 'property.update', true);
  p app.properties;
  v_code text;
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into p from app.properties where id = p_property;
  v_code := case
    when exists (select 1 from app.property_source_requests r
      where r.property_id = p_property and r.state = 'open') then 'SOURCE_CHANGE_OPEN'
    when (p_source, p_staff) is not distinct from (p.source, p.source_staff_id)
      or (p_staff is not null) <> (p_source in ('collector', 'sales'))
      or p_staff is not null and not exists (select 1 from app.staff s
        join app.staff_roles sr on sr.staff_id = s.id where s.id = p_staff and sr.role = any (
          case p_source when 'collector' then array['data_collector'] else array['sales', 'sales_manager'] end))
      then 'INVALID_PROPERTY' end;
  if v_code is not null then
    return app.refuse(v_code, 'source.request', 'property', p_property::text);
  end if;
  insert into app.property_source_requests (property_id, source, source_staff_id, reason, requested_by)
    values (p_property, p_source, p_staff, btrim(p_reason), authz.staff_id()) returning id into v_id;
  perform app.write_audit('source.request', 'property', p_property::text,
    p_detail => jsonb_build_object('from', p.source, 'to', p_source));
  perform app.notify(array(select s from unnest(app.staff_with('property.source_approve', p.area_id)) s
      where s <> authz.staff_id() and s is distinct from p_staff),
    'source.requested', 'property', p_property::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function api.decide_source_change(p_request uuid, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_property uuid := (select x.property_id from app.property_source_requests x where x.id = p_request);
  v_refusal jsonb := app.refuse_property_command('source.decide', v_property, 'property.source_approve', false);
  r app.property_source_requests;
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into r from app.property_source_requests where id = p_request;
  v_code := case
    when r.state <> 'open' then 'SOURCE_CHANGE_CLOSED'
    -- Neither the one who asked nor the one who would gain from it.
    when r.requested_by = authz.staff_id() or r.source_staff_id = authz.staff_id() and p_approve
      then 'TWO_PERSON_RULE' end;
  if v_code is not null then
    return app.refuse(v_code, 'source.decide', 'property', v_property::text);
  end if;
  update app.property_source_requests set state = case when p_approve then 'approved' else 'refused' end,
    decided_by = authz.staff_id(), decided_at = now() where id = p_request;
  if p_approve then
    insert into app.property_source_changes
      (request_id, property_id, old_source, old_staff_id, old_at, new_source, new_staff_id)
      select r.id, p.id, p.source, p.source_staff_id, p.source_at, r.source, r.source_staff_id
      from app.properties p where p.id = v_property;
    update app.properties set source = r.source, source_staff_id = r.source_staff_id, source_at = now()
      where id = v_property;
  end if;
  perform app.write_audit('source.decide', 'property', v_property::text,
    p_detail => jsonb_build_object('approved', p_approve, 'to', r.source));
  perform app.notify(array[r.requested_by], case when p_approve then 'source.approved' else 'source.refused' end,
    'property', v_property::text);
  return jsonb_build_object('ok', true, 'id', v_property);
end $$;

-- ---------------------------------------------------------------- reading

create function app.staff_name(p_staff uuid) returns text
language sql stable set search_path = '' as $$
  select c.name from app.staff s join app.accounts a on a.id = s.account_id
    join app.contacts c on c.id = a.contact_id where s.id = p_staff
$$;

-- Does this property wait for something that the caller can do now?
create function app.waits_for_me(p app.properties) returns boolean
language sql stable set search_path = '' as $$
  select p.state = 'returned' and p.added_by = authz.staff_id()
    or p.state in ('first_review', 'second_review')
      and app.allowed_in(app.review_permission(p.state), p.area_id) and app.review_blocked(p) is null
    or app.allowed_in('property.source_approve', p.area_id) and exists (
      select 1 from app.property_source_requests r where r.property_id = p.id and r.state = 'open'
        and r.requested_by <> authz.staff_id() and r.source_staff_id is distinct from authz.staff_id())
$$;

-- Without the address, the plot and the owner: a list is copied and photographed more easily.
create function api.list_properties(
  p_search text default null, p_types jsonb default null, p_areas jsonb default null,
  p_states jsonb default null, p_waiting boolean default false, p_sort text default 'added',
  p_descending boolean default true, p_page int default 1, p_size int default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_size int := least(greatest(p_size, 1), 100);
  -- `%` and `_` are what the person typed, not wildcards.
  v_search text := '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_total int;
  v_rows jsonb;
begin
  if not (authz.has_permission('property.update') or authz.has_permission('property.source_approve')) then
    return app.refuse('FORBIDDEN', 'property.list', 'property', null);
  end if;
  with found as (
    select p.id, p.ref_no, p.name, p.state, p.state_at, p.created_at, p.added_by, t.code as type, a.id as area_id,
      a.name_ar as area_name, (select sum(c.area_m2) from app.components c
        where c.property_id = p.id and c.active) as size
    from app.properties p join app.property_types t on t.id = p.type_id join app.areas a on a.id = p.area_id
    where app.can_read_property(p.area_id)
      and (nullif(btrim(p_search), '') is null or p.name ilike v_search or p.ref_no ilike v_search)
      and (p_types is null or p_types ? t.code) and (p_areas is null or p_areas ? a.code)
      and (p_states is null or p_states ? p.state) and (not p_waiting or app.waits_for_me(p))
  ), ranked as (
    select f.*, row_number() over (order by
      case when not p_descending then case p_sort when 'name' then f.name
        when 'state' then array_position(array['returned', 'first_review', 'second_review', 'draft', 'verified'], f.state)::text end end,
      case when p_descending then case p_sort when 'name' then f.name
        when 'state' then array_position(array['returned', 'first_review', 'second_review', 'draft', 'verified'], f.state)::text end end desc,
      case when p_sort = 'size' and not p_descending then f.size end,
      case when p_sort = 'size' and p_descending then f.size end desc,
      case when p_sort = 'added' and not p_descending then f.created_at end,
      f.created_at desc, f.id) as n
    from found f
  )
  select (select count(*) from found), coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'refNo', r.ref_no, 'name', r.name, 'type', r.type, 'areaId', r.area_id,
      'areaName', r.area_name, 'size', r.size, 'state', r.state, 'stateAt', r.state_at,
      'addedBy', app.staff_name(r.added_by), 'photos', (select count(*) from app.current_papers(r.id) d
        where d.kind = 'photo'),
      'offers', (select coalesce(jsonb_agg(jsonb_build_object('operation', s.operation, 'whole', s.whole,
          'price', s.price_piastres::text) order by s.whole desc, s.operation, s.ref_no), '[]')
        from app.scopes s where s.property_id = r.id and s.active)) order by r.n), '[]')
    into v_total, v_rows
    from ranked r where r.n > (greatest(p_page, 1) - 1) * v_size and r.n <= greatest(p_page, 1) * v_size;
  return jsonb_build_object('ok', true, 'properties', v_rows, 'total', v_total);
end $$;

create function api.get_property(p_property uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p app.properties;
  x app.property_private;
  r app.property_source_requests;
  v_mine boolean;
  v_facts boolean;
  v_review boolean;
begin
  select * into p from app.properties where id = p_property;
  if not (authz.has_permission('property.update') or authz.has_permission('property.source_approve')) then
    return app.refuse('FORBIDDEN', 'property.read', 'property', p_property::text);
  elsif p.id is null or not app.can_read_property(p.area_id) then
    return app.refuse('NOT_FOUND', 'property.read', 'property', p_property::text);
  end if;
  select * into x from app.property_private where property_id = p.id;
  select * into r from app.property_source_requests where property_id = p.id and state = 'open';
  v_mine := not app.only_collects() or p.added_by = authz.staff_id();
  v_facts := v_mine and app.allowed_in('property.update', p.area_id);
  v_review := p.state in ('first_review', 'second_review')
    and app.allowed_in(app.review_permission(p.state), p.area_id);
  return jsonb_build_object('ok', true, 'id', p.id, 'refNo', p.ref_no, 'version', p.version, 'name', p.name,
    'type', (select t.code from app.property_types t where t.id = p.type_id),
    'areaId', p.area_id, 'areaName', (select a.name_ar from app.areas a where a.id = p.area_id),
    'landM2', p.land_m2, 'specs', p.specs, 'state', p.state, 'stateAt', p.state_at, 'round', p.round,
    'addedBy', app.staff_name(p.added_by), 'addedAt', p.created_at,
    'missing', to_jsonb(app.property_missing(p.id)),
    'address', x.address, 'plot', x.plot, 'represented', x.represented,
    'location', case when x.lat is not null then jsonb_build_object('lat', x.lat, 'lng', x.lng) end,
    'owner', case when v_mine and x.owner_contact_id is not null then jsonb_build_object('name', x.owner_name,
      'phone', (select c.phone_e164 from app.contacts c where c.id = x.owner_contact_id)) end,
    'ownerHidden', not v_mine,
    'components', (select jsonb_agg(jsonb_build_object('id', c.id, 'refNo', c.ref_no, 'name', c.name,
        'kind', c.kind, 'areaM2', c.area_m2, 'heightM', c.height_m, 'powerKva', c.power_kva,
        'loadingDoors', c.loading_doors, 'frontageM', c.frontage_m) order by c.position)
      from app.components c where c.property_id = p.id and c.active),
    'facilities', (select coalesce(jsonb_agg(jsonb_build_object('name', f.name, 'capacity', f.capacity,
        'usageRight', f.usage_right) order by f.position), '[]')
      from app.facilities f where f.property_id = p.id),
    'scopes', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'refNo', s.ref_no,
        'operation', s.operation, 'whole', s.whole, 'name', s.name, 'price', s.price_piastres::text,
        'priceAt', s.price_at, 'componentIds', (select jsonb_agg(sc.component_id) from app.scope_components sc
          where sc.scope_id = s.id)) order by s.whole desc, s.operation, s.ref_no), '[]')
      from app.scopes s where s.property_id = p.id and s.active),
    'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'refNo', d.ref_no, 'kind', d.kind,
        'mediaType', d.media_type, 'size', d.size_bytes, 'sha256', d.sha256, 'state', app.document_state(d.id),
        'uploadedAt', d.uploaded_at, 'uploadedBy', app.staff_name(d.uploaded_by),
        'replacesId', d.replaces_id, 'replacedById', null) order by d.uploaded_at), '[]')
      from app.current_papers(p.id) d where v_mine or d.kind = 'photo'),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('round', v.round, 'step', v.step,
        'decision', v.decision, 'notes', v.notes, 'by', app.staff_name(v.reviewer_id), 'at', v.at)
        order by v.id desc), '[]') from app.property_reviews v where v.property_id = p.id),
    'source', jsonb_build_object('kind', p.source, 'staff', app.staff_name(p.source_staff_id), 'at', p.source_at),
    'sourceRequest', case when r.id is not null then jsonb_build_object('id', r.id, 'kind', r.source,
      'staff', app.staff_name(r.source_staff_id), 'reason', r.reason, 'by', app.staff_name(r.requested_by),
      'at', r.requested_at) end,
    -- Shown and never decided for the person: the same plot can hold two properties (BR-61).
    'lookAlikes', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'refNo', o.ref_no, 'name', o.name,
        'samePlot', coalesce(y.plot_key = x.plot_key, false),
        'sameOwner', coalesce(y.owner_contact_id = x.owner_contact_id, false)) order by o.created_at), '[]')
      from app.properties o join app.property_private y on y.property_id = o.id
      where o.id <> p.id and o.area_id = p.area_id
        and (y.plot_key = x.plot_key or v_mine and y.owner_contact_id = x.owner_contact_id)),
    'can', jsonb_build_object(
      'edit', v_facts and p.state in ('draft', 'returned'),
      'offer', v_facts, 'price', app.allowed_in('property.update', p.area_id),
      'submit', v_mine and p.state in ('draft', 'returned') and app.allowed_in('property.create', p.area_id),
      'reopen', v_facts and p.state not in ('draft', 'returned')
        and (p.state = 'first_review' or not app.only_collects()),
      'papers', v_facts and app.takes_papers(p.state, 'ownership'),
      'review', v_review, 'reviewBlocked', case when v_review then app.review_blocked(p) end,
      'askSource', v_facts and r.id is null,
      'decideSource', r.id is not null and app.allowed_in('property.source_approve', p.area_id)
        and r.requested_by <> authz.staff_id()
        and r.source_staff_id is distinct from authz.staff_id()),
    -- Who can be named as a source, for the person who asks for a change.
    'sourcePeople', case when v_facts and r.id is null then (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', app.staff_name(s.id),
        'collects', k.collects, 'sells', k.sells) order by app.staff_name(s.id)), '[]')
      from app.staff s cross join lateral (select bool_or(sr.role = 'data_collector') as collects,
          bool_or(sr.role in ('sales', 'sales_manager')) as sells
        from app.staff_roles sr where sr.staff_id = s.id) k
      where s.active and (k.collects or k.sells)) else '[]' end);
end $$;

create function api.list_notifications(p_before bigint default null, p_limit int default 30) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_limit int := least(greatest(p_limit, 1), 100);
  v_rows jsonb;
begin
  if authz.staff_id() is null or not authz.is_aal2() then
    return app.refuse('FORBIDDEN', 'notification.list', 'notification', null);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'at', n.at,
      'read', n.read_at is not null, 'detail', n.detail, 'recordType', n.record_type, 'recordId', n.record_id,
      -- Someone who moved to another area keeps the notice and loses the name.
      'recordName', case when n.record_type = 'property' then (select p.name from app.properties p
        where p.id = n.record_id::uuid and app.can_read_property(p.area_id)) end) order by n.id desc), '[]')
    into v_rows from (select * from app.notifications x
      where x.staff_id = authz.staff_id() and (p_before is null or x.id < p_before)
      order by x.id desc limit v_limit + 1) n;
  return jsonb_build_object('ok', true,
    'entries', case when jsonb_array_length(v_rows) > v_limit then v_rows - v_limit else v_rows end,
    'nextBefore', case when jsonb_array_length(v_rows) > v_limit then v_rows -> (v_limit - 1) -> 'id' end,
    'unread', (select count(*) from app.notifications x
      where x.staff_id = authz.staff_id() and x.read_at is null));
end $$;

-- Up to and including this one: what arrived since the person looked stays unread.
create function api.read_notifications(p_up_to bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if authz.staff_id() is null or not authz.is_aal2() then
    return app.refuse('FORBIDDEN', 'notification.read', 'notification', null);
  end if;
  update app.notifications set read_at = now()
    where staff_id = authz.staff_id() and read_at is null and id <= p_up_to;
  return jsonb_build_object('ok', true, 'unread', (select count(*) from app.notifications x
    where x.staff_id = authz.staff_id() and x.read_at is null));
end $$;

create or replace function app.audit_record_name(p_type text, p_id text) returns text
language plpgsql stable set search_path = '' as $$
begin
  if p_id is null or p_type not in ('staff', 'account', 'document', 'property') then return p_id; end if;
  return case p_type
    when 'staff' then app.staff_name(p_id::uuid)
    when 'account' then (select case a.kind when 'staff' then c.name else a.ref_no end
      from app.accounts a join app.contacts c on c.id = a.contact_id where a.id = p_id::uuid)
    when 'property' then coalesce((select p.ref_no from app.properties p where p.id = p_id::uuid), p_id)
    else (select d.ref_no from app.documents d where d.id = p_id::uuid) end;
end $$;

grant execute on function
  api.create_property(uuid, jsonb), api.update_property(uuid, int, jsonb),
  api.set_property_parts(uuid, int, jsonb, jsonb), api.add_scope(uuid, text, text, jsonb, bigint),
  api.set_scope_price(uuid, uuid, bigint), api.remove_scope(uuid, uuid),
  api.submit_property(uuid, int), api.reopen_property(uuid, int, text),
  api.review_property(uuid, int, text, jsonb, jsonb, text),
  api.request_source_change(uuid, text, uuid, text), api.decide_source_change(uuid, boolean),
  api.list_properties(text, jsonb, jsonb, jsonb, boolean, text, boolean, int, int),
  api.get_property(uuid), api.list_notifications(bigint, int), api.read_notifications(bigint)
to authenticated;
