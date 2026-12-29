-- Module 2.7: requests, the acknowledgment and protection
-- (BR-13, 14, 16, 21, 47 to 51, 62, 64; decisions D-09, D-21, D-38, D-39, D-41, D-45).

-- ---------------------------------------------------------------- tables

-- Why a request was lost (D-39). Proposed codes, waiting for the owner's own words.
create table app.close_reasons (
  code text primary key check (code ~ '^[a-z_]+$'),
  position int not null
);
insert into app.close_reasons (code, position) values ('no_answer', 1), ('price', 2),
  ('not_suitable', 3), ('found_elsewhere', 4), ('not_serious', 5), ('duplicate', 6), ('other', 7);

-- What a person is looking for, when they did not ask about one listing (RQ).
create table app.requests (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('RQ'),
  operation text not null check (operation in ('sale', 'rent')),
  segment text not null check (segment in ('industrial', 'commercial')),
  types text[] not null default '{}',
  areas uuid[] not null default '{}',
  min_area_m2 numeric(12, 2) check (min_area_m2 > 0),
  max_area_m2 numeric(12, 2) check (max_area_m2 > 0),
  budget_piastres bigint check (budget_piastres between 1 and 9000000000000000),
  activity text check (length(activity) between 1 and 200),
  start_text text check (length(start_text) between 1 and 100),
  created_at timestamptz not null default now()
);

-- One line of the inbox (LD): a person we are working for. It has a listing when they asked about
-- one, and a request when they described what they want.
create table app.leads (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('LD'),
  contact_id uuid not null references app.contacts (id),
  listing_id uuid references app.listings (id),
  property_id uuid references app.properties (id),
  request_id uuid unique references app.requests (id),
  area_id uuid references app.areas (id),
  -- The name as typed this time. A public form never renames a person we know.
  given_name text not null check (length(given_name) between 2 and 120),
  source text not null check (source in ('website', 'phone', 'whatsapp', 'walk_in')),
  -- D-09: a request is kept even before anyone proved the number.
  phone_verified_at timestamptz,
  stage text not null default 'new' check (stage in ('new', 'contacted', 'qualified', 'viewing_set',
    'viewed', 'negotiating', 'deal', 'closed')),
  close_reason text references app.close_reasons (code),
  assignee_id uuid references app.staff (id),
  next_follow_up_on date,
  version int not null default 1,
  created_by uuid references app.staff (id),
  created_at timestamptz not null default now(),
  check ((listing_id is null) = (property_id is null)),
  check (listing_id is not null or request_id is not null),
  check ((stage = 'closed') = (close_reason is not null))
);
create index leads_assignee on app.leads (assignee_id, stage);
create index leads_area on app.leads (area_id, stage);
create index leads_contact on app.leads (contact_id);
create index leads_listing on app.leads (listing_id);
create index leads_property on app.leads (property_id);

create table app.lead_activities (
  id bigint generated always as identity primary key,
  lead_id uuid not null references app.leads (id),
  kind text not null check (kind in ('call', 'whatsapp', 'visit', 'note', 'stage', 'assigned', 'repeat')),
  body text check (length(body) between 1 and 1000),
  staff_id uuid references app.staff (id),
  at timestamptz not null default now()
);
create index lead_activities_lead on app.lead_activities (lead_id, id);
create index lead_activities_staff on app.lead_activities (staff_id);
select app.make_insert_only('app.lead_activities');

-- BR-38, BR-48: what the person was shown, never changed. Completion is a new row.
create table app.acknowledgments (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('ACK'),
  lead_id uuid not null references app.leads (id),
  state text not null check (state in ('pending', 'completed')),
  pending_id uuid references app.acknowledgments (id),
  body text not null,
  -- The figures inside the text, so that nobody has to read them out of it.
  shown jsonb not null,
  phone text not null,
  method text check (method in ('whatsapp_reply', 'paper', 'staff_whatsapp', 'coordinator_phone')),
  note text check (length(note) between 3 and 500),
  message_id uuid references app.messages (id),
  staff_id uuid references app.staff (id),
  at timestamptz not null default now(),
  check ((state = 'completed') = (pending_id is not null and method is not null))
);
create index acknowledgments_lead on app.acknowledgments (lead_id);
create index acknowledgments_message on app.acknowledgments (message_id);
create unique index acknowledgments_once on app.acknowledgments (pending_id);
select app.make_insert_only('app.acknowledgments');

-- BR-13, BR-14: the whole property, per person.
create table app.protections (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references app.contacts (id),
  property_id uuid not null references app.properties (id),
  lead_id uuid not null references app.leads (id),
  starts_at timestamptz not null default now(),
  months int not null check (months > 0),
  provisional_until timestamptz not null,
  ends_at timestamptz not null,
  state text not null check (state in ('provisional', 'active', 'lapsed', 'expired', 'removed'))
);
create unique index protections_one_live on app.protections (contact_id, property_id)
  where state in ('provisional', 'active');
create index protections_lead on app.protections (lead_id);
create index protections_property on app.protections (property_id);

-- BR-51.
create table app.prior_knowledge_claims (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null unique references app.leads (id),
  statement text not null check (length(statement) between 3 and 500),
  state text not null default 'pending' check (state in ('pending', 'accepted', 'refused')),
  reason text check (length(reason) between 3 and 500),
  decided_by uuid references app.staff (id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

-- Public forms: the same key is answered once, and nobody may send without end.
create table app.public_submissions (
  key uuid primary key,
  phone_e164 text not null,
  device_hash text not null,
  ip_hash text not null,
  at timestamptz not null default now()
);
create index public_submissions_phone on app.public_submissions (phone_e164, at);
create index public_submissions_device on app.public_submissions (device_hash, at);
create index public_submissions_ip on app.public_submissions (ip_hash, at);

do $$
declare t text;
begin
  foreach t in array array['close_reasons', 'requests', 'leads', 'lead_activities', 'acknowledgments',
    'protections', 'prior_knowledge_claims', 'public_submissions'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

insert into app.message_types (code, audience, channels, valid_for, requested, params) values
  ('ack_disclosure', 'seeker', '{whatsapp}', '7 days', true, '{property,commission,example}');

-- ---------------------------------------------------------------- the disclosure (BR-47, BR-53)

create function app.pounds(p_piastres numeric) returns text
language sql immutable set search_path = '' as $$
  select rtrim(to_char(p_piastres / 100, 'FM999,999,999,999,990.99'), '.')
$$;

-- What the person is shown before they agree, for one published listing. Null while something that
-- it needs is missing: the tax treatment (D-04) or the reviewed wording.
create function app.disclosure(p_listing uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  l app.listings;
  s app.scopes;
  p app.policy_versions := app.current_policy();
  c app.content_versions;
  v_rate numeric;
  v_base bigint;
  v_vat_rate numeric := (p.values ->> 'vat_rate')::numeric;
  v_mode text := p.values ->> 'vat_mode';
  v_commission numeric;
  v_vat numeric;
  v_total numeric;
  v_rate_line text;
  v_vat_line text;
  v_body text;
begin
  select * into l from app.listings where id = p_listing and state = 'published';
  select * into c from app.content_versions where id = app.current_content('ack');
  if l.id is null or c.id is null or v_vat_rate is null then return null; end if;
  select * into s from app.scopes where id = l.scope_id;
  v_base := l.price_piastres;
  v_rate := (p.values ->> case s.operation when 'sale' then 'sale_rate' else 'rent_months' end)::numeric;
  -- Half up, to one piastre.
  v_commission := round(v_base * v_rate);
  if v_mode = 'added' then
    v_vat := round(v_commission * v_vat_rate);
    v_total := v_commission + v_vat;
  else
    v_total := v_commission;
    v_vat := v_total - round(v_total / (1 + v_vat_rate));
    v_commission := v_total - v_vat;
  end if;
  v_rate_line := case s.operation
    when 'sale' then format('العمولة %s%% من قيمة العقد النهائية', trim_scale(v_rate * 100))
    else format('العمولة إيجار %s شهر، مرة واحدة', trim_scale(v_rate)) end;
  v_vat_line := format(case v_mode when 'added' then 'ضريبة القيمة المضافة %s%% تتضاف على العمولة'
    else 'العمولة شاملة ضريبة القيمة المضافة %s%%' end, trim_scale(v_vat_rate * 100));
  v_body := concat_ws(e'\n', c.body_ar, v_rate_line, v_vat_line,
    'اللي بيدفع: أنت، لو الصفقة تمت', 'الدفع بعد توقيع العقد وأول دفعة',
    format('مثال على سعر الإعلان %s جنيه: الإجمالي %s جنيه', app.pounds(v_base), app.pounds(v_total)));
  return jsonb_build_object('operation', s.operation, 'rate', v_rate::text, 'rateLine', v_rate_line,
    'vatLine', v_vat_line, 'base', v_base::text, 'commission', v_commission::text, 'vat', v_vat::text,
    'total', v_total::text, 'statement', c.body_ar, 'body', v_body,
    'policyVersion', p.version_no, 'contentVersion', c.version_no,
    -- The submit sends this back, so that nobody agrees to other figures than those they read.
    'hash', encode(sha256(convert_to(v_body, 'UTF8')), 'hex'));
end $$;

-- What the public page says a deal costs. Only the figures a client pays, from the policy in force.
create function api.public_terms() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('saleRate', p.values ->> 'sale_rate', 'rentMonths', p.values ->> 'rent_months',
    'vatRate', p.values ->> 'vat_rate', 'vatMode', p.values ->> 'vat_mode')
  from app.current_policy() p where p.version_no is not null
$$;
grant execute on function api.public_terms() to anon, authenticated;

create function api.listing_disclosure(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select app.disclosure(l.id) from app.listings l where l.slug = p_slug
$$;
grant execute on function api.listing_disclosure(text) to anon, authenticated;

-- ---------------------------------------------------------------- protection

-- Time decides, whether or not a job has run yet. Every command that reads protections calls this.
create function app.expire_protections() returns void
language sql set search_path = '' as $$
  update app.protections set state = case state when 'provisional' then 'lapsed' else 'expired' end
  where (state = 'provisional' and provisional_until <= now())
    or (state = 'active' and ends_at <= now())
$$;

create function api.sweep_protections() returns void
language sql security definer set search_path = '' as $$
  select app.expire_protections();
  delete from app.public_submissions where at < now() - interval '2 days';
$$;
grant execute on function api.sweep_protections() to service_role;

-- Starts a protection unless this person already has one on this property.
create function app.protect(p_contact uuid, p_property uuid, p_lead uuid, p_state text,
  p_starts timestamptz default now()) returns void
language plpgsql set search_path = '' as $$
declare v_policy jsonb := (app.current_policy()).values;
begin
  perform app.expire_protections();
  insert into app.protections
    (contact_id, property_id, lead_id, starts_at, months, provisional_until, ends_at, state)
  values (p_contact, p_property, p_lead, p_starts, (v_policy ->> 'protection_months')::int,
    p_starts + make_interval(days => (v_policy ->> 'provisional_days')::int),
    p_starts + make_interval(months => (v_policy ->> 'protection_months')::int), p_state)
  on conflict (contact_id, property_id) where state in ('provisional', 'active') do nothing;
end $$;

-- The one way an acknowledgment is completed, whatever proved it.
create function app.complete_ack(p_pending uuid, p_method text, p_note text, p_staff uuid)
returns boolean language plpgsql set search_path = '' as $$
declare
  a app.acknowledgments;
  l app.leads;
  v_id uuid;
begin
  select * into a from app.acknowledgments where id = p_pending and state = 'pending';
  if a.id is null then return false; end if;
  select * into l from app.leads where id = a.lead_id for update;
  insert into app.acknowledgments
    (lead_id, state, pending_id, body, shown, phone, method, note, message_id, staff_id)
  values (a.lead_id, 'completed', a.id, a.body, a.shown, a.phone, p_method, p_note, a.message_id, p_staff)
  on conflict (pending_id) do nothing returning id into v_id;
  if v_id is null then return false; end if;
  -- An accepted claim of prior knowledge leaves nothing to protect (BR-51).
  if not exists (select 1 from app.prior_knowledge_claims c where c.lead_id = l.id and c.state = 'accepted')
  then
    perform app.expire_protections();
    update app.protections set state = 'active'
      where contact_id = l.contact_id and property_id = l.property_id and state = 'provisional';
    -- Completed after the seven days: the protection starts again from now (D-54).
    if not found then perform app.protect(l.contact_id, l.property_id, l.id, 'active'); end if;
  end if;
  update app.leads set phone_verified_at = coalesce(phone_verified_at,
      case when p_method = 'whatsapp_reply' then now() end), version = version + 1 where id = l.id;
  if l.assignee_id is not null then
    perform app.notify(array[l.assignee_id], 'ack.completed', 'lead', l.id::text);
  end if;
  return true;
end $$;

-- Writes what was shown and asks for the reply. The request stands even when nothing can be sent.
create function app.open_ack(p_lead uuid, p_shown jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  l app.leads;
  v_phone text;
  v_message uuid;
begin
  select * into l from app.leads where id = p_lead;
  select phone_e164 into v_phone from app.contacts where id = l.contact_id;
  v_message := app.queue_message('ack_disclosure', 'whatsapp', v_phone, 'public',
    jsonb_build_object(
      'property', (select t.name_ar || ' في ' || ar.name_ar from app.properties p
        join app.property_types t on t.id = p.type_id join app.areas ar on ar.id = p.area_id
        where p.id = l.property_id),
      'commission', (p_shown ->> 'rateLine') || '، ' || (p_shown ->> 'vatLine'),
      'example', app.pounds((p_shown ->> 'total')::numeric) || ' جنيه'),
    l.contact_id, 'lead', l.id::text);
  insert into app.acknowledgments (lead_id, state, body, shown, phone, message_id)
    values (p_lead, 'pending', p_shown ->> 'body', p_shown - 'body' - 'statement' - 'hash', v_phone, v_message);
end $$;

-- ---------------------------------------------------------------- answers by WhatsApp

-- "موافق" counts only from the same number and for that exact message (BR-50). "ابدأ" undoes a
-- stop, and only the person can send it (D-45).
create function app.read_reply() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_word text := translate(lower(btrim(coalesce(new.body, ''), E' .!\n')), 'إأآ', 'ااا');
  a app.acknowledgments;
  m app.messages;
begin
  if v_word in ('ابدا', 'start') and new.sender is not null then
    delete from app.message_stops where recipient = new.sender;
    return null;
  end if;
  if v_word <> 'موافق' then return null; end if;
  select * into m from app.messages where id = new.message_id and type = 'ack_disclosure';
  if m.id is not null and (new.sender is null or new.sender = m.recipient) then
    select * into a from app.acknowledgments where message_id = m.id and state = 'pending';
    -- Meta can hide the number. The quoted message still names the person only if it is theirs.
    if new.sender is not null and a.id is not null
       and app.complete_ack(a.id, 'whatsapp_reply', null, null) then
      return null;
    end if;
    if new.sender is not null then return null; end if;
  end if;
  -- A bare word could answer anything, so a person has to look.
  if exists (select 1 from app.acknowledgments p join app.leads l on l.id = p.lead_id
    where p.state = 'pending' and p.phone = coalesce(new.sender, m.recipient)
      and not exists (select 1 from app.acknowledgments c where c.pending_id = p.id)) then
    perform app.notify(app.staff_with('ack.complete'), 'ack.reply_unmatched', 'lead',
      (select p.lead_id::text from app.acknowledgments p
        where p.state = 'pending' and p.phone = coalesce(new.sender, m.recipient)
        order by p.at desc limit 1));
  end if;
  return null;
end $$;
create trigger message_replies_read after insert on app.message_replies
  for each row execute function app.read_reply();

-- ---------------------------------------------------------------- taking a request in

-- The person with the fewest open requests among those who cover the area (spec 1.3).
create function app.pick_assignee(p_area uuid) returns uuid
language sql stable set search_path = '' as $$
  select s.id from app.staff s
    join app.staff_roles r on r.staff_id = s.id and r.role = 'sales'
    join app.staff_areas a on a.staff_id = s.id and a.area_id = p_area
  where s.active
  order by (select count(*) from app.leads l where l.assignee_id = s.id
    and l.stage not in ('deal', 'closed')), s.created_at
  limit 1
$$;

create function app.announce_lead(p_lead uuid) returns void
language plpgsql set search_path = '' as $$
declare l app.leads;
begin
  select * into l from app.leads where id = p_lead;
  if l.assignee_id is not null then
    perform app.notify(array[l.assignee_id], 'lead.assigned', 'lead', l.id::text);
  else
    perform app.notify(app.staff_with('lead.assign', l.area_id), 'lead.unassigned', 'lead', l.id::text);
  end if;
end $$;

-- A known number keeps its name. A new one gets the name it gave.
create function app.contact_for(p_phone text, p_name text) returns uuid
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('app.contact:' || p_phone, 0));
  select id into v_id from app.contacts where phone_e164 = p_phone and anonymised_at is null;
  if v_id is null then
    insert into app.contacts (phone_e164, name) values (p_phone, p_name) returning id into v_id;
  end if;
  return v_id;
end $$;

-- Shared by the public forms. Returns a refusal, 'repeat' for a key already answered, or null.
create function app.accept_submission(p_data jsonb) returns text
language plpgsql set search_path = '' as $$
declare
  v_policy jsonb := (app.current_policy()).values;
  v_hour timestamptz := now() - interval '1 hour';
begin
  -- One at a time, so that parallel requests cannot all pass the same count.
  perform pg_advisory_xact_lock(hashtextextended('app.public_submissions', 0));
  if exists (select 1 from app.public_submissions where key = (p_data ->> 'key')::uuid) then
    return 'repeat';
  end if;
  if p_data ->> 'privacyVersionId' is null
     or (p_data ->> 'privacyVersionId')::uuid is distinct from app.current_content('privacy') then
    return 'PRIVACY_CONSENT_REQUIRED';
  end if;
  if (select count(*) from app.public_submissions where phone_e164 = p_data ->> 'phone' and at > v_hour) >= 5
     or (select count(*) from app.public_submissions where device_hash = p_data ->> 'deviceHash'
       and at > v_hour) >= (v_policy ->> 'otp_per_device_hour')::int
     or (select count(*) from app.public_submissions where ip_hash = p_data ->> 'ipHash'
       and at > v_hour) >= (v_policy ->> 'otp_per_ip_hour')::int then
    return 'RATE_LIMITED';
  end if;
  insert into app.public_submissions (key, phone_e164, device_hash, ip_hash)
    values ((p_data ->> 'key')::uuid, p_data ->> 'phone', p_data ->> 'deviceHash', p_data ->> 'ipHash');
  return null;
end $$;

-- A lead about one listing, with its protection and, if the person said so, their claim.
-- The answer never says whether the number was known.
create function app.open_listing_lead(p_listing uuid, p_data jsonb, p_source text, p_staff uuid)
returns uuid language plpgsql set search_path = '' as $$
declare
  l app.listings;
  v_contact uuid;
  v_area uuid;
  v_id uuid;
begin
  select * into l from app.listings where id = p_listing;
  select area_id into v_area from app.properties where id = l.property_id;
  v_contact := app.contact_for(p_data ->> 'phone', p_data ->> 'name');
  -- The same person asking again about the same property continues the same request.
  select id into v_id from app.leads where contact_id = v_contact and property_id = l.property_id
    and stage <> 'closed' order by created_at limit 1;
  if v_id is not null then
    insert into app.lead_activities (lead_id, kind, staff_id) values (v_id, 'repeat', p_staff);
    return v_id;
  end if;
  insert into app.leads (contact_id, listing_id, property_id, area_id, given_name, source,
      assignee_id, created_by)
    values (v_contact, l.id, l.property_id, v_area, p_data ->> 'name', p_source,
      app.pick_assignee(v_area), p_staff) returning id into v_id;
  if p_data ->> 'priorKnowledge' is not null then
    insert into app.prior_knowledge_claims (lead_id, statement) values (v_id, p_data ->> 'priorKnowledge');
    perform app.notify(app.staff_with('protection.decide'), 'prior.claimed', 'lead', v_id::text);
  end if;
  perform app.protect(v_contact, l.property_id, v_id, 'provisional');
  perform app.announce_lead(v_id);
  return v_id;
end $$;

-- For the server only: it normalised the number and hashed where the request came from.
create function api.submit_viewing_request(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l app.listings;
  v_shown jsonb;
  v_code text;
  v_id uuid;
begin
  select * into l from app.listings where slug = p_data ->> 'slug' for share;
  if l.id is null or l.state <> 'published' then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;
  v_shown := app.disclosure(l.id);
  if v_shown is null then return jsonb_build_object('ok', false, 'code', 'UNAVAILABLE'); end if;
  if v_shown ->> 'hash' is distinct from p_data ->> 'disclosureHash' then
    return jsonb_build_object('ok', false, 'code', 'DISCLOSURE_CHANGED');
  end if;
  v_code := app.accept_submission(p_data);
  if v_code = 'repeat' then return jsonb_build_object('ok', true); end if;
  if v_code is not null then return jsonb_build_object('ok', false, 'code', v_code); end if;
  v_id := app.open_listing_lead(l.id, p_data, 'website', null);
  insert into app.privacy_consents (contact_id, content_version_id, purpose, channel)
    select contact_id, (p_data ->> 'privacyVersionId')::uuid, 'service', 'web' from app.leads where id = v_id;
  -- One question per request: a repeat does not send again while one is waiting.
  if not exists (select 1 from app.acknowledgments a where a.lead_id = v_id) then
    perform app.open_ack(v_id, v_shown);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create function app.open_general_lead(p_data jsonb, p_source text, p_staff uuid) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_request uuid;
  v_areas uuid[];
  v_types text[];
  v_id uuid;
begin
  select coalesce(array_agg(a.id), '{}') into v_areas from app.areas a
    where a.code in (select jsonb_array_elements_text(coalesce(p_data -> 'areas', '[]')));
  select coalesce(array_agg(t.code), '{}') into v_types from app.property_types t
    where t.code in (select jsonb_array_elements_text(coalesce(p_data -> 'types', '[]')));
  insert into app.requests (operation, segment, types, areas, min_area_m2, max_area_m2,
      budget_piastres, activity, start_text)
    values (p_data ->> 'operation', p_data ->> 'segment', v_types, v_areas,
      (p_data ->> 'minArea')::numeric, (p_data ->> 'maxArea')::numeric, (p_data ->> 'budget')::bigint,
      p_data ->> 'activity', p_data ->> 'start') returning id into v_request;
  insert into app.leads (contact_id, request_id, area_id, given_name, source, assignee_id, created_by)
    values (app.contact_for(p_data ->> 'phone', p_data ->> 'name'), v_request, v_areas[1],
      p_data ->> 'name', p_source, app.pick_assignee(v_areas[1]), p_staff) returning id into v_id;
  perform app.announce_lead(v_id);
  return v_id;
end $$;

create function api.submit_request(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := app.accept_submission(p_data);
  v_id uuid;
begin
  if v_code = 'repeat' then return jsonb_build_object('ok', true); end if;
  if v_code is not null then return jsonb_build_object('ok', false, 'code', v_code); end if;
  v_id := app.open_general_lead(p_data, 'website', null);
  insert into app.privacy_consents (contact_id, content_version_id, purpose, channel)
    select contact_id, (p_data ->> 'privacyVersionId')::uuid, 'service', 'web' from app.leads where id = v_id;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function api.submit_viewing_request(jsonb), api.submit_request(jsonb) to service_role;

-- ---------------------------------------------------------------- the team

create function app.may_see_lead(p_permission text, l app.leads) returns boolean
language sql stable set search_path = '' as $$
  select case authz.permission_scope(p_permission)
    when 'all' then true
    when 'area' then l.assignee_id = authz.staff_id() or coalesce(authz.in_area(l.area_id), false)
    else false end
$$;

create function app.ack_state(p_lead uuid) returns text
language sql stable set search_path = '' as $$
  select case
    when bool_or(a.state = 'completed') then 'completed'
    when bool_or(a.state = 'pending') then 'pending' end
  from app.acknowledgments a where a.lead_id = p_lead
$$;

create function app.lead_row(l app.leads) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', l.id, 'refNo', coalesce(r.ref_no, l.ref_no),
    'kind', case when l.listing_id is null then 'request' else 'listing' end,
    'name', l.given_name, 'phone', c.phone_e164, 'source', l.source, 'stage', l.stage,
    'areaName', a.name_ar, 'segment', coalesce(r.segment, t.segment),
    'operation', coalesce(r.operation, s.operation),
    'assigneeId', l.assignee_id, 'assignee', ac.name, 'nextFollowUp', l.next_follow_up_on,
    'ack', app.ack_state(l.id), 'createdAt', l.created_at,
    'lastContactAt', (select max(x.at) from app.lead_activities x
      where x.lead_id = l.id and x.kind in ('call', 'whatsapp', 'visit')))
  from app.contacts c
  left join app.areas a on a.id = l.area_id
  left join app.requests r on r.id = l.request_id
  left join app.listings li on li.id = l.listing_id
  left join app.scopes s on s.id = li.scope_id
  left join app.properties p on p.id = l.property_id
  left join app.property_types t on t.id = p.type_id
  left join app.staff st on st.id = l.assignee_id
  left join app.accounts sa on sa.id = st.account_id
  left join app.contacts ac on ac.id = sa.contact_id
  where c.id = l.contact_id
$$;

create function api.list_leads(
  p_open boolean default true, p_mine boolean default false, p_page int default 1, p_size int default 25)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not authz.has_permission('lead.read') then
    return app.refuse('FORBIDDEN', 'lead.list', 'lead', null);
  end if;
  with found as (
    select l.id, l.created_at from app.leads l
    where app.may_see_lead('lead.read', l)
      and (l.stage not in ('deal', 'closed')) = p_open
      and (not p_mine or l.assignee_id = authz.staff_id()))
  select jsonb_build_object('ok', true, 'total', (select count(*) from found),
    'leads', coalesce((select jsonb_agg(app.lead_row(l) order by x.created_at desc, x.id) from (
      select * from found order by created_at desc, id
      limit least(greatest(p_size, 1), 100)
      offset (greatest(p_page, 1) - 1) * least(greatest(p_size, 1), 100)) x
      join app.leads l on l.id = x.id), '[]'))
    into v_result;
  perform app.write_audit('lead.list', 'lead', null);
  return v_result;
end $$;

create function api.read_lead(p_lead uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l app.leads;
begin
  select * into l from app.leads where id = p_lead;
  if not authz.has_permission('lead.read') then
    return app.refuse('FORBIDDEN', 'lead.read', 'lead', p_lead::text);
  end if;
  if l.id is null or not app.may_see_lead('lead.read', l) then
    return app.refuse('NOT_FOUND', 'lead.read', 'lead', p_lead::text);
  end if;
  perform app.expire_protections();
  perform app.write_audit('lead.read', 'lead', p_lead::text);
  return app.lead_row(l) || jsonb_build_object(
    'ok', true, 'version', l.version, 'closeReason', l.close_reason, 'verifiedAt', l.phone_verified_at,
    'knownName', (select name from app.contacts where id = l.contact_id),
    'listing', (select app.public_view(l.listing_id) where l.listing_id is not null),
    'request', (select jsonb_build_object(
        'types', (select coalesce(jsonb_agg(t.name_ar), '[]') from app.property_types t where t.code = any (r.types)),
        'areas', (select coalesce(jsonb_agg(a.name_ar), '[]') from app.areas a where a.id = any (r.areas)),
        'minArea', r.min_area_m2, 'maxArea', r.max_area_m2, 'budget', r.budget_piastres::text,
        'activity', r.activity, 'start', r.start_text)
      from app.requests r where r.id = l.request_id),
    'acknowledgment', (select jsonb_build_object('refNo', a.ref_no, 'state', a.state, 'body', a.body,
        'method', a.method, 'note', a.note, 'at', a.at,
        'message', (select m.state from app.messages m where m.id = a.message_id))
      from app.acknowledgments a where a.lead_id = l.id order by (a.state = 'completed') desc, a.at desc limit 1),
    'protection', (select jsonb_build_object('state', p.state, 'startsAt', p.starts_at,
        'endsAt', p.ends_at, 'provisionalUntil', p.provisional_until)
      from app.protections p where p.contact_id = l.contact_id and p.property_id = l.property_id
      order by p.starts_at desc limit 1),
    'priorKnowledge', (select jsonb_build_object('statement', k.statement, 'state', k.state, 'reason', k.reason)
      from app.prior_knowledge_claims k where k.lead_id = l.id),
    'activities', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind,
        'body', x.body, 'at', x.at, 'by', c.name) order by x.id desc), '[]')
      from app.lead_activities x
      left join app.staff st on st.id = x.staff_id
      left join app.accounts ac on ac.id = st.account_id
      left join app.contacts c on c.id = ac.contact_id
      where x.lead_id = l.id),
    'can', jsonb_build_object(
      'write', app.may_see_lead('lead.write', l) and l.stage not in ('deal', 'closed'),
      'qualify', authz.has_permission('lead.qualify') and l.stage = 'contacted',
      'assign', authz.has_permission('lead.assign') and l.stage not in ('deal', 'closed'),
      'completeAck', authz.has_permission('ack.complete') and coalesce(app.ack_state(l.id) = 'pending', false),
      'sendAck', authz.has_permission('ack.complete') and l.listing_id is not null
        and coalesce(app.ack_state(l.id), '') <> 'completed' and app.disclosure(l.listing_id) is not null,
      'decideClaim', authz.has_permission('protection.decide')),
    'closeReasons', (select jsonb_agg(code order by position) from app.close_reasons));
end $$;

-- The shared start of every command on one request. Returns a refusal, or null with the row locked.
create function app.refuse_lead_command(p_action text, p_lead uuid, p_permission text) returns jsonb
language plpgsql set search_path = '' as $$
declare l app.leads;
begin
  if not authz.has_permission(p_permission) then
    return app.refuse('FORBIDDEN', p_action, 'lead', p_lead::text);
  end if;
  select * into l from app.leads where id = p_lead for update;
  if l.id is null or not app.may_see_lead('lead.read', l) then
    return app.refuse('NOT_FOUND', p_action, 'lead', p_lead::text);
  end if;
  if l.stage in ('deal', 'closed') then
    return app.refuse('LEAD_CLOSED', p_action, 'lead', p_lead::text);
  end if;
  return null;
end $$;

create function api.log_lead_activity(p_lead uuid, p_kind text, p_body text, p_follow_up date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_refusal jsonb := app.refuse_lead_command('lead.activity', p_lead, 'lead.write');
begin
  if v_refusal is not null then return v_refusal; end if;
  if p_kind not in ('call', 'whatsapp', 'visit', 'note') then
    return app.refuse('VALIDATION_FAILED', 'lead.activity', 'lead', p_lead::text);
  end if;
  insert into app.lead_activities (lead_id, kind, body, staff_id)
    values (p_lead, p_kind, p_body, authz.staff_id());
  -- D-38: a call or a note moves nothing, except that a new request is now contacted.
  update app.leads set next_follow_up_on = p_follow_up, version = version + 1,
    stage = case when stage = 'new' and p_kind <> 'note' then 'contacted' else stage end
    where id = p_lead;
  perform app.write_audit('lead.activity', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', p_lead);
end $$;

-- Viewings, attendance and deals move a request further, each from its own module.
create function api.qualify_lead(p_lead uuid, p_version int, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_lead_command('lead.qualify', p_lead, 'lead.qualify');
  l app.leads;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into l from app.leads where id = p_lead;
  if l.version <> p_version then return app.refuse('STALE_VERSION', 'lead.qualify', 'lead', p_lead::text); end if;
  if l.stage <> 'contacted' then
    return app.refuse('LEAD_WRONG_STAGE', 'lead.qualify', 'lead', p_lead::text);
  end if;
  update app.leads set stage = 'qualified', version = version + 1 where id = p_lead;
  insert into app.lead_activities (lead_id, kind, body, staff_id)
    values (p_lead, 'stage', p_note, authz.staff_id());
  perform app.write_audit('lead.qualify', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', p_lead);
end $$;

create function api.close_lead(p_lead uuid, p_version int, p_reason text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_refusal jsonb := app.refuse_lead_command('lead.close', p_lead, 'lead.write');
begin
  if v_refusal is not null then return v_refusal; end if;
  if not exists (select 1 from app.close_reasons where code = p_reason) then
    return app.refuse('VALIDATION_FAILED', 'lead.close', 'lead', p_lead::text);
  end if;
  update app.leads set stage = 'closed', close_reason = p_reason, next_follow_up_on = null,
    version = version + 1 where id = p_lead and version = p_version;
  if not found then return app.refuse('STALE_VERSION', 'lead.close', 'lead', p_lead::text); end if;
  insert into app.lead_activities (lead_id, kind, body, staff_id)
    values (p_lead, 'stage', p_note, authz.staff_id());
  perform app.write_audit('lead.close', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', p_lead);
end $$;

-- Who may be given a request.
create function app.takes_leads(p_staff uuid) returns boolean
language sql stable set search_path = '' as $$
  select p_staff = any (select s.id from app.staff s join app.staff_roles r on r.staff_id = s.id
    join app.role_permissions p on p.role = r.role where s.active and p.permission = 'lead.write')
$$;

create function api.lead_assignees() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', c.name) order by c.name), '[]')
  from app.staff s join app.accounts a on a.id = s.account_id join app.contacts c on c.id = a.contact_id
  where app.takes_leads(s.id)
    and (authz.has_permission('lead.assign') or authz.has_permission('staff.manage'))
$$;

create function api.assign_lead(p_lead uuid, p_staff uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_refusal jsonb := app.refuse_lead_command('lead.assign', p_lead, 'lead.assign');
begin
  if v_refusal is not null then return v_refusal; end if;
  if not app.takes_leads(p_staff) then
    return app.refuse('VALIDATION_FAILED', 'lead.assign', 'lead', p_lead::text);
  end if;
  update app.leads set assignee_id = p_staff, version = version + 1 where id = p_lead;
  insert into app.lead_activities (lead_id, kind, staff_id) values (p_lead, 'assigned', authz.staff_id());
  perform app.notify(array[p_staff], 'lead.assigned', 'lead', p_lead::text);
  perform app.write_audit('lead.assign', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', p_lead);
end $$;

-- A request that came by phone or in person. The privacy text was read out to them (BR-64).
create function api.create_lead(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_listing uuid;
  v_id uuid;
begin
  if not authz.has_permission('lead.write') then
    return app.refuse('FORBIDDEN', 'lead.create', 'lead', null);
  end if;
  if p_data ->> 'informed' is distinct from 'true' then
    return app.refuse('PRIVACY_CONSENT_REQUIRED', 'lead.create', 'lead', null);
  end if;
  if p_data ->> 'listingRef' is not null then
    select id into v_listing from app.listings
      where ref_no = p_data ->> 'listingRef' and state = 'published' for share;
    if v_listing is null then return app.refuse('NOT_FOUND', 'lead.create', 'lead', null); end if;
    v_id := app.open_listing_lead(v_listing, p_data, p_data ->> 'source', authz.staff_id());
  else
    v_id := app.open_general_lead(p_data, p_data ->> 'source', authz.staff_id());
  end if;
  -- Whoever takes the call keeps it, if they may work on requests in an area.
  if authz.permission_scope('lead.write') = 'area' then
    update app.leads set assignee_id = authz.staff_id() where id = v_id and assignee_id is distinct from authz.staff_id();
  end if;
  perform app.write_audit('lead.create', 'lead', v_id::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function api.send_acknowledgment(p_lead uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_lead_command('ack.send', p_lead, 'ack.complete');
  l app.leads;
  v_shown jsonb;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into l from app.leads where id = p_lead;
  v_shown := app.disclosure(l.listing_id);
  if v_shown is null or app.ack_state(p_lead) = 'completed' then
    return app.refuse('UNAVAILABLE', 'ack.send', 'lead', p_lead::text);
  end if;
  perform app.open_ack(p_lead, v_shown);
  perform app.write_audit('ack.send', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', p_lead);
end $$;

-- BR-16, BR-50: the coordinator completes it, and says what they hold as proof.
create function api.complete_acknowledgment(p_lead uuid, p_method text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_lead_command('ack.complete', p_lead, 'ack.complete');
  v_pending uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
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

create function api.decide_prior_knowledge(p_lead uuid, p_accept boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_lead_command('prior.decide', p_lead, 'protection.decide');
  l app.leads;
begin
  if v_refusal is not null then return v_refusal; end if;
  update app.prior_knowledge_claims set state = case when p_accept then 'accepted' else 'refused' end,
    reason = p_reason, decided_by = authz.staff_id(), decided_at = now()
    where lead_id = p_lead and state = 'pending';
  if not found then return app.refuse('NOT_FOUND', 'prior.decide', 'lead', p_lead::text); end if;
  if p_accept then
    select * into l from app.leads where id = p_lead;
    update app.protections set state = 'removed' where contact_id = l.contact_id
      and property_id = l.property_id and state in ('provisional', 'active');
  end if;
  update app.leads set version = version + 1 where id = p_lead;
  perform app.write_audit('prior.decide', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', p_lead);
end $$;

grant execute on function
  api.list_leads(boolean, boolean, int, int), api.read_lead(uuid),
  api.log_lead_activity(uuid, text, text, date), api.qualify_lead(uuid, int, text),
  api.close_lead(uuid, int, text, text), api.lead_assignees(), api.assign_lead(uuid, uuid),
  api.create_lead(jsonb), api.send_acknowledgment(uuid), api.complete_acknowledgment(uuid, text, text),
  api.decide_prior_knowledge(uuid, boolean, text)
to authenticated;

-- ---------------------------------------------------------------- hand-over (BR-62)

create or replace function app.staff_open_work(p_staff uuid) returns int
language sql stable set search_path = '' as $$
  select count(*)::int from app.leads where assignee_id = p_staff and stage not in ('deal', 'closed')
$$;

create function api.hand_over_work(p_staff uuid, p_to uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_staff_command('staff.hand_over', p_staff);
  v_moved int;
begin
  if v_refusal is not null then return v_refusal; end if;
  if p_to = p_staff or not app.takes_leads(p_to) then
    return app.refuse('VALIDATION_FAILED', 'staff.hand_over', 'staff', p_staff::text);
  end if;
  with moved as (
    update app.leads set assignee_id = p_to, version = version + 1
    where assignee_id = p_staff and stage not in ('deal', 'closed') returning id),
  noted as (
    insert into app.lead_activities (lead_id, kind, staff_id)
    select id, 'assigned', authz.staff_id() from moved returning 1)
  select count(*) into v_moved from noted;
  if v_moved > 0 then
    perform app.notify(array[p_to], 'lead.handed_over', null, null);
  end if;
  perform app.write_audit('staff.hand_over', 'staff', p_staff::text);
  return jsonb_build_object('ok', true, 'id', p_staff, 'moved', v_moved);
end $$;
grant execute on function api.hand_over_work(uuid, uuid) to authenticated;
