-- Phase 5A: the home screen of each role (12-ui-ux-architecture.md §4) and the list of
-- protections (BR-13, BR-51).

-- A request as the home screen names it. `p_date` is whatever the block is about.
create function app.home_lead(l app.leads, p_date date) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'name', l.given_name,
    'areaName', (select name_ar from app.areas where id = l.area_id), 'date', p_date)
$$;

-- Five of a block, and how many there are altogether.
create function app.home_leads(p_ids uuid[], p_dates date[]) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('total', coalesce(cardinality(p_ids), 0),
    'items', coalesce((select jsonb_agg(app.home_lead(l, x.date) order by x.n)
      from unnest(p_ids[1:5], p_dates[1:5]) with ordinality x(id, date, n)
      join app.leads l on l.id = x.id), '[]'))
$$;

-- Each block is there only for the roles the design gives it to, and holds only what the caller
-- may open. A block that is not theirs is null.
create function api.home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := authz.staff_id();
  v_roles text[];
  v_sales boolean;
  v_coordinator boolean;
  v_manager boolean;
  v_today date := app.cairo_day(now());
  v_result jsonb := '{"ok": true}';
  v_ids uuid[];
  v_dates date[];
begin
  -- Without the second factor nobody holds any permission, and sees no block.
  if v_me is null or not authz.is_aal2() then
    return app.refuse('FORBIDDEN', 'home.read', 'staff', v_me::text);
  end if;
  select array_agg(role) into v_roles from app.staff_roles where staff_id = v_me;
  v_sales := 'sales' = any (v_roles);
  v_coordinator := 'coordinator' = any (v_roles);
  v_manager := v_roles && array['sales_manager', 'executive'];
  perform app.expire_protections();

  if (v_sales or v_manager) and authz.has_permission('lead.read') then
    select array_agg(l.id order by l.next_follow_up_on, l.id),
           array_agg(l.next_follow_up_on order by l.next_follow_up_on, l.id)
      into v_ids, v_dates from app.leads l
      where l.stage not in ('deal', 'closed') and l.next_follow_up_on < v_today
        and app.may_see_lead('lead.read', l) and (v_manager or l.assignee_id = v_me);
    v_result := v_result || jsonb_build_object('overdue', app.home_leads(v_ids, v_dates));
  end if;
  if v_sales and authz.has_permission('lead.read') then
    select array_agg(l.id order by l.created_at desc, l.id), array_agg(l.next_follow_up_on
        order by l.created_at desc, l.id)
      into v_ids, v_dates from app.leads l
      where l.stage not in ('deal', 'closed') and l.assignee_id = v_me;
    v_result := v_result || jsonb_build_object('open', app.home_leads(v_ids, v_dates));
  end if;
  if (v_coordinator or v_manager) and authz.has_permission('lead.assign') then
    select array_agg(l.id order by l.created_at, l.id),
           array_agg(app.cairo_day(l.created_at) order by l.created_at, l.id)
      into v_ids, v_dates from app.leads l
      where l.stage not in ('deal', 'closed') and l.assignee_id is null
        and app.may_see_lead('lead.read', l);
    v_result := v_result || jsonb_build_object('unassigned', app.home_leads(v_ids, v_dates));
  end if;
  if v_coordinator and authz.has_permission('ack.complete') then
    -- The day each provisional protection lapses, the nearest first.
    select array_agg(x.id order by x.until, x.id), array_agg(app.cairo_day(x.until) order by x.until, x.id)
      into v_ids, v_dates from (
        select l.id, p.provisional_until as until from app.leads l
        join app.protections p on p.contact_id = l.contact_id and p.property_id = l.property_id
          and p.state = 'provisional'
        where l.stage not in ('deal', 'closed') and app.ack_state(l.id) = 'pending'
          and app.may_see_lead('lead.read', l)) x;
    v_result := v_result || jsonb_build_object('pendingAck', app.home_leads(v_ids, v_dates));
  end if;
  if v_coordinator and authz.has_permission('viewing.schedule') then
    select array_agg(l.id order by l.created_at, l.id), array_agg(null::date)
      into v_ids, v_dates from app.leads l
      where l.stage = 'qualified' and app.may_see_lead('viewing.schedule', l)
        and not exists (select 1 from app.viewings w where w.lead_id = l.id and w.state = 'scheduled');
    v_result := v_result || jsonb_build_object('toSchedule', app.home_leads(v_ids, v_dates));
  end if;

  if v_manager and authz.has_permission('deal.confirm') then
    v_result := v_result || jsonb_build_object('completions', (
      select jsonb_build_object('total', count(*), 'items', coalesce(jsonb_agg(
          jsonb_build_object('id', d.id, 'refNo', d.ref_no) order by d.ref_no)
          filter (where d.n <= 5), '[]'))
      from (select d.id, d.ref_no, row_number() over (order by d.ref_no) as n from app.deals d
        where d.stage = 'documentation' and d.payment_document_id is not null
          and (app.current_contract(d.id)).id is not null
          and app.may_see_deal('deal.confirm', d) and app.confirm_conflict(d.id, v_me) is null) d));
  end if;

  -- Where the open requests stand, for the manager's map.
  if v_manager and authz.has_permission('lead.read') then
    v_result := v_result || jsonb_build_object('map', (
      select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.given_name, 'area', a.code,
          'stage', l.stage, 'mark', case when l.assignee_id is null then 'free'
            when l.next_follow_up_on < v_today then 'late' else 'onTime' end)), '[]')
      from app.leads l join app.areas a on a.id = l.area_id
      where l.stage <> 'closed' and app.may_see_lead('lead.read', l)));
  end if;

  if 'data_collector' = any (v_roles) and authz.has_permission('property.create') then
    v_result := v_result || jsonb_build_object('myProperties', (
      select jsonb_build_object('total', count(*), 'items', coalesce(jsonb_agg(jsonb_build_object(
          'id', p.id, 'refNo', p.ref_no, 'state', p.state,
          'consent', (select coalesce(jsonb_agg(jsonb_build_object('operation', o.operation,
              'state', app.consent_state(p.id, o.operation)) order by o.operation), '[]')
            from (select distinct s.operation from app.scopes s where s.property_id = p.id) o))
          order by p.n) filter (where p.n <= 5), '[]'))
      from (select p.*, row_number() over (order by p.created_at desc, p.id) as n
        from app.properties p where p.added_by = v_me) p));
  end if;

  -- Written down when a client is named, and only then.
  if exists (select 1 from jsonb_each(v_result) b
      where b.key in ('overdue', 'open', 'unassigned', 'pendingAck', 'toSchedule')
        and (b.value ->> 'total')::int > 0)
      or jsonb_array_length(coalesce(v_result -> 'map', '[]')) > 0 then
    perform app.write_audit('home.read', 'lead', null);
  end if;
  return v_result;
end $$;

-- Every protection the caller may see through its request, those with a claim to decide first.
create function api.list_protections(p_page int default 1) returns jsonb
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
  perform app.write_audit('protection.list', 'protection', null);
  return v_result;
end $$;

grant execute on function api.home(), api.list_protections(int) to authenticated;
