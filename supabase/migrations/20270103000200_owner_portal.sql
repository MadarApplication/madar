-- Module 4.2: the owner portal (R2, spec 2.1, BR-21). An owner is the person whose number is on a
-- property that passed both reviews (D-128). Every function takes the person from the session.
-- An owner sees a request only after staff wrote what may be told about it (D-127).

alter table app.lead_activities drop constraint lead_activities_kind_check;
alter table app.lead_activities add constraint lead_activities_kind_check check (kind in
  ('call', 'whatsapp', 'visit', 'note', 'stage', 'assigned', 'repeat', 'asked_time', 'chose_time',
   'client_cancelled', 'owner_times', 'owner_agreed_initially', 'owner_negotiating',
   'owner_no_agreement'));

-- What an owner is told about one request. Written by staff, never copied from the client's words.
create table app.owner_releases (
  lead_id uuid primary key references app.leads (id),
  client_type text not null check (client_type in ('company', 'individual')),
  activity text not null check (length(activity) between 2 and 200),
  staff_id uuid not null references app.staff (id),
  at timestamptz not null default now()
);
create index owner_releases_staff on app.owner_releases (staff_id);

-- D-129: times an owner can do. Staff add the meeting point and offer them to the client.
create table app.owner_times (
  id bigint generated always as identity primary key,
  lead_id uuid not null references app.leads (id),
  times timestamptz[] not null check (cardinality(times) between 1 and 5),
  account_id uuid not null references app.accounts (id),
  at timestamptz not null default now()
);
create index owner_times_lead on app.owner_times (lead_id, id);
create index owner_times_account on app.owner_times (account_id);
select app.make_insert_only('app.owner_times');

-- The owner's answer after a viewing. It is information for Madar and makes no deal (BR-22).
create table app.owner_feedback (
  viewing_id uuid primary key references app.viewings (id),
  answer text not null check (answer in ('agreed_initially', 'negotiating', 'no_agreement')),
  account_id uuid not null references app.accounts (id),
  at timestamptz not null default now()
);
create index owner_feedback_account on app.owner_feedback (account_id);
select app.make_insert_only('app.owner_feedback');

do $$
declare t text;
begin
  foreach t in array array['owner_releases', 'owner_times', 'owner_feedback'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

-- Erasing a client takes what was written about them for the owner.
create function app.drop_releases() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from app.owner_releases r using app.leads l
    where l.id = r.lead_id and l.contact_id = new.id;
  return null;
end $$;
create trigger contacts_drop_releases after update of anonymised_at on app.contacts
  for each row when (new.anonymised_at is not null) execute function app.drop_releases();

-- ---------------------------------------------------------------- staff say what an owner sees

create function app.may_release(l app.leads) returns boolean
language sql stable set search_path = '' as $$
  select l.listing_id is not null
    and l.stage in ('qualified', 'viewing_set', 'viewed', 'negotiating', 'deal')
$$;

create function api.release_to_owner(p_lead uuid, p_client_type text, p_activity text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  v_activity text := btrim(coalesce(p_activity, ''));
begin
  if not authz.has_permission('lead.qualify') then
    return app.refuse('FORBIDDEN', 'lead.owner_release', 'lead', p_lead::text);
  end if;
  select * into l from app.leads where id = p_lead for update;
  if l.id is null or not app.may_see_lead('lead.read', l) then
    return app.refuse('NOT_FOUND', 'lead.owner_release', 'lead', p_lead::text);
  end if;
  if not app.may_release(l) then
    return app.refuse('LEAD_WRONG_STAGE', 'lead.owner_release', 'lead', p_lead::text);
  end if;
  -- A run of seven digits is a telephone number, however it is spaced.
  if p_client_type not in ('company', 'individual') or length(v_activity) not between 2 and 200
      or regexp_replace(translate(v_activity, '٠١٢٣٤٥٦٧٨٩', '0123456789'), '[\s\-\.]', '', 'g')
        ~ '\d{7}' then
    return app.refuse('VALIDATION_FAILED', 'lead.owner_release', 'lead', p_lead::text);
  end if;
  insert into app.owner_releases (lead_id, client_type, activity, staff_id)
    values (l.id, p_client_type, v_activity, authz.staff_id())
    on conflict (lead_id) do update set client_type = excluded.client_type,
      activity = excluded.activity, staff_id = excluded.staff_id, at = now();
  perform app.write_audit('lead.owner_release', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', p_lead);
end $$;

-- The owner's times that still wait: nothing was offered or set since, and one is still to come.
create function app.waiting_owner_times(p_lead uuid) returns timestamptz[]
language sql stable set search_path = '' as $$
  select (select array_agg(t order by t) from unnest(o.times) t where t > now())
  from app.owner_times o where o.lead_id = p_lead
    and o.at > greatest(
      coalesce((select max(p.created_at) from app.viewing_proposals p where p.lead_id = p_lead),
        '-infinity'),
      coalesce((select max(w.created_at) from app.viewings w where w.lead_id = p_lead),
        '-infinity'))
  order by o.id desc limit 1
$$;

-- ---------------------------------------------------------------- the owner's own side

-- The properties of the person who asks. One that is reopened is hidden until verified again.
create function app.owned_properties() returns setof uuid
language sql stable set search_path = '' as $$
  select p.id from app.accounts a
    join app.property_private x on x.owner_contact_id = a.contact_id
    join app.properties p on p.id = x.property_id
  where a.id = app.external_account() and a.status = 'active' and p.state = 'verified'
$$;

create function app.property_title(p_property uuid) returns text
language sql stable set search_path = '' as $$
  select t.name_ar || ' في ' || a.name_ar from app.properties p
    join app.property_types t on t.id = p.type_id join app.areas a on a.id = p.area_id
  where p.id = p_property
$$;

create function app.owner_property(p_property uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'refNo', p.ref_no, 'title', app.property_title(p.id),
    'parts', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'areaM2', c.area_m2,
        'inDeal', exists (select 1 from app.scope_locks k
          where k.component_id = c.id and k.released_at is null)) order by c.position)
      from app.components c where c.property_id = p.id and c.active), '[]'),
    'offers', coalesce((select jsonb_agg(jsonb_build_object(
        'refNo', s.ref_no, 'name', s.name, 'operation', s.operation,
        'price', s.price_piastres::text,
        'areaM2', (select coalesce(sum(c.area_m2), 0) from app.components c
          where c.property_id = p.id and c.active and (s.whole or exists (
            select 1 from app.scope_components sc
            where sc.scope_id = s.id and sc.component_id = c.id))),
        'state', case when app.scope_locked(s.id) then 'reserved'
          when exists (select 1 from app.listings li where li.scope_id = s.id
            and li.state = 'published') then 'published' else 'unpublished' end,
        -- BR-28: offers that share a part are alternatives of one another.
        'shared', exists (select 1 from app.scope_components mine
          join app.scope_components other on other.component_id = mine.component_id
            and other.scope_id <> mine.scope_id
          join app.scopes o on o.id = other.scope_id and o.active
          where mine.scope_id = s.id)) order by s.ref_no)
      from app.scopes s where s.property_id = p.id and s.active), '[]'))
  from app.properties p where p.id = p_property
$$;

-- BR-21: the client's type, activity and source, and where things stand. Never who or how much.
create function app.owner_request(l app.leads, r app.owner_releases) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', l.id, 'refNo', l.ref_no, 'property', app.property_title(l.property_id),
    'clientType', r.client_type, 'activity', r.activity, 'source', l.source, 'stage', l.stage,
    'viewing', (select jsonb_build_object('id', w.id, 'startsAt', w.starts_at, 'state', w.state,
        'answer', f.answer)
      from app.viewings w left join app.owner_feedback f on f.viewing_id = w.id
      where w.lead_id = l.id and w.state <> 'cancelled' order by w.created_at desc limit 1),
    'sentTimes', to_jsonb(app.waiting_owner_times(l.id)),
    'canSendTimes', l.stage = 'qualified' and app.waiting_owner_times(l.id) is null
      and not exists (select 1 from app.viewing_proposals p where p.lead_id = l.id
        and p.state = 'open' and exists (select 1 from unnest(p.times) t where t > now())))
$$;

create function api.owner_portal() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_contact uuid;
  v_phone text;
  v_mine uuid[];
begin
  select a.contact_id, c.phone_e164 into v_contact, v_phone from app.accounts a
    join app.contacts c on c.id = a.contact_id
    where a.id = app.external_account() and a.status = 'active';
  if v_contact is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN'); end if;
  v_mine := array(select app.owned_properties());
  return jsonb_build_object('ok', true,
    'properties', coalesce((select jsonb_agg(app.owner_property(p.id) order by p.ref_no)
      from app.properties p where p.id = any (v_mine)), '[]'),
    'requests', coalesce((select jsonb_agg(app.owner_request(l, r) order by l.created_at desc, l.ref_no desc)
      from app.leads l join app.owner_releases r on r.lead_id = l.id
      where l.property_id = any (v_mine)), '[]'),
    'protections', coalesce((select jsonb_agg(jsonb_build_object(
        'refNo', l.ref_no, 'property', app.property_title(g.property_id),
        'startsAt', g.starts_at, 'endsAt', g.ends_at,
        'state', case when g.state <> 'expired' and g.ends_at <= now() then 'expired' else g.state end,
        'deal', (select d.ref_no from app.deals d where d.lead_id = l.id
          and d.stage in ('preliminary', 'documentation') limit 1))
        order by g.starts_at desc, l.ref_no desc)
      -- One line for a request. An acknowledgment that comes late starts a second protection
      -- (D-54), and the one that stands is the one to show.
      from (select distinct on (x.lead_id, x.property_id) x.* from app.protections x
          where x.property_id = any (v_mine) and x.state in ('provisional', 'active', 'expired')
          order by x.lead_id, x.property_id, (x.state <> 'expired') desc, x.starts_at desc) g
        join app.leads l on l.id = g.lead_id), '[]'),
    -- By this person's own number, so that a former owner's agreement is not shown to a new one.
    'agreements', coalesce((select jsonb_agg(jsonb_build_object(
        'refNo', g.ref_no, 'operation', g.operation,
        'property', case when g.property_id is null then null
          else app.property_title(g.property_id) end,
        'startsAt', g.starts_at, 'endsAt', g.ends_at,
        'state', case when g.state = 'active' and g.ends_at <= now() then 'expired' else g.state end,
        'text', o.body) order by g.starts_at desc, g.ref_no desc)
      from app.agreements g left join app.owner_consents o on o.id = g.consent_id
      where g.owner_phone = v_phone and cardinality(v_mine) > 0
        and (g.property_id is null or g.property_id = any (v_mine))), '[]'));
end $$;

-- The shared start of an owner's commands: a released request on their own property, locked.
-- Anyone else's is answered like one that does not exist.
create function app.owned_lead(p_lead uuid) returns app.leads
language plpgsql set search_path = '' as $$
declare l app.leads;
begin
  select * into l from app.leads x where x.id = p_lead
    and x.property_id in (select app.owned_properties())
    and exists (select 1 from app.owner_releases r where r.lead_id = x.id) for update;
  return l;
end $$;

create function api.owner_send_times(p_lead uuid, p_times timestamptz[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  v_times timestamptz[];
begin
  l := app.owned_lead(p_lead);
  if l.id is null then
    return app.refuse('NOT_FOUND', 'owner.times.send', 'lead', p_lead::text);
  end if;
  if not coalesce((select (app.owner_request(l, r) ->> 'canSendTimes')::boolean
      from app.owner_releases r where r.lead_id = l.id), false) then
    return app.refuse('LEAD_WRONG_STAGE', 'owner.times.send', 'lead', p_lead::text);
  end if;
  select array_agg(distinct t order by t) into v_times from unnest(p_times) t;
  if coalesce(cardinality(v_times), 0) not between 1 and 5 or v_times[1] <= now() then
    return app.refuse('VALIDATION_FAILED', 'owner.times.send', 'lead', p_lead::text);
  end if;
  insert into app.owner_times (lead_id, times, account_id)
    values (l.id, v_times, app.external_account());
  insert into app.lead_activities (lead_id, kind) values (l.id, 'owner_times');
  perform app.write_audit('owner.times.send', 'lead', p_lead::text);
  perform app.notify(app.lead_watchers(l), 'viewing.owner_times', 'lead', l.id::text);
  return jsonb_build_object('ok', true, 'id', l.id);
end $$;

create function api.owner_feedback(p_viewing uuid, p_answer text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  w app.viewings;
begin
  l := app.owned_lead((select lead_id from app.viewings where id = p_viewing));
  if l.id is null then
    return app.refuse('NOT_FOUND', 'owner.feedback', 'viewing', p_viewing::text);
  end if;
  select * into w from app.viewings where id = p_viewing;
  if w.state <> 'attended' then
    return app.refuse('LEAD_WRONG_STAGE', 'owner.feedback', 'viewing', p_viewing::text);
  end if;
  if p_answer not in ('agreed_initially', 'negotiating', 'no_agreement') then
    return app.refuse('VALIDATION_FAILED', 'owner.feedback', 'viewing', p_viewing::text);
  end if;
  insert into app.owner_feedback (viewing_id, answer, account_id)
    values (w.id, p_answer, app.external_account()) on conflict (viewing_id) do nothing;
  if not found then
    return app.refuse('ALREADY_REQUESTED', 'owner.feedback', 'viewing', p_viewing::text);
  end if;
  insert into app.lead_activities (lead_id, kind) values (l.id, 'owner_' || p_answer);
  perform app.write_audit('owner.feedback', 'viewing', p_viewing::text);
  perform app.notify(app.lead_watchers(l), 'owner.feedback', 'lead', l.id::text);
  return jsonb_build_object('ok', true, 'id', w.id);
end $$;

-- ---------------------------------------------------------------- a person's copy of their data

alter function api.export_my_data() rename to export_my_data_base;
alter function api.export_my_data_base() set schema app;
revoke all on function app.export_my_data_base() from public, anon, authenticated, service_role;

create function api.export_my_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb := app.export_my_data_base();
begin
  if not (v_result ->> 'ok')::boolean then return v_result; end if;
  return jsonb_set(v_result, '{data,sharedWithOwners}', coalesce((select jsonb_agg(
      jsonb_build_object('refNo', l.ref_no, 'clientType', r.client_type,
        'activity', r.activity, 'at', r.at) order by l.ref_no)
    from app.owner_releases r join app.leads l on l.id = r.lead_id
    join app.accounts a on a.contact_id = l.contact_id
    where a.id = app.external_account()), '[]'));
end $$;

-- ---------------------------------------------------------------- what others now show

create or replace function api.lead_viewings(p_lead uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l app.leads;
begin
  select * into l from app.leads where id = p_lead;
  if not authz.has_permission('lead.read') then
    return app.refuse('FORBIDDEN', 'viewing.list', 'lead', p_lead::text);
  end if;
  if l.id is null or not app.may_see_lead('lead.read', l) then
    return app.refuse('NOT_FOUND', 'viewing.list', 'lead', p_lead::text);
  end if;
  return jsonb_build_object('ok', true,
    'viewings', coalesce((select jsonb_agg(app.viewing_row(w, l) order by w.created_at desc)
      from app.viewings w where w.lead_id = l.id), '[]'),
    -- Times that have passed are offered to nobody, so staff do not wait on them either.
    'proposal', (select jsonb_build_object('times',
        (select jsonb_agg(t order by t) from unnest(p.times) t where t > now()),
        'meetingPoint', p.meeting_point)
      from app.viewing_proposals p where p.lead_id = l.id and p.state = 'open'
        and exists (select 1 from unnest(p.times) t where t > now())),
    'ownerTimes', to_jsonb(app.waiting_owner_times(l.id)),
    'release', (select jsonb_build_object('clientType', r.client_type, 'activity', r.activity)
      from app.owner_releases r where r.lead_id = l.id),
    'can', jsonb_build_object(
      'release', authz.has_permission('lead.qualify') and app.may_release(l),
      'schedule', app.may_see_lead('viewing.schedule', l) and l.stage = 'qualified',
      'propose', app.may_see_lead('viewing.schedule', l) and l.stage = 'qualified'
        and l.listing_id is not null,
      'change', app.may_see_lead('viewing.schedule', l),
      'attend', app.may_see_lead('attendance.record', l),
      -- D-41: a general request is tied to a listing by its first viewing.
      'needsListing', l.listing_id is null));
end $$;

create or replace function app.client_request(l app.leads) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', l.id, 'refNo', coalesce(r.ref_no, l.ref_no), 'createdAt', l.created_at,
    -- The stages of our inbox are ours. The client sees where things stand in five words.
    'status', case when l.stage = 'closed' then 'closed'
      when l.stage in ('new', 'contacted') then 'review' when l.stage = 'qualified' then 'ready'
      when l.stage = 'viewing_set' then 'viewing' else 'progress' end,
    'property', (select t.name_ar || ' في ' || a.name_ar from app.properties p
      join app.property_types t on t.id = p.type_id join app.areas a on a.id = p.area_id
      where p.id = l.property_id),
    'slug', (select li.slug from app.listings li
      where li.id = l.listing_id and li.state = 'published'),
    'request', case when r.id is null then null else jsonb_build_object(
      'operation', r.operation, 'segment', r.segment,
      'types', coalesce((select jsonb_agg(t.name_ar order by t.position)
        from app.property_types t where t.code = any (r.types)), '[]'),
      'areas', coalesce((select jsonb_agg(a.name_ar order by a.name_ar)
        from app.areas a where a.id = any (r.areas)), '[]'),
      'minAreaM2', r.min_area_m2, 'maxAreaM2', r.max_area_m2,
      'budgetPiastres', r.budget_piastres, 'activity', r.activity, 'start', r.start_text) end,
    -- BR-21: what an owner was told, as staff wrote it. Null while an owner is told nothing.
    'ownerSees', (select jsonb_build_object('clientType', o.client_type, 'activity', o.activity,
        'source', l.source) from app.owner_releases o where o.lead_id = l.id),
    'ackPending', coalesce(app.ack_state(l.id) = 'pending', false),
    'proposal', (select jsonb_build_object('id', p.id, 'meetingPoint', p.meeting_point,
        'times', (select jsonb_agg(t order by t) from unnest(p.times) t where t > now()))
      from app.viewing_proposals p where p.lead_id = l.id and p.state = 'open'
        and l.stage = 'qualified' and exists (select 1 from unnest(p.times) t where t > now())),
    -- Only a request that waits for a time, and has not already asked since the last one.
    'canAskTime', l.stage = 'qualified' and l.listing_id is not null
      and not exists (select 1 from app.viewing_proposals p where p.lead_id = l.id
        and p.state = 'open' and exists (select 1 from unnest(p.times) t where t > now()))
      and not app.asked_for_time(l.id),
    'askedTime', l.stage = 'qualified' and app.asked_for_time(l.id))
  from (select 1) one left join app.requests r on r.id = l.request_id
$$;

revoke all on function
  api.release_to_owner(uuid, text, text), api.owner_portal(),
  api.owner_send_times(uuid, timestamptz[]), api.owner_feedback(uuid, text), api.export_my_data()
from public;
grant execute on function
  api.release_to_owner(uuid, text, text), api.owner_portal(),
  api.owner_send_times(uuid, timestamptz[]), api.owner_feedback(uuid, text), api.export_my_data()
to authenticated;
