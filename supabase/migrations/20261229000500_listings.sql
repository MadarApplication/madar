-- Module 2.6: listings and what the public sees of them
-- (BR-29, 30, 39, 49, 58, 70, 72, 75; decisions D-25, D-46, D-47, and D-50 to D-53 as built).

-- ---------------------------------------------------------------- tables

create table app.listings (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('L'),
  property_id uuid not null references app.properties (id),
  scope_id uuid not null,
  -- The address of the page. Random, so that nobody can count what we have (T-01), and permanent.
  slug text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  -- Its own price (D-46). The owner's asking price may move without it.
  price_piastres bigint check (price_piastres between 1 and 9000000000000000),
  price_at timestamptz,
  -- BR-58. Reserved, rented, sold and expired come with deals.
  state text not null default 'draft' check (state in
    ('draft', 'published', 'paused', 'reserved', 'rented', 'sold', 'expired')),
  first_published_at timestamptz,
  published_at timestamptz,
  -- Also the person who confirmed that the owner agrees to the advertising (D-50).
  published_by uuid references app.staff (id),
  availability_confirmed_at timestamptz,
  version int not null default 1,
  created_by uuid not null references app.staff (id),
  created_at timestamptz not null default now(),
  foreign key (scope_id, property_id) references app.scopes (id, property_id),
  check ((price_piastres is null) = (price_at is null)),
  check (state = 'draft' or price_piastres is not null),
  check (state = 'draft' or (first_published_at is not null and published_by is not null))
);
create unique index listings_one_live on app.listings (scope_id)
  where state in ('draft', 'published', 'paused', 'reserved');
create index listings_property on app.listings (property_id);
create index listings_published on app.listings (published_at desc) where state = 'published';
create index listings_publisher on app.listings (published_by);
create index listings_creator on app.listings (created_by);

create table app.listing_status_events (
  id bigint generated always as identity primary key,
  listing_id uuid not null references app.listings (id),
  from_state text not null,
  to_state text not null,
  cause text not null check (cause in ('publish', 'pause', 'property_reopened', 'offer_removed')),
  -- Null when the system took it off by itself.
  staff_id uuid references app.staff (id),
  at timestamptz not null default now()
);
create index listing_status_events_listing on app.listing_status_events (listing_id);
create index listing_status_events_staff on app.listing_status_events (staff_id);
select app.make_insert_only('app.listing_status_events');

-- A public copy of a photo: smaller, and without anything the camera wrote into it (BR-30).
create table app.listing_media (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references app.listings (id),
  document_id uuid not null references app.documents (id),
  state text not null default 'pending' check (state in ('pending', 'ready', 'removed')),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes int check (size_bytes > 0),
  width int check (width > 0),
  height int check (height > 0),
  added_by uuid not null references app.staff (id),
  added_at timestamptz not null default now(),
  check (state <> 'ready' or (sha256 is not null and size_bytes is not null
    and width is not null and height is not null))
);
create index listing_media_listing on app.listing_media (listing_id);
create index listing_media_document on app.listing_media (document_id);
create index listing_media_added on app.listing_media (added_by);

do $$
declare t text;
begin
  foreach t in array array['listings', 'listing_status_events', 'listing_media'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- what takes a listing off the site

create function app.pause_listings(p_property uuid, p_scope uuid, p_cause text)
returns void language sql set search_path = '' as $$
  with off as (
    update app.listings l set state = 'paused', version = version + 1
    where l.property_id = p_property and (p_scope is null or l.scope_id = p_scope) and l.state = 'published'
    returning l.id)
  insert into app.listing_status_events (listing_id, from_state, to_state, cause, staff_id)
  select id, 'published', 'paused', p_cause, authz.staff_id() from off
$$;

-- BR-29: nothing stays public once its property is no longer verified.
create function app.follow_property_state() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.state = 'verified' and new.state <> 'verified' then
    perform app.pause_listings(new.id, null, 'property_reopened');
  elsif old.state <> 'verified' and new.state = 'verified' then
    perform app.notify(app.staff_with('listing.publish', new.area_id), 'property.ready_to_publish',
      'property', new.id::text);
  end if;
  return null;
end $$;
create trigger follow_property_state after update of state on app.properties
  for each row execute function app.follow_property_state();

create function app.follow_scope_removal() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.active and not new.active then
    perform app.pause_listings(new.property_id, new.id, 'offer_removed');
  end if;
  return null;
end $$;
create trigger follow_scope_removal after update of active on app.scopes
  for each row execute function app.follow_scope_removal();

-- ---------------------------------------------------------------- what the public may know

-- The one place that says what a listing shows. The staff preview and the public page both use it.
-- No address, plot, owner, name, part name, offer name or facility (BR-30).
create function app.public_view(p_listing uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'slug', l.slug, 'refNo', l.ref_no, 'operation', s.operation, 'type', t.code, 'typeName', t.name_ar,
    'segment', t.segment, 'area', a.code, 'areaName', a.name_ar, 'price', l.price_piastres::text,
    'priceAt', l.price_at, 'whole', s.whole, 'landM2', case when s.whole then p.land_m2 end,
    'areaM2', c.area_m2, 'heightM', c.height_m, 'powerKva', c.power_kva, 'loadingDoors', c.loading_doors,
    -- Rounded, because a street and an exact frontage can identify a unit (D-25).
    'frontageM', round(c.frontage_m), 'specs', p.specs, 'publishedAt', l.published_at,
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'width', m.width,
        'height', m.height) order by m.added_at, m.id), '[]')
      from app.listing_media m where m.listing_id = l.id and m.state = 'ready'))
  from app.listings l
  join app.scopes s on s.id = l.scope_id
  join app.properties p on p.id = l.property_id
  join app.property_types t on t.id = p.type_id
  join app.areas a on a.id = p.area_id
  cross join lateral (
    select sum(c.area_m2) area_m2, max(c.height_m) height_m, sum(c.power_kva) power_kva,
      sum(c.loading_doors) loading_doors, max(c.frontage_m) frontage_m
    from app.scope_components sc join app.components c on c.id = sc.component_id
    where sc.scope_id = s.id) c
  where l.id = p_listing
$$;

-- Null filters mean "all". Newest first.
create function api.public_listings(
  p_segment text default null, p_operation text default null, p_type text default null,
  p_area text default null, p_min_area numeric default null, p_max_area numeric default null,
  p_min_frontage numeric default null, p_page int default 1, p_size int default 12)
returns jsonb language sql stable security definer set search_path = '' as $$
  with found as (
    select l.id, l.published_at, v.view
    from app.listings l cross join lateral (select app.public_view(l.id) as view) v
    where l.state = 'published'
      and (p_segment is null or v.view ->> 'segment' = p_segment)
      and (p_operation is null or v.view ->> 'operation' = p_operation)
      and (p_type is null or v.view ->> 'type' = p_type)
      and (p_area is null or v.view ->> 'area' = p_area)
      and (p_min_area is null or (v.view ->> 'areaM2')::numeric >= p_min_area)
      and (p_max_area is null or (v.view ->> 'areaM2')::numeric <= p_max_area)
      and (p_min_frontage is null or (v.view ->> 'frontageM')::numeric >= p_min_frontage))
  select jsonb_build_object(
    'total', (select count(*) from found),
    'listings', (select coalesce(jsonb_agg(x.view order by x.published_at desc, x.id), '[]') from (
      select * from found order by published_at desc, id
      limit least(greatest(p_size, 1), 100)
      offset (greatest(p_page, 1) - 1) * least(greatest(p_size, 1), 100)) x))
$$;

-- Null for an address that never was public. A withdrawn one says so and offers similar ones (BR-58).
create function api.public_listing(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  l app.listings;
  v jsonb;
begin
  select * into l from app.listings where slug = p_slug and first_published_at is not null;
  if l.id is null then return null; end if;
  v := app.public_view(l.id);
  if l.state = 'published' then
    return jsonb_build_object('available', true, 'listing', v);
  end if;
  return jsonb_build_object('available', false, 'similar', (
    select coalesce(jsonb_agg(x.view), '[]') from (
      select o.view from app.listings n cross join lateral (select app.public_view(n.id) as view) o
      where n.state = 'published' and n.id <> l.id and o.view ->> 'operation' = v ->> 'operation'
        and o.view ->> 'segment' = v ->> 'segment'
      order by (o.view ->> 'type' = v ->> 'type') desc, (o.view ->> 'area' = v ->> 'area') desc,
        n.published_at desc
      limit 3) x));
end $$;

-- How many are on offer, for the home page. Real numbers or none.
create function api.public_counts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.segment, x.n), '{}') from (
    select t.segment, count(*) n from app.listings l
    join app.properties p on p.id = l.property_id join app.property_types t on t.id = p.type_id
    where l.state = 'published' group by t.segment) x
$$;

-- A photo is public only while its listing is.
create function api.public_media(p_media uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.listing_media m join app.listings l on l.id = m.listing_id
    where m.id = p_media and m.state = 'ready' and l.state = 'published')
$$;

-- ---------------------------------------------------------------- the team

-- The same copy before it is public, for those who read the property.
create function api.listing_media_readable(p_media uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.listing_media m join app.listings l on l.id = m.listing_id
    join app.properties p on p.id = l.property_id
    where m.id = p_media and m.state = 'ready' and app.can_read_property(p.area_id))
$$;

-- Why it cannot be published now.
create function app.publish_blockers(p_listing uuid) returns text[]
language sql stable set search_path = '' as $$
  select array_remove(array[
    case when p.state <> 'verified' then 'not_verified' end,
    case when not s.active then 'offer_removed' end,
    case when l.price_piastres is null then 'no_price' end,
    -- D-07 and BR-75: a broker's unit and a listing found elsewhere need the owner's own word first.
    case when p.source in ('broker', 'external') then 'source' end], null)
  from app.listings l join app.properties p on p.id = l.property_id join app.scopes s on s.id = l.scope_id
  where l.id = p_listing
$$;

create function api.property_listings(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p app.properties;
  v_write boolean;
  v_facts boolean;
begin
  if not (authz.has_permission('property.update') or authz.has_permission('property.source_approve')) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  end if;
  select * into p from app.properties where id = p_property;
  if p.id is null or not app.can_read_property(p.area_id) then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;
  v_write := app.allowed_in('property.update', p.area_id);
  v_facts := v_write and (not app.only_collects() or p.added_by = authz.staff_id());
  return jsonb_build_object('ok', true,
    'can', jsonb_build_object('create', v_facts and p.state = 'verified', 'edit', v_facts,
      'price', v_write, 'publish', app.allowed_in('listing.publish', p.area_id)),
    'listings', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', l.id, 'refNo', l.ref_no, 'scopeId', l.scope_id, 'state', l.state, 'slug', l.slug,
        'price', l.price_piastres::text, 'askedPrice', s.price_piastres::text, 'version', l.version,
        'publishedAt', l.published_at, 'publishedBy', app.staff_name(l.published_by),
        'confirmedAt', l.availability_confirmed_at, 'everPublished', l.first_published_at is not null,
        'blockers', to_jsonb(app.publish_blockers(l.id)), 'preview', app.public_view(l.id),
        'media', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'documentId', m.document_id)
            order by m.added_at, m.id), '[]')
          from app.listing_media m where m.listing_id = l.id and m.state = 'ready')
      ) order by l.created_at), '[]')
      from app.listings l join app.scopes s on s.id = l.scope_id where l.property_id = p_property));
end $$;

create function app.touch_listing(p_listing uuid) returns void
language sql set search_path = '' as $$
  update app.listings set version = version + 1 where id = p_listing
$$;

create function api.create_listing(p_property uuid, p_scope uuid) returns jsonb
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
      and l.state in ('draft', 'published', 'paused', 'reserved')) then 'LISTING_EXISTS' end;
  if v_code is not null then
    return app.refuse(v_code, 'listing.create', 'property', p_property::text);
  end if;
  insert into app.listings (property_id, scope_id, price_piastres, price_at, created_by)
    values (p_property, p_scope, s.price_piastres, s.price_at, authz.staff_id()) returning id into v_id;
  perform app.write_audit('listing.create', 'property', p_property::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- The shared start of every command on one listing: it finds the property, checks and locks.
create function app.refuse_listing_command(
  p_action text, p_listing uuid, p_permission text, p_facts boolean) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_property uuid;
  v_refusal jsonb;
begin
  select property_id into v_property from app.listings where id = p_listing;
  v_refusal := app.refuse_property_command(p_action, v_property, p_permission, p_facts);
  if v_refusal is not null then return v_refusal; end if;
  perform 1 from app.listings where id = p_listing for update;
  return null;
end $$;

create function api.set_listing_price(p_listing uuid, p_price bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_listing_command('listing.price', p_listing, 'property.update', false);
  l app.listings;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into l from app.listings where id = p_listing;
  update app.listings set price_piastres = p_price, price_at = now(), version = version + 1
    where id = p_listing;
  perform app.write_audit('listing.price', 'property', l.property_id::text,
    p_detail => jsonb_build_object('from', l.price_piastres, 'to', p_price));
  return jsonb_build_object('ok', true, 'id', p_listing);
end $$;

-- Says which photo is about to be copied. The copy itself is registered by the server.
create function api.begin_listing_photo(p_listing uuid, p_document uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_listing_command('listing.photo_add', p_listing, 'property.update', true);
  l app.listings;
  v_code text;
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into l from app.listings where id = p_listing;
  v_code := case
    when l.state not in ('draft', 'paused') then 'LISTING_LIVE'
    when not exists (select 1 from app.current_papers(l.property_id) d
      where d.id = p_document and d.kind = 'photo'
        and exists (select 1 from app.document_scans x where x.document_id = d.id and x.verdict = 'clean'))
      then 'DOCUMENT_NOT_READY'
    when (select count(*) from app.listing_media m where m.listing_id = p_listing and m.state = 'ready') >= 12
      then 'TOO_MANY_PHOTOS' end;
  if v_code is not null then
    return app.refuse(v_code, 'listing.photo_add', 'property', l.property_id::text);
  end if;
  insert into app.listing_media (listing_id, document_id, added_by)
    values (p_listing, p_document, authz.staff_id()) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Server only: the file is stored and scanned, so it becomes part of the listing.
create function api.register_listing_photo(
  p_media uuid, p_sha256 text, p_size int, p_width int, p_height int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m app.listing_media;
  l app.listings;
begin
  select * into m from app.listing_media where id = p_media and state = 'pending';
  select * into l from app.listings where id = m.listing_id for update;
  if m.id is null or l.state not in ('draft', 'paused') then
    return app.refuse('LISTING_LIVE', 'listing.photo_add', 'property', l.property_id::text);
  end if;
  -- A newer copy of the same photo takes the place of the older one.
  update app.listing_media set state = 'removed'
    where listing_id = m.listing_id and document_id = m.document_id and state = 'ready';
  update app.listing_media set state = 'ready', sha256 = p_sha256, size_bytes = p_size,
    width = p_width, height = p_height where id = p_media;
  perform app.touch_listing(l.id);
  perform app.write_audit('listing.photo_add', 'property', l.property_id::text,
    p_detail => jsonb_build_object('sha256', p_sha256),
    p_actor => (select account_id from app.staff where id = m.added_by));
  return jsonb_build_object('ok', true, 'id', p_media);
end $$;

create function api.remove_listing_photo(p_listing uuid, p_media uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_listing_command('listing.photo_remove', p_listing, 'property.update', true);
  l app.listings;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into l from app.listings where id = p_listing;
  if l.state not in ('draft', 'paused') then
    return app.refuse('LISTING_LIVE', 'listing.photo_remove', 'property', l.property_id::text);
  end if;
  update app.listing_media set state = 'removed'
    where id = p_media and listing_id = p_listing and state = 'ready';
  if not found then
    return app.refuse('NOT_FOUND', 'listing.photo_remove', 'property', l.property_id::text);
  end if;
  perform app.touch_listing(p_listing);
  perform app.write_audit('listing.photo_remove', 'property', l.property_id::text);
  return jsonb_build_object('ok', true, 'id', p_media);
end $$;

-- The publisher sends the version they looked at, which covers the price and the photos, and says that
-- the owner agrees to the advertising. That word stands until consents are recorded in 2.5 (D-50).
create function api.publish_listing(p_listing uuid, p_version int, p_owner_agreed boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_listing_command('listing.publish', p_listing, 'listing.publish', false);
  l app.listings;
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into l from app.listings where id = p_listing;
  v_code := case
    when l.state not in ('draft', 'paused') then 'LISTING_LIVE'
    when l.version <> p_version then 'STALE_VERSION'
    when p_owner_agreed is not true then 'OWNER_NOT_AGREED'
    when cardinality(app.publish_blockers(p_listing)) > 0 then 'LISTING_NOT_READY' end;
  if v_code is not null then
    return app.refuse(v_code, 'listing.publish', 'property', l.property_id::text);
  end if;
  update app.listings set state = 'published', published_at = now(),
    first_published_at = coalesce(first_published_at, now()), published_by = authz.staff_id(),
    availability_confirmed_at = now(), version = version + 1 where id = p_listing;
  insert into app.listing_status_events (listing_id, from_state, to_state, cause, staff_id)
    values (p_listing, l.state, 'published', 'publish', authz.staff_id());
  perform app.write_audit('listing.publish', 'property', l.property_id::text,
    p_detail => jsonb_build_object('price', l.price_piastres, 'ownerAgreed', true));
  return jsonb_build_object('ok', true, 'id', p_listing);
end $$;

create function api.pause_listing(p_listing uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_listing_command('listing.pause', p_listing, 'property.update', false);
  l app.listings;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into l from app.listings where id = p_listing;
  if l.state <> 'published' then
    return app.refuse('STALE_VERSION', 'listing.pause', 'property', l.property_id::text);
  end if;
  update app.listings set state = 'paused', version = version + 1 where id = p_listing;
  insert into app.listing_status_events (listing_id, from_state, to_state, cause, staff_id)
    values (p_listing, 'published', 'paused', 'pause', authz.staff_id());
  perform app.write_audit('listing.pause', 'property', l.property_id::text);
  return jsonb_build_object('ok', true, 'id', p_listing);
end $$;

-- BR-72: "still available", said by someone who asked or saw.
create function api.confirm_listing(p_listing uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_listing_command('listing.confirm', p_listing, 'property.update', false);
  v_property uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  update app.listings set availability_confirmed_at = now() where id = p_listing
    returning property_id into v_property;
  perform app.write_audit('listing.confirm', 'property', v_property::text);
  return jsonb_build_object('ok', true, 'id', p_listing);
end $$;

grant execute on function
  api.public_listings(text, text, text, text, numeric, numeric, numeric, int, int),
  api.public_listing(text), api.public_counts(), api.public_media(uuid)
to anon, authenticated;
grant execute on function
  api.listing_media_readable(uuid), api.property_listings(uuid), api.create_listing(uuid, uuid),
  api.set_listing_price(uuid, bigint), api.begin_listing_photo(uuid, uuid),
  api.remove_listing_photo(uuid, uuid), api.publish_listing(uuid, int, boolean),
  api.pause_listing(uuid), api.confirm_listing(uuid)
to authenticated;
grant execute on function api.register_listing_photo(uuid, text, int, int, int) to service_role;
