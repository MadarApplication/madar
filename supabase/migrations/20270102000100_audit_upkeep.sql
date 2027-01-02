-- Sealing the audit log on a schedule (ADR-010, T-21) and the alert on unusual reading (T-19).

-- One row for each check of the whole chain. The check reads the entire log, so once a day.
create table app.audit_checks (
  id bigint generated always as identity primary key,
  checked_at timestamptz not null default now(),
  -- The first seal that no longer matches its rows. Null when the chain is whole.
  broken_seal bigint
);
select app.make_insert_only('app.audit_checks');
alter table app.audit_checks enable row level security;
alter table app.audit_checks force row level security;

-- For the background worker, every minute.
create function api.audit_upkeep() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sealed jsonb; v_broken bigint;
begin
  v_sealed := api.seal_audit_log();
  if not exists (select 1 from app.audit_checks where checked_at > now() - interval '1 day') then
    v_broken := api.verify_audit_log();
    insert into app.audit_checks (broken_seal) values (v_broken);
    if v_broken is not null then
      perform app.emit('alert.audit_broken', jsonb_build_object('seal', v_broken),
        'audit_broken:' || v_broken || ':' || app.cairo_day(now()));
    end if;
  end if;
  return v_sealed;
end $$;

-- Proposed values, pending D-118: how much one person may read in an hour before management is
-- told. Records are single files opened; pages are different pages of the lists that show numbers.
create function app.read_alert_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('records', 60, 'pages', 30)
$$;

-- For the background worker. It tells, and stops nothing. Once a day for each person.
create function api.watch_reads() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select s.id, c.name,
      count(distinct (l.record_type, l.record_id)) filter (
        where l.action in ('lead.read', 'deal.read', 'verification.read', 'privacy.read',
          'document.open')) as records,
      count(distinct (l.action, l.record_id, l.detail)) filter (
        where l.action in ('lead.list', 'prospect.list', 'protection.list')) as pages
    from app.staff s
    join app.accounts a on a.id = s.account_id
    join app.contacts c on c.id = a.contact_id
    join app.audit_log l on l.actor_account_id = s.account_id
      and l.at > now() - interval '1 hour' and l.result = 'ok'
    where s.active
    group by s.id, c.name
  loop
    if r.records >= (app.read_alert_limits() ->> 'records')::int
       or r.pages >= (app.read_alert_limits() ->> 'pages')::int then
      perform app.emit('alert.unusual_reads',
        jsonb_build_object('who', r.name, 'records', r.records, 'pages', r.pages),
        'unusual_reads:' || r.id || ':' || app.cairo_day(now()));
    end if;
  end loop;
end $$;

grant execute on function api.audit_upkeep(), api.watch_reads() to service_role;

-- The three lists that show a client's number now record which page was read.
create or replace function api.list_leads(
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
  perform app.write_audit('lead.list', 'lead', null,
    p_detail => jsonb_build_object('page', p_page, 'open', p_open, 'mine', p_mine));
  return v_result;
end $$;

create or replace function api.list_prospects(p_kind text, p_open boolean default true, p_page int default 1,
  p_size int default 25, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_size int := least(greatest(p_size, 1), 100);
  v_result jsonb;
begin
  if not authz.has_permission(case p_kind when 'referral' then 'lead.read' else 'property.create' end) then
    return app.refuse('FORBIDDEN', 'prospect.list', p_kind, null);
  end if;
  with found as (
    select p.id, p.created_at from app.prospects p
    where p.kind = p_kind and app.may_see_prospect(p)
      -- One record by its id, whatever its state.
      and case when p_id is null then (p.state in ('new', 'contacted', 'agreed')) = p_open
        else p.id = p_id end)
  select jsonb_build_object('ok', true, 'total', (select count(*) from found),
    'items', coalesce((select jsonb_agg(app.prospect_row(p) order by x.created_at desc, x.id) from (
      select * from found order by created_at desc, id
      limit v_size offset (greatest(p_page, 1) - 1) * v_size) x
      join app.prospects p on p.id = x.id), '[]'))
    into v_result;
  perform app.write_audit('prospect.list', p_kind, null,
    p_detail => jsonb_strip_nulls(jsonb_build_object('page', p_page, 'open', p_open, 'id', p_id)));
  return v_result;
end $$;

create or replace function api.list_protections(p_page int default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not authz.has_permission('lead.read') then
    return app.refuse('FORBIDDEN', 'protection.list', 'protection', null);
  end if;
  perform app.expire_protections();
  with found as (
    select r.*, l.given_name, k.state as claim, k.statement,
      coalesce(k.state = 'pending' and r.state in ('provisional', 'active'), false) as waits
    from app.protections r join app.leads l on l.id = r.lead_id
    left join app.prior_knowledge_claims k on k.lead_id = l.id
    where app.may_see_lead('lead.read', l))
  select jsonb_build_object('ok', true, 'total', (select count(*) from found),
    'protections', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'leadId', x.lead_id,
        'name', x.given_name, 'propertyRef', p.ref_no, 'state', x.state, 'startsAt', x.starts_at,
        'endsAt', x.ends_at, 'provisionalUntil', x.provisional_until,
        'claim', case when x.claim is not null
          then jsonb_build_object('state', x.claim, 'statement', x.statement) end)
        order by x.waits desc, x.starts_at desc, x.id)
      from (select * from found order by waits desc, starts_at desc, id
        limit 25 offset (greatest(p_page, 1) - 1) * 25) x
      join app.properties p on p.id = x.property_id), '[]'))
    into v_result;
  perform app.write_audit('protection.list', 'protection', null,
    p_detail => jsonb_build_object('page', p_page));
  return v_result;
end $$;
