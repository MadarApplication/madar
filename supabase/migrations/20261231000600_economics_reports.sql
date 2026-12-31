-- Module 3.5: deal economics, the sales dashboard and the data for team incentives
-- (specification 1.3; appendix, team incentives; BR-06, BR-34; D-12; C-54).

-- ---------------------------------------------------------------- tables

-- What a deal cost Madar. Nothing is changed: a wrong entry is reversed by a second row.
-- There is no kind for paying a broker or a referrer (BR-06, BR-34). The staff incentive is a
-- figure somebody enters; nothing works it out (D-12).
create table app.deal_costs (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references app.deals (id),
  kind text not null check (kind in ('advertising', 'transport', 'incentive', 'other')),
  amount_piastres bigint not null check (amount_piastres > 0),
  note text check (length(note) between 2 and 300),
  reverses_id uuid unique references app.deal_costs (id),
  entered_by uuid not null references app.staff (id),
  at timestamptz not null default now(),
  constraint reversal_with_reason check (reverses_id is null or note is not null)
);
create index deal_costs_deal on app.deal_costs (deal_id);
create index deal_costs_staff on app.deal_costs (entered_by);
select app.make_insert_only('app.deal_costs');

-- What was spent on adverts in a month, by area: typed in, and corrected by typing again.
create table app.ad_spend (
  month date not null check (extract(day from month) = 1),
  area_id uuid not null references app.areas (id),
  amount_piastres bigint not null check (amount_piastres >= 0),
  entered_by uuid not null references app.staff (id),
  at timestamptz not null default now(),
  primary key (month, area_id)
);
create index ad_spend_area on app.ad_spend (area_id);
create index ad_spend_staff on app.ad_spend (entered_by);

do $$
declare t text;
begin
  foreach t in array array['deal_costs', 'ad_spend'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

-- "Managers only".
insert into app.role_permissions (role, permission, scope) values
  ('sales_manager', 'report.ad_spend', 'all'), ('executive', 'report.ad_spend', 'all');

-- ---------------------------------------------------------------- the economics of one deal

-- Null unless the caller may read commission of this deal.
create function app.economics_deal(p_deal uuid) returns app.deals
language sql stable set search_path = '' as $$
  select d.* from app.deals d where d.id = p_deal and app.may_see_deal('commission.read', d)
$$;

create function api.deal_economics(p_deal uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d app.deals := app.economics_deal(p_deal);
  v_net bigint;
  v_cost bigint;
begin
  if not authz.has_permission('commission.read') then
    return app.refuse('FORBIDDEN', 'economics.read', 'deal', p_deal::text);
  end if;
  if d.id is null then return app.refuse('NOT_FOUND', 'economics.read', 'deal', p_deal::text); end if;
  -- Every party's commission is revenue, the broker's fee included (BR-06).
  select sum(net_piastres) into v_net from app.commission_lines
    where deal_id = p_deal and state <> 'cancelled';
  -- A deal that fell through brings nothing, so what was spent on it shows as a loss.
  if d.stage in ('cancelled', 'not_completed') then v_net := 0; end if;
  select coalesce(sum(case when reverses_id is null then amount_piastres else -amount_piastres end), 0)
    into v_cost from app.deal_costs where deal_id = p_deal;
  return jsonb_build_object('ok', true,
    'revenue', v_net::text,
    'unpriced', (select count(*) from app.commission_lines
      where deal_id = p_deal and state <> 'cancelled' and net_piastres is null),
    'collected', (select coalesce(sum(collected_piastres), 0)::text from app.commission_lines
      where deal_id = p_deal),
    'costTotal', v_cost::text,
    'contribution', (v_net - v_cost)::text,
    'costs', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind,
        'amount', c.amount_piastres::text, 'note', c.note, 'by', app.staff_name(c.entered_by),
        'at', c.at, 'reversal', c.reverses_id is not null,
        'canReverse', c.reverses_id is null and authz.has_permission('economics.write')
          and app.may_see_deal('economics.write', d)
          and not exists (select 1 from app.deal_costs r where r.reverses_id = c.id))
        order by c.at, c.id), '[]')
      from app.deal_costs c where c.deal_id = p_deal),
    'canWrite', authz.has_permission('economics.write') and app.may_see_deal('economics.write', d));
end $$;

create function api.add_deal_cost(
  p_deal uuid, p_kind text, p_amount bigint, p_note text, p_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d app.deals := app.economics_deal(p_deal);
  v_hash text := concat_ws(':', 'cost', p_deal, p_kind, p_amount, p_note);
  v_before app.idempotency_keys;
  v_result jsonb;
  v_code text;
begin
  if not authz.has_permission('economics.write') then
    return app.refuse('FORBIDDEN', 'economics.write', 'deal', p_deal::text);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.idempotency:' || authz.staff_id() || p_key, 0));
  select * into v_before from app.idempotency_keys where account_id = authz.actor_id() and key = p_key;
  if found then
    if v_before.request_hash = v_hash then return v_before.response; end if;
    return app.refuse('KEY_REUSED', 'economics.write', 'deal', p_deal::text);
  end if;
  v_code := case
    when d.id is null then 'NOT_FOUND'
    when not app.may_see_deal('economics.write', d) then 'FORBIDDEN'
    when p_kind not in ('advertising', 'transport', 'incentive', 'other')
      or p_amount is null or p_amount <= 0
      or (p_note is not null and length(btrim(p_note)) not between 2 and 300)
      then 'VALIDATION_FAILED' end;
  if v_code is not null then return app.refuse(v_code, 'economics.write', 'deal', p_deal::text); end if;
  insert into app.deal_costs (deal_id, kind, amount_piastres, note, entered_by)
    values (p_deal, p_kind, p_amount, btrim(p_note), authz.staff_id());
  perform app.write_audit('economics.write', 'deal', p_deal::text,
    p_detail => jsonb_build_object('value', p_amount));
  v_result := jsonb_build_object('ok', true, 'id', p_deal);
  insert into app.idempotency_keys values (authz.actor_id(), p_key, v_hash, v_result);
  return v_result;
end $$;

create function api.reverse_deal_cost(p_cost uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c app.deal_costs;
  d app.deals;
  v_code text;
begin
  if not authz.has_permission('economics.write') then
    return app.refuse('FORBIDDEN', 'economics.write', 'deal_cost', p_cost::text);
  end if;
  select * into c from app.deal_costs where id = p_cost and reverses_id is null;
  d := app.economics_deal(c.deal_id);
  v_code := case
    when d.id is null then 'NOT_FOUND'
    when not app.may_see_deal('economics.write', d) then 'FORBIDDEN'
    when coalesce(length(btrim(p_reason)), 0) not between 3 and 300 then 'VALIDATION_FAILED' end;
  if v_code is not null then
    return app.refuse(v_code, 'economics.write', 'deal_cost', p_cost::text);
  end if;
  insert into app.deal_costs (deal_id, kind, amount_piastres, note, reverses_id, entered_by)
    values (c.deal_id, c.kind, c.amount_piastres, btrim(p_reason), c.id, authz.staff_id())
    on conflict (reverses_id) do nothing;
  if not found then
    return app.refuse('ALREADY_REVERSED', 'economics.write', 'deal_cost', p_cost::text);
  end if;
  perform app.write_audit('economics.write', 'deal', c.deal_id::text,
    p_detail => jsonb_build_object('value', -c.amount_piastres));
  return jsonb_build_object('ok', true, 'id', c.deal_id);
end $$;

-- ---------------------------------------------------------------- advert spend

create function api.set_ad_spend(p_month date, p_area uuid, p_amount bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  v_code := case
    when not authz.has_permission('report.ad_spend') then 'FORBIDDEN'
    when p_month is null or extract(day from p_month) <> 1 or p_amount is null or p_amount < 0
      or p_month > (now() at time zone 'Africa/Cairo')::date
      or not exists (select 1 from app.areas where id = p_area) then 'VALIDATION_FAILED' end;
  if v_code is not null then
    return app.refuse(v_code, 'report.ad_spend', 'area', p_area::text);
  end if;
  insert into app.ad_spend (month, area_id, amount_piastres, entered_by)
    values (p_month, p_area, p_amount, authz.staff_id())
    on conflict (month, area_id) do update set amount_piastres = excluded.amount_piastres,
      entered_by = excluded.entered_by, at = now();
  perform app.write_audit('report.ad_spend', 'area', p_area::text,
    p_detail => jsonb_build_object('month', p_month, 'value', p_amount));
  return jsonb_build_object('ok', true, 'id', p_area);
end $$;

-- ---------------------------------------------------------------- the sales dashboard

-- One row for each thing that happened in the period: what, who it counts for, and where.
create function app.sales_events(p_from timestamptz, p_to timestamptz)
returns table (metric text, staff_id uuid, area_id uuid)
language sql stable set search_path = '' as $$
  -- Verified: the second approval, the first time. It counts for whoever added the property.
  select 'verified', p.added_by, p.area_id
    from (select r.property_id, min(r.at) as at from app.property_reviews r
      where r.step = 2 and r.decision = 'approve' group by r.property_id) v
    join app.properties p on p.id = v.property_id
    where v.at >= p_from and v.at < p_to
  union all
  -- Qualified: the first time, whatever the request did afterwards.
  select 'qualified', s.id, l.area_id
    from (select distinct on (a.record_id) a.record_id, a.actor_account_id, a.at from app.audit_log a
      where a.action = 'lead.qualify' and a.result = 'ok' order by a.record_id, a.at) q
    join app.leads l on l.id = q.record_id::uuid
    join app.staff s on s.account_id = q.actor_account_id
    where q.at >= p_from and q.at < p_to
  union all
  select 'viewings', a.staff_id, l.area_id
    from app.attendance_records a join app.viewings v on v.id = a.viewing_id
    join app.leads l on l.id = v.lead_id
    where a.at >= p_from and a.at < p_to
  union all
  -- A deal counts for whoever ran it when it completed, whoever runs it now.
  select 'deals', e.owner_id, p.area_id
    from app.deal_stage_events e join app.deals d on d.id = e.deal_id
    join app.properties p on p.id = d.property_id
    where e.to_stage = 'completed' and e.from_stage <> 'completed' and e.at >= p_from and e.at < p_to
  union all
  select 'requests', l.assignee_id, l.area_id from app.leads l
    where l.created_at >= p_from and l.created_at < p_to
$$;

create function api.sales_report(p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_scope text := authz.permission_scope('report.sales');
  v_mine uuid;
  v_start timestamptz := p_from::timestamp at time zone 'Africa/Cairo';
  v_end timestamptz := (p_to + 1)::timestamp at time zone 'Africa/Cairo';
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_month boolean;
  v_result jsonb;
  v_money jsonb;
  v_spend bigint;
  v_deals bigint;
begin
  if v_scope is null then
    return app.refuse('FORBIDDEN', 'report.read', 'report', 'sales');
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    return app.refuse('VALIDATION_FAILED', 'report.read', 'report', 'sales');
  end if;
  if v_scope <> 'all' then v_mine := authz.staff_id(); end if;
  v_month := extract(day from p_from) = 1 and p_to = (p_from + interval '1 month')::date - 1;

  with events as (
    select * from app.sales_events(v_start, v_end) e where v_mine is null or e.staff_id = v_mine
  ), open_work as (
    select l.assignee_id as staff_id, count(*) as open,
      count(*) filter (where l.next_follow_up_on < v_today) as overdue,
      coalesce(sum((select count(*) from app.viewings v where v.lead_id = l.id and v.state = 'scheduled'
        and v.starts_at >= v_today::timestamp at time zone 'Africa/Cairo')), 0) as upcoming
    from app.leads l where l.stage <> 'closed' and l.assignee_id is not null
      and (v_mine is null or l.assignee_id = v_mine)
    group by l.assignee_id
  ), people as (
    select staff_id from events where staff_id is not null
    union select staff_id from open_work
    union select v_mine where v_mine is not null
  )
  select jsonb_build_object(
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.staff_id, 'name', app.staff_name(p.staff_id),
        'open', coalesce(w.open, 0), 'overdue', coalesce(w.overdue, 0),
        'upcoming', coalesce(w.upcoming, 0),
        'verified', (select count(*) from events e where e.staff_id = p.staff_id and e.metric = 'verified'),
        'qualified', (select count(*) from events e where e.staff_id = p.staff_id and e.metric = 'qualified'),
        'viewings', (select count(*) from events e where e.staff_id = p.staff_id and e.metric = 'viewings'),
        'deals', (select count(*) from events e where e.staff_id = p.staff_id and e.metric = 'deals'),
        'requests', (select count(*) from events e where e.staff_id = p.staff_id and e.metric = 'requests'))
        order by app.staff_name(p.staff_id), p.staff_id), '[]')
      from people p left join open_work w on w.staff_id = p.staff_id),
    'areas', (select coalesce(jsonb_agg(row order by row ->> 'name' nulls last), '[]') from (
      select jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name_ar,
        'verified', count(*) filter (where e.metric = 'verified'),
        'qualified', count(*) filter (where e.metric = 'qualified'),
        'viewings', count(*) filter (where e.metric = 'viewings'),
        'deals', count(*) filter (where e.metric = 'deals'),
        'requests', count(*) filter (where e.metric = 'requests')) as row
      from events e left join app.areas a on a.id = e.area_id group by a.id, a.code, a.name_ar) x),
    'totals', (select jsonb_build_object(
        'verified', count(*) filter (where metric = 'verified'),
        'qualified', count(*) filter (where metric = 'qualified'),
        'viewings', count(*) filter (where metric = 'viewings'),
        'deals', count(*) filter (where metric = 'deals'),
        'requests', count(*) filter (where metric = 'requests')) from events),
    -- C-54: the requests of this period that have completed by now, beside the plain ratio.
    'cohort', (select jsonb_build_object('requests', count(*), 'completed', count(*) filter (where
        exists (select 1 from app.deals d where d.lead_id = l.id and d.stage = 'completed')))
      from app.leads l where l.created_at >= v_start and l.created_at < v_end
        and (v_mine is null or l.assignee_id = v_mine)),
    'daysToClose', (select jsonb_build_object(
        'average', round(avg(x.days)::numeric, 1),
        'median', round((percentile_cont(0.5) within group (order by x.days))::numeric, 1))
      from (select extract(epoch from e.at - l.created_at) / 86400 as days
        from app.deal_stage_events e join app.deals d on d.id = e.deal_id
        join app.leads l on l.id = d.lead_id
        where e.to_stage = 'completed' and e.from_stage <> 'completed'
          and e.at >= v_start and e.at < v_end and (v_mine is null or e.owner_id = v_mine)) x))
    into v_result;

  -- Money only for those who read commission. Net and gross are never added together.
  if authz.has_permission('commission.read') then
    with mine as (
      select l.* from app.commission_lines l join app.deals d on d.id = l.deal_id
      where v_mine is null or d.owner_id = v_mine
    )
    select jsonb_build_object(
      -- As things stand now, not of the period.
      'expectedNet', coalesce(sum(net_piastres) filter (where state in ('expected', 'awaiting_approval')
        and collected_piastres = 0), 0)::text,
      'unpriced', count(*) filter (where state in ('expected', 'awaiting_approval')
        and net_piastres is null),
      'reapproval', count(*) filter (where state = 'awaiting_approval' and collected_piastres > 0),
      'uncollectedGross', coalesce(sum(gross_piastres - collected_piastres)
        filter (where state in ('due', 'partly_collected')), 0)::text,
      -- Of the period, by the day of each movement: reversals and refunds count against it.
      'collectedGross', (select coalesce(sum(case when r.kind = 'receipt' then r.amount_piastres
          else -r.amount_piastres end), 0)::text
        from app.receipts r join mine m on m.id = r.line_id where r.paid_on between p_from and p_to))
    into v_money from mine;
  end if;

  -- Cost per deal: adverts are typed by month, and are the whole company's.
  if v_mine is null and v_month then
    select sum(amount_piastres) into v_spend from app.ad_spend where month = p_from;
    v_deals := (v_result -> 'totals' ->> 'deals')::bigint;
  end if;

  return v_result || jsonb_build_object('ok', true, 'mine', v_mine is not null, 'money', v_money,
    'adverts', case when v_mine is null and v_month then jsonb_build_object(
      'spend', v_spend::text,
      'costPerDeal', case when v_spend is not null and v_deals > 0
        then round(v_spend::numeric / v_deals)::text end,
      'areas', (select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name_ar,
          'amount', s.amount_piastres::text) order by a.name_ar)
        from app.areas a left join app.ad_spend s on s.area_id = a.id and s.month = p_from),
      'canWrite', authz.has_permission('report.ad_spend')) end);
end $$;

-- ---------------------------------------------------------------- incentive data (D-12)

-- Who obtained the consent behind an agreement: who asked by message, or who filed the paper.
create function app.consent_by(p_agreement uuid) returns uuid
language sql stable set search_path = '' as $$
  select coalesce(
    (select c.staff_id from app.agreements g join app.owner_consents c on c.id = g.consent_id
      where g.id = p_agreement),
    (select e.staff_id from app.agreement_events e
      where e.agreement_id = p_agreement and e.kind = 'created' limit 1))
$$;

-- Facts for finance to work from. No percentage is applied and nothing is owed because of it.
create function api.incentive_data(p_month date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if authz.permission_scope('report.sales') is distinct from 'all'
      or authz.permission_scope('commission.read') is distinct from 'all' then
    return app.refuse('FORBIDDEN', 'report.export', 'report', 'incentives');
  end if;
  if p_month is null or extract(day from p_month) <> 1 then
    return app.refuse('VALIDATION_FAILED', 'report.export', 'report', 'incentives');
  end if;
  select jsonb_build_object('ok', true,
    -- One row for each movement of money, by the day the money moved. That day is typed, so the
    -- day it was recorded goes beside it: a movement recorded late changes an earlier month.
    'money', (select coalesce(jsonb_agg(jsonb_build_object(
        'paidOn', r.paid_on, 'recordedOn', (r.at at time zone 'Africa/Cairo')::date,
        'receiptNo', r.ref_no, 'kind', r.kind,
        'amount', (case when r.kind = 'receipt' then r.amount_piastres else -r.amount_piastres end)::text,
        'lineNo', l.ref_no, 'dealNo', d.ref_no, 'capacity', x.capacity,
        'lineNet', l.net_piastres::text, 'lineVat', l.vat_piastres::text,
        'lineGross', l.gross_piastres::text,
        'source', p.source,
        -- As pinned on the parties when the deal was made (BR-74). The kind is not pinned.
        'sourceStaff', app.staff_name((select y.source_staff_id from app.deal_parties y
          where y.deal_id = d.id and y.source_staff_id is not null
          order by y.capacity desc limit 1)),
        'addedBy', app.staff_name(p.added_by),
        'closer', app.staff_name((select e.owner_id from app.deal_stage_events e
          where e.deal_id = d.id and e.to_stage = 'completed' order by e.at limit 1)),
        'ownerConsentBy', app.staff_name(app.consent_by((select o.agreement_id
          from app.commission_lines o join app.deal_parties y on y.id = o.deal_party_id
          where o.deal_id = d.id and y.capacity = 'owner'))))
        order by r.paid_on, r.ref_no), '[]')
      from app.receipts r join app.commission_lines l on l.id = r.line_id
      join app.deal_parties x on x.id = l.deal_party_id
      join app.deals d on d.id = l.deal_id join app.properties p on p.id = d.property_id
      where r.paid_on >= p_month and r.paid_on < (p_month + interval '1 month')::date),
    -- Properties that went public for the first time this month.
    'published', (select coalesce(jsonb_agg(jsonb_build_object('propertyNo', p.ref_no,
        'publishedOn', (f.at at time zone 'Africa/Cairo')::date, 'source', p.source,
        'sourceStaff', app.staff_name(p.source_staff_id), 'addedBy', app.staff_name(p.added_by))
        order by f.at, p.ref_no), '[]')
      from (select property_id, min(first_published_at) as at from app.listings
        where first_published_at is not null group by property_id) f
      join app.properties p on p.id = f.property_id
      where f.at >= p_month::timestamp at time zone 'Africa/Cairo'
        and f.at < (p_month + interval '1 month')::timestamp at time zone 'Africa/Cairo'))
  into v_result;
  perform app.write_audit('report.export', 'report', 'incentives',
    p_detail => jsonb_build_object('month', p_month));
  return v_result;
end $$;

grant execute on function
  api.deal_economics(uuid),
  api.add_deal_cost(uuid, text, bigint, text, uuid),
  api.reverse_deal_cost(uuid, text),
  api.set_ad_spend(date, uuid, bigint),
  api.sales_report(date, date),
  api.incentive_data(date)
to authenticated;
