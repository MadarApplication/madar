-- Module 3.3: the commission engine (BR-08 to BR-10, BR-39, BR-43, BR-44, BR-46, BR-53; D-01, D-02,
-- D-04, D-05). One line for each party that evidence supports; approval and receipts are module 3.4.

-- ---------------------------------------------------------------- tables

create table app.commission_lines (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('FEE'),
  deal_id uuid not null references app.deals (id),
  deal_party_id uuid not null unique references app.deal_parties (id),
  state text not null check (state in ('expected', 'awaiting_approval', 'cancelled')),
  -- Why a cancelled line was cancelled.
  reason text,
  -- D-02: the rate in the party's own evidence. A fraction of a sale, or months of rent.
  rate numeric not null check (rate > 0),
  rate_kind text not null check (rate_kind in ('fraction', 'months')),
  acknowledgment_id uuid references app.acknowledgments (id),
  protection_id uuid references app.protections (id),
  agreement_id uuid references app.agreements (id),
  broker_terms_id uuid references app.broker_terms (id),
  -- BR-43: the only base is the value on the current contract version. Null before there is one.
  contract_version_id uuid references app.contract_versions (id),
  net_piastres bigint check (net_piastres >= 0),
  vat_rate numeric,
  vat_mode text check (vat_mode in ('added', 'included')),
  vat_piastres bigint,
  gross_piastres bigint,
  updated_at timestamptz not null default now(),
  -- BR-39: no line without evidence.
  constraint line_has_evidence check (
    num_nonnulls(acknowledgment_id, protection_id, agreement_id, broker_terms_id) >= 1),
  constraint line_amounts check ((contract_version_id is null) = (net_piastres is null)),
  constraint line_gross check (gross_piastres = net_piastres + vat_piastres)
);
create index commission_lines_deal on app.commission_lines (deal_id);
create index commission_lines_ack on app.commission_lines (acknowledgment_id);
create index commission_lines_protection on app.commission_lines (protection_id);
create index commission_lines_agreement on app.commission_lines (agreement_id);
create index commission_lines_terms on app.commission_lines (broker_terms_id);
create index commission_lines_contract on app.commission_lines (contract_version_id);

-- Every state a line has had, and what caused it.
create table app.commission_line_history (
  id bigint generated always as identity primary key,
  line_id uuid not null references app.commission_lines (id),
  cause text not null,
  state text not null,
  reason text,
  rate numeric not null,
  contract_version_id uuid references app.contract_versions (id),
  net_piastres bigint,
  vat_piastres bigint,
  gross_piastres bigint,
  staff_id uuid references app.staff (id),
  at timestamptz not null default now()
);
create index commission_line_history_line on app.commission_line_history (line_id);
create index commission_line_history_contract on app.commission_line_history (contract_version_id);
create index commission_line_history_staff on app.commission_line_history (staff_id);
select app.make_insert_only('app.commission_line_history');

do $$
declare t text;
begin
  foreach t in array array['commission_lines', 'commission_line_history'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- evidence

-- What Madar holds about one party of one deal: the records and the rate, or why there is no line.
create function app.line_evidence(p_party uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  x app.deal_parties;
  d app.deals;
  l app.leads;
  v_ack app.acknowledgments;
  v_priced app.acknowledgments;
  v_protection uuid;
  v_claimed boolean;
  v_proven boolean;
  v_agreement app.agreements;
  v_terms app.broker_terms;
  v_kind text;
begin
  select * into x from app.deal_parties where id = p_party;
  select * into d from app.deals where id = x.deal_id;
  select * into l from app.leads where id = d.lead_id;
  v_kind := case d.operation when 'sale' then 'fraction' else 'months' end;

  -- BR-51: a client who already knew the property was not brought by Madar.
  v_claimed := exists (select 1 from app.prior_knowledge_claims c
    where c.lead_id = d.lead_id and c.state = 'accepted');
  -- A protection held when the deal was made stays good for it, whatever its end date (BR-20).
  select r.id into v_protection from app.protections r
    join app.deal_parties p on p.deal_id = d.id and p.capacity = 'client'
    where r.contact_id = p.contact_id and r.property_id = d.property_id
      and r.starts_at = (p.evidence -> 'protection' ->> 'startsAt')::timestamptz;
  select a.* into v_ack from app.acknowledgments a
    where a.state = 'completed' and (a.lead_id = d.lead_id
      or a.lead_id = (select r.lead_id from app.protections r where r.id = v_protection))
    order by (a.lead_id = d.lead_id) desc, a.at desc limit 1;
  v_proven := not v_claimed and v_ack.id is not null;
  -- D-02: the rate they saw for this operation. A rent rate says nothing about a sale.
  select a.* into v_priced from app.acknowledgments a
    where a.state = 'completed' and a.shown ->> 'operation' = d.operation and (a.lead_id = d.lead_id
      or a.lead_id = (select r.lead_id from app.protections r where r.id = v_protection))
    order by (a.lead_id = d.lead_id) desc, a.at desc limit 1;

  if x.capacity = 'client' then
    if v_claimed then return '{"reason": "prior_knowledge"}'; end if;
    if v_ack.id is null then return '{"reason": "no_proof"}'; end if;
    if v_priced.id is null then return '{"reason": "no_rate_seen"}'; end if;
    return jsonb_build_object('rate', v_priced.shown ->> 'rate', 'kind', v_kind,
      'acknowledgment', v_priced.id, 'protection', v_protection);
  end if;

  -- D-84: an owner or a broker owes only when Madar brought the client.
  if not v_proven then return '{"reason": "client_not_from_madar"}'; end if;

  if x.capacity = 'owner' then
    -- The one held when the deal was made, or already behind the line, or in force now. One that
    -- was withdrawn or has ended still counts (BR-71); one that was never valid does not (D-01).
    select g.* into v_agreement from app.agreements g
      where g.state <> 'voided' and g.operation = d.operation
        and (g.property_id = d.property_id
          or g.property_id is null and g.owner_phone = app.owner_phone(d.property_id))
        and (g.ref_no = x.evidence ->> 'agreement'
          or g.id = (select c.agreement_id from app.commission_lines c where c.deal_party_id = x.id)
          or g.state = 'active' and g.ends_at > now())
      order by (g.ref_no is not distinct from x.evidence ->> 'agreement') desc, g.created_at desc limit 1;
    if v_agreement.id is null then
      return jsonb_build_object('reason', case when exists (select 1 from app.agreements g
          where g.state = 'voided' and g.property_id = d.property_id and g.operation = d.operation)
        then 'agreement_void' else 'no_agreement' end);
    end if;
    return jsonb_build_object('rate', v_agreement.rate::text, 'kind', v_kind,
      'agreement', v_agreement.id);
  end if;

  -- BR-10: the broker's fee is a sale fee. No rent fee has been decided.
  if d.operation <> 'sale' then return '{"reason": "no_rent_fee"}'; end if;
  -- D-85: terms held when the deal was made stay good for it, as an owner's agreement does.
  select t.* into v_terms from app.broker_terms t join app.representations r on r.id = t.representation_id
    where r.ref_no = x.evidence ->> 'representation' and (t.ref_no = x.evidence ->> 'terms'
      or t.id = (select c.broker_terms_id from app.commission_lines c where c.deal_party_id = x.id)
      or t.state = 'active')
    order by (t.ref_no is not distinct from x.evidence ->> 'terms') desc, t.created_at desc limit 1;
  if v_terms.id is null then return '{"reason": "no_terms"}'; end if;
  return jsonb_build_object('rate', v_terms.rate::text, 'kind', 'fraction', 'terms', v_terms.id);
end $$;

-- D-04: VAT of the policy pinned to the deal. D-86: while that one has none, the first later one
-- that has, so that a deal made before the accountant answered can still be collected.
create function app.deal_vat(p_policy uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce((select jsonb_build_object('rate', p.values ->> 'vat_rate', 'mode', p.values ->> 'vat_mode')
    from app.policy_versions p, app.policy_versions pinned
    where pinned.id = p_policy and p.version_no >= pinned.version_no and p.effective_at <= now()
      and p.values ->> 'vat_rate' is not null
    order by p.version_no limit 1), '{}')
$$;

-- ---------------------------------------------------------------- the engine

-- Makes the lines of one deal agree with its evidence. It writes only what changed.
create function app.recalculate_deal(p_deal uuid, p_cause text) returns void
language plpgsql set search_path = '' as $$
declare
  d app.deals;
  c app.contract_versions;
  x app.deal_parties;
  was app.commission_lines;
  line app.commission_lines;
  e jsonb;
  v_vat jsonb;
  v_whole bigint;
begin
  -- Two changes of evidence at once are worked out one after the other.
  perform pg_advisory_xact_lock(hashtextextended('app.commission:' || p_deal, 0));
  select * into d from app.deals where id = p_deal;
  c := app.current_contract(p_deal);
  v_vat := app.deal_vat(d.policy_version_id);
  for x in select * from app.deal_parties where deal_id = p_deal order by capacity loop
    select * into was from app.commission_lines where deal_party_id = x.id;
    e := case when d.stage in ('cancelled', 'not_completed') then '{"reason": "deal_ended"}'
      else app.line_evidence(x.id) end;
    if e ? 'reason' then
      if was.id is null or was.state = 'cancelled' then continue; end if;
      line := was;
      line.state := 'cancelled';
      line.reason := e ->> 'reason';
    else
      line := was;
      line.id := coalesce(was.id, gen_random_uuid());
      line.deal_id := p_deal;
      line.deal_party_id := x.id;
      line.state := case d.stage when 'completed' then 'awaiting_approval' else 'expected' end;
      line.reason := null;
      line.rate := (e ->> 'rate')::numeric;
      line.rate_kind := e ->> 'kind';
      line.acknowledgment_id := (e ->> 'acknowledgment')::uuid;
      line.protection_id := (e ->> 'protection')::uuid;
      line.agreement_id := (e ->> 'agreement')::uuid;
      line.broker_terms_id := (e ->> 'terms')::uuid;
      line.contract_version_id := c.id;
      line.vat_rate := (v_vat ->> 'rate')::numeric;
      line.vat_mode := v_vat ->> 'mode';
      -- BR-53: exact decimals, rounded once, half up, to a piastre.
      v_whole := round(c.value_piastres * line.rate);
      line.net_piastres := case when line.vat_mode = 'included' then
        round(v_whole / (1 + line.vat_rate)) else v_whole end;
      line.vat_piastres := case line.vat_mode
        when 'added' then round(line.net_piastres * line.vat_rate)
        when 'included' then v_whole - line.net_piastres end;
      line.gross_piastres := line.net_piastres + line.vat_piastres;
    end if;
    if was.id is not null and (was.state, was.reason, was.rate, was.acknowledgment_id, was.protection_id,
        was.agreement_id, was.broker_terms_id, was.contract_version_id, was.net_piastres,
        was.vat_piastres, was.gross_piastres) is not distinct from (line.state, line.reason, line.rate,
        line.acknowledgment_id, line.protection_id, line.agreement_id, line.broker_terms_id,
        line.contract_version_id, line.net_piastres, line.vat_piastres, line.gross_piastres) then
      continue;
    end if;
    line.updated_at := now();
    if was.id is null then
      line.ref_no := app.next_ref('FEE');
      insert into app.commission_lines select line.*;
    else
      update app.commission_lines set state = line.state, reason = line.reason, rate = line.rate,
        rate_kind = line.rate_kind, acknowledgment_id = line.acknowledgment_id,
        protection_id = line.protection_id, agreement_id = line.agreement_id,
        broker_terms_id = line.broker_terms_id, contract_version_id = line.contract_version_id,
        net_piastres = line.net_piastres, vat_rate = line.vat_rate, vat_mode = line.vat_mode,
        vat_piastres = line.vat_piastres, gross_piastres = line.gross_piastres, updated_at = now()
        where id = was.id;
    end if;
    insert into app.commission_line_history (line_id, cause, state, reason, rate, contract_version_id,
        net_piastres, vat_piastres, gross_piastres, staff_id)
      values (line.id, p_cause, line.state, line.reason, line.rate, line.contract_version_id,
        line.net_piastres, line.vat_piastres, line.gross_piastres, authz.staff_id());
  end loop;
end $$;

-- Every record that can change a line calls the engine by itself, so no command can forget to.
-- At the end of the transaction, when all that the command changes is in place.
create function app.evidence_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_deal uuid;
  -- The tables differ, so the changed row is read by the names of its columns.
  r jsonb := to_jsonb(new);
begin
  for v_deal in
    select d.id from app.deals d where case tg_table_name
      when 'deals' then d.id = (r ->> 'id')::uuid
      when 'deal_parties' then d.id = (r ->> 'deal_id')::uuid
      when 'contract_versions' then d.id = (r ->> 'deal_id')::uuid
      when 'acknowledgments' then d.lead_id = (r ->> 'lead_id')::uuid
      when 'prior_knowledge_claims' then d.lead_id = (r ->> 'lead_id')::uuid
      when 'agreements' then d.operation = r ->> 'operation'
        and (d.property_id = (r ->> 'property_id')::uuid
          or r ->> 'property_id' is null and app.owner_phone(d.property_id) = r ->> 'owner_phone')
      when 'broker_terms' then d.property_id =
        (select property_id from app.representations where id = (r ->> 'representation_id')::uuid)
      else exists (select 1 from app.commission_lines l where l.deal_id = d.id and l.vat_rate is null)
    end order by d.id
  loop
    perform app.recalculate_deal(v_deal, tg_table_name);
  end loop;
  return null;
end $$;

do $$
declare t text[];
begin
  foreach t slice 1 in array array[
    array['deals', 'update of stage'], array['deal_parties', 'insert'],
    array['contract_versions', 'insert'], array['acknowledgments', 'insert'],
    array['prior_knowledge_claims', 'update'], array['agreements', 'insert or update'],
    array['broker_terms', 'insert or update'], array['policy_versions', 'insert']]
  loop
    execute format('create constraint trigger %I after %s on app.%I deferrable initially deferred
      for each row execute function app.evidence_changed()', t[1] || '_commission', t[2], t[1]);
  end loop;
end $$;

-- A policy may take effect later than it is written, and nothing else happens on that day.
create function api.sweep_commission() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_deal uuid;
  v_count int := 0;
begin
  for v_deal in
    select distinct l.deal_id from app.commission_lines l join app.deals d on d.id = l.deal_id
    where l.vat_rate is null and l.state <> 'cancelled'
      and app.deal_vat(d.policy_version_id) <> '{}'::jsonb
    order by 1
  loop
    perform app.recalculate_deal(v_deal, 'policy_versions');
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
grant execute on function api.sweep_commission() to service_role;

-- The engine adds rows that point at a deal while a command holds that deal. `for update` would
-- make the two wait for each other; `for no key update` still keeps deal commands apart.
create or replace function app.refuse_deal_command(
  p_action text, p_deal uuid, p_version int, p_permission text default 'deal.manage')
returns jsonb language plpgsql set search_path = '' as $$
declare
  d app.deals;
  v_code text;
begin
  perform 1 from app.properties p where p.id = (select property_id from app.deals where id = p_deal)
    for update;
  select * into d from app.deals where id = p_deal for no key update;
  v_code := case
    when not authz.has_permission(p_permission) then 'FORBIDDEN'
    when d.id is null or not app.may_see_deal('deal.read', d) then 'NOT_FOUND'
    when not app.may_see_deal(p_permission, d) then 'FORBIDDEN'
    when d.version <> p_version then 'STALE_VERSION' end;
  if v_code is null then return null; end if;
  return app.refuse(v_code, p_action, 'deal', p_deal::text);
end $$;

-- ---------------------------------------------------------------- what 3.2 closed too far

-- A request closed because its deal completed is not closed to the evidence of that deal (S3).
create or replace function api.complete_acknowledgment(p_lead uuid, p_method text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  v_code text;
  v_pending uuid;
begin
  select * into l from app.leads where id = p_lead for update;
  v_code := case
    when not authz.has_permission('ack.complete') then 'FORBIDDEN'
    when l.id is null or not app.may_see_lead('lead.read', l) then 'NOT_FOUND'
    when l.stage = 'closed' and l.close_reason <> 'won' then 'LEAD_CLOSED' end;
  if v_code is not null then return app.refuse(v_code, 'ack.complete', 'lead', p_lead::text); end if;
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

create or replace function api.decide_prior_knowledge(p_lead uuid, p_accept boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  l app.leads;
  v_code text;
begin
  select * into l from app.leads where id = p_lead for update;
  v_code := case
    when not authz.has_permission('protection.decide') then 'FORBIDDEN'
    when l.id is null or not app.may_see_lead('lead.read', l) then 'NOT_FOUND'
    when l.stage = 'closed' and l.close_reason <> 'won' then 'LEAD_CLOSED' end;
  if v_code is not null then return app.refuse(v_code, 'prior.decide', 'lead', p_lead::text); end if;
  update app.prior_knowledge_claims set state = case when p_accept then 'accepted' else 'refused' end,
    reason = p_reason, decided_by = authz.staff_id(), decided_at = now()
    where lead_id = p_lead and state = 'pending';
  if not found then return app.refuse('NOT_FOUND', 'prior.decide', 'lead', p_lead::text); end if;
  if p_accept then
    update app.protections set state = 'removed' where contact_id = l.contact_id
      and property_id = l.property_id and state in ('provisional', 'active');
  end if;
  update app.leads set version = version + 1 where id = p_lead;
  perform app.write_audit('prior.decide', 'lead', p_lead::text);
  return jsonb_build_object('ok', true, 'id', p_lead);
end $$;

-- D-01: only top management says that a consent was never valid, and it can be said after a sale.
insert into app.role_permissions (role, permission, scope) values ('executive', 'agreement.void', 'all');

create or replace function api.end_agreement(p_property uuid, p_agreement uuid, p_kind text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb;
  a app.agreements;
begin
  v_refusal := case when p_kind = 'voided'
    then app.refuse_consent_command_open('agreement.end', p_property, 'agreement.void')
    else app.refuse_consent_command('agreement.end', p_property, 'agreement.manage') end;
  if v_refusal is not null then return v_refusal; end if;
  select * into a from app.agreements g where g.id = p_agreement
    and (g.property_id = p_property
      or g.property_id is null and g.owner_phone = app.owner_phone(p_property));
  if a.id is null then return app.refuse('NOT_FOUND', 'agreement.end', 'property', p_property::text); end if;
  if p_kind not in ('revoked', 'voided') or coalesce(length(btrim(p_reason)), 0) < 3 then
    return app.refuse('VALIDATION_FAILED', 'agreement.end', 'property', p_property::text);
  end if;
  if not app.revoke_agreement(a.id, p_kind, 'staff', null, btrim(p_reason), authz.staff_id(),
      p_property) then
    -- One that was withdrawn or ran out can still turn out never to have been valid.
    if p_kind <> 'voided' or a.state = 'voided' then
      return app.refuse('AGREEMENT_ENDED', 'agreement.end', 'property', p_property::text);
    end if;
    update app.agreements set state = 'voided' where id = a.id;
    insert into app.agreement_events (agreement_id, kind, channel, reason, staff_id)
      values (a.id, 'voided', 'staff', btrim(p_reason), authz.staff_id());
  end if;
  perform app.write_audit('agreement.end', 'property', p_property::text,
    p_detail => jsonb_build_object('kind', p_kind));
  return jsonb_build_object('ok', true, 'id', a.id);
end $$;

-- ---------------------------------------------------------------- reads

-- One entry for each party: its line, or why it has none. Amounts need commission.read.
create function app.deal_commission(p_deal uuid, p_amounts boolean) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'capacity', x.capacity,
    'reason', coalesce(l.reason, case when l.id is null then
      case when d.stage in ('cancelled', 'not_completed') then 'deal_ended'
        else app.line_evidence(x.id) ->> 'reason' end end),
    'state', l.state,
    'evidence', jsonb_strip_nulls(jsonb_build_object(
      'acknowledgment', (select a.ref_no from app.acknowledgments a where a.id = l.acknowledgment_id),
      'agreement', (select g.ref_no from app.agreements g where g.id = l.agreement_id),
      'terms', (select t.ref_no from app.broker_terms t where t.id = l.broker_terms_id))),
    'line', case when p_amounts and l.id is not null then jsonb_build_object(
      'refNo', l.ref_no, 'rate', trim_scale(l.rate)::text, 'rateKind', l.rate_kind,
      'net', l.net_piastres::text, 'vat', l.vat_piastres::text, 'gross', l.gross_piastres::text,
      'history', (select jsonb_agg(jsonb_build_object('at', h.at, 'cause', h.cause, 'state', h.state,
          'net', h.net_piastres::text, 'gross', h.gross_piastres::text) order by h.id desc)
        from app.commission_line_history h where h.line_id = l.id)) end
  ) order by array_position(array['client', 'owner', 'broker'], x.capacity)), '[]')
  from app.deal_parties x
  join app.deals d on d.id = x.deal_id
  left join app.commission_lines l on l.deal_party_id = x.id
  where x.deal_id = p_deal
$$;

alter function api.read_deal(uuid) rename to read_deal_papers;
alter function api.read_deal_papers(uuid) set schema app;
revoke execute on function app.read_deal_papers(uuid) from authenticated;

create function api.read_deal(p_deal uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb := app.read_deal_papers(p_deal);
  d app.deals;
begin
  if not (v_result ->> 'ok')::boolean then return v_result; end if;
  select * into d from app.deals where id = p_deal;
  return v_result || jsonb_build_object('commission', app.deal_commission(p_deal,
    authz.has_permission('commission.read') and app.may_see_deal('commission.read', d)));
end $$;

grant execute on function api.read_deal(uuid) to authenticated;

-- Deals that were made before the engine existed.
do $$
declare v uuid;
begin
  for v in select id from app.deals order by id loop
    perform app.recalculate_deal(v, 'engine');
  end loop;
end $$;
