-- Module 4.1: the client portal (R2). A client reads their own requests and viewings, picks one of
-- the times that staff proposed (spec 2.2), cancels, or asks for another time. Every function takes
-- the person from the session, never from the request.

alter table app.lead_activities drop constraint lead_activities_kind_check;
alter table app.lead_activities add constraint lead_activities_kind_check check (kind in
  ('call', 'whatsapp', 'visit', 'note', 'stage', 'assigned', 'repeat', 'asked_time', 'chose_time',
   'client_cancelled'));

-- D-121: the times are kept beside the viewing, and the viewing is made when one is chosen.
create table app.viewing_proposals (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references app.leads (id),
  times timestamptz[] not null check (cardinality(times) between 1 and 5),
  meeting_point text not null check (length(meeting_point) between 3 and 200),
  state text not null default 'open' check (state in ('open', 'chosen', 'withdrawn')),
  created_by uuid not null references app.staff (id),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check ((decided_at is null) = (state = 'open'))
);
create unique index viewing_proposals_one_open on app.viewing_proposals (lead_id)
  where state = 'open';
create index viewing_proposals_lead on app.viewing_proposals (lead_id);
alter table app.viewing_proposals enable row level security;
alter table app.viewing_proposals force row level security;

create function app.withdraw_proposals(p_lead uuid) returns void
language sql set search_path = '' as $$
  update app.viewing_proposals set state = 'withdrawn', decided_at = now()
  where lead_id = p_lead and state = 'open'
$$;

-- A viewing that staff set directly, or a closed request, leaves nothing to choose.
create function app.viewing_replaces_proposals() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.withdraw_proposals(new.lead_id);
  return null;
end $$;
create trigger viewings_replace_proposals after insert on app.viewings
  for each row execute function app.viewing_replaces_proposals();

create function app.closed_lead_proposals() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.withdraw_proposals(new.id);
  return null;
end $$;
create trigger leads_closed_proposals after update of stage on app.leads
  for each row when (new.stage = 'closed') execute function app.closed_lead_proposals();

-- Who hears about what a client did: the person on the request, or else whoever sets viewings.
create function app.lead_watchers(l app.leads) returns uuid[]
language sql stable set search_path = '' as $$
  select case when l.assignee_id is null then app.staff_with('viewing.schedule', l.area_id)
    else array[l.assignee_id] end
$$;

-- ---------------------------------------------------------------- one way to make a viewing

-- The part of schedule_viewing that does the work, now shared with a client's own choice. The
-- request is locked and checked by the caller.
create function app.place_viewing(p_action text, p_lead uuid, p_starts_at timestamptz,
  p_meeting_point text, p_listing_ref text, p_staff uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  l app.leads;
  li app.listings;
  v_shown jsonb;
  v_id uuid;
begin
  select * into l from app.leads where id = p_lead;
  if l.listing_id is null then
    select * into li from app.listings where ref_no = p_listing_ref and state = 'published' for share;
  else
    select * into li from app.listings where id = l.listing_id and state = 'published' for share;
  end if;
  if li.id is null then return app.refuse('UNAVAILABLE', p_action, 'lead', l.id::text); end if;
  if l.listing_id is null then
    -- D-41: from here the request keeps this listing, and the clocks of BR-13 and BR-14 start.
    if exists (select 1 from app.leads o where o.contact_id = l.contact_id
        and o.property_id = li.property_id and o.id <> l.id and o.stage <> 'closed') then
      return app.refuse('CLIENT_HAS_LEAD', p_action, 'lead', l.id::text);
    end if;
    v_shown := app.disclosure(li.id);
    if v_shown is null then
      return app.refuse('UNAVAILABLE', p_action, 'lead', l.id::text);
    end if;
    update app.leads set listing_id = li.id, property_id = li.property_id,
      area_id = (select area_id from app.properties where id = li.property_id) where id = l.id;
    perform app.protect(l.contact_id, li.property_id, l.id, 'provisional');
    perform app.open_ack(l.id, v_shown);
  elsif app.ack_state(l.id) is null and app.disclosure(li.id) is not null then
    perform app.open_ack(l.id, app.disclosure(li.id));
  end if;
  insert into app.viewings (lead_id, listing_id, starts_at, meeting_point, created_by)
    values (l.id, li.id, p_starts_at, btrim(p_meeting_point), p_staff) returning id into v_id;
  update app.leads set stage = 'viewing_set', version = version + 1 where id = l.id;
  perform app.announce_viewing(v_id);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function api.schedule_viewing(p_lead uuid, p_starts_at timestamptz,
  p_meeting_point text, p_listing_ref text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_lead_command('viewing.schedule', p_lead, 'viewing.schedule');
  l app.leads;
  v_made jsonb;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into l from app.leads where id = p_lead;
  if not app.may_see_lead('viewing.schedule', l) then
    return app.refuse('NOT_FOUND', 'viewing.schedule', 'lead', p_lead::text);
  end if;
  if l.stage <> 'qualified' then
    return app.refuse('LEAD_WRONG_STAGE', 'viewing.schedule', 'lead', p_lead::text);
  end if;
  if p_starts_at <= now() or coalesce(length(btrim(p_meeting_point)), 0) < 3 then
    return app.refuse('VALIDATION_FAILED', 'viewing.schedule', 'lead', p_lead::text);
  end if;
  v_made := app.place_viewing('viewing.schedule', p_lead, p_starts_at, p_meeting_point,
    p_listing_ref, authz.staff_id());
  if not (v_made ->> 'ok')::boolean then return v_made; end if;
  insert into app.lead_activities (lead_id, kind, staff_id) values (p_lead, 'stage', authz.staff_id());
  perform app.write_audit('viewing.schedule', 'viewing', v_made ->> 'id');
  return v_made;
end $$;

-- ---------------------------------------------------------------- staff propose times

create function api.propose_viewing_times(p_lead uuid, p_times timestamptz[],
  p_meeting_point text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_lead_command('viewing.propose', p_lead, 'viewing.schedule');
  l app.leads;
  v_times timestamptz[];
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into l from app.leads where id = p_lead;
  if not app.may_see_lead('viewing.schedule', l) then
    return app.refuse('NOT_FOUND', 'viewing.propose', 'lead', p_lead::text);
  end if;
  if l.stage <> 'qualified' then
    return app.refuse('LEAD_WRONG_STAGE', 'viewing.propose', 'lead', p_lead::text);
  end if;
  -- D-122: only for a request that already names a listing. A general one is tied by staff (D-41).
  if l.listing_id is null or not exists (select 1 from app.listings
      where id = l.listing_id and state = 'published') then
    return app.refuse('UNAVAILABLE', 'viewing.propose', 'lead', p_lead::text);
  end if;
  select array_agg(distinct t order by t) into v_times from unnest(p_times) t;
  if coalesce(cardinality(v_times), 0) not between 1 and 5 or v_times[1] <= now()
      or coalesce(length(btrim(p_meeting_point)), 0) < 3 then
    return app.refuse('VALIDATION_FAILED', 'viewing.propose', 'lead', p_lead::text);
  end if;
  perform app.withdraw_proposals(l.id);
  insert into app.viewing_proposals (lead_id, times, meeting_point, created_by)
    values (l.id, v_times, btrim(p_meeting_point), authz.staff_id()) returning id into v_id;
  perform app.write_audit('viewing.propose', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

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
    'proposal', (select jsonb_build_object('times', to_jsonb(p.times),
        'meetingPoint', p.meeting_point)
      from app.viewing_proposals p where p.lead_id = l.id and p.state = 'open'),
    'can', jsonb_build_object(
      'schedule', app.may_see_lead('viewing.schedule', l) and l.stage = 'qualified',
      'propose', app.may_see_lead('viewing.schedule', l) and l.stage = 'qualified'
        and l.listing_id is not null,
      'change', app.may_see_lead('viewing.schedule', l),
      'attend', app.may_see_lead('attendance.record', l),
      -- D-41: a general request is tied to a listing by its first viewing.
      'needsListing', l.listing_id is null));
end $$;

-- ---------------------------------------------------------------- the client's own side

-- Asked, and nothing has been offered or set since.
create function app.asked_for_time(p_lead uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select max(a.at) from app.lead_activities a
      where a.lead_id = p_lead and a.kind = 'asked_time') > greatest(
    coalesce((select max(p.created_at) from app.viewing_proposals p where p.lead_id = p_lead),
      '-infinity'),
    coalesce((select max(w.created_at) from app.viewings w where w.lead_id = p_lead),
      '-infinity')), false)
$$;

-- One request of the person who asks. Nothing internal: no staff, notes or commission.
create function app.client_request(l app.leads) returns jsonb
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
    -- BR-21: an owner sees only a request for their own listing, and never who or how much.
    'ownerSees', case when l.listing_id is null then null else
      jsonb_build_object('activity', r.activity, 'source', l.source) end,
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

create function api.client_portal() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_contact uuid;
begin
  select contact_id into v_contact from app.accounts
    where id = app.external_account() and status = 'active';
  if v_contact is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN'); end if;
  return jsonb_build_object('ok', true,
    'requests', coalesce((select jsonb_agg(app.client_request(l)
        order by l.created_at desc, l.ref_no desc)
      from app.leads l where l.contact_id = v_contact), '[]'),
    'viewings', coalesce((select jsonb_agg(jsonb_build_object(
        'id', w.id, 'refNo', w.ref_no, 'version', w.version,
        'property', t.name_ar || ' في ' || a.name_ar,
        'slug', case when li.state = 'published' then li.slug end,
        'startsAt', w.starts_at, 'meetingPoint', w.meeting_point, 'state', w.state,
        'canCancel', w.state = 'scheduled' and w.starts_at > now(),
        'ackPending', w.state = 'scheduled' and coalesce(app.ack_state(w.lead_id) = 'pending', false),
        -- BR-18: the client's own code, and only while the viewing stands.
        'code', case when w.state = 'scheduled' then c.code end) order by w.starts_at desc)
      from app.viewings w join app.leads l on l.id = w.lead_id
      join app.listings li on li.id = w.listing_id join app.properties p on p.id = li.property_id
      join app.property_types t on t.id = p.type_id join app.areas a on a.id = p.area_id
      left join app.viewing_codes c on c.viewing_id = w.id
      where l.contact_id = v_contact), '[]'));
end $$;

-- The shared start of the client's commands: their own request, locked. Someone else's is
-- answered like one that does not exist.
create function app.own_lead(p_lead uuid) returns app.leads
language plpgsql set search_path = '' as $$
declare l app.leads;
begin
  select x.* into l from app.leads x join app.accounts a on a.contact_id = x.contact_id
    where x.id = p_lead and a.id = app.external_account() and a.status = 'active' for update of x;
  return l;
end $$;

create function api.choose_viewing_time(p_proposal uuid, p_starts_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  p app.viewing_proposals;
  v_made jsonb;
begin
  l := app.own_lead((select lead_id from app.viewing_proposals where id = p_proposal));
  if l.id is null then
    return app.refuse('NOT_FOUND', 'client.viewing.choose', 'viewing', p_proposal::text);
  end if;
  select * into p from app.viewing_proposals where id = p_proposal for update;
  if p.state <> 'open' or l.stage <> 'qualified' or p_starts_at <= now()
      or not p_starts_at = any (p.times) then
    return app.refuse('SLOT_UNAVAILABLE', 'client.viewing.choose', 'lead', l.id::text);
  end if;
  -- A listing that left the site cannot be viewed. Said here, before anything changes.
  if not exists (select 1 from app.listings where id = l.listing_id and state = 'published') then
    return app.refuse('SLOT_UNAVAILABLE', 'client.viewing.choose', 'lead', l.id::text);
  end if;
  -- Before the viewing is made, so that making it does not withdraw what was chosen.
  update app.viewing_proposals set state = 'chosen', decided_at = now() where id = p.id;
  v_made := app.place_viewing('client.viewing.choose', l.id, p_starts_at, p.meeting_point, null,
    p.created_by);
  -- Checked above; anything else undoes the whole choice.
  if not (v_made ->> 'ok')::boolean then raise exception 'viewing could not be placed'; end if;
  insert into app.lead_activities (lead_id, kind) values (l.id, 'chose_time');
  perform app.write_audit('client.viewing.choose', 'viewing', v_made ->> 'id');
  perform app.notify(app.lead_watchers(l), 'viewing.time_chosen', 'lead', l.id::text);
  return v_made;
end $$;

create function api.client_cancel_viewing(p_viewing uuid, p_version int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  w app.viewings;
begin
  l := app.own_lead((select lead_id from app.viewings where id = p_viewing));
  if l.id is null then
    return app.refuse('NOT_FOUND', 'client.viewing.cancel', 'viewing', p_viewing::text);
  end if;
  select * into w from app.viewings where id = p_viewing for update;
  if w.state <> 'scheduled' or w.starts_at <= now() then
    return app.refuse('VIEWING_NOT_OPEN', 'client.viewing.cancel', 'viewing', p_viewing::text);
  end if;
  if w.version <> p_version then
    return app.refuse('STALE_VERSION', 'client.viewing.cancel', 'viewing', p_viewing::text);
  end if;
  perform app.cancel_viewing(w.id, 'client_cancelled', null);
  update app.leads set stage = 'qualified', version = version + 1
    where id = l.id and stage = 'viewing_set';
  insert into app.lead_activities (lead_id, kind) values (l.id, 'client_cancelled');
  perform app.write_audit('client.viewing.cancel', 'viewing', p_viewing::text);
  perform app.notify(app.lead_watchers(l), 'viewing.client_cancelled', 'lead', l.id::text);
  return jsonb_build_object('ok', true, 'id', p_viewing);
end $$;

create function api.client_ask_viewing_time(p_lead uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l app.leads;
begin
  l := app.own_lead(p_lead);
  if l.id is null then
    return app.refuse('NOT_FOUND', 'client.viewing.ask', 'lead', p_lead::text);
  end if;
  if not coalesce((app.client_request(l) ->> 'canAskTime')::boolean, false) then
    return app.refuse('LEAD_WRONG_STAGE', 'client.viewing.ask', 'lead', p_lead::text);
  end if;
  -- One a day, whatever happens in between.
  if exists (select 1 from app.lead_activities where lead_id = l.id and kind = 'asked_time'
      and at > now() - interval '1 day') then
    return app.refuse('ALREADY_REQUESTED', 'client.viewing.ask', 'lead', p_lead::text);
  end if;
  insert into app.lead_activities (lead_id, kind) values (l.id, 'asked_time');
  perform app.write_audit('client.viewing.ask', 'lead', p_lead::text);
  perform app.notify(app.lead_watchers(l), 'viewing.time_asked', 'lead', l.id::text);
  return jsonb_build_object('ok', true, 'id', l.id);
end $$;

revoke all on function
  api.propose_viewing_times(uuid, timestamptz[], text), api.client_portal(),
  api.choose_viewing_time(uuid, timestamptz), api.client_cancel_viewing(uuid, int),
  api.client_ask_viewing_time(uuid)
from public;
grant execute on function
  api.propose_viewing_times(uuid, timestamptz[], text), api.client_portal(),
  api.choose_viewing_time(uuid, timestamptz), api.client_cancel_viewing(uuid, int),
  api.client_ask_viewing_time(uuid)
to authenticated;
