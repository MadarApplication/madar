-- Decisions approved with module 3.2: D-78 (who else may not confirm), D-81 (the request is won)
-- and D-83 (the amount and date of the first payment).

-- ---------------------------------------------------------------- D-81

insert into app.close_reasons (code, position) values ('won', 8);

-- Only a completed deal wins a request. A person cannot say so by hand.
alter function api.close_lead(uuid, int, text, text) rename to close_lead_base;
alter function api.close_lead_base(uuid, int, text, text) set schema app;
revoke execute on function app.close_lead_base(uuid, int, text, text) from authenticated;

create function api.close_lead(p_lead uuid, p_version int, p_reason text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_reason = 'won' then
    return app.refuse('VALIDATION_FAILED', 'lead.close', 'lead', p_lead::text);
  end if;
  return app.close_lead_base(p_lead, p_version, p_reason, p_note);
end $$;

-- ---------------------------------------------------------------- D-78, D-82

-- Why this person may not confirm the deal, or null. The same people will not approve it (3.4).
create function app.confirm_conflict(p_deal uuid, p_staff uuid) returns text
language sql stable set search_path = '' as $$
  select case
    when app.ran_deal(p_deal, p_staff) then 'runs_deal'
    when exists (select 1 from app.contract_versions where deal_id = p_deal
      and (reviewed_by = p_staff or uploaded_by = p_staff)) then 'reviewed_value'
    when exists (select 1 from app.deal_parties where deal_id = p_deal
      and (source_staff_id = p_staff or closer_staff_id = p_staff)) then 'credited' end
$$;

create or replace function api.confirm_completion(p_deal uuid, p_version int, p_contract uuid, p_key uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb;
  d app.deals;
  c app.contract_versions;
  v_hash text := p_deal::text || ':' || p_contract::text;
  v_before app.idempotency_keys;
  v_code text;
  v_result jsonb;
begin
  if not authz.has_permission('deal.confirm') then
    return app.refuse('FORBIDDEN', 'deal.complete', 'deal', p_deal::text);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.idempotency:' || authz.staff_id() || p_key, 0));
  select * into v_before from app.idempotency_keys where account_id = authz.actor_id() and key = p_key;
  if found then
    if v_before.request_hash = v_hash then return v_before.response; end if;
    return app.refuse('KEY_REUSED', 'deal.complete', 'deal', p_deal::text);
  end if;
  v_refusal := app.refuse_deal_command('deal.complete', p_deal, p_version, 'deal.confirm');
  if v_refusal is not null then return v_refusal; end if;
  select * into d from app.deals where id = p_deal;
  c := app.current_contract(p_deal);
  v_code := case
    when d.stage <> 'documentation' then 'INVALID_TRANSITION'
    when app.confirm_conflict(p_deal, authz.staff_id()) is not null then 'TWO_PERSON_RULE'
    when c.id is null then 'CONTRACT_MISSING'
    when c.id <> p_contract then 'CONTRACT_CHANGED'
    when d.payment_document_id is null then 'PAYMENT_PROOF_MISSING' end;
  if v_code is not null then return app.refuse(v_code, 'deal.complete', 'deal', p_deal::text); end if;
  update app.deals set stage = 'completed', confirmed_by = authz.staff_id(), confirmed_at = now(),
    completed_contract_id = c.id, ended_at = now(), version = version + 1 where id = p_deal;
  insert into app.deal_stage_events (deal_id, from_stage, to_stage, actor_id, owner_id)
    values (p_deal, 'documentation', 'completed', authz.staff_id(), d.owner_id);
  perform app.close_offer(p_deal);
  -- D-81: the request got what it asked for.
  update app.leads set stage = 'closed', close_reason = 'won', next_follow_up_on = null,
    version = version + 1 where id = d.lead_id;
  insert into app.lead_activities (lead_id, kind, staff_id) values (d.lead_id, 'stage', authz.staff_id());
  perform app.notify(array[d.owner_id], 'deal.completed', 'deal', p_deal::text);
  perform app.write_audit('deal.complete', 'deal', p_deal::text,
    p_detail => jsonb_build_object('version', c.version_no, 'value', c.value_piastres));
  v_result := jsonb_build_object('ok', true, 'id', p_deal);
  insert into app.idempotency_keys values (authz.actor_id(), p_key, v_hash, v_result);
  return v_result;
end $$;

-- ---------------------------------------------------------------- D-83

alter table app.deals
  add column payment_piastres bigint check (payment_piastres > 0),
  add column payment_paid_on date,
  add constraint deal_payment_whole check (num_nulls(payment_document_id, payment_piastres,
    payment_paid_on) in (0, 3));

drop function api.record_payment_proof(uuid, int, uuid);

create function api.record_payment_proof(
  p_deal uuid, p_version int, p_document uuid, p_amount bigint, p_paid_on date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_deal_command('deal.payment_proof', p_deal, p_version, 'contract.upload');
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  v_code := case
    when (select stage from app.deals where id = p_deal) <> 'documentation' then 'INVALID_TRANSITION'
    when p_amount is null or p_amount <= 0 or p_paid_on is null
      or p_paid_on > (now() at time zone 'Africa/Cairo')::date then 'VALIDATION_FAILED'
    else app.deal_paper_problem(p_deal, p_document, 'payment_proof') end;
  if v_code is not null then
    return app.refuse(v_code, 'deal.payment_proof', 'deal', p_deal::text);
  end if;
  update app.deals set payment_document_id = p_document, payment_piastres = p_amount,
    payment_paid_on = p_paid_on, payment_recorded_by = authz.staff_id(),
    payment_recorded_at = now(), version = version + 1 where id = p_deal;
  perform app.write_audit('deal.payment_proof', 'deal', p_deal::text,
    p_detail => jsonb_build_object('value', p_amount));
  return jsonb_build_object('ok', true, 'id', p_deal);
end $$;

create or replace function api.read_deal(p_deal uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb := app.read_deal_base(p_deal);
  d app.deals;
  c app.contract_versions;
  v_upload boolean;
  v_block text;
begin
  if not (v_result ->> 'ok')::boolean then return v_result; end if;
  select * into d from app.deals where id = p_deal;
  c := app.current_contract(p_deal);
  v_upload := authz.has_permission('contract.upload') and app.may_see_deal('contract.upload', d);
  -- Why this person cannot confirm now, so that the screen says it instead of failing.
  v_block := case
    when d.stage <> 'documentation' or not authz.has_permission('deal.confirm') then null
    when app.confirm_conflict(p_deal, authz.staff_id()) is not null
      then app.confirm_conflict(p_deal, authz.staff_id())
    when c.id is null then 'no_contract'
    when d.payment_document_id is null then 'no_payment' end;
  return v_result || jsonb_build_object(
    'contracts', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'no', v.version_no,
        'value', v.value_piastres::text, 'endsOn', v.ends_on, 'sessionNote', v.session_note,
        'documentId', v.document_id, 'reviewedBy', app.staff_name(v.reviewed_by), 'at', v.reviewed_at)
        order by v.version_no desc), '[]')
      from app.contract_versions v where v.deal_id = p_deal),
    'payment', case when d.payment_document_id is not null then jsonb_build_object(
      'documentId', d.payment_document_id, 'by', app.staff_name(d.payment_recorded_by),
      'at', d.payment_recorded_at, 'amount', d.payment_piastres::text, 'paidOn', d.payment_paid_on) end,
    'confirmedBy', app.staff_name(d.confirmed_by),
    'leaseUntil', (select max(k.expires_on) from app.scope_locks k where k.deal_id = p_deal),
    'terminatedOn', d.terminated_on, 'terminationReason', d.termination_reason,
    'can', (v_result -> 'can') || jsonb_build_object(
      'contract', v_upload and (d.stage = 'documentation' or d.stage = 'completed'
        and (d.operation = 'sale' or exists (select 1 from app.scope_locks k
          where k.deal_id = p_deal and k.released_at is null))),
      'payment', v_upload and d.stage = 'documentation',
      'confirm', d.stage = 'documentation' and authz.has_permission('deal.confirm') and v_block is null,
      'confirmBlock', v_block,
      'terminate', d.stage = 'completed' and d.operation = 'rent' and d.terminated_on is null
        and authz.has_permission('deal.manage') and app.may_see_deal('deal.manage', d)
        and exists (select 1 from app.scope_locks k where k.deal_id = p_deal and k.released_at is null)));
end $$;

grant execute on function
  api.close_lead(uuid, int, text, text),
  api.record_payment_proof(uuid, int, uuid, bigint, date)
to authenticated;
