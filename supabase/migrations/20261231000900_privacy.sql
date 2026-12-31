-- A person's own copy of their data, and anonymising on their request (Law 151/2020).
--
-- Nothing here deletes evidence. The specification forbids deleting acknowledgments, attendance,
-- documents, the audit log, commission lines and receipts, so those keep what they hold until the
-- lawyer answers how long (L-03). What the system can change is anonymised, and the person who
-- runs it is shown both lists first. No retention period is assumed and nothing runs by itself.

create table app.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('PR'),
  account_id uuid not null references app.accounts (id),
  contact_id uuid not null references app.contacts (id),
  requested_at timestamptz not null default now()
);
create index privacy_requests_account on app.privacy_requests (account_id);
create index privacy_requests_contact on app.privacy_requests (contact_id);
select app.make_insert_only('app.privacy_requests');

create table app.privacy_decisions (
  request_id uuid primary key references app.privacy_requests (id),
  verdict text not null check (verdict in ('erased', 'refused')),
  -- Why it was refused. The person reads it.
  reason text check (length(reason) between 3 and 300),
  -- Counts only: what was anonymised and what stayed. This table cannot be erased.
  summary jsonb not null default '{}',
  decided_by uuid not null references app.staff (id),
  decided_at timestamptz not null default now(),
  check ((verdict = 'refused') = (reason is not null))
);
create index privacy_decisions_staff on app.privacy_decisions (decided_by);
select app.make_insert_only('app.privacy_decisions');

alter table app.privacy_requests enable row level security;
alter table app.privacy_requests force row level security;
alter table app.privacy_decisions enable row level security;
alter table app.privacy_decisions force row level security;

insert into app.role_permissions (role, permission, scope)
  values ('executive', 'privacy.manage', 'all');

-- A message that an acknowledgment, an owner's consent or a representation points to is part of
-- that evidence: for an answer by WhatsApp, the reply may be the only record of who said yes.
create function app.evidence_messages() returns setof uuid
language sql stable set search_path = '' as $$
  select message_id from app.acknowledgments where message_id is not null
  union select message_id from app.owner_consents where message_id is not null
  union select message_id from app.representations where message_id is not null
$$;

-- ---------------------------------------------------------------- what stands in the way

-- Open business with a person. Each code is shown to the one who decides, and any one of them
-- stops the anonymising: erasing the number would also end a protection that matches by it (D-16).
create function app.erasure_blockers(p_contact uuid) returns text[]
language sql stable set search_path = '' as $$
  with p as (select phone_e164 as phone from app.contacts where id = p_contact)
  select array_remove(array[
    case when exists (select 1 from app.accounts a
      where a.contact_id = p_contact and a.kind = 'staff') then 'STAFF' end,
    case when exists (select 1 from app.leads l
      where l.contact_id = p_contact and l.stage <> 'closed') then 'OPEN_LEAD' end,
    case when exists (select 1 from app.protections r
      where r.contact_id = p_contact and r.state in ('provisional', 'active') and r.ends_at > now())
      then 'LIVE_PROTECTION' end,
    case when exists (select 1 from app.deal_parties x join app.deals d on d.id = x.deal_id
      where x.contact_id = p_contact and d.stage in ('preliminary', 'documentation'))
      then 'OPEN_DEAL' end,
    case when exists (select 1 from app.deal_parties x
      join app.commission_lines c on c.deal_party_id = x.id
      where x.contact_id = p_contact
        and (c.state in ('expected', 'awaiting_approval', 'due', 'partly_collected')
          or exists (select 1 from app.money_back_requests m
            where m.line_id = c.id and m.state = 'pending')))
      then 'OPEN_MONEY' end,
    case when exists (select 1 from app.agreements g, p
      where g.owner_phone = p.phone and g.state = 'active' and g.ends_at > now())
      then 'LIVE_AGREEMENT' end,
    case when exists (select 1 from app.owner_consents o, p
        where o.phone = p.phone and o.state = 'sent')
      or exists (select 1 from app.representations r
        where r.broker_contact_id = p_contact and r.state in ('sent', 'confirmed'))
      then 'OPEN_CONSENT' end,
    case when exists (select 1 from app.prospects r, p
      where r.state in ('new', 'contacted', 'agreed')
        and (r.referrer_contact_id = p_contact or r.owner_phone = p.phone))
      then 'OPEN_REFERRAL' end,
    case when exists (select 1 from app.property_private x
      join app.listings s on s.property_id = x.property_id
      where x.owner_contact_id = p_contact and s.state in ('published', 'paused', 'reserved'))
      then 'LIVE_LISTING' end,
    case when exists (select 1 from app.accounts a
      join app.verification_requests v on v.account_id = a.id
      where a.contact_id = p_contact
        and not exists (select 1 from app.verification_decisions x where x.request_id = v.id))
      then 'PENDING_VERIFICATION' end
  ], null)
$$;

-- The two lists shown before anything is done: what will be anonymised, and what stays and why.
create function app.erasure_preview(p_contact uuid) returns jsonb
language sql stable set search_path = '' as $$
  with p as (select phone_e164 as phone from app.contacts where id = p_contact),
  l as (select id from app.leads where contact_id = p_contact),
  a as (select id from app.accounts where contact_id = p_contact)
  select jsonb_build_object(
    'erased', jsonb_build_object(
      'requests', (select count(*) from l),
      'properties', (select count(*) from app.property_private where owner_contact_id = p_contact),
      'messages', (select count(*) from app.messages m, p
        where (m.contact_id = p_contact or m.recipient = p.phone)
          and m.id not in (select app.evidence_messages()))),
    'kept', jsonb_build_object(
      'acknowledgments', (select count(*) from app.acknowledgments where lead_id in (select id from l)),
      'notes', (select count(*) from app.lead_activities
        where lead_id in (select id from l) and body is not null),
      'agreements', (select count(*) from app.agreements g, p where g.owner_phone = p.phone)
        + (select count(*) from app.owner_consents o, p where o.phone = p.phone)
        + (select count(*) from app.representations where broker_contact_id = p_contact)
        + (select count(*) from app.broker_terms t join app.representations r
          on r.id = t.representation_id where r.broker_contact_id = p_contact),
      'roleRequests', (select count(*) from app.verification_requests
        where account_id in (select id from a)),
      'identityPapers', (select count(*) from app.documents d
        join app.verification_requests v on v.id = d.verification_id
        where v.account_id in (select id from a)),
      'deals', (select count(*) from app.deal_parties where contact_id = p_contact),
      'evidenceMessages', (select count(*) from app.messages m, p
        where (m.contact_id = p_contact or m.recipient = p.phone)
          and m.id in (select app.evidence_messages())),
      'agreedTexts', (select count(*) from app.documented_agreements
        where lead_id in (select id from l) and message_text is not null),
      'priorKnowledge', (select count(*) from app.prior_knowledge_claims
        where lead_id in (select id from l)),
      'ownerChecks', (select count(*) from app.owner_checks o, p where o.phone = p.phone),
      'codesSent', (select count(*) from app.otp_sends o, p where o.phone_e164 = p.phone),
      'stops', (select count(*) from app.message_stops s, p where s.recipient = p.phone)))
$$;

-- ---------------------------------------------------------------- anonymising

-- Returns the login to remove, if the person had one. The caller holds the lock on the number.
create function app.anonymise_contact(p_contact uuid) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_phone text;
  v_digits text;
  v_login uuid;
begin
  select phone_e164 into v_phone from app.contacts where id = p_contact for update;
  v_digits := substr(v_phone, 2);

  update app.accounts set status = 'disabled' where contact_id = p_contact
    returning auth_user_id into v_login;

  update app.requests q set activity = null, start_text = null
    from app.leads l where l.request_id = q.id and l.contact_id = p_contact;
  update app.viewings w set cancel_note = null
    from app.leads l where l.id = w.lead_id and l.contact_id = p_contact;
  update app.leads set given_name = ref_no, next_follow_up_on = null where contact_id = p_contact;

  update app.property_private
    set owner_name = null, owner_contact_id = null, owner_informed_at = null
    where owner_contact_id = p_contact;
  update app.prospects set owner_name = null, owner_phone = null, found_where = null, link = null,
    notes = null where owner_phone = v_phone;

  -- Replies first: they are found through the messages. Evidence keeps its message and reply.
  update app.message_replies r set sender = null, sender_id = null, body = null
    where (regexp_replace(coalesce(r.sender, ''), '\D', '', 'g') = v_digits
        or r.message_id in (select id from app.messages
          where contact_id = p_contact or recipient = v_phone))
      and (r.message_id is null or r.message_id not in (select app.evidence_messages()));
  update app.messages set
    state = case when state = 'queued' then 'skipped' else state end,
    reason = case when state = 'queued' then 'erased' else reason end,
    recipient = null, params = '{}'
    where (contact_id = p_contact or recipient = v_phone)
      and id not in (select app.evidence_messages());
  update app.webhook_events set data = null, processed_at = coalesce(processed_at, now())
    where position(v_digits in data::text) > 0;

  delete from app.otp_challenges where phone_e164 = v_phone;
  delete from app.public_submissions where phone_e164 = v_phone;
  -- Copies of the number in what waits to be sent on, in notices and in remembered answers.
  update app.outbox set payload = '{}' where position(v_digits in payload::text) > 0;
  update app.notifications set detail = '{}' where position(v_digits in detail::text) > 0;
  delete from app.idempotency_keys k
    where position(v_digits in k.response::text) > 0
      or k.account_id in (select a.id from app.accounts a where a.contact_id = p_contact);

  update app.contacts set phone_e164 = null, name = null, anonymised_at = now()
    where id = p_contact;
  return v_login;
end $$;

-- ---------------------------------------------------------------- the person's own side

create function app.privacy_state(p_account uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('refNo', r.ref_no, 'requestedAt', r.requested_at,
    'state', coalesce(d.verdict, 'pending'), 'reason', d.reason)
  from app.privacy_requests r left join app.privacy_decisions d on d.request_id = r.id
  where r.account_id = p_account order by r.requested_at desc, r.ref_no desc limit 1
$$;

create function api.my_privacy() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_account uuid := app.external_account();
begin
  if v_account is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN'); end if;
  return jsonb_build_object('ok', true, 'request', app.privacy_state(v_account));
end $$;

create function api.request_erasure() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_account uuid := app.external_account();
  v_id uuid;
  v_ref text;
begin
  if v_account is null then
    return app.refuse('FORBIDDEN', 'privacy.request', 'privacy', null);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.privacy.account:' || v_account, 0));
  if exists (select 1 from app.privacy_requests r where r.account_id = v_account
      and not exists (select 1 from app.privacy_decisions d where d.request_id = r.id)) then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_REQUESTED');
  end if;
  -- A refused person may ask again, but not in a loop.
  if (select count(*) from app.privacy_requests r
      where r.account_id = v_account and r.requested_at > now() - interval '1 day') >= 3 then
    return jsonb_build_object('ok', false, 'code', 'RATE_LIMITED');
  end if;
  insert into app.privacy_requests (account_id, contact_id)
    select a.id, a.contact_id from app.accounts a where a.id = v_account
    returning id, ref_no into v_id, v_ref;
  perform app.write_audit('privacy.request', 'privacy', v_id::text);
  perform app.notify(app.staff_with('privacy.manage'), 'privacy.requested', 'privacy', v_id::text);
  return jsonb_build_object('ok', true);
end $$;

-- What Madar holds about the person who asks, and nothing about anyone else: no staff notes, no
-- owner named in a referral, nothing about protection or commission.
create function api.export_my_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_account uuid := app.external_account();
  v_contact uuid;
  v_phone text;
  v_data jsonb;
begin
  if v_account is null then
    return app.refuse('FORBIDDEN', 'privacy.export', 'privacy', null);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.privacy.account:' || v_account, 0));
  if (select count(*) from app.audit_log g where g.actor_account_id = v_account
      and g.action = 'privacy.export' and g.result = 'ok' and g.at > now() - interval '1 day') >= 5 then
    return jsonb_build_object('ok', false, 'code', 'RATE_LIMITED');
  end if;
  select a.contact_id, c.phone_e164 into v_contact, v_phone
    from app.accounts a join app.contacts c on c.id = a.contact_id where a.id = v_account;

  v_data := jsonb_build_object(
    'generatedAt', now(),
    'notIncluded', 'ملاحظات فريق مدار، وبيانات أي شخص تاني، وسجلات الحماية والعمولة الداخلية',
    'account', (select jsonb_build_object('refNo', a.ref_no, 'phone', c.phone_e164, 'name', c.name,
        'createdAt', a.created_at)
      from app.accounts a join app.contacts c on c.id = a.contact_id where a.id = v_account),
    'privacyConsents', coalesce((select jsonb_agg(jsonb_build_object('purpose', x.purpose,
        'version', v.version_no, 'at', x.at) order by x.at)
      from app.privacy_consents x join app.content_versions v on v.id = x.content_version_id
      where x.contact_id = v_contact), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'refNo', l.ref_no, 'name', l.given_name, 'at', l.created_at, 'listing', s.ref_no,
        'operation', q.operation, 'segment', q.segment, 'activity', q.activity,
        'start', q.start_text, 'minAreaM2', q.min_area_m2, 'maxAreaM2', q.max_area_m2,
        'budgetPiastres', q.budget_piastres)) order by l.created_at)
      from app.leads l left join app.listings s on s.id = l.listing_id
      left join app.requests q on q.id = l.request_id where l.contact_id = v_contact), '[]'),
    'viewings', coalesce((select jsonb_agg(jsonb_build_object('refNo', w.ref_no,
        'at', w.starts_at, 'meetingPoint', w.meeting_point, 'state', w.state) order by w.starts_at)
      from app.viewings w join app.leads l on l.id = w.lead_id where l.contact_id = v_contact), '[]'),
    'acknowledgments', coalesce((select jsonb_agg(jsonb_build_object('refNo', k.ref_no,
        'text', k.body, 'at', k.at, 'state', k.state) order by k.at)
      from app.acknowledgments k join app.leads l on l.id = k.lead_id
      where l.contact_id = v_contact), '[]'),
    'referrals', coalesce((select jsonb_agg(jsonb_build_object('refNo', r.ref_no,
        'at', r.created_at, 'state', r.state) order by r.created_at)
      from app.prospects r where r.referrer_contact_id = v_contact), '[]'),
    'properties', coalesce((select jsonb_agg(jsonb_build_object('refNo', p.ref_no,
        'ownerName', x.owner_name) order by p.ref_no)
      from app.property_private x join app.properties p on p.id = x.property_id
      where x.owner_contact_id = v_contact), '[]'),
    'ownerConsents', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'text', o.body, 'state', o.state, 'at', o.created_at)) order by o.created_at)
      from app.owner_consents o where o.phone = v_phone), '[]'),
    'agreements', coalesce((select jsonb_agg(jsonb_build_object('refNo', g.ref_no,
        'operation', g.operation, 'state', g.state, 'startsAt', g.starts_at, 'endsAt', g.ends_at)
        order by g.starts_at)
      from app.agreements g where g.owner_phone = v_phone), '[]'),
    'representations', coalesce((select jsonb_agg(jsonb_build_object('refNo', r.ref_no,
        'name', r.broker_name, 'registrationNo', r.registration_no, 'state', r.state,
        'at', r.created_at) order by r.created_at)
      from app.representations r where r.broker_contact_id = v_contact), '[]'),
    'deals', coalesce((select jsonb_agg(jsonb_build_object('refNo', d.ref_no,
        'capacity', x.capacity, 'stage', d.stage, 'at', d.created_at) order by d.created_at)
      from app.deal_parties x join app.deals d on d.id = x.deal_id
      where x.contact_id = v_contact), '[]'),
    'roleRequests', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'refNo', v.ref_no, 'subject', v.subject, 'name', v.claimed_name,
        'registrationNo', v.registration_no, 'registerNo', v.register_no,
        'taxCardNo', v.tax_card_no, 'capacity', v.capacity, 'at', v.requested_at,
        'state', app.verification_state(v.id),
        'papers', (select jsonb_agg(jsonb_build_object('refNo', f.ref_no, 'kind', f.kind)
          order by f.ref_no) from app.documents f where f.verification_id = v.id))) order by v.requested_at)
      from app.verification_requests v where v.account_id = v_account), '[]'),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('type', m.type,
        'channel', m.channel, 'at', m.created_at, 'state', m.state) order by m.created_at)
      from app.messages m where m.contact_id = v_contact or m.recipient = v_phone), '[]'),
    'replies', coalesce((select jsonb_agg(jsonb_build_object('text', r.body, 'at', r.at)
        order by r.at)
      from app.message_replies r
      where regexp_replace(coalesce(r.sender, ''), '\D', '', 'g') = substr(v_phone, 2)), '[]'),
    'stoppedMessages', exists (select 1 from app.message_stops t where t.recipient = v_phone));

  perform app.write_audit('privacy.export', 'privacy', null);
  return jsonb_build_object('ok', true, 'data', v_data);
end $$;

-- ---------------------------------------------------------------- the team's side

create function api.list_privacy_requests(p_state text default 'open', p_page int default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_total int;
  v_rows jsonb;
begin
  if not authz.has_permission('privacy.manage') then
    return app.refuse('FORBIDDEN', 'privacy.list', 'privacy', null);
  end if;
  with x as (
    select r.id, r.ref_no, r.requested_at, c.name, c.phone_e164,
      coalesce(d.verdict, 'pending') as state
    from app.privacy_requests r join app.contacts c on c.id = r.contact_id
    left join app.privacy_decisions d on d.request_id = r.id
    where (d.request_id is null) = (p_state is distinct from 'decided')),
  y as (select * from x order by requested_at, ref_no
    limit 25 offset (greatest(coalesce(p_page, 1), 1) - 1) * 25)
  select (select count(*) from x), coalesce((select jsonb_agg(jsonb_build_object(
      'id', y.id, 'refNo', y.ref_no, 'name', y.name, 'phone', y.phone_e164,
      'requestedAt', y.requested_at, 'state', y.state) order by y.requested_at, y.ref_no)
    from y), '[]')
  into v_total, v_rows;
  perform app.write_audit('privacy.list', 'privacy', null);
  return jsonb_build_object('ok', true, 'total', v_total, 'requests', v_rows);
end $$;

create function api.get_privacy_request(p_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r app.privacy_requests;
  d app.privacy_decisions;
begin
  if not authz.has_permission('privacy.manage') then
    return app.refuse('FORBIDDEN', 'privacy.read', 'privacy', p_request::text);
  end if;
  select * into r from app.privacy_requests where id = p_request;
  if r.id is null then
    return app.refuse('NOT_FOUND', 'privacy.read', 'privacy', p_request::text);
  end if;
  select * into d from app.privacy_decisions where request_id = r.id;
  perform app.write_audit('privacy.read', 'privacy', r.id::text);
  return jsonb_build_object('ok', true,
    'id', r.id, 'refNo', r.ref_no, 'requestedAt', r.requested_at,
    'state', coalesce(d.verdict, 'pending'),
    'name', (select c.name from app.contacts c where c.id = r.contact_id),
    'phone', (select c.phone_e164 from app.contacts c where c.id = r.contact_id),
    'blockers', case when d.request_id is null
      then to_jsonb(app.erasure_blockers(r.contact_id)) else '[]'::jsonb end,
    'preview', case when d.request_id is null then app.erasure_preview(r.contact_id)
      when d.verdict = 'erased' then d.summary end,
    'decision', case when d.request_id is not null then jsonb_build_object(
      'reason', d.reason, 'at', d.decided_at,
      'by', (select c.name from app.staff s join app.accounts a on a.id = s.account_id
        join app.contacts c on c.id = a.contact_id where s.id = d.decided_by)) end);
end $$;

-- `loginId` is for the server, which removes that login. It holds no personal data: its address
-- is a random key.
create function api.decide_privacy_request(p_request uuid, p_verdict text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r app.privacy_requests;
  v_reason text := nullif(btrim(p_reason), '');
  v_phone text;
  v_summary jsonb := '{}';
  v_login uuid;
  v_code text;
begin
  if not authz.has_permission('privacy.manage') then
    return app.refuse('FORBIDDEN', 'privacy.decide', 'privacy', p_request::text);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.privacy:' || p_request, 0));
  select * into r from app.privacy_requests where id = p_request;
  v_code := case
    when r.id is null then 'NOT_FOUND'
    when exists (select 1 from app.privacy_decisions where request_id = r.id)
      then 'REQUEST_DECIDED'
    when p_verdict is null or p_verdict not in ('erased', 'refused') then 'VALIDATION_FAILED'
    when p_verdict = 'refused' and coalesce(length(v_reason), 0) not between 3 and 300
      then 'VALIDATION_FAILED' end;
  if v_code is null and p_verdict = 'erased' then
    -- So that no role request slips in after the check.
    perform pg_advisory_xact_lock(hashtextextended('app.verification.account:' || r.account_id, 0));
    -- The lock that a new request from this number takes, so that none slips in between the check
    -- and the anonymising.
    select phone_e164 into v_phone from app.contacts where id = r.contact_id;
    perform pg_advisory_xact_lock(hashtextextended('app.contact:' || coalesce(v_phone, ''), 0));
    perform 1 from app.contacts where id = r.contact_id for update;
    if v_phone is null then v_code := 'REQUEST_DECIDED';
    elsif cardinality(app.erasure_blockers(r.contact_id)) > 0 then v_code := 'ERASURE_BLOCKED';
    end if;
  end if;
  if v_code is not null then
    return app.refuse(v_code, 'privacy.decide', 'privacy', p_request::text);
  end if;
  if p_verdict = 'erased' then
    v_summary := app.erasure_preview(r.contact_id);
    v_login := app.anonymise_contact(r.contact_id);
  end if;
  insert into app.privacy_decisions (request_id, verdict, reason, summary, decided_by)
    values (r.id, p_verdict, case when p_verdict = 'refused' then v_reason end, v_summary,
      authz.staff_id());
  perform app.write_audit('privacy.decide', 'privacy', r.id::text,
    p_detail => jsonb_build_object('verdict', p_verdict));
  return jsonb_build_object('ok', true, 'loginId', v_login);
end $$;

grant execute on function
  api.my_privacy(), api.request_erasure(), api.export_my_data(),
  api.list_privacy_requests(text, int), api.get_privacy_request(uuid),
  api.decide_privacy_request(uuid, text, text)
to authenticated;

-- The audit screen shows a request by its number.
alter function app.audit_record_name(text, text) rename to audit_record_name_verification;
create function app.audit_record_name(p_type text, p_id text) returns text
language sql stable set search_path = '' as $$
  select case when p_type = 'privacy' and p_id is not null
    then coalesce((select r.ref_no from app.privacy_requests r where r.id = p_id::uuid), p_id)
    else app.audit_record_name_verification(p_type, p_id) end
$$;
