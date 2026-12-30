-- Module 2.8: viewings and attendance (BR-17, BR-18, D-40, D-41).

create table app.viewings (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('VW'),
  lead_id uuid not null references app.leads (id),
  listing_id uuid not null references app.listings (id),
  starts_at timestamptz not null,
  -- A public place. Never the address: this text goes out by message.
  meeting_point text not null check (length(meeting_point) between 3 and 200),
  -- D-40. "Attendance not recorded" is worked out from the day and never stored.
  state text not null default 'scheduled' check (state in ('scheduled', 'attended', 'cancelled')),
  cancel_reason text check (cancel_reason in ('client_no_show', 'client_cancelled',
    'owner_unavailable', 'property_unavailable', 'lead_closed', 'other')),
  cancel_note text check (length(cancel_note) between 1 and 500),
  -- Wrong codes typed for the code that is now valid.
  attempts int not null default 0,
  version int not null default 1,
  created_by uuid not null references app.staff (id),
  created_at timestamptz not null default now(),
  check ((cancel_reason is not null) = (state = 'cancelled'))
);
create unique index viewings_one_open on app.viewings (lead_id) where state = 'scheduled';
create index viewings_lead on app.viewings (lead_id);
create index viewings_when on app.viewings (starts_at);

-- The code the client hands over on site (BR-18). No function returns it to a signed-in person: it
-- is read only by the server, at the moment the message is sent. It goes when the viewing is over.
create table app.viewing_codes (
  viewing_id uuid primary key references app.viewings (id),
  code text not null check (code ~ '^\d{6}$')
);

create table app.attendance_records (
  id bigint generated always as identity primary key,
  viewing_id uuid not null unique references app.viewings (id),
  -- The acknowledgment that was complete when the client attended (BR-17).
  ack_id uuid not null references app.acknowledgments (id),
  method text not null default 'code' check (method = 'code'),
  staff_id uuid not null references app.staff (id),
  at timestamptz not null default now()
);
select app.make_insert_only('app.attendance_records');

do $$
declare t text;
begin
  foreach t in array array['viewings', 'viewing_codes', 'attendance_records'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

-- Spec §4. The code is added at the moment of sending, so it is never stored with the message.
insert into app.message_types (code, audience, channels, valid_for, requested, params) values
  -- The client has just arranged it, so it goes even after "stop". The message to the owner waits
  -- for the owner's consent, which comes with module 2.5.
  ('viewing_confirmed', 'seeker', '{whatsapp}', '30 days', true, '{date,time,meeting_point}');

alter function api.begin_message_send(uuid, jsonb) rename to begin_message_send_base;
alter function api.begin_message_send_base(uuid, jsonb) set schema app;
revoke all on function app.begin_message_send_base(uuid, jsonb) from public, anon, authenticated, service_role;

create function api.begin_message_send(p_message uuid, p_costs jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order jsonb := app.begin_message_send_base(p_message, p_costs);
  v_code text;
begin
  if v_order ->> 'type' is distinct from 'viewing_confirmed' then return v_order; end if;
  select c.code into v_code from app.messages m
    join app.viewing_codes c on c.viewing_id = m.record_id::uuid where m.id = p_message;
  return jsonb_set(v_order, '{params,code}', to_jsonb(coalesce(v_code, '')));
end $$;
revoke all on function api.begin_message_send(uuid, jsonb) from public;
grant execute on function api.begin_message_send(uuid, jsonb) to service_role;

create function app.cairo_day(p_at timestamptz) returns date
language sql stable set search_path = '' as $$
  select (p_at at time zone 'Africa/Cairo')::date
$$;

-- What has not been sent yet about a viewing is no longer true.
create function app.drop_viewing_messages(p_viewing uuid) returns void
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  for v_id in select id from app.messages
    where record_type = 'viewing' and record_id = p_viewing::text and state = 'queued' for update
  loop
    perform app.move_message(v_id, 'skipped', 'viewing_changed');
  end loop;
end $$;

-- A new code, and the messages that carry the day, the time and the place.
create function app.announce_viewing(p_viewing uuid) returns void
language plpgsql set search_path = '' as $$
declare
  w app.viewings;
  l app.leads;
  v_phone text;
  v_local timestamp;
  v_message uuid;
begin
  select * into w from app.viewings where id = p_viewing;
  select * into l from app.leads where id = w.lead_id;
  perform app.drop_viewing_messages(w.id);
  insert into app.viewing_codes (viewing_id, code) values (w.id,
      lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int % 1000000)::text, 6, '0'))
    on conflict (viewing_id) do update set code = excluded.code;
  v_local := w.starts_at at time zone 'Africa/Cairo';
  select phone_e164 into v_phone from app.contacts where id = l.contact_id;
  v_message := app.queue_message('viewing_confirmed', 'whatsapp', v_phone, 'operations',
    jsonb_build_object('date', to_char(v_local, 'YYYY-MM-DD'), 'time', to_char(v_local, 'HH24:MI'),
      'meeting_point', w.meeting_point), l.contact_id, 'viewing', w.id::text);
  update app.messages set expires_at = least(expires_at, greatest(w.starts_at, now() + interval '1 minute'))
    where id = v_message;
end $$;

create function app.cancel_viewing(p_viewing uuid, p_reason text, p_note text) returns void
language plpgsql set search_path = '' as $$
begin
  update app.viewings set state = 'cancelled', cancel_reason = p_reason, cancel_note = p_note,
    version = version + 1 where id = p_viewing and state = 'scheduled';
  if not found then return; end if;
  delete from app.viewing_codes where viewing_id = p_viewing;
  perform app.drop_viewing_messages(p_viewing);
end $$;

-- A request that is closed leaves no viewing behind, whichever command closed it.
create function app.lead_closed() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.cancel_viewing(w.id, 'lead_closed', null)
    from app.viewings w where w.lead_id = new.id and w.state = 'scheduled';
  return null;
end $$;
create trigger leads_closed after update of stage on app.leads
  for each row when (new.stage = 'closed') execute function app.lead_closed();

create function app.viewing_row(w app.viewings, l app.leads) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', w.id, 'refNo', w.ref_no, 'leadId', l.id, 'name', l.given_name, 'phone', c.phone_e164,
    'startsAt', w.starts_at, 'meetingPoint', w.meeting_point, 'state', w.state,
    'cancelReason', w.cancel_reason, 'cancelNote', w.cancel_note, 'version', w.version,
    'triesLeft', greatest(3 - w.attempts, 0), 'ack', app.ack_state(l.id),
    'property', t.name_ar || ' في ' || a.name_ar, 'assignee', ac.name,
    'listed', li.state = 'published',
    -- D-40: attendance opens on the day of the viewing.
    'due', app.cairo_day(now()) >= app.cairo_day(w.starts_at))
  from app.contacts c
  join app.listings li on li.id = w.listing_id
  join app.properties p on p.id = li.property_id
  join app.property_types t on t.id = p.type_id
  join app.areas a on a.id = p.area_id
  left join app.staff st on st.id = l.assignee_id
  left join app.accounts sa on sa.id = st.account_id
  left join app.contacts ac on ac.id = sa.contact_id
  where c.id = l.contact_id
$$;

-- The week that is asked for, and before it what still waits for someone.
create function api.list_viewings(p_from date, p_days int default 7) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not (authz.has_permission('viewing.schedule') or authz.has_permission('attendance.record')) then
    return app.refuse('FORBIDDEN', 'viewing.list', 'viewing', null);
  end if;
  with mine as (
    select w, l, w.starts_at, w.state, app.cairo_day(w.starts_at) as day, app.ack_state(l.id) as ack
    from app.viewings w join app.leads l on l.id = w.lead_id
    where app.may_see_lead('viewing.schedule', l) or app.may_see_lead('attendance.record', l))
  select jsonb_build_object('ok', true, 'today', app.cairo_day(now()),
    'waiting', coalesce((select jsonb_agg(app.viewing_row(m.w, m.l) order by m.starts_at) from mine m
      where m.state = 'scheduled' and (m.day < app.cairo_day(now())
        or (m.day = app.cairo_day(now()) and m.ack is distinct from 'completed'))), '[]'),
    'viewings', coalesce((select jsonb_agg(app.viewing_row(m.w, m.l) order by m.starts_at) from mine m
      where m.day >= p_from and m.day < p_from + least(greatest(p_days, 1), 31)), '[]'))
    into v_result;
  perform app.write_audit('viewing.list', 'viewing', null);
  return v_result;
end $$;

create function api.lead_viewings(p_lead uuid) returns jsonb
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
    'can', jsonb_build_object(
      'schedule', app.may_see_lead('viewing.schedule', l) and l.stage = 'qualified',
      'change', app.may_see_lead('viewing.schedule', l),
      'attend', app.may_see_lead('attendance.record', l),
      -- D-41: a general request is tied to a listing by its first viewing.
      'needsListing', l.listing_id is null));
end $$;

create function api.schedule_viewing(p_lead uuid, p_starts_at timestamptz, p_meeting_point text,
  p_listing_ref text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_lead_command('viewing.schedule', p_lead, 'viewing.schedule');
  l app.leads;
  li app.listings;
  v_shown jsonb;
  v_id uuid;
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
  if l.listing_id is null then
    select * into li from app.listings where ref_no = p_listing_ref and state = 'published' for share;
  else
    select * into li from app.listings where id = l.listing_id and state = 'published' for share;
  end if;
  if li.id is null then return app.refuse('UNAVAILABLE', 'viewing.schedule', 'lead', p_lead::text); end if;
  if l.listing_id is null then
    -- D-41: from here the request keeps this listing, and the clocks of BR-13 and BR-14 start.
    if exists (select 1 from app.leads o where o.contact_id = l.contact_id
        and o.property_id = li.property_id and o.id <> l.id and o.stage <> 'closed') then
      return app.refuse('CLIENT_HAS_LEAD', 'viewing.schedule', 'lead', p_lead::text);
    end if;
    v_shown := app.disclosure(li.id);
    if v_shown is null then
      return app.refuse('UNAVAILABLE', 'viewing.schedule', 'lead', p_lead::text);
    end if;
    update app.leads set listing_id = li.id, property_id = li.property_id,
      area_id = (select area_id from app.properties where id = li.property_id) where id = l.id;
    perform app.protect(l.contact_id, li.property_id, l.id, 'provisional');
    perform app.open_ack(l.id, v_shown);
  elsif app.ack_state(l.id) is null and app.disclosure(li.id) is not null then
    perform app.open_ack(l.id, app.disclosure(li.id));
  end if;
  insert into app.viewings (lead_id, listing_id, starts_at, meeting_point, created_by)
    values (l.id, li.id, p_starts_at, btrim(p_meeting_point), authz.staff_id()) returning id into v_id;
  update app.leads set stage = 'viewing_set', version = version + 1 where id = l.id;
  insert into app.lead_activities (lead_id, kind, staff_id) values (l.id, 'stage', authz.staff_id());
  perform app.announce_viewing(v_id);
  perform app.write_audit('viewing.schedule', 'viewing', v_id::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- The shared start of the commands on one viewing. Locks the request before the viewing, in the
-- order that closing a request takes them.
create function app.refuse_viewing_command(p_action text, p_viewing uuid, p_permission text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  l app.leads;
  w app.viewings;
begin
  if not authz.has_permission(p_permission) then
    return app.refuse('FORBIDDEN', p_action, 'viewing', p_viewing::text);
  end if;
  select * into l from app.leads
    where id = (select lead_id from app.viewings where id = p_viewing) for update;
  if l.id is null or not app.may_see_lead(p_permission, l) then
    return app.refuse('NOT_FOUND', p_action, 'viewing', p_viewing::text);
  end if;
  select * into w from app.viewings where id = p_viewing for update;
  if w.state <> 'scheduled' then
    return app.refuse('VIEWING_NOT_OPEN', p_action, 'viewing', p_viewing::text);
  end if;
  return null;
end $$;

-- A new time or place, and always a new code. Also how a new code is sent after three wrong ones.
create function api.change_viewing(p_viewing uuid, p_version int, p_starts_at timestamptz,
  p_meeting_point text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_refusal jsonb := app.refuse_viewing_command('viewing.change', p_viewing, 'viewing.schedule');
begin
  if v_refusal is not null then return v_refusal; end if;
  if p_starts_at <= now() or coalesce(length(btrim(p_meeting_point)), 0) < 3 then
    return app.refuse('VALIDATION_FAILED', 'viewing.change', 'viewing', p_viewing::text);
  end if;
  update app.viewings set starts_at = p_starts_at, meeting_point = btrim(p_meeting_point),
    attempts = 0, version = version + 1 where id = p_viewing and version = p_version;
  if not found then return app.refuse('STALE_VERSION', 'viewing.change', 'viewing', p_viewing::text); end if;
  perform app.announce_viewing(p_viewing);
  perform app.write_audit('viewing.change', 'viewing', p_viewing::text);
  return jsonb_build_object('ok', true, 'id', p_viewing);
end $$;

-- D-40: needs a reason and returns the request to "qualified".
create function api.cancel_viewing(p_viewing uuid, p_version int, p_reason text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_viewing_command('viewing.cancel', p_viewing, 'viewing.schedule');
  w app.viewings;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into w from app.viewings where id = p_viewing;
  if w.version <> p_version then
    return app.refuse('STALE_VERSION', 'viewing.cancel', 'viewing', p_viewing::text);
  end if;
  if p_reason not in ('client_no_show', 'client_cancelled', 'owner_unavailable',
    'property_unavailable', 'other') then
    return app.refuse('VALIDATION_FAILED', 'viewing.cancel', 'viewing', p_viewing::text);
  end if;
  perform app.cancel_viewing(p_viewing, p_reason, p_note);
  update app.leads set stage = 'qualified', version = version + 1
    where id = w.lead_id and stage = 'viewing_set';
  insert into app.lead_activities (lead_id, kind, staff_id) values (w.lead_id, 'stage', authz.staff_id());
  perform app.write_audit('viewing.cancel', 'viewing', p_viewing::text);
  return jsonb_build_object('ok', true, 'id', p_viewing);
end $$;

-- BR-17, BR-18: the code the client gives on site, and only once the acknowledgment is complete.
create function api.record_attendance(p_viewing uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_viewing_command('viewing.attend', p_viewing, 'attendance.record');
  w app.viewings;
  v_ack uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into w from app.viewings where id = p_viewing;
  if app.cairo_day(now()) < app.cairo_day(w.starts_at) then
    return app.refuse('VIEWING_NOT_TODAY', 'viewing.attend', 'viewing', p_viewing::text);
  end if;
  select id into v_ack from app.acknowledgments where lead_id = w.lead_id and state = 'completed'
    order by at desc limit 1;
  if v_ack is null then
    return app.refuse('ACK_PENDING', 'viewing.attend', 'viewing', p_viewing::text);
  end if;
  if w.attempts >= 3 then
    return app.refuse('VIEWING_CODE_LOCKED', 'viewing.attend', 'viewing', p_viewing::text);
  end if;
  if not exists (select 1 from app.viewing_codes where viewing_id = p_viewing and code = p_code) then
    -- Returned, not raised, so that the count stays.
    update app.viewings set attempts = attempts + 1 where id = p_viewing;
    return app.refuse('VIEWING_CODE_WRONG', 'viewing.attend', 'viewing', p_viewing::text);
  end if;
  insert into app.attendance_records (viewing_id, ack_id, staff_id)
    values (p_viewing, v_ack, authz.staff_id());
  update app.viewings set state = 'attended', version = version + 1 where id = p_viewing;
  delete from app.viewing_codes where viewing_id = p_viewing;
  perform app.drop_viewing_messages(p_viewing);
  update app.leads set stage = 'viewed', version = version + 1
    where id = w.lead_id and stage = 'viewing_set';
  insert into app.lead_activities (lead_id, kind, staff_id) values (w.lead_id, 'visit', authz.staff_id());
  perform app.write_audit('viewing.attend', 'viewing', p_viewing::text);
  return jsonb_build_object('ok', true, 'id', p_viewing);
end $$;

revoke all on function
  api.list_viewings(date, int), api.lead_viewings(uuid), api.schedule_viewing(uuid, timestamptz, text, text),
  api.change_viewing(uuid, int, timestamptz, text), api.cancel_viewing(uuid, int, text, text),
  api.record_attendance(uuid, text)
from public;
grant execute on function
  api.list_viewings(date, int), api.lead_viewings(uuid), api.schedule_viewing(uuid, timestamptz, text, text),
  api.change_viewing(uuid, int, timestamptz, text), api.cancel_viewing(uuid, int, text, text),
  api.record_attendance(uuid, text)
to authenticated;
