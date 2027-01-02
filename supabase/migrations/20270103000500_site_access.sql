-- Module 4.5: the owner's permission to enter for viewings, and the record of its use (BR-31).
-- It is separate from marketing: stopping it changes no listing and no agreement.

create table app.site_access (
  property_id uuid primary key references app.properties (id),
  ref_no text not null unique default app.next_ref('ACC'),
  -- The owner who gave it. It applies only while the property is still theirs.
  account_id uuid not null references app.accounts (id),
  -- Who opens the property. Somebody else's details, so they may be cleared (D-147).
  person_name text check (length(person_name) between 2 and 120),
  person_phone text check (length(person_phone) between 8 and 20),
  -- 0 is Sunday. Days, hours and the last day are read in Cairo.
  days smallint[] not null check (cardinality(days) between 1 and 7
    and days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  from_time time not null,
  to_time time not null,
  expires_on date not null,
  stopped boolean not null default false,
  updated_at timestamptz not null default now(),
  check (from_time < to_time)
);
create index site_access_account on app.site_access (account_id);

-- One row for each attendance on a property whose owner had given a permission.
create table app.site_access_logs (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references app.properties (id),
  account_id uuid not null references app.accounts (id),
  viewing_id uuid not null unique references app.viewings (id),
  staff_id uuid not null references app.staff (id),
  -- Written when the permission did not cover the visit (D-145). For staff only.
  exception_note text check (length(exception_note) between 3 and 500),
  at timestamptz not null default now()
);
create index site_access_logs_property on app.site_access_logs (property_id, at desc);
create index site_access_logs_account on app.site_access_logs (account_id);
create index site_access_logs_staff on app.site_access_logs (staff_id);
select app.make_insert_only('app.site_access_logs');

alter table app.site_access enable row level security;
alter table app.site_access force row level security;
alter table app.site_access_logs enable row level security;
alter table app.site_access_logs force row level security;

-- The permission that applies to a property today, if its owner gave one.
create function app.live_access(p_property uuid) returns app.site_access
language sql stable set search_path = '' as $$
  select s.* from app.site_access s
  join app.accounts a on a.id = s.account_id
  join app.contacts c on c.id = a.contact_id
  where s.property_id = p_property and c.phone_e164 = app.owner_phone(p_property)
$$;

-- Why a visit at this time is not covered, or null. No permission at all refuses nothing (D-143).
create function app.access_problem(s app.site_access, p_at timestamptz) returns text
language sql stable set search_path = '' as $$
  select case
    when s.property_id is null then null
    when s.stopped then 'SITE_ACCESS_STOPPED'
    when app.cairo_day(p_at) > s.expires_on
      or not extract(dow from p_at at time zone 'Africa/Cairo')::smallint = any (s.days)
      or (p_at at time zone 'Africa/Cairo')::time < s.from_time
      or (p_at at time zone 'Africa/Cairo')::time >= s.to_time then 'SITE_ACCESS_OUTSIDE'
  end
$$;

-- ---------------------------------------------------------------- fixing a time

-- Held while a time is checked and set, so that a stop waits for it and then sees the viewing.
create function app.hold_access(p_property uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform 1 from app.site_access where property_id = p_property for share;
end $$;

-- Scheduling and the client's own choice both go through here.
alter function app.place_viewing(text, uuid, timestamptz, text, text, uuid)
  rename to place_viewing_base;

create function app.place_viewing(p_action text, p_lead uuid, p_starts_at timestamptz,
  p_meeting_point text, p_listing_ref text, p_staff uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_property uuid;
  v_problem text;
begin
  select coalesce(l.property_id,
      (select x.property_id from app.listings x where x.ref_no = p_listing_ref))
    into v_property from app.leads l where l.id = p_lead;
  perform app.hold_access(v_property);
  v_problem := app.access_problem(app.live_access(v_property), p_starts_at);
  if v_problem is not null then return app.refuse(v_problem, p_action, 'lead', p_lead::text); end if;
  return app.place_viewing_base(p_action, p_lead, p_starts_at, p_meeting_point, p_listing_ref,
    p_staff);
end $$;

-- The client is told only that the time is gone: the owner's arrangements are not theirs to know.
alter function api.choose_viewing_time(uuid, timestamptz) rename to choose_viewing_time_base;
alter function api.choose_viewing_time_base(uuid, timestamptz) set schema app;
revoke all on function app.choose_viewing_time_base(uuid, timestamptz)
  from public, anon, authenticated, service_role;

create function api.choose_viewing_time(p_proposal uuid, p_starts_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l app.leads;
begin
  l := app.own_lead((select lead_id from app.viewing_proposals where id = p_proposal));
  perform app.hold_access(l.property_id);
  if l.id is not null
      and app.access_problem(app.live_access(l.property_id), p_starts_at) is not null then
    return app.refuse('SLOT_UNAVAILABLE', 'client.viewing.choose', 'lead', l.id::text);
  end if;
  return app.choose_viewing_time_base(p_proposal, p_starts_at);
end $$;

alter function api.propose_viewing_times(uuid, timestamptz[], text)
  rename to propose_viewing_times_base;
alter function api.propose_viewing_times_base(uuid, timestamptz[], text) set schema app;
revoke all on function app.propose_viewing_times_base(uuid, timestamptz[], text)
  from public, anon, authenticated, service_role;

create function api.propose_viewing_times(p_lead uuid, p_times timestamptz[],
  p_meeting_point text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  v_problem text;
begin
  select * into l from app.leads where id = p_lead;
  -- Only for someone who may offer times: anyone else gets the refusal of the command itself.
  if authz.has_permission('viewing.schedule') and app.may_see_lead('viewing.schedule', l) then
    perform app.hold_access(l.property_id);
    select app.access_problem(app.live_access(l.property_id), t) into v_problem
      from unnest(p_times) t
      where app.access_problem(app.live_access(l.property_id), t) is not null limit 1;
    if v_problem is not null then
      return app.refuse(v_problem, 'viewing.propose', 'lead', p_lead::text);
    end if;
  end if;
  return app.propose_viewing_times_base(p_lead, p_times, p_meeting_point);
end $$;

-- A new meeting point or a new code for the same time is not a new visit.
alter function api.change_viewing(uuid, int, timestamptz, text) rename to change_viewing_base;
alter function api.change_viewing_base(uuid, int, timestamptz, text) set schema app;
revoke all on function app.change_viewing_base(uuid, int, timestamptz, text)
  from public, anon, authenticated, service_role;

create function api.change_viewing(p_viewing uuid, p_version int, p_starts_at timestamptz,
  p_meeting_point text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  w app.viewings;
  l app.leads;
  v_problem text;
begin
  select * into w from app.viewings where id = p_viewing;
  select * into l from app.leads where id = w.lead_id;
  perform app.hold_access(l.property_id);
  if w.state = 'scheduled' and w.starts_at <> p_starts_at
      and authz.has_permission('viewing.schedule') and app.may_see_lead('viewing.schedule', l) then
    v_problem := app.access_problem(app.live_access(l.property_id), p_starts_at);
    if v_problem is not null then
      return app.refuse(v_problem, 'viewing.change', 'viewing', p_viewing::text);
    end if;
  end if;
  return app.change_viewing_base(p_viewing, p_version, p_starts_at, p_meeting_point);
end $$;

-- ---------------------------------------------------------------- attendance

drop function api.record_attendance(uuid, text);

create function api.record_attendance(p_viewing uuid, p_code text, p_exception text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_viewing_command('viewing.attend', p_viewing, 'attendance.record');
  w app.viewings;
  s app.site_access;
  v_property uuid;
  v_problem text;
  v_ack uuid;
  v_note text := nullif(btrim(coalesce(p_exception, '')), '');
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
  -- Locked, so that a stop and an attendance do not cross. Asked before the code, so that a refusal
  -- takes none of its three tries.
  select property_id into v_property from app.leads where id = w.lead_id;
  perform 1 from app.site_access where property_id = v_property for update;
  s := app.live_access(v_property);
  v_problem := app.access_problem(s, w.starts_at);
  if v_problem is not null and v_note is null then
    return app.refuse(v_problem, 'viewing.attend', 'viewing', p_viewing::text);
  end if;
  if length(v_note) not between 3 and 500 then
    return app.refuse('VALIDATION_FAILED', 'viewing.attend', 'viewing', p_viewing::text);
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
  if s.property_id is not null then
    -- A note where nothing was wrong is not an exception, and is not kept.
    insert into app.site_access_logs (property_id, account_id, viewing_id, staff_id, exception_note)
      values (s.property_id, s.account_id, p_viewing, authz.staff_id(),
        case when v_problem is not null then v_note end);
  end if;
  update app.viewings set state = 'attended', version = version + 1 where id = p_viewing;
  delete from app.viewing_codes where viewing_id = p_viewing;
  perform app.drop_viewing_messages(p_viewing);
  update app.leads set stage = 'viewed', version = version + 1
    where id = w.lead_id and stage = 'viewing_set';
  insert into app.lead_activities (lead_id, kind, staff_id) values (w.lead_id, 'visit', authz.staff_id());
  perform app.write_audit('viewing.attend', 'viewing', p_viewing::text);
  return jsonb_build_object('ok', true, 'id', p_viewing);
end $$;

-- ---------------------------------------------------------------- the owner's side

create function api.owner_site_access() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me record;
begin
  select * into v_me from app.me_outside();
  if v_me.account is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN'); end if;
  return jsonb_build_object('ok', true, 'properties', coalesce((select jsonb_agg(jsonb_build_object(
      'propertyId', o.id,
      'property', app.property_title(o.id),
      'access', (select jsonb_build_object('personName', s.person_name,
          'personPhone', s.person_phone, 'days', to_jsonb(s.days),
          'from', to_char(s.from_time, 'HH24:MI'), 'to', to_char(s.to_time, 'HH24:MI'),
          'expiresOn', s.expires_on, 'stopped', s.stopped,
          'expired', s.expires_on < app.cairo_day(now()))
        from app.site_access s where s.property_id = o.id and s.account_id = v_me.account),
      -- BR-21: a request is named only once the owner was shown it; the client never.
      'log', coalesce((select jsonb_agg(jsonb_build_object('at', g.at,
          'requestNo', (select l.ref_no from app.viewings w join app.leads l on l.id = w.lead_id
            where w.id = g.viewing_id
              and exists (select 1 from app.owner_releases r where r.lead_id = l.id)),
          'exception', g.exception_note is not null) order by g.at desc)
        from (select * from app.site_access_logs x
          where x.property_id = o.id and x.account_id = v_me.account
          order by x.at desc limit 50) g), '[]')
    ) order by o.id)
    from app.owned_properties() o(id)), '[]'));
end $$;

-- Tells whoever looks after an upcoming viewing, or times still offered, that the permission no
-- longer covers them. Nothing is cancelled here: that stays a decision of the team.
create function app.tell_of_access(p_property uuid) returns void
language plpgsql set search_path = '' as $$
declare
  l app.leads;
  s app.site_access := app.live_access(p_property);
begin
  for l in select x.* from app.leads x where x.property_id = p_property
    and (exists (select 1 from app.viewings w where w.lead_id = x.id and w.state = 'scheduled'
        and w.starts_at > now() and app.access_problem(s, w.starts_at) is not null)
      or (x.stage = 'qualified' and exists (select 1 from app.viewing_proposals p,
          unnest(p.times) t where p.lead_id = x.id and p.state = 'open' and t > now()
          and app.access_problem(s, t) is not null)))
  loop
    perform app.notify(app.lead_watchers(l), 'site_access.changed', 'lead', l.id::text);
  end loop;
end $$;

-- The client is offered only the times that still work. With none left, they may ask again.
create or replace function app.client_request(l app.leads) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v jsonb := app.client_request_base(l) || jsonb_build_object('identityRevealedAt',
    (select max(r.at) from app.identity_reveals r join app.claims c on c.id = r.claim_id
      where c.lead_id = l.id));
  s app.site_access;
  v_times jsonb;
begin
  if jsonb_typeof(v -> 'proposal') is distinct from 'object' then return v; end if;
  s := app.live_access(l.property_id);
  select jsonb_agg(t.value order by t.value) into v_times
    from jsonb_array_elements(v -> 'proposal' -> 'times') t
    where app.access_problem(s, (t.value #>> '{}')::timestamptz) is null;
  if v_times is not null then return jsonb_set(v, '{proposal,times}', v_times); end if;
  return v || jsonb_build_object('proposal', null,
    'canAskTime', l.listing_id is not null and not app.asked_for_time(l.id));
end $$;

create function api.owner_set_site_access(p_property uuid, p_name text, p_phone text,
  p_days smallint[], p_from time, p_to time, p_expires date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me record;
  v_days smallint[];
begin
  select * into v_me from app.me_outside();
  if v_me.account is null then
    return app.refuse('FORBIDDEN', 'site_access.set', 'property', null);
  end if;
  if not exists (select 1 from app.owned_properties() o(id) where o.id = p_property) then
    return app.refuse('NOT_FOUND', 'site_access.set', 'property', null);
  end if;
  select array_agg(distinct d order by d) into v_days from unnest(p_days) d;
  if coalesce(length(btrim(p_name)), 0) not between 2 and 120
      or coalesce(length(p_phone), 0) not between 8 and 20
      or coalesce(cardinality(v_days), 0) = 0 or not v_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
      or p_from is null or p_to is null or p_from >= p_to
      or p_expires is null or p_expires < app.cairo_day(now()) then
    return app.refuse('VALIDATION_FAILED', 'site_access.set', 'property', p_property::text);
  end if;
  insert into app.site_access as s
    (property_id, account_id, person_name, person_phone, days, from_time, to_time, expires_on)
  values (p_property, v_me.account, btrim(p_name), p_phone, v_days, p_from, p_to, p_expires)
  on conflict (property_id) do update set
    -- An edit does not lift a stop; a new owner starts fresh.
    stopped = s.stopped and s.account_id = excluded.account_id,
    account_id = excluded.account_id, person_name = excluded.person_name,
    person_phone = excluded.person_phone, days = excluded.days, from_time = excluded.from_time,
    to_time = excluded.to_time, expires_on = excluded.expires_on, updated_at = now();
  perform app.write_audit('site_access.set', 'property', p_property::text);
  perform app.tell_of_access(p_property);
  return jsonb_build_object('ok', true, 'id', p_property);
end $$;

create function api.owner_stop_site_access(p_property uuid, p_stopped boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me record;
  v_action text := case when p_stopped then 'site_access.stop' else 'site_access.resume' end;
begin
  select * into v_me from app.me_outside();
  if v_me.account is null then return app.refuse('FORBIDDEN', v_action, 'property', null); end if;
  update app.site_access set stopped = p_stopped, updated_at = now()
    where property_id = p_property and account_id = v_me.account
      and exists (select 1 from app.owned_properties() o(id) where o.id = p_property);
  if not found then return app.refuse('NOT_FOUND', v_action, 'property', null); end if;
  perform app.write_audit(v_action, 'property', p_property::text);
  if p_stopped then perform app.tell_of_access(p_property); end if;
  return jsonb_build_object('ok', true, 'id', p_property);
end $$;

-- ---------------------------------------------------------------- what staff see

alter function api.lead_viewings(uuid) rename to lead_viewings_base;
alter function api.lead_viewings_base(uuid) set schema app;
revoke all on function app.lead_viewings_base(uuid)
  from public, anon, authenticated, service_role;

-- The permission is shown to whoever sets or attends the viewing, not to everyone who reads the
-- request: it carries a third person's number.
create function api.lead_viewings(p_lead uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb := app.lead_viewings_base(p_lead);
  l app.leads;
  s app.site_access;
begin
  if not (v_result ->> 'ok')::boolean then return v_result; end if;
  select * into l from app.leads where id = p_lead;
  if app.may_see_lead('viewing.schedule', l) or app.may_see_lead('attendance.record', l) then
    s := app.live_access(l.property_id);
  end if;
  return v_result || jsonb_build_object('siteAccess', case when s.property_id is not null then
    jsonb_build_object('personName', s.person_name, 'personPhone', s.person_phone,
      'days', to_jsonb(s.days), 'from', to_char(s.from_time, 'HH24:MI'),
      'to', to_char(s.to_time, 'HH24:MI'), 'expiresOn', s.expires_on, 'stopped', s.stopped,
      'expired', s.expires_on < app.cairo_day(now()),
      -- Why the viewing that is set now is not covered, if it is not.
      'problem', (select app.access_problem(s, w.starts_at) from app.viewings w
        where w.lead_id = l.id and w.state = 'scheduled' limit 1)) end);
end $$;

-- Staff read what was written to let a visit in.
alter function app.viewing_row(app.viewings, app.leads) rename to viewing_row_base;
create function app.viewing_row(w app.viewings, l app.leads) returns jsonb
language sql stable set search_path = '' as $$
  select app.viewing_row_base(w, l) || jsonb_build_object('exceptionNote',
    (select g.exception_note from app.site_access_logs g where g.viewing_id = w.id))
$$;

-- ---------------------------------------------------------------- privacy

-- What stays is listed to whoever decides an erasure (D-113).
alter function app.erasure_preview(uuid) rename to erasure_preview_base;
create function app.erasure_preview(p_contact uuid) returns jsonb
language sql stable set search_path = '' as $$
  with p as (select phone_e164 as phone from app.contacts where id = p_contact),
  l as (select id from app.leads where contact_id = p_contact),
  a as (select id from app.accounts where contact_id = p_contact),
  b as (select app.erasure_preview_base(p_contact) as v)
  select jsonb_set(b.v, '{kept}', b.v -> 'kept' || jsonb_build_object(
    'completionReports', (select count(*) from app.completion_reports
      where account_id in (select id from a)),
    'identityReveals', (select count(*) from app.identity_reveals r
      join app.claims c on c.id = r.claim_id
      where c.lead_id in (select id from l) or r.owner_phone = (select phone from p)),
    'accessNotes', (select count(*) from app.site_access_logs g
      join app.viewings w on w.id = g.viewing_id
      where g.exception_note is not null and (w.lead_id in (select id from l)
        or g.account_id in (select id from a))))) from b
$$;

-- Clears the responsible person's details, and the free text of a decided dispute, which module 4.4
-- left behind. What only takes new rows stays, like other evidence (D-113, D-148).
alter function app.anonymise_contact(uuid) rename to anonymise_contact_base;

create function app.anonymise_contact(p_contact uuid) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_phone text;
begin
  select phone_e164 into v_phone from app.contacts where id = p_contact;
  update app.site_access set person_name = null, person_phone = null
    where person_phone = v_phone
      or account_id in (select id from app.accounts where contact_id = p_contact);
  update app.objections set reason = 'erased',
      decision_reason = case when decision_reason is not null then 'erased' end
    where lead_id in (select id from app.leads where contact_id = p_contact)
      or account_id in (select id from app.accounts where contact_id = p_contact);
  update app.claims set reason = 'erased',
      withdraw_reason = case when withdraw_reason is not null then 'erased' end
    where lead_id in (select id from app.leads where contact_id = p_contact);
  return app.anonymise_contact_base(p_contact);
end $$;

-- An owner's copy holds the permissions they gave.
alter function api.export_my_data() rename to export_my_data_claims;
alter function api.export_my_data_claims() set schema app;
revoke all on function app.export_my_data_claims()
  from public, anon, authenticated, service_role;

create function api.export_my_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb := app.export_my_data_claims();
begin
  if not (v_result ->> 'ok')::boolean then return v_result; end if;
  return jsonb_set(v_result, '{data,siteAccess}', coalesce((select jsonb_agg(jsonb_build_object(
      'refNo', s.ref_no, 'property', app.property_title(s.property_id),
      'personName', s.person_name, 'personPhone', s.person_phone, 'days', to_jsonb(s.days),
      'from', s.from_time, 'to', s.to_time, 'expiresOn', s.expires_on, 'stopped', s.stopped)
      order by s.ref_no)
    from app.site_access s where s.account_id = app.external_account()), '[]'));
end $$;

revoke all on function
  api.choose_viewing_time(uuid, timestamptz), api.propose_viewing_times(uuid, timestamptz[], text),
  api.change_viewing(uuid, int, timestamptz, text), api.record_attendance(uuid, text, text),
  api.owner_site_access(), api.owner_set_site_access(uuid, text, text, smallint[], time, time, date),
  api.owner_stop_site_access(uuid, boolean), api.lead_viewings(uuid), api.export_my_data()
from public;
grant execute on function
  api.choose_viewing_time(uuid, timestamptz), api.propose_viewing_times(uuid, timestamptz[], text),
  api.change_viewing(uuid, int, timestamptz, text), api.record_attendance(uuid, text, text),
  api.owner_site_access(), api.owner_set_site_access(uuid, text, text, smallint[], time, time, date),
  api.owner_stop_site_access(uuid, boolean), api.lead_viewings(uuid), api.export_my_data()
to authenticated;
