-- Module 4.4: objections, outside completion reports, claims opened by hand and the identity reveal
-- (R2, BR-19, BR-25, BR-63). The decision on the merits of a claim is R3 (spec 3.4) and is not here.

-- ---------------------------------------------------------------- the clause of BR-63

-- Whether the text an owner agreed to lets Madar tell them who a protected client is. No text has
-- the clause until the lawyer writes it (L-04), so until then nothing is ever revealed (D-142).
-- A signed paper is not read by the system and unlocks nothing.
alter table app.content_versions add column identity_clause boolean not null default false;
alter table app.owner_consents add column identity_clause boolean not null default false;

create function app.stamp_identity_clause() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.identity_clause := new.body is not null and coalesce((select c.identity_clause
    from app.content_versions c where c.id = app.current_content('owner_consent')), false);
  return new;
end $$;
create trigger owner_consents_clause before insert on app.owner_consents
  for each row execute function app.stamp_identity_clause();

-- ---------------------------------------------------------------- records

-- OBJ: an owner says that a protection on their property should not stand (BR-19). One per request.
create table app.objections (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('OBJ'),
  lead_id uuid not null references app.leads (id),
  property_id uuid not null references app.properties (id),
  reason text not null check (length(reason) between 3 and 500),
  account_id uuid not null references app.accounts (id),
  created_at timestamptz not null default now(),
  -- `removed`: the objection was upheld and the protection ended.
  state text not null default 'open' check (state in ('open', 'kept', 'removed')),
  decision_reason text check (length(decision_reason) between 3 and 500),
  decided_by uuid references app.staff (id),
  decided_at timestamptz,
  unique (lead_id, property_id),
  check ((state = 'open') = (decided_by is null)),
  check ((state = 'open') = (decision_reason is null))
);
create index objections_property on app.objections (property_id);
create index objections_account on app.objections (account_id);
create index objections_staff on app.objections (decided_by);

-- The owner's report that their property was sold or let outside Madar (BR-19). It opens nothing.
create table app.completion_reports (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references app.properties (id),
  details text not null check (length(details) between 3 and 1000),
  account_id uuid not null references app.accounts (id),
  created_at timestamptz not null default now()
);
create index completion_reports_property on app.completion_reports (property_id);
create index completion_reports_account on app.completion_reports (account_id);
select app.make_insert_only('app.completion_reports');

-- What staff did with a report. Until then it waits, and no second one is taken (D-140).
create table app.completion_report_outcomes (
  report_id uuid primary key references app.completion_reports (id),
  outcome text not null check (outcome in ('claim_opened', 'no_claim')),
  reason text not null check (length(reason) between 3 and 500),
  staff_id uuid not null references app.staff (id),
  at timestamptz not null default now()
);
create index completion_report_outcomes_staff on app.completion_report_outcomes (staff_id);
select app.make_insert_only('app.completion_report_outcomes');

-- CLM: Madar says commission is owed on a protected client. Opened by hand (spec 2.4).
create table app.claims (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('CLM'),
  property_id uuid not null references app.properties (id),
  lead_id uuid not null references app.leads (id),
  report_id uuid references app.completion_reports (id),
  reason text not null check (length(reason) between 3 and 1000),
  opened_by uuid not null references app.staff (id),
  opened_at timestamptz not null default now(),
  -- A claim opened in error is withdrawn by someone else. It is not a decision on it (D-139).
  state text not null default 'open' check (state in ('open', 'withdrawn')),
  withdraw_reason text check (length(withdraw_reason) between 3 and 500),
  withdrawn_by uuid references app.staff (id),
  withdrawn_at timestamptz,
  check ((state = 'withdrawn') = (withdrawn_by is not null)),
  check ((state = 'withdrawn') = (withdraw_reason is not null)),
  check (withdrawn_by <> opened_by)
);
create unique index claims_one_open on app.claims (lead_id, property_id) where state = 'open';
create index claims_property on app.claims (property_id);
create index claims_report on app.claims (report_id);
create index claims_opened_by on app.claims (opened_by);
create index claims_withdrawn_by on app.claims (withdrawn_by);

-- The records that stood behind the claim on the day it was opened. References only.
create table app.claim_evidence (
  claim_id uuid not null references app.claims (id),
  kind text not null check (kind in ('acknowledgment', 'attendance', 'message')),
  record_id uuid not null,
  at timestamptz not null,
  primary key (claim_id, kind, record_id)
);
select app.make_insert_only('app.claim_evidence');

-- BR-63: who was told who the client is, when, and under which agreement.
create table app.identity_reveals (
  claim_id uuid not null references app.claims (id),
  -- Only this number sees it. A later owner of the property does not.
  owner_phone text not null,
  agreement_id uuid not null references app.agreements (id),
  revealed_by uuid not null references app.staff (id),
  at timestamptz not null default now(),
  primary key (claim_id, owner_phone)
);
create index identity_reveals_agreement on app.identity_reveals (agreement_id);
create index identity_reveals_staff on app.identity_reveals (revealed_by);
select app.make_insert_only('app.identity_reveals');

do $$
declare t text;
begin
  foreach t in array array['objections', 'completion_reports', 'completion_report_outcomes',
    'claims', 'claim_evidence', 'identity_reveals'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- what an upheld objection means

-- As it was, and never again for a client and a property where the owner's objection was upheld:
-- neither a late acknowledgment nor a new request brings the protection back (D-138).
create or replace function app.protect(p_contact uuid, p_property uuid, p_lead uuid, p_state text,
  p_starts timestamptz default now()) returns void
language plpgsql set search_path = '' as $$
declare v_policy jsonb := (app.current_policy()).values;
begin
  if exists (select 1 from app.objections o join app.leads l on l.id = o.lead_id
    where o.state = 'removed' and o.property_id = p_property and l.contact_id = p_contact) then
    return;
  end if;
  perform app.expire_protections();
  insert into app.protections
    (contact_id, property_id, lead_id, starts_at, months, provisional_until, ends_at, state)
  values (p_contact, p_property, p_lead, p_starts, (v_policy ->> 'protection_months')::int,
    p_starts + make_interval(days => (v_policy ->> 'provisional_days')::int),
    p_starts + make_interval(months => (v_policy ->> 'protection_months')::int), p_state)
  on conflict (contact_id, property_id) where state in ('provisional', 'active') do nothing;
end $$;

-- BR-25: nor is a deal ended while a claim on this client and property is open.
create or replace function app.deal_has_entitlement(p_deal uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.commission_lines where deal_id = p_deal
      and (approval_id is not null or collected_piastres > 0))
    or exists (select 1 from app.deals d
      join app.leads mine on mine.id = d.lead_id
      join app.claims c on c.property_id = d.property_id and c.state = 'open'
      join app.leads theirs on theirs.id = c.lead_id and theirs.contact_id = mine.contact_id
      where d.id = p_deal)
$$;

-- ---------------------------------------------------------------- the owner's side

-- The person who asks, when their account is active.
create function app.me_outside(out account uuid, out phone text)
language sql stable set search_path = '' as $$
  select a.id, c.phone_e164 from app.accounts a join app.contacts c on c.id = a.contact_id
  where a.id = app.external_account() and a.status = 'active'
$$;

-- By the request number the owner was shown, and only on a property that is theirs today.
create function api.owner_object(p_ref text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me record;
  r app.protections;
  v_id uuid;
begin
  select * into v_me from app.me_outside();
  if v_me.account is null then return app.refuse('FORBIDDEN', 'objection.open', 'objection', null); end if;
  perform app.expire_protections();
  select p.* into r from app.protections p join app.leads l on l.id = p.lead_id
    where l.ref_no = p_ref and p.state in ('provisional', 'active')
      and p.property_id in (select app.owned_properties())
    order by p.starts_at desc limit 1 for update of p;
  if r.id is null then return app.refuse('NOT_FOUND', 'objection.open', 'objection', null); end if;
  if coalesce(length(btrim(p_reason)), 0) not between 3 and 500 then
    return app.refuse('VALIDATION_FAILED', 'objection.open', 'lead', r.lead_id::text);
  end if;
  insert into app.objections (lead_id, property_id, reason, account_id)
    values (r.lead_id, r.property_id, btrim(p_reason), v_me.account)
    on conflict (lead_id, property_id) do nothing returning id into v_id;
  if v_id is null then
    return app.refuse('ALREADY_SENT', 'objection.open', 'lead', r.lead_id::text);
  end if;
  perform app.write_audit('objection.open', 'lead', r.lead_id::text);
  perform app.notify(app.staff_with('protection.decide'), 'protection.objected', 'lead',
    r.lead_id::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function api.owner_report_completion(p_property uuid, p_details text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me record;
  v_id uuid;
begin
  select * into v_me from app.me_outside();
  if v_me.account is null then
    return app.refuse('FORBIDDEN', 'completion.report', 'property', null);
  end if;
  -- Two reports of one property wait for each other here.
  perform 1 from app.properties p where p.id = p_property for update;
  if not exists (select 1 from app.owned_properties() m where m = p_property) then
    return app.refuse('NOT_FOUND', 'completion.report', 'property', p_property::text);
  end if;
  if coalesce(length(btrim(p_details)), 0) not between 3 and 1000 then
    return app.refuse('VALIDATION_FAILED', 'completion.report', 'property', p_property::text);
  end if;
  if exists (select 1 from app.completion_reports r where r.property_id = p_property
    and not exists (select 1 from app.completion_report_outcomes o where o.report_id = r.id)) then
    return app.refuse('ALREADY_SENT', 'completion.report', 'property', p_property::text);
  end if;
  insert into app.completion_reports (property_id, details, account_id)
    values (p_property, btrim(p_details), v_me.account) returning id into v_id;
  perform app.write_audit('completion.report', 'property', p_property::text);
  perform app.notify(app.staff_with('claim.open'), 'completion.reported', 'property',
    p_property::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- What the owner sent, what became of it, and who a claimed client is where that was revealed.
-- Never the reason staff gave: it may say who the client is.
create function api.owner_disputes() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me record;
  v_mine uuid[];
  v_result jsonb;
begin
  select * into v_me from app.me_outside();
  if v_me.account is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN'); end if;
  v_mine := array(select app.owned_properties());
  v_result := jsonb_build_object('ok', true,
    'objections', coalesce((select jsonb_agg(jsonb_build_object('refNo', l.ref_no,
        'property', app.property_title(o.property_id), 'state', o.state, 'at', o.created_at)
        order by o.created_at desc)
      from app.objections o join app.leads l on l.id = o.lead_id
      where o.account_id = v_me.account and o.property_id = any (v_mine)), '[]'),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('propertyId', r.property_id,
        'property', app.property_title(r.property_id), 'at', r.created_at,
        'state', case when exists (select 1 from app.completion_report_outcomes o
          where o.report_id = r.id) then 'reviewed' else 'received' end)
        order by r.created_at desc)
      from app.completion_reports r
      where r.account_id = v_me.account and r.property_id = any (v_mine)), '[]'),
    'reveals', coalesce((select jsonb_agg(jsonb_build_object('claimRef', c.ref_no,
        'property', app.property_title(c.property_id), 'name', l.given_name, 'phone', k.phone_e164,
        'acknowledgedAt', (select max(e.at) from app.claim_evidence e
          where e.claim_id = c.id and e.kind = 'acknowledgment'),
        'attendedAt', (select max(e.at) from app.claim_evidence e
          where e.claim_id = c.id and e.kind = 'attendance'),
        'revealedAt', v.at) order by v.at desc)
      from app.identity_reveals v
      join app.claims c on c.id = v.claim_id and c.state = 'open'
      join app.leads l on l.id = c.lead_id
      join app.contacts k on k.id = l.contact_id
      where v.owner_phone = v_me.phone and c.property_id = any (v_mine)), '[]'));
  if jsonb_array_length(v_result -> 'reveals') > 0 then
    perform app.write_audit('identity.view', 'claim', null);
  end if;
  return v_result;
end $$;

-- ---------------------------------------------------------------- the staff side

-- The agreement that allows the identity to be told to the number on the property today.
create function app.revealing_agreement(p_property uuid) returns uuid
language sql stable set search_path = '' as $$
  select g.id from app.agreements g join app.owner_consents o on o.id = g.consent_id
  where o.identity_clause and g.state <> 'voided' and g.owner_phone = app.owner_phone(p_property)
    and (g.property_id = p_property or g.property_id is null)
  order by g.created_at desc limit 1
$$;

create function api.list_disputes() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not (authz.has_permission('protection.decide') or authz.has_permission('claim.open')
      or authz.has_permission('claim.decide')) then
    return app.refuse('FORBIDDEN', 'dispute.list', 'claim', null);
  end if;
  perform app.expire_protections();
  v_result := jsonb_build_object('ok', true,
    'objections', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'refNo', x.ref_no,
        'leadId', x.lead_id, 'requestNo', l.ref_no, 'client', l.given_name, 'propertyRef', p.ref_no,
        'reason', x.reason, 'at', x.created_at, 'state', x.state,
        'decisionReason', x.decision_reason, 'decidedBy', app.staff_name(x.decided_by))
        order by (x.state = 'open') desc, x.created_at desc)
      from (select * from app.objections order by (state = 'open') desc, created_at desc limit 100) x
      join app.leads l on l.id = x.lead_id join app.properties p on p.id = x.property_id), '[]'),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'propertyRef', p.ref_no,
        'property', app.property_title(p.id), 'details', r.details, 'at', r.created_at,
        -- Whom a claim on this property could be about.
        'requests', coalesce((select jsonb_agg(jsonb_build_object('requestNo', l.ref_no,
              'client', l.given_name) order by l.ref_no)
            from app.leads l where exists (select 1 from app.protections g
              where g.lead_id = l.id and g.property_id = r.property_id
                and g.state in ('provisional', 'active', 'expired'))), '[]'))
        order by r.created_at)
      from app.completion_reports r join app.properties p on p.id = r.property_id
      where not exists (select 1 from app.completion_report_outcomes o where o.report_id = r.id)),
      '[]'),
    'claims', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'refNo', c.ref_no,
        'leadId', c.lead_id, 'requestNo', l.ref_no, 'client', l.given_name, 'propertyRef', p.ref_no,
        'reason', c.reason, 'fromReport', c.report_id is not null, 'state', c.state,
        'openedBy', app.staff_name(c.opened_by), 'openedAt', c.opened_at,
        'withdrawnBy', app.staff_name(c.withdrawn_by), 'withdrawReason', c.withdraw_reason,
        'evidence', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.at)
            order by e.at), '[]') from app.claim_evidence e where e.claim_id = c.id),
        'revealedAt', (select max(v.at) from app.identity_reveals v where v.claim_id = c.id),
        'canWithdraw', c.state = 'open' and authz.has_permission('claim.decide')
          and c.opened_by <> authz.staff_id(),
        'canReveal', c.state = 'open' and authz.has_permission('claim.decide'),
        'clause', app.revealing_agreement(c.property_id) is not null)
        order by (c.state = 'open') desc, c.opened_at desc)
      from (select * from app.claims order by (state = 'open') desc, opened_at desc limit 100) c
      join app.leads l on l.id = c.lead_id join app.properties p on p.id = c.property_id), '[]'),
    'can', jsonb_build_object('decide', authz.has_permission('protection.decide'),
      'open', authz.has_permission('claim.open')));
  perform app.write_audit('dispute.list', 'claim', null);
  return v_result;
end $$;

create function api.decide_objection(p_objection uuid, p_remove boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  o app.objections;
  l app.leads;
  v_code text;
begin
  select * into o from app.objections where id = p_objection for update;
  v_code := case
    when not authz.has_permission('protection.decide') then 'FORBIDDEN'
    when o.id is null then 'NOT_FOUND'
    when o.state <> 'open' then 'ALREADY_DECIDED'
    when p_remove is null or coalesce(length(btrim(p_reason)), 0) not between 3 and 500
      then 'VALIDATION_FAILED' end;
  if v_code is not null then
    return app.refuse(v_code, 'objection.decide', 'objection', p_objection::text);
  end if;
  update app.objections set state = case when p_remove then 'removed' else 'kept' end,
    decision_reason = btrim(p_reason), decided_by = authz.staff_id(), decided_at = now()
    where id = o.id;
  if p_remove then
    select * into l from app.leads where id = o.lead_id for update;
    -- Whichever request holds it: it is the client and the property that are protected.
    update app.protections set state = 'removed' where contact_id = l.contact_id
      and property_id = o.property_id and state in ('provisional', 'active');
    update app.leads set version = version + 1 where id = l.id;
  end if;
  perform app.write_audit('objection.decide', 'lead', o.lead_id::text,
    p_detail => jsonb_build_object('removed', p_remove));
  return jsonb_build_object('ok', true, 'id', o.id);
end $$;

-- Nothing is claimed from a report. Staff say why and close it.
create function api.close_completion_report(p_report uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r app.completion_reports;
  v_code text;
begin
  select * into r from app.completion_reports where id = p_report for update;
  v_code := case
    when not authz.has_permission('claim.open') then 'FORBIDDEN'
    when r.id is null then 'NOT_FOUND'
    when exists (select 1 from app.completion_report_outcomes o where o.report_id = r.id)
      then 'ALREADY_DECIDED'
    when coalesce(length(btrim(p_reason)), 0) not between 3 and 500 then 'VALIDATION_FAILED' end;
  if v_code is not null then
    return app.refuse(v_code, 'completion.close', 'report', p_report::text);
  end if;
  insert into app.completion_report_outcomes (report_id, outcome, reason, staff_id)
    values (r.id, 'no_claim', btrim(p_reason), authz.staff_id());
  perform app.write_audit('completion.close', 'property', r.property_id::text);
  return jsonb_build_object('ok', true, 'id', r.id);
end $$;

-- A claim is about one protected request. From a report, it is about the reported property.
create function api.open_claim(p_request_no text, p_report uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  r app.completion_reports;
  v_property uuid;
  v_id uuid;
begin
  if not authz.has_permission('claim.open') then
    return app.refuse('FORBIDDEN', 'claim.open', 'claim', null);
  end if;
  perform app.expire_protections();
  if p_report is not null then
    select * into r from app.completion_reports where id = p_report for update;
    if r.id is null then return app.refuse('NOT_FOUND', 'claim.open', 'claim', null); end if;
    if exists (select 1 from app.completion_report_outcomes o where o.report_id = r.id) then
      return app.refuse('ALREADY_DECIDED', 'claim.open', 'claim', null);
    end if;
  end if;
  select * into l from app.leads where ref_no = upper(btrim(p_request_no)) for update;
  -- One that was removed, or never confirmed within its days, is not a protection.
  select g.property_id into v_property from app.protections g
    where g.lead_id = l.id and g.state in ('provisional', 'active', 'expired')
      and (r.id is null or g.property_id = r.property_id)
    order by g.starts_at desc limit 1;
  if v_property is null then return app.refuse('NOT_PROTECTED', 'claim.open', 'claim', null); end if;
  if coalesce(length(btrim(p_reason)), 0) not between 3 and 1000 then
    return app.refuse('VALIDATION_FAILED', 'claim.open', 'lead', l.id::text);
  end if;
  insert into app.claims (property_id, lead_id, report_id, reason, opened_by)
    values (v_property, l.id, r.id, btrim(p_reason), authz.staff_id())
    on conflict (lead_id, property_id) where state = 'open' do nothing returning id into v_id;
  if v_id is null then
    return app.refuse('CLAIM_OPEN', 'claim.open', 'lead', l.id::text);
  end if;
  insert into app.claim_evidence (claim_id, kind, record_id, at)
    select v_id, 'acknowledgment', a.id, a.at from app.acknowledgments a
      where a.lead_id = l.id and a.state = 'completed'
    union all
    select v_id, 'attendance', w.id, w.starts_at from app.viewings w
      where w.lead_id = l.id and w.state = 'attended'
    union all
    select distinct v_id, 'message', m.id, m.created_at from app.acknowledgments a
      join app.messages m on m.id = a.message_id where a.lead_id = l.id;
  if r.id is not null then
    insert into app.completion_report_outcomes (report_id, outcome, reason, staff_id)
      values (r.id, 'claim_opened', left(btrim(p_reason), 500), authz.staff_id());
  end if;
  perform app.write_audit('claim.open', 'lead', l.id::text);
  perform app.notify(app.staff_with('claim.decide'), 'claim.opened', 'lead', l.id::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function api.withdraw_claim(p_claim uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c app.claims;
  v_code text;
begin
  select * into c from app.claims where id = p_claim for update;
  v_code := case
    when not authz.has_permission('claim.decide') then 'FORBIDDEN'
    when c.id is null then 'NOT_FOUND'
    when c.state <> 'open' then 'ALREADY_DECIDED'
    when c.opened_by = authz.staff_id() then 'SAME_PERSON'
    when coalesce(length(btrim(p_reason)), 0) not between 3 and 500 then 'VALIDATION_FAILED' end;
  if v_code is not null then return app.refuse(v_code, 'claim.withdraw', 'claim', p_claim::text); end if;
  update app.claims set state = 'withdrawn', withdraw_reason = btrim(p_reason),
    withdrawn_by = authz.staff_id(), withdrawn_at = now() where id = c.id;
  perform app.write_audit('claim.withdraw', 'lead', c.lead_id::text);
  return jsonb_build_object('ok', true, 'id', c.id);
end $$;

-- BR-63: at claim time only, to the owner on the property today, and only under an agreement that
-- says so. Every reveal is kept.
create function api.reveal_identity(p_claim uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c app.claims;
  v_phone text;
  v_agreement uuid;
  v_code text;
begin
  select * into c from app.claims where id = p_claim for update;
  v_phone := app.owner_phone(c.property_id);
  v_agreement := app.revealing_agreement(c.property_id);
  v_code := case
    when not authz.has_permission('claim.decide') then 'FORBIDDEN'
    when c.id is null then 'NOT_FOUND'
    when c.state <> 'open' then 'ALREADY_DECIDED'
    when v_phone is null or v_agreement is null then 'NO_IDENTITY_CLAUSE' end;
  if v_code is not null then return app.refuse(v_code, 'identity.reveal', 'claim', p_claim::text); end if;
  insert into app.identity_reveals (claim_id, owner_phone, agreement_id, revealed_by)
    values (c.id, v_phone, v_agreement, authz.staff_id()) on conflict do nothing;
  perform app.write_audit('identity.reveal', 'lead', c.lead_id::text,
    p_detail => jsonb_build_object('claim', c.ref_no));
  return jsonb_build_object('ok', true, 'id', c.id);
end $$;

-- ---------------------------------------------------------------- privacy

-- Open business over a client or an owner stands in the way of anonymising them.
alter function app.erasure_blockers(uuid) rename to erasure_blockers_base;
create function app.erasure_blockers(p_contact uuid) returns text[]
language sql stable set search_path = '' as $$
  with p as (select phone_e164 as phone from app.contacts where id = p_contact),
  -- Properties they own, and requests they made.
  owned as (select property_id from app.property_private where owner_contact_id = p_contact),
  l as (select id from app.leads where contact_id = p_contact)
  select app.erasure_blockers_base(p_contact) || array_remove(array[
    case when exists (select 1 from app.claims c where c.state = 'open'
      and (c.lead_id in (select id from l) or c.property_id in (select property_id from owned)))
      then 'OPEN_CLAIM' end,
    case when exists (select 1 from app.objections o where o.state = 'open'
      and (o.lead_id in (select id from l) or o.property_id in (select property_id from owned)))
      then 'OPEN_OBJECTION' end
  ], null)
$$;

-- A client's copy says when an owner was told who they are.
alter function api.export_my_data() rename to export_my_data_owner;
alter function api.export_my_data_owner() set schema app;
revoke all on function app.export_my_data_owner() from public, anon, authenticated, service_role;

create function api.export_my_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb := app.export_my_data_owner();
begin
  if not (v_result ->> 'ok')::boolean then return v_result; end if;
  return jsonb_set(v_result, '{data,identityRevealedToOwners}', coalesce((select jsonb_agg(
      jsonb_build_object('requestNo', l.ref_no, 'claim', c.ref_no, 'at', v.at) order by v.at)
    from app.identity_reveals v join app.claims c on c.id = v.claim_id
    join app.leads l on l.id = c.lead_id
    join app.accounts a on a.contact_id = l.contact_id
    where a.id = app.external_account()), '[]'));
end $$;

-- And their portal says so beside the request, next to what owners are told (BR-21).
alter function app.client_request(app.leads) rename to client_request_base;
create function app.client_request(l app.leads) returns jsonb
language sql stable set search_path = '' as $$
  select app.client_request_base(l) || jsonb_build_object('identityRevealedAt',
    (select max(v.at) from app.identity_reveals v join app.claims c on c.id = v.claim_id
      where c.lead_id = l.id))
$$;

revoke all on function
  api.owner_object(text, text), api.owner_report_completion(uuid, text), api.owner_disputes(),
  api.list_disputes(), api.decide_objection(uuid, boolean, text),
  api.close_completion_report(uuid, text), api.open_claim(text, uuid, text),
  api.withdraw_claim(uuid, text), api.reveal_identity(uuid), api.export_my_data()
from public;
grant execute on function
  api.owner_object(text, text), api.owner_report_completion(uuid, text), api.owner_disputes(),
  api.list_disputes(), api.decide_objection(uuid, boolean, text),
  api.close_completion_report(uuid, text), api.open_claim(text, uuid, text),
  api.withdraw_claim(uuid, text), api.reveal_identity(uuid), api.export_my_data()
to authenticated;
