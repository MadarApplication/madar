-- Module 3.4: approval, receipts, reversal and settlement (BR-11, BR-24, BR-25, BR-40, BR-45,
-- BR-52, BR-54 to BR-56; D-03, D-04, D-17, D-78).

-- ---------------------------------------------------------------- tables

-- Every approval, and every time one stopped counting.
create table app.commission_events (
  id bigint generated always as identity primary key,
  line_id uuid not null references app.commission_lines (id),
  kind text not null check (kind in ('approved', 'dropped')),
  staff_id uuid references app.staff (id),
  -- BR-45: the version of the contract that was in view.
  contract_version_id uuid not null references app.contract_versions (id),
  contract_sha256 text not null,
  -- BR-40.
  session_confirmed boolean not null,
  clause_confirmed boolean not null,
  gross_piastres bigint not null,
  at timestamptz not null default now()
);
create index commission_events_line on app.commission_events (line_id);
create index commission_events_contract on app.commission_events (contract_version_id);
create index commission_events_staff on app.commission_events (staff_id);

alter table app.commission_lines
  drop constraint commission_lines_state_check,
  add constraint commission_lines_state_check check (state in
    ('expected', 'awaiting_approval', 'due', 'partly_collected', 'collected', 'cancelled')),
  add column version int not null default 1,
  -- The approval in force, or null.
  add column approval_id bigint references app.commission_events (id),
  -- Receipts less reversals and refunds.
  add column collected_piastres bigint not null default 0 check (collected_piastres >= 0),
  add column needs_settlement boolean not null default false,
  -- What the flag was raised against, so that a later change moves the version.
  add column flagged_facts jsonb,
  -- What top management decided to keep the line against, so that it is not asked twice.
  add column kept_facts jsonb;
create index commission_lines_approval on app.commission_lines (approval_id);
create index commission_lines_state on app.commission_lines (state);

create table app.settlement_decisions (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references app.commission_lines (id),
  decision text not null check (decision in ('keep', 'collect', 'refund', 'cancel')),
  reason text not null check (length(reason) between 3 and 500),
  staff_id uuid not null references app.staff (id),
  line_before jsonb not null,
  facts_after jsonb not null,
  at timestamptz not null default now()
);
create index settlement_decisions_line on app.settlement_decisions (line_id);
create index settlement_decisions_staff on app.settlement_decisions (staff_id);

-- BR-56: money goes back only when a second person agrees. A request moves nothing.
create table app.money_back_requests (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references app.commission_lines (id),
  -- The reversal of one receipt, or the refund that a settlement decision asked for.
  receipt_id uuid,
  settlement_id uuid unique references app.settlement_decisions (id),
  amount_piastres bigint not null check (amount_piastres > 0),
  reason text not null check (length(reason) between 3 and 500),
  state text not null default 'pending' check (state in ('pending', 'approved', 'rejected')),
  requested_by uuid not null references app.staff (id),
  requested_at timestamptz not null default now(),
  decided_by uuid references app.staff (id),
  decided_at timestamptz,
  constraint request_one_cause check (num_nonnulls(receipt_id, settlement_id) = 1),
  constraint request_two_people check (decided_by is null or decided_by <> requested_by)
);
create index money_back_requests_line on app.money_back_requests (line_id);
create unique index money_back_requests_open on app.money_back_requests (receipt_id)
  where state = 'pending';
create index money_back_requests_requester on app.money_back_requests (requested_by);
create index money_back_requests_decider on app.money_back_requests (decided_by);

-- Money received, and money that went back. Nothing here is ever changed.
create table app.receipts (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique,
  line_id uuid not null references app.commission_lines (id),
  kind text not null check (kind in ('receipt', 'reversal', 'refund')),
  amount_piastres bigint not null check (amount_piastres > 0),
  paid_on date not null,
  method text check (length(method) between 2 and 60),
  -- BR-54: the number of the e-invoice, typed by hand.
  invoice_no text check (length(invoice_no) between 1 and 60),
  document_id uuid references app.documents (id),
  contract_version_id uuid references app.contract_versions (id),
  reverses_receipt_id uuid unique references app.receipts (id),
  request_id uuid unique references app.money_back_requests (id),
  recorded_by uuid not null references app.staff (id),
  at timestamptz not null default now(),
  constraint receipt_whole check (kind <> 'receipt' or (method is not null and invoice_no is not null
    and document_id is not null and contract_version_id is not null)),
  constraint reversal_of_one check ((kind = 'reversal') = (reverses_receipt_id is not null)),
  constraint money_back_requested check ((kind = 'receipt') = (request_id is null))
);
create index receipts_line on app.receipts (line_id);
create index receipts_document on app.receipts (document_id);
create index receipts_contract on app.receipts (contract_version_id);
create index receipts_recorder on app.receipts (recorded_by);
alter table app.money_back_requests
  add constraint money_back_receipt_fk foreign key (receipt_id) references app.receipts (id);

select app.make_insert_only('app.commission_events');
select app.make_insert_only('app.settlement_decisions');
select app.make_insert_only('app.receipts');

do $$
declare t text;
begin
  foreach t in array array['commission_events', 'settlement_decisions', 'money_back_requests',
    'receipts'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

alter table app.documents
  drop constraint documents_kind_check,
  add constraint documents_kind_check check (kind in ('ownership', 'licence', 'contract',
    'payment_proof', 'authority', 'photo', 'owner_agreement', 'agreement_evidence', 'receipt_proof'));

-- D-03: top management decides what happens to money already received.
insert into app.role_permissions (role, permission, scope) values ('executive', 'settlement.decide', 'all');

-- ---------------------------------------------------------------- who may touch money

-- BR-24, BR-52, D-78: ran, confirmed, uploaded or checked the value, or is credited.
create function app.took_part(p_deal uuid, p_staff uuid) returns boolean
language sql stable set search_path = '' as $$
  select app.confirm_conflict(p_deal, p_staff) is not null
    or exists (select 1 from app.deals where id = p_deal and confirmed_by = p_staff)
$$;

-- Why the caller may not do this to the lines of this deal, or null. Top management holds these
-- as "conditional": only while no finance person is free to (BR-52), and never as a participant.
create function app.money_block(p_permission text, p_deal uuid) returns text
language sql stable set search_path = '' as $$
  select case
    when authz.permission_scope(p_permission) is null then 'no_permission'
    when p_permission in ('commission.approve', 'settlement.decide')
      and app.took_part(p_deal, authz.staff_id()) then 'participant'
    when authz.permission_scope(p_permission) = 'conditional' then case
      when app.took_part(p_deal, authz.staff_id()) then 'participant'
      when exists (select 1 from app.staff s join app.staff_roles r on r.staff_id = s.id
        where r.role = 'finance' and s.active and not app.took_part(p_deal, s.id))
        then 'finance_available' end
  end
$$;

create function app.approval_block(l app.commission_lines) returns text
language sql stable set search_path = '' as $$
  select coalesce(app.money_block('commission.approve', l.deal_id), case
    when l.needs_settlement then 'needs_settlement'
    when l.state <> 'awaiting_approval' or l.contract_version_id is null then 'not_awaiting'
    -- D-04.
    when l.vat_rate is null then 'no_vat'
    -- D-17: a claim of prior knowledge can cancel every line of the deal.
    when exists (select 1 from app.prior_knowledge_claims c join app.deals d on d.lead_id = c.lead_id
      where d.id = l.deal_id and c.state = 'pending') then 'prior_knowledge' end)
$$;

create function app.receipt_block(l app.commission_lines) returns text
language sql stable set search_path = '' as $$
  select coalesce(app.money_block('receipt.record', l.deal_id), case
    when l.needs_settlement then 'needs_settlement'
    when l.state not in ('due', 'partly_collected') then 'not_due' end)
$$;

-- ---------------------------------------------------------------- the engine, again

-- What the evidence says a line should be, apart from where it stands in approval and collection.
create function app.line_facts(l app.commission_lines) returns jsonb
language sql immutable set search_path = '' as $$
  select case when l.reason is not null then jsonb_build_object('reason', l.reason)
    else jsonb_build_object('rate', l.rate, 'rate_kind', l.rate_kind,
      'acknowledgment_id', l.acknowledgment_id, 'protection_id', l.protection_id,
      'agreement_id', l.agreement_id, 'broker_terms_id', l.broker_terms_id,
      'contract_version_id', l.contract_version_id, 'net_piastres', l.net_piastres,
      'vat_rate', l.vat_rate, 'vat_mode', l.vat_mode, 'vat_piastres', l.vat_piastres,
      'gross_piastres', l.gross_piastres) end
$$;

-- The line as the evidence has it now. Null when there is nothing and never was.
create function app.line_target(p_party uuid) returns app.commission_lines
language plpgsql stable set search_path = '' as $$
declare
  x app.deal_parties;
  d app.deals;
  c app.contract_versions;
  line app.commission_lines;
  e jsonb;
  v_vat jsonb;
  v_whole bigint;
begin
  select * into x from app.deal_parties where id = p_party;
  select * into d from app.deals where id = x.deal_id;
  select * into line from app.commission_lines where deal_party_id = x.id;
  e := case when d.stage in ('cancelled', 'not_completed') then '{"reason": "deal_ended"}'
    else app.line_evidence(x.id) end;
  if e ? 'reason' then
    if line.id is null then return null; end if;
    line.reason := e ->> 'reason';
    return line;
  end if;
  c := app.current_contract(d.id);
  v_vat := app.deal_vat(d.policy_version_id);
  line.deal_id := d.id;
  line.deal_party_id := x.id;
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
  return line;
end $$;

-- Where a line stands, from its approval and the money on it.
create function app.line_state(l app.commission_lines, p_stage text) returns text
language sql immutable set search_path = '' as $$
  select case
    when l.reason is not null then 'cancelled'
    when l.approval_id is null then
      case p_stage when 'completed' then 'awaiting_approval' else 'expected' end
    when l.collected_piastres = 0 then 'due'
    when l.collected_piastres < l.gross_piastres then 'partly_collected'
    else 'collected' end
$$;

-- The one place that writes a line that exists: it counts the version and keeps the history.
create function app.save_line(line app.commission_lines, p_cause text) returns void
language plpgsql set search_path = '' as $$
begin
  line.version := line.version + 1;
  line.updated_at := now();
  update app.commission_lines set state = line.state, reason = line.reason, rate = line.rate,
    rate_kind = line.rate_kind, acknowledgment_id = line.acknowledgment_id,
    protection_id = line.protection_id, agreement_id = line.agreement_id,
    broker_terms_id = line.broker_terms_id, contract_version_id = line.contract_version_id,
    net_piastres = line.net_piastres, vat_rate = line.vat_rate, vat_mode = line.vat_mode,
    vat_piastres = line.vat_piastres, gross_piastres = line.gross_piastres, updated_at = now(),
    version = line.version, approval_id = line.approval_id,
    collected_piastres = line.collected_piastres, needs_settlement = line.needs_settlement,
    kept_facts = line.kept_facts, flagged_facts = line.flagged_facts
    where id = line.id;
  insert into app.commission_line_history (line_id, cause, state, reason, rate, contract_version_id,
      net_piastres, vat_piastres, gross_piastres, staff_id)
    values (line.id, p_cause, line.state, line.reason, line.rate, line.contract_version_id,
      line.net_piastres, line.vat_piastres, line.gross_piastres, authz.staff_id());
end $$;

-- An approval stops counting. What was approved stays on record.
create function app.drop_approval(p_approval bigint) returns void
language sql set search_path = '' as $$
  insert into app.commission_events (line_id, kind, staff_id, contract_version_id, contract_sha256,
      session_confirmed, clause_confirmed, gross_piastres)
    select line_id, 'dropped', authz.staff_id(), contract_version_id, contract_sha256,
      session_confirmed, clause_confirmed, gross_piastres
    from app.commission_events where id = p_approval
$$;

create or replace function app.recalculate_deal(p_deal uuid, p_cause text) returns void
language plpgsql set search_path = '' as $$
declare
  d app.deals;
  x app.deal_parties;
  was app.commission_lines;
  line app.commission_lines;
  v_flag boolean;
  v_changed boolean;
begin
  -- Two changes of evidence, or a change and a payment, are worked out one after the other.
  perform pg_advisory_xact_lock(hashtextextended('app.commission:' || p_deal, 0));
  select * into d from app.deals where id = p_deal;
  for x in select * from app.deal_parties where deal_id = p_deal order by capacity loop
    select * into was from app.commission_lines where deal_party_id = x.id;
    -- D-03: a line that top management cancelled stays cancelled.
    if was.reason = 'settlement' then continue; end if;
    line := app.line_target(x.id);
    if was.id is null then
      if line.deal_party_id is null then continue; end if;
      line.id := gen_random_uuid();
      line.ref_no := app.next_ref('FEE');
      line.version := 1;
      line.collected_piastres := 0;
      line.needs_settlement := false;
      line.updated_at := now();
      line.state := app.line_state(line, d.stage);
      insert into app.commission_lines select line.*;
      insert into app.commission_line_history (line_id, cause, state, reason, rate,
          contract_version_id, net_piastres, vat_piastres, gross_piastres, staff_id)
        values (line.id, p_cause, line.state, line.reason, line.rate, line.contract_version_id,
          line.net_piastres, line.vat_piastres, line.gross_piastres, authz.staff_id());
      continue;
    end if;
    v_changed := app.line_facts(line) is distinct from app.line_facts(was);
    -- D-03: a line with money on it is never recalculated. It waits for a decision.
    if was.collected_piastres > 0 then
      v_flag := v_changed and app.line_facts(line) is distinct from was.kept_facts;
      -- A further change while it waits is saved too: nobody decides on figures they did not see.
      if v_flag is distinct from was.needs_settlement
          or v_flag and app.line_facts(line) is distinct from was.flagged_facts then
        was.needs_settlement := v_flag;
        was.flagged_facts := case when v_flag then app.line_facts(line) end;
        perform app.save_line(was, p_cause);
      end if;
      continue;
    end if;
    line.kept_facts := null;
    line.needs_settlement := false;
    -- BR-43, BR-45: whatever changes what is owed takes the approval with it.
    if v_changed then line.approval_id := null; end if;
    line.state := app.line_state(line, d.stage);
    if not v_changed and line.state = was.state and not was.needs_settlement then continue; end if;
    if v_changed and was.approval_id is not null then perform app.drop_approval(was.approval_id); end if;
    perform app.save_line(line, p_cause);
  end loop;
end $$;

-- D-87 with BR-71: a consent that already prices a line is not replaced by a later one.
do $$
declare v_body text := pg_get_functiondef('app.line_evidence(uuid)'::regprocedure);
begin
  v_body := replace(v_body,
    'order by (g.ref_no is not distinct from x.evidence ->> ''agreement'') desc, g.created_at desc',
    'order by (g.ref_no is not distinct from x.evidence ->> ''agreement'') desc,
        (g.id is not distinct from (select c.agreement_id from app.commission_lines c
          where c.deal_party_id = x.id)) desc, g.created_at desc');
  v_body := replace(v_body,
    'order by (t.ref_no is not distinct from x.evidence ->> ''terms'') desc, t.created_at desc',
    'order by (t.ref_no is not distinct from x.evidence ->> ''terms'') desc,
      (t.id is not distinct from (select c.broker_terms_id from app.commission_lines c
        where c.deal_party_id = x.id)) desc, t.created_at desc');
  if position('c.agreement_id from app.commission_lines c
          where' in v_body) = 0 or position('c.broker_terms_id from app.commission_lines c
        where' in v_body) = 0 then
    raise exception 'line_evidence did not change';
  end if;
  execute v_body;
end $$;

-- BR-25.
create or replace function app.deal_has_entitlement(p_deal uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.commission_lines where deal_id = p_deal
    and (approval_id is not null or collected_piastres > 0))
$$;

-- ---------------------------------------------------------------- the papers of a receipt

alter function app.document_gate(uuid, uuid, uuid, text, boolean) rename to document_gate_base;
create function app.document_gate(
  p_property uuid, p_deal uuid, p_lead uuid, p_kind text, p_write boolean)
returns text language plpgsql stable set search_path = '' as $$
begin
  if p_deal is not null and p_write and p_kind = 'receipt_proof' then
    if app.document_gate_base(p_property, p_deal, p_lead, p_kind, false) is not null
      then return 'NOT_FOUND'; end if;
    if app.money_block('receipt.record', p_deal) is not null then return 'FORBIDDEN'; end if;
    return case when (select stage from app.deals where id = p_deal) <> 'completed'
      then 'INVALID_TRANSITION' end;
  end if;
  -- A proof of money is for those who read commission.
  if p_deal is not null and p_kind = 'receipt_proof'
      and not exists (select 1 from app.deals d
        where d.id = p_deal and app.may_see_deal('commission.read', d)) then
    return 'NOT_FOUND';
  end if;
  return app.document_gate_base(p_property, p_deal, p_lead, p_kind, p_write);
end $$;

-- ---------------------------------------------------------------- commands

-- Takes the locks in one order for every money command, then reads the line. A person who cannot
-- see it learns nothing about it.
create function app.lock_line(p_line uuid) returns app.commission_lines
language plpgsql set search_path = '' as $$
declare
  d app.deals;
  l app.commission_lines;
  v_deal uuid := (select deal_id from app.commission_lines where id = p_line);
begin
  perform 1 from app.properties where id = (select property_id from app.deals where id = v_deal)
    for update;
  select * into d from app.deals where id = v_deal for no key update;
  if d.id is null or not app.may_see_deal('commission.read', d) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('app.commission:' || v_deal, 0));
  select * into l from app.commission_lines where id = p_line for update;
  return l;
end $$;

-- The same key with the same content is answered once. Null means: go on.
create function app.replay(p_key uuid, p_hash text, p_action text, p_line uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare v app.idempotency_keys;
begin
  perform pg_advisory_xact_lock(hashtextextended('app.idempotency:' || authz.staff_id() || p_key, 0));
  select * into v from app.idempotency_keys where account_id = authz.actor_id() and key = p_key;
  if not found then return null; end if;
  if v.request_hash = p_hash then return v.response; end if;
  return app.refuse('KEY_REUSED', p_action, 'commission_line', p_line::text);
end $$;

create function app.block_code(p_block text) returns text
language sql immutable set search_path = '' as $$
  select case p_block
    when 'no_permission' then 'FORBIDDEN'
    when 'participant' then 'TWO_PERSON_RULE'
    when 'finance_available' then 'FINANCE_AVAILABLE'
    when 'needs_settlement' then 'SETTLEMENT_NEEDED'
    when 'no_vat' then 'VAT_MISSING'
    when 'prior_knowledge' then 'PRIOR_KNOWLEDGE_OPEN'
    else 'LINE_NOT_READY' end
$$;

create function api.approve_line(p_line uuid, p_version int, p_contract uuid,
  p_session boolean, p_clause boolean, p_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l app.commission_lines;
  v_hash text := concat_ws(':', 'approve', p_line, p_version, p_contract, p_session, p_clause);
  v_code text;
  v_result jsonb;
  v_event bigint;
begin
  if not authz.has_permission('commission.approve') then
    return app.refuse('FORBIDDEN', 'commission.approve', 'commission_line', p_line::text);
  end if;
  v_result := app.replay(p_key, v_hash, 'commission.approve', p_line);
  if v_result is not null then return v_result; end if;
  l := app.lock_line(p_line);
  v_code := case
    when l.id is null then 'NOT_FOUND'
    when l.contract_version_id is distinct from p_contract then 'CONTRACT_CHANGED'
    when l.version <> p_version then 'STALE_VERSION'
    when app.approval_block(l) is not null then app.block_code(app.approval_block(l))
    when p_session is not true or p_clause is not true then 'CONFIRMATIONS_MISSING' end;
  if v_code is not null then
    return app.refuse(v_code, 'commission.approve', 'commission_line', p_line::text);
  end if;
  insert into app.commission_events (line_id, kind, staff_id, contract_version_id, contract_sha256,
      session_confirmed, clause_confirmed, gross_piastres)
    select l.id, 'approved', authz.staff_id(), v.id, doc.sha256, true, true, l.gross_piastres
    from app.contract_versions v join app.documents doc on doc.id = v.document_id
    where v.id = l.contract_version_id
    returning id into v_event;
  l.approval_id := v_event;
  l.state := app.line_state(l, 'completed');
  perform app.save_line(l, 'approved');
  perform app.write_audit('commission.approve', 'commission_line', l.id::text,
    p_detail => jsonb_build_object('value', l.gross_piastres));
  v_result := jsonb_build_object('ok', true, 'id', l.deal_id);
  insert into app.idempotency_keys values (authz.actor_id(), p_key, v_hash, v_result);
  return v_result;
end $$;

-- BR-54, BR-55.
create function api.record_receipt(p_line uuid, p_data jsonb, p_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l app.commission_lines;
  v_hash text := 'receipt:' || p_line || ':' || p_data::text;
  v_amount bigint := (p_data ->> 'amount')::bigint;
  v_paid date := (p_data ->> 'paidOn')::date;
  v_document uuid := (p_data ->> 'documentId')::uuid;
  v_code text;
  v_result jsonb;
begin
  if not authz.has_permission('receipt.record') then
    return app.refuse('FORBIDDEN', 'receipt.record', 'commission_line', p_line::text);
  end if;
  v_result := app.replay(p_key, v_hash, 'receipt.record', p_line);
  if v_result is not null then return v_result; end if;
  l := app.lock_line(p_line);
  v_code := case
    when l.id is null then 'NOT_FOUND'
    when l.contract_version_id is distinct from (p_data ->> 'contractVersionId')::uuid
      then 'CONTRACT_CHANGED'
    when app.receipt_block(l) is not null then app.block_code(app.receipt_block(l))
    when v_amount is null or v_amount <= 0 or v_amount > l.gross_piastres - l.collected_piastres
      then 'AMOUNT_OUT_OF_RANGE'
    when v_paid is null or v_paid > (now() at time zone 'Africa/Cairo')::date
      or coalesce(length(btrim(p_data ->> 'method')), 0) not between 2 and 60
      or coalesce(length(btrim(p_data ->> 'invoiceNo')), 0) not between 1 and 60
      then 'VALIDATION_FAILED'
    else app.deal_paper_problem(l.deal_id, v_document, 'receipt_proof') end;
  if v_code is not null then
    return app.refuse(v_code, 'receipt.record', 'commission_line', p_line::text);
  end if;
  insert into app.receipts (ref_no, line_id, kind, amount_piastres, paid_on, method, invoice_no,
      document_id, contract_version_id, recorded_by)
    values (app.next_ref('RC'), l.id, 'receipt', v_amount, v_paid, btrim(p_data ->> 'method'),
      btrim(p_data ->> 'invoiceNo'), v_document, l.contract_version_id, authz.staff_id());
  l.collected_piastres := l.collected_piastres + v_amount;
  l.state := app.line_state(l, 'completed');
  perform app.save_line(l, 'receipt');
  perform app.write_audit('receipt.record', 'commission_line', l.id::text,
    p_detail => jsonb_build_object('value', v_amount));
  v_result := jsonb_build_object('ok', true, 'id', l.deal_id);
  insert into app.idempotency_keys values (authz.actor_id(), p_key, v_hash, v_result);
  return v_result;
end $$;

create function api.request_reversal(p_receipt uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r app.receipts;
  l app.commission_lines;
  v_code text;
begin
  if not authz.has_permission('receipt.record') then
    return app.refuse('FORBIDDEN', 'receipt.reverse', 'receipt', p_receipt::text);
  end if;
  select * into r from app.receipts where id = p_receipt and kind = 'receipt';
  l := app.lock_line(r.line_id);
  v_code := case
    when l.id is null then 'NOT_FOUND'
    when app.money_block('receipt.record', l.deal_id) is not null
      then app.block_code(app.money_block('receipt.record', l.deal_id))
    when coalesce(length(btrim(p_reason)), 0) not between 3 and 500 then 'VALIDATION_FAILED'
    when exists (select 1 from app.receipts x where x.reverses_receipt_id = p_receipt)
      then 'ALREADY_REVERSED'
    when exists (select 1 from app.money_back_requests q
      where q.receipt_id = p_receipt and q.state = 'pending') then 'REQUEST_OPEN' end;
  if v_code is not null then
    return app.refuse(v_code, 'receipt.reverse', 'receipt', p_receipt::text);
  end if;
  insert into app.money_back_requests (line_id, receipt_id, amount_piastres, reason, requested_by)
    values (l.id, r.id, r.amount_piastres, btrim(p_reason), authz.staff_id());
  update app.commission_lines set version = version + 1 where id = l.id;
  perform app.write_audit('receipt.reverse', 'receipt', p_receipt::text);
  return jsonb_build_object('ok', true, 'id', l.deal_id);
end $$;

-- Money on the line that no refund is already waiting to give back.
create function app.money_held(l app.commission_lines) returns bigint
language sql stable set search_path = '' as $$
  select l.collected_piastres - coalesce((select sum(q.amount_piastres)::bigint
    from app.money_back_requests q
    where q.line_id = l.id and q.settlement_id is not null and q.state = 'pending'), 0)
$$;

-- Why the caller may not agree to this money going back, or null.
create function app.money_back_block(q app.money_back_requests) returns text
language sql stable set search_path = '' as $$
  select case
    when authz.permission_scope('receipt.reverse_approve') is null then 'no_permission'
    when q.requested_by = authz.staff_id() or exists (select 1 from app.receipts r
      where r.id = q.receipt_id and r.recorded_by = authz.staff_id()) then 'participant' end
$$;

create function api.decide_money_back(p_request uuid, p_approve boolean, p_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  q app.money_back_requests;
  l app.commission_lines;
  v_hash text := concat_ws(':', 'money_back', p_request, p_approve);
  v_code text;
  v_result jsonb;
begin
  if not authz.has_permission('receipt.reverse_approve') then
    return app.refuse('FORBIDDEN', 'receipt.reverse_approve', 'money_back', p_request::text);
  end if;
  v_result := app.replay(p_key, v_hash, 'receipt.reverse_approve', p_request);
  if v_result is not null then return v_result; end if;
  l := app.lock_line((select line_id from app.money_back_requests where id = p_request));
  select * into q from app.money_back_requests where id = p_request for update;
  v_code := case
    when l.id is null or q.id is null then 'NOT_FOUND'
    when q.state <> 'pending' then 'REQUEST_DECIDED'
    when app.money_back_block(q) is not null then app.block_code(app.money_back_block(q))
    -- A refund carries out a decision already taken: it waits, it is not refused.
    when p_approve is null or (not p_approve and q.settlement_id is not null) then 'VALIDATION_FAILED'
    -- A reversal leaves alone what a refund is already waiting to give back.
    when p_approve and q.amount_piastres >
      case when q.receipt_id is null then l.collected_piastres else app.money_held(l) end
      then 'AMOUNT_OUT_OF_RANGE' end;
  if v_code is not null then
    return app.refuse(v_code, 'receipt.reverse_approve', 'money_back', p_request::text);
  end if;
  update app.money_back_requests set state = case when p_approve then 'approved' else 'rejected' end,
    decided_by = authz.staff_id(), decided_at = now() where id = q.id;
  if p_approve then
    insert into app.receipts (ref_no, line_id, kind, amount_piastres, paid_on, reverses_receipt_id,
        request_id, recorded_by)
      values (app.next_ref('RC'), l.id,
        case when q.receipt_id is null then 'refund' else 'reversal' end, q.amount_piastres,
        (now() at time zone 'Africa/Cairo')::date, q.receipt_id, q.id, authz.staff_id());
    l.collected_piastres := l.collected_piastres - q.amount_piastres;
    l.state := app.line_state(l, 'completed');
    perform app.save_line(l, 'money_back');
    -- With no money left on it, a line that waited for a decision follows the evidence again.
    if l.collected_piastres = 0 then perform app.recalculate_deal(l.deal_id, 'money_back'); end if;
  else
    update app.commission_lines set version = version + 1 where id = l.id;
  end if;
  perform app.write_audit('receipt.reverse_approve', 'money_back', q.id::text,
    p_detail => jsonb_build_object('approved', p_approve, 'value', q.amount_piastres));
  v_result := jsonb_build_object('ok', true, 'id', l.deal_id);
  insert into app.idempotency_keys values (authz.actor_id(), p_key, v_hash, v_result);
  return v_result;
end $$;

create function app.settle_options(l app.commission_lines) returns text[]
language plpgsql stable set search_path = '' as $$
declare t app.commission_lines := app.line_target(l.deal_party_id);
begin
  if not l.needs_settlement then return '{}'; end if;
  if t.reason is not null then return array['keep', 'cancel']; end if;
  return array['keep',
    case when t.gross_piastres < app.money_held(l) then 'refund' else 'collect' end, 'cancel'];
end $$;

-- D-03.
create function api.settle_line(p_line uuid, p_version int, p_decision text, p_reason text, p_key uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  l app.commission_lines;
  t app.commission_lines;
  v_hash text := concat_ws(':', 'settle', p_line, p_version, p_decision, p_reason);
  v_code text;
  v_result jsonb;
  v_before jsonb;
  v_held bigint;
  v_back bigint;
  v_id uuid;
begin
  if not authz.has_permission('settlement.decide') then
    return app.refuse('FORBIDDEN', 'settlement.decide', 'commission_line', p_line::text);
  end if;
  v_result := app.replay(p_key, v_hash, 'settlement.decide', p_line);
  if v_result is not null then return v_result; end if;
  l := app.lock_line(p_line);
  v_code := case
    when l.id is null then 'NOT_FOUND'
    when l.version <> p_version then 'STALE_VERSION'
    when app.money_block('settlement.decide', l.deal_id) is not null
      then app.block_code(app.money_block('settlement.decide', l.deal_id))
    when not (p_decision = any (app.settle_options(l)))
      or coalesce(length(btrim(p_reason)), 0) not between 3 and 500 then 'VALIDATION_FAILED' end;
  if v_code is not null then
    return app.refuse(v_code, 'settlement.decide', 'commission_line', p_line::text);
  end if;
  v_before := to_jsonb(l);
  v_held := app.money_held(l);
  t := app.line_target(l.deal_party_id);
  insert into app.settlement_decisions (line_id, decision, reason, staff_id, line_before, facts_after)
    values (l.id, p_decision, btrim(p_reason), authz.staff_id(), v_before, app.line_facts(t))
    returning id into v_id;
  if p_decision = 'keep' then
    l.kept_facts := app.line_facts(t);
  elsif p_decision = 'cancel' then
    if l.approval_id is not null then perform app.drop_approval(l.approval_id); end if;
    l.approval_id := null;
    l.reason := 'settlement';
    l.state := 'cancelled';
    v_back := v_held;
  else
    t.id := l.id;
    t.version := l.version;
    t.collected_piastres := l.collected_piastres;
    t.kept_facts := null;
    if p_decision = 'collect' then
      -- The amount changed, so the approval went with it (BR-43).
      if l.approval_id is not null then perform app.drop_approval(l.approval_id); end if;
      t.approval_id := null;
    else
      -- What is left after the refund was already approved and received in full.
      t.approval_id := l.approval_id;
      v_back := v_held - t.gross_piastres;
    end if;
    t.state := app.line_state(t, 'completed');
    l := t;
  end if;
  l.needs_settlement := false;
  perform app.save_line(l, 'settlement');
  if v_back > 0 then
    insert into app.money_back_requests (line_id, settlement_id, amount_piastres, reason, requested_by)
      values (l.id, v_id, v_back, btrim(p_reason), authz.staff_id());
  end if;
  perform app.write_audit('settlement.decide', 'commission_line', l.id::text,
    p_detail => jsonb_build_object('decision', p_decision));
  v_result := jsonb_build_object('ok', true, 'id', l.deal_id);
  insert into app.idempotency_keys values (authz.actor_id(), p_key, v_hash, v_result);
  return v_result;
end $$;

-- ---------------------------------------------------------------- reads

create function app.line_view(l app.commission_lines) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_approve text := app.approval_block(l);
  v_receipt text := app.receipt_block(l);
  v_settle text := app.money_block('settlement.decide', l.deal_id);
  t app.commission_lines;
begin
  if l.needs_settlement then t := app.line_target(l.deal_party_id); end if;
  return jsonb_build_object(
    'id', l.id, 'version', l.version, 'refNo', l.ref_no, 'rate', trim_scale(l.rate)::text,
    'rateKind', l.rate_kind, 'net', l.net_piastres::text, 'vat', l.vat_piastres::text,
    'gross', l.gross_piastres::text, 'collected', l.collected_piastres::text,
    'contractVersionId', l.contract_version_id,
    'needsSettlement', l.needs_settlement,
    'proposed', case when l.needs_settlement then
      jsonb_build_object('gross', case when t.reason is null then t.gross_piastres::text end) end,
    'approvedBy', (select app.staff_name(e.staff_id) from app.commission_events e where e.id = l.approval_id),
    'history', (select jsonb_agg(jsonb_build_object('at', h.at, 'cause', h.cause, 'state', h.state,
        'net', h.net_piastres::text, 'gross', h.gross_piastres::text) order by h.id desc)
      from app.commission_line_history h where h.line_id = l.id),
    'receipts', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'refNo', r.ref_no,
        'kind', r.kind, 'amount', r.amount_piastres::text, 'paidOn', r.paid_on, 'method', r.method,
        'invoiceNo', r.invoice_no, 'documentId', r.document_id, 'by', app.staff_name(r.recorded_by),
        'canReverse', r.kind = 'receipt' and app.money_block('receipt.record', l.deal_id) is null
          and not exists (select 1 from app.receipts x where x.reverses_receipt_id = r.id)
          and not exists (select 1 from app.money_back_requests q
            where q.receipt_id = r.id and q.state = 'pending'))
        order by r.at, r.ref_no), '[]')
      from app.receipts r where r.line_id = l.id),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id,
        'kind', case when q.receipt_id is null then 'refund' else 'reversal' end,
        'amount', q.amount_piastres::text, 'reason', q.reason,
        'by', app.staff_name(q.requested_by), 'canDecide', app.money_back_block(q) is null)
        order by q.requested_at), '[]')
      from app.money_back_requests q where q.line_id = l.id and q.state = 'pending'),
    'can', jsonb_build_object(
      'approve', v_approve is null,
      -- Said only to someone who could otherwise do it, about a line that is waiting.
      'approveBlock', case when l.state = 'awaiting_approval' and v_approve <> 'no_permission'
        then v_approve end,
      'receipt', v_receipt is null,
      'receiptBlock', case when l.state in ('due', 'partly_collected') and v_receipt <> 'no_permission'
        then v_receipt end,
      'settle', case when v_settle is null then to_jsonb(app.settle_options(l)) else '[]' end));
end $$;

create or replace function app.deal_commission(p_deal uuid, p_amounts boolean) returns jsonb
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
    'line', case when p_amounts and l.id is not null then app.line_view(l) end
  ) order by array_position(array['client', 'owner', 'broker'], x.capacity)), '[]')
  from app.deal_parties x join app.deals d on d.id = x.deal_id
    left join app.commission_lines l on l.deal_party_id = x.id
  where x.deal_id = p_deal
$$;

-- The lines a finance person works through, oldest change first.
create function api.list_commissions(p_tab text, p_page int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not authz.has_permission('commission.read') then
    return app.refuse('FORBIDDEN', 'commission.read', 'commission_line', p_tab);
  end if;
  with mine as (
    select l.*, d.ref_no as deal_ref,
      exists (select 1 from app.money_back_requests q
        where q.line_id = l.id and q.state = 'pending') as money_back
    from app.commission_lines l join app.deals d on d.id = l.deal_id
    where app.may_see_deal('commission.read', d)
  ), tab as (
    select * from mine where case p_tab
      when 'approval' then state = 'awaiting_approval' and not needs_settlement
      when 'collection' then state in ('due', 'partly_collected') and not needs_settlement
      when 'settlement' then needs_settlement
      when 'money_back' then money_back
      else true end
  )
  select jsonb_build_object('ok', true, 'total', (select count(*) from tab),
    'lines', coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'refNo', p.ref_no,
        'dealId', p.deal_id, 'dealRef', p.deal_ref, 'capacity', x.capacity, 'state', p.state,
        'needsSettlement', p.needs_settlement, 'moneyBack', p.money_back,
        'gross', p.gross_piastres::text, 'collected', p.collected_piastres::text,
        'updatedAt', p.updated_at) order by p.updated_at, p.ref_no), '[]'))
    into v_result
  from (select * from tab order by updated_at, ref_no limit 25 offset (greatest(p_page, 1) - 1) * 25) p
    join app.deal_parties x on x.id = p.deal_party_id;
  return v_result;
end $$;

grant execute on function
  api.approve_line(uuid, int, uuid, boolean, boolean, uuid),
  api.record_receipt(uuid, jsonb, uuid),
  api.request_reversal(uuid, text),
  api.decide_money_back(uuid, boolean, uuid),
  api.settle_line(uuid, int, text, text, uuid),
  api.list_commissions(text, int)
to authenticated;
