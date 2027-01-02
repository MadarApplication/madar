-- Module 4.6: the broker portal (BR-32, 35, 36; D-106, D-108, D-149 to D-154).

-- The owner's yes in the portal is given with a code of its own, sent like a login code (D-149).
alter table app.otp_challenges drop constraint otp_challenges_purpose_check;
alter table app.otp_challenges add constraint otp_challenges_purpose_check
  check (purpose in ('customer_login', 'staff_login', 'representation'));

-- A broker who adds a property asks the owner without a member of staff (D-150).
alter table app.representations alter column staff_id drop not null;

create function app.broker_verified(p_contact uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.accounts a where a.contact_id = p_contact and a.kind = 'external'
    and a.status = 'active' and app.role_verified(a.id, 'broker'))
$$;

-- The owner's latest yes is the one that counts: a later one replaces the broker before. D-108 and
-- D-106: and only while that broker's registration is verified.
create or replace function app.representation_confirmed(p_property uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select r.phone = app.owner_phone(p_property)
      and app.broker_verified(r.broker_contact_id)
    from app.representations r where r.property_id = p_property and r.state = 'confirmed'
    order by r.answered_at desc nulls last, r.created_at desc limit 1), false)
$$;

-- An answer to a request that no member of staff sent reaches the team of the area.
create function app.tell_of_representation() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.notify(app.takes_owner_properties(p.area_id), 'representation.answered', 'property',
    p.id::text) from app.properties p where p.id = new.property_id;
  return null;
end $$;
create trigger representations_answered after update of answered_at on app.representations
  for each row when (new.staff_id is null and new.answered_at is not null)
  execute function app.tell_of_representation();

alter function api.send_representation(uuid, text, text, text) rename to send_representation_any;
alter function api.send_representation_any(uuid, text, text, text) set schema app;
revoke all on function app.send_representation_any(uuid, text, text, text)
  from public, anon, authenticated, service_role;

create function api.send_representation(p_property uuid, p_name text, p_phone text, p_registration text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_consent_command('representation.send', p_property, 'agreement.manage');
begin
  if v_refusal is not null then return v_refusal; end if;
  -- BR-04, D-108. The owner's own number is answered by the check that follows.
  if p_phone is distinct from app.owner_phone(p_property) and not app.broker_verified(
      (select c.id from app.contacts c where c.phone_e164 = p_phone and c.anonymised_at is null)) then
    return app.refuse('BROKER_NOT_VERIFIED', 'representation.send', 'property', p_property::text);
  end if;
  return app.send_representation_any(p_property, p_name, p_phone, p_registration);
end $$;

-- ---------------------------------------------------------------- adding a property

-- What an owner and a broker write when they add: the property, its one part or its parts, and
-- what is offered of it.
create function app.new_submission(p_account uuid, p_source text, p_data jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_id uuid;
  v_component uuid;
begin
  insert into app.properties (type_id, area_id, name, source, added_by_account, buildings)
    select t.id, (p_data ->> 'areaId')::uuid, btrim(p_data ->> 'name'), p_source, p_account,
      (p_data ->> 'buildings')::int
    from app.property_types t where t.code = p_data ->> 'type' returning id into v_id;
  perform app.write_facts(v_id, p_data);
  -- BR-26: one component even when nobody divided the property.
  insert into app.components (property_id, position, name, kind, area_m2, height_m, power_kva,
      loading_doors, frontage_m)
    select v_id, 1, 'العقار كله', 'whole', c.area_m2, c.height_m, c.power_kva, c.loading_doors,
      c.frontage_m
    from jsonb_to_record(p_data -> 'measures') c
      (area_m2 numeric, height_m numeric, power_kva int, loading_doors int, frontage_m numeric)
    returning id into v_component;
  with s as (
    insert into app.scopes (property_id, operation, whole, price_piastres, price_at)
    select v_id, o.operation, true, o.price, now()
    from jsonb_to_recordset(p_data -> 'offers') o (operation text, price bigint) returning id)
  insert into app.scope_components select s.id, v_component, v_id from s;
  -- Nested on purpose: SQL does not promise to stop at the first false condition.
  if jsonb_typeof(p_data -> 'components') = 'array' then
    if not app.write_owner_parts(v_id, p_data -> 'components', p_data -> 'facilities',
        p_data -> 'parts') then
      -- Nothing of it stays: an error here takes the whole command back.
      raise exception 'owner parts do not fit';
    end if;
  end if;
  return v_id;
end $$;

-- A form that cannot be taken: what is missing from it, or null.
create function app.submission_problem(p_data jsonb) returns text
language sql stable set search_path = '' as $$
  select coalesce(case
    when p_data ->> 'ownerName' is null
      or jsonb_array_length(p_data -> 'offers') + coalesce(jsonb_array_length(p_data -> 'parts'), 0) = 0
      or exists (select 1 from jsonb_array_elements(p_data -> 'offers') o where o ->> 'price' is null)
      then 'INVALID_PROPERTY' end, app.property_problem(null, p_data))
$$;

create or replace function api.owner_add_property(p_key uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := app.external_account();
  v_hash text := encode(sha256(convert_to(p_data::text, 'UTF8')), 'hex');
  v_before app.idempotency_keys;
  v_phone text;
  v_data jsonb;
  v_area uuid := (p_data ->> 'areaId')::uuid;
  v_waiting text;
  v_code text;
  v_id uuid;
  v_result jsonb;
begin
  select c.phone_e164 into v_phone from app.accounts a join app.contacts c on c.id = a.contact_id
    where a.id = v_me and a.status = 'active';
  if v_phone is null then return app.refuse('FORBIDDEN', 'owner.property.add', 'property', null); end if;
  -- Two copies of one form wait for each other here, and so do two forms of one person.
  perform pg_advisory_xact_lock(hashtextextended('app.owner_add:' || v_me, 0));
  select * into v_before from app.idempotency_keys where account_id = v_me and key = p_key;
  if found then
    if v_before.request_hash = v_hash then return v_before.response; end if;
    return app.refuse('KEY_REUSED', 'owner.property.add', 'property', null);
  end if;
  -- The number is the session's own, whatever the form says.
  v_data := p_data || jsonb_build_object('ownerPhone', v_phone, 'ownerInformed', true);
  -- D-65, as approved: a number that waits on a referral or an advert is handled by the team.
  v_waiting := app.number_waiting_on(v_phone);
  if v_waiting is not null then
    perform app.notify(app.takes_owner_properties(v_area), 'owner.number_waiting', w.kind,
      w.id::text) from app.prospects w where w.ref_no = v_waiting;
    return app.refuse('OWNER_NUMBER_KNOWN', 'owner.property.add', 'property', null);
  end if;
  -- A cap on what one number can leave waiting (D-137).
  if (select count(*) from app.properties p
      where p.added_by_account = v_me and p.state <> 'verified') >= 5 then
    return app.refuse('RATE_LIMITED', 'owner.property.add', 'property', null);
  end if;
  v_code := app.submission_problem(v_data);
  if v_code is not null then
    return app.refuse(v_code, 'owner.property.add', 'property', null);
  end if;
  v_id := app.new_submission(v_me, 'owner', v_data);
  perform app.write_audit('owner.property.add', 'property', v_id::text,
    p_detail => jsonb_build_object('source', 'owner'));
  perform app.notify(app.takes_owner_properties(v_area), 'property.owner_added', 'property', v_id::text);
  v_result := jsonb_build_object('ok', true, 'id', v_id);
  insert into app.idempotency_keys values (v_me, p_key, v_hash, v_result);
  return v_result;
end $$;

-- Where the asking broker stands with one property: their latest request to its owner.
create function app.my_representation(p_property uuid) returns text
language sql stable set search_path = '' as $$
  select case
      -- A new number, a newer request, or a later yes to another broker ends what was said before.
      when r.phone is distinct from app.owner_phone(p_property) or r.state = 'superseded'
        or exists (select 1 from app.representations o where o.property_id = p_property
          and o.state = 'confirmed' and o.broker_contact_id <> r.broker_contact_id
          and coalesce(o.answered_at, o.created_at) > coalesce(r.answered_at, r.created_at))
        then 'ended'
      when r.state = 'sent' then 'waiting'
      else r.state end
  from app.representations r join app.accounts a on a.contact_id = r.broker_contact_id
  where a.id = app.external_account() and r.property_id = p_property
  order by r.created_at desc limit 1
$$;

-- BR-32, BR-35: a registered broker adds a property of an owner they represent. The owner is asked
-- at once. A number that the team must handle first is answered without saying why, and nothing of
-- it is kept (D-151).
create function api.broker_add_property(p_key uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := app.external_account();
  v_hash text := encode(sha256(convert_to('broker' || p_data::text, 'UTF8')), 'hex');
  v_before app.idempotency_keys;
  v_contact uuid;
  v_phone text;
  v_request app.verification_requests;
  v_owner text := p_data ->> 'ownerPhone';
  v_area uuid := (p_data ->> 'areaId')::uuid;
  v_day timestamptz := now() - interval '1 day';
  v_waiting text;
  v_code text;
  v_id uuid;
  v_message uuid;
  v_result jsonb;
begin
  select a.contact_id, c.phone_e164 into v_contact, v_phone from app.accounts a
    join app.contacts c on c.id = a.contact_id where a.id = v_me and a.status = 'active';
  if v_contact is null or not app.role_verified(v_me, 'broker') then
    return app.refuse('FORBIDDEN', 'broker.property.add', 'property', null);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.owner_add:' || v_me, 0));
  select * into v_before from app.idempotency_keys where account_id = v_me and key = p_key;
  if found then
    if v_before.request_hash = v_hash then return v_before.response; end if;
    return app.refuse('KEY_REUSED', 'broker.property.add', 'property', null);
  end if;
  if v_owner = v_phone then
    return app.refuse('BROKER_IS_OWNER', 'broker.property.add', 'property', null);
  end if;
  -- Each form can make Madar write to a stranger, so what one broker sends in a day is counted.
  -- One the owner refused does not hold a place.
  if (select count(*) from app.properties p
        where p.added_by_account = v_me and p.state <> 'verified'
          and app.my_representation(p.id) is distinct from 'declined') >= 5
     or (select count(*) from app.audit_log l where l.actor_account_id = v_me and l.at > v_day
        and l.action in ('broker.property.add', 'broker.property.held') and l.result = 'ok') >= 5 then
    return app.refuse('RATE_LIMITED', 'broker.property.add', 'property', null);
  end if;
  -- Every fault of the form is answered before the number is looked at. The one exception, a
  -- member of staff's number, is held like the others.
  v_code := app.submission_problem(p_data);
  if v_code is distinct from null and v_code <> 'OWNER_IS_STAFF' then
    return app.refuse(v_code, 'broker.property.add', 'property', null);
  end if;
  -- Written first and taken back if held: then a form that cannot be written fails alike for
  -- every number.
  begin
    v_id := app.new_submission(v_me, 'broker', p_data);
    v_waiting := app.number_waiting_on(v_owner);
    -- One owner is not written to again and again, by one broker or by several.
    if v_waiting is not null or v_code is not null or (select count(*) from app.representations r
        where r.phone = v_owner and r.created_at > v_day) >= 2 then
      raise sqlstate 'MB001';
    end if;
  exception when sqlstate 'MB001' then
    v_id := null;
  end;
  if v_id is null then
    perform app.notify(app.takes_owner_properties(v_area), 'owner.number_waiting', w.kind,
      w.id::text) from app.prospects w where w.ref_no = v_waiting;
    perform app.write_audit('broker.property.held', 'account', v_me::text);
    v_result := jsonb_build_object('ok', true, 'id', null);
    insert into app.idempotency_keys values (v_me, p_key, v_hash, v_result);
    return v_result;
  end if;
  select * into v_request from app.verification_requests
    where id = app.latest_request(v_me, 'broker');
  -- The name and the registration are the ones the papers were checked for, not the form's.
  v_message := app.queue_message('owner_representation', 'whatsapp', v_owner, 'operations',
    jsonb_build_object('broker', v_request.claimed_name, 'property', app.property_label(v_id)),
    (select id from app.contacts where phone_e164 = v_owner and anonymised_at is null),
    'property', v_id::text);
  insert into app.representations (property_id, broker_contact_id, broker_name, registration_no, phone,
      body, message_id)
    values (v_id, v_contact, v_request.claimed_name, v_request.registration_no, v_owner,
      format('%s بيعرض %s على مدار. موافق؟', v_request.claimed_name, app.property_label(v_id)),
      v_message);
  perform app.write_audit('broker.property.add', 'property', v_id::text,
    p_detail => jsonb_build_object('source', 'broker'));
  perform app.notify(app.takes_owner_properties(v_area), 'property.owner_added', 'property', v_id::text);
  v_result := jsonb_build_object('ok', true, 'id', v_id);
  insert into app.idempotency_keys values (v_me, p_key, v_hash, v_result);
  return v_result;
end $$;

-- A broker keeps adding to what they sent while their registration stands and the owner has not
-- refused. An owner, while the number on it is their own.
create or replace function app.my_submission(p app.properties) returns boolean
language sql stable set search_path = '' as $$
  select p.added_by_account = app.external_account() and case
    when p.source = 'broker' then app.role_verified(p.added_by_account, 'broker')
      and coalesce(app.my_representation(p.id) in ('waiting', 'confirmed'), false)
    else exists (select 1 from app.property_private x
      join app.accounts a on a.contact_id = x.owner_contact_id
      where x.property_id = p.id and a.id = p.added_by_account and a.status = 'active') end
$$;

-- One person can be an owner and a broker. Each list holds its own.
create or replace function api.owner_submissions() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if app.external_account() is null then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  end if;
  return jsonb_build_object('ok', true,
    'name', (select c.name from app.accounts a join app.contacts c on c.id = a.contact_id
      where a.id = app.external_account()),
    'submissions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'refNo', p.ref_no, 'name', p.name, 'title', app.property_title(p.id),
        'createdAt', p.created_at, 'version', p.version,
        -- Four words for the owner. The reviewers' steps and notes are ours.
        'state', case p.state when 'draft' then 'received' when 'returned' then 'needs_more'
          else 'checking' end,
        'photos', (select count(*) from app.current_papers(p.id) d where d.kind = 'photo'),
        'papers', (select count(*) from app.current_papers(p.id) d where d.kind <> 'photo'),
        'canUpload', p.state in ('draft', 'returned'),
        'canSplit', p.state = 'draft' and not app.was_verified(p.id) and not exists (select 1 from app.components c
          where c.property_id = p.id and c.active and c.kind <> 'whole')) order by p.created_at desc)
      from app.properties p where p.added_by_account = app.external_account()
        and p.source <> 'broker' and p.state <> 'verified' and app.my_submission(p)), '[]'));
end $$;

-- ---------------------------------------------------------------- the broker's own side

-- BR-36: the state of their units and the kind of interest in them. Never the client, their number,
-- a budget or an offer, and nothing of the owner.
create function api.broker_portal() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := app.external_account();
  v_contact uuid;
  v_name text;
  v_mine uuid[];
begin
  select a.contact_id, c.name into v_contact, v_name from app.accounts a
    join app.contacts c on c.id = a.contact_id where a.id = v_me and a.status = 'active';
  if v_contact is null or not app.role_verified(v_me, 'broker') then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  end if;
  v_mine := array(select distinct r.property_id from app.representations r
    where r.broker_contact_id = v_contact);
  return jsonb_build_object('ok', true, 'name', v_name,
    'properties', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'refNo', p.ref_no, 'title', app.property_title(p.id),
        -- The name they typed themselves. The team's name for a property may say more.
        'name', case when p.added_by_account = v_me and m.stands then p.name end,
        'representation', app.my_representation(p.id),
        -- Refused or replaced: nothing of where the property stands now.
        'state', case when m.stands then case p.state when 'draft' then 'received'
          when 'returned' then 'needs_more' when 'verified' then 'verified' else 'checking' end end,
        'published', app.my_representation(p.id) = 'confirmed' and exists (select 1 from app.scopes s
          join app.listings l on l.scope_id = s.id
          where s.property_id = p.id and l.state = 'published'),
        'version', p.version,
        'photos', case when m.stands then
          (select count(*) from app.current_papers(p.id) d where d.kind = 'photo') end,
        'papers', case when m.stands then
          (select count(*) from app.current_papers(p.id) d where d.kind <> 'photo') end,
        'canUpload', coalesce(app.my_submission(p), false) and p.state in ('draft', 'returned'),
        'canSplit', coalesce(app.my_submission(p), false) and p.state = 'draft'
          and not app.was_verified(p.id) and not exists (select 1 from app.components c
            where c.property_id = p.id and c.active and c.kind <> 'whole'))
        order by p.created_at desc, p.ref_no desc)
      from app.properties p
        cross join lateral (select app.my_representation(p.id) in ('waiting', 'confirmed') as stands) m
      where p.id = any (v_mine)), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object(
        'refNo', l.ref_no, 'property', app.property_title(l.property_id),
        'clientType', r.client_type, 'activity', r.activity, 'stage', l.stage)
        order by l.created_at desc, l.ref_no desc)
      from app.leads l join app.owner_releases r on r.lead_id = l.id
        join app.properties p on p.id = l.property_id
      where p.id = any (v_mine) and p.state = 'verified'
        and app.my_representation(p.id) = 'confirmed'), '[]'),
    -- Their role and the stage. A deal's value and money are not here.
    'deals', coalesce((select jsonb_agg(jsonb_build_object(
        'refNo', d.ref_no, 'property', app.property_title(d.property_id),
        'operation', d.operation, 'stage', d.stage) order by d.created_at desc, d.ref_no desc)
      from app.deals d join app.deal_parties x on x.deal_id = d.id
      where x.capacity = 'broker' and x.contact_id = v_contact), '[]'));
end $$;

-- BR-33, BR-34: what became of the owners a person referred. Nothing about the owner, about who
-- else named them, or about money.
create function api.my_referrals() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_contact uuid;
begin
  select a.contact_id into v_contact from app.accounts a
    where a.id = app.external_account() and a.status = 'active';
  if v_contact is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN'); end if;
  return jsonb_build_object('ok', true,
    'broker', app.role_verified(app.external_account(), 'broker'),
    'referrals', coalesce((select jsonb_agg(jsonb_build_object(
        'refNo', p.ref_no, 'type', t.name_ar, 'area', a.name_ar, 'operation', p.operation,
        'createdAt', p.created_at,
        'state', case p.state when 'new' then 'received' when 'contacted' then 'following'
          when 'agreed' then 'agreed' when 'converted' then 'added' else 'closed' end)
        order by p.created_at desc, p.ref_no desc)
      from app.prospects p join app.property_types t on t.id = p.type_id
        join app.areas a on a.id = p.area_id
      where p.kind = 'referral' and p.referrer_contact_id = v_contact), '[]'));
end $$;

-- ---------------------------------------------------------------- the owner's answer

-- What still waits for this number. The property is not verified yet, and the number could have
-- been typed wrongly, so it says who asks and the kind and area of the property, and nothing more.
create function api.owner_representations() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_phone text;
begin
  select c.phone_e164 into v_phone from app.accounts a join app.contacts c on c.id = a.contact_id
    where a.id = app.external_account() and a.status = 'active';
  if v_phone is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN'); end if;
  return jsonb_build_object('ok', true, 'requests', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'refNo', r.ref_no, 'brokerName', r.broker_name,
        'property', app.property_title(r.property_id), 'at', r.created_at) order by r.created_at desc)
      from app.representations r where r.phone = v_phone and r.state = 'sent'
        and r.phone = app.owner_phone(r.property_id)
        and app.broker_verified(r.broker_contact_id)), '[]'));
end $$;

-- BR-35. A yes needs a code sent to the owner's number for this answer. A no needs none.
create function api.owner_answer_representation(p_representation uuid, p_agree boolean,
  p_challenge uuid, p_code_hmac text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_phone text;
  r app.representations;
  c app.otp_challenges;
begin
  select x.phone_e164 into v_phone from app.accounts a join app.contacts x on x.id = a.contact_id
    where a.id = app.external_account() and a.status = 'active';
  select * into r from app.representations x where x.id = p_representation and x.phone = v_phone
    and x.state = 'sent' and x.phone = app.owner_phone(x.property_id)
    and app.broker_verified(x.broker_contact_id) for update;
  if r.id is null then
    return app.refuse('NOT_FOUND', 'representation.answer', 'representation', p_representation::text);
  end if;
  if p_agree then
    -- The row lock makes parallel guesses queue, so three attempts really means three.
    select * into c from app.otp_challenges
      where id = p_challenge and purpose = 'representation' and phone_e164 = v_phone for update;
    if c.id is null then
      return jsonb_build_object('ok', false, 'code', 'OTP_INVALID');
    elsif c.state = 'exhausted' then
      return jsonb_build_object('ok', false, 'code', 'OTP_EXHAUSTED');
    elsif c.state <> 'pending' or c.expires_at <= now() then
      update app.otp_challenges set state = 'expired' where id = c.id and state = 'pending';
      return jsonb_build_object('ok', false, 'code', 'OTP_EXPIRED');
    elsif c.code_hmac is distinct from p_code_hmac or not c.deliverable then
      update app.otp_challenges set attempts = attempts + 1,
        state = case when attempts + 1 >= 3 then 'exhausted' else 'pending' end where id = c.id;
      return jsonb_build_object('ok', false,
        'code', case when c.attempts + 1 >= 3 then 'OTP_EXHAUSTED' else 'OTP_INVALID' end);
    end if;
    update app.otp_challenges set state = 'verified' where id = c.id;
  end if;
  update app.representations set answered_at = now(),
    state = case when p_agree then 'confirmed' else 'declined' end where id = r.id;
  perform app.write_audit('representation.answer', 'property', r.property_id::text,
    p_detail => jsonb_build_object('agreed', p_agree));
  if r.staff_id is not null then
    perform app.notify(array[r.staff_id], 'representation.answered', 'property', r.property_id::text);
  end if;
  return jsonb_build_object('ok', true, 'id', r.id);
end $$;

-- ---------------------------------------------------------------- what staff see

alter function api.property_consent(uuid) rename to property_consent_unphoned;
alter function api.property_consent_unphoned(uuid) set schema app;
revoke all on function app.property_consent_unphoned(uuid)
  from public, anon, authenticated, service_role;

create function api.property_consent(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_result jsonb := app.property_consent_unphoned(p_property);
begin
  if not (v_result ->> 'ok')::boolean or jsonb_typeof(v_result -> 'representation') <> 'object' then
    return v_result;
  end if;
  return jsonb_set(v_result, '{representation,brokerPhone}', coalesce((
    select to_jsonb(c.phone_e164) from app.representations r
      join app.contacts c on c.id = r.broker_contact_id
    where r.id = (v_result -> 'representation' ->> 'id')::uuid), 'null'));
end $$;

revoke all on function
  api.send_representation(uuid, text, text, text), api.broker_add_property(uuid, jsonb),
  api.broker_portal(), api.my_referrals(), api.owner_representations(),
  api.owner_answer_representation(uuid, boolean, uuid, text), api.property_consent(uuid)
from public;
grant execute on function
  api.send_representation(uuid, text, text, text), api.broker_add_property(uuid, jsonb),
  api.broker_portal(), api.my_referrals(), api.owner_representations(),
  api.owner_answer_representation(uuid, boolean, uuid, text), api.property_consent(uuid)
to authenticated;
