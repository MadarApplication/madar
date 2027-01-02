-- Module 4.3: an owner adds a property (R2, spec 2.1). It is a draft like any other, with the source
-- `owner` (BR-74) and no adder on the team. Staff add the address and send it to the two reviews,
-- which do not change (BR-29). Every owner function takes the person from the session.

alter table app.properties
  alter column added_by drop not null,
  add column added_by_account uuid references app.accounts (id),
  add constraint properties_one_adder check (num_nonnulls(added_by, added_by_account) = 1),
  -- "فيه أكتر من مبنى؟": the owner says how many, and staff record the buildings themselves.
  add column buildings int check (buildings between 2 and 50);
create index properties_added_by_account on app.properties (added_by_account);

alter table app.documents
  alter column uploaded_by drop not null,
  add column uploaded_by_account uuid references app.accounts (id),
  add constraint documents_one_uploader check (num_nonnulls(uploaded_by, uploaded_by_account) = 1);
create index documents_uploaded_by_account on app.documents (uploaded_by_account);

alter table app.document_uploads
  alter column uploaded_by drop not null,
  add column uploaded_by_account uuid references app.accounts (id),
  add constraint document_uploads_one_uploader
    check (num_nonnulls(uploaded_by, uploaded_by_account) = 1);
create index document_uploads_uploaded_by_account on app.document_uploads (uploaded_by_account);

-- ---------------------------------------------------------------- nobody on the team added it

-- The functions below compared `added_by` with `<>`, which says nothing when there is no adder.
-- That would have let a data collector act on what an owner sent, and told no reviewer about it.
-- Each is as it was, with comparisons that answer yes or no when there is no adder, and with a
-- notice that goes to the sales team where it went to the adder.

create or replace function app.refuse_property_command_open(
  p_action text, p_property uuid, p_permission text, p_facts boolean, p_version int default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  p app.properties;
  v_code text;
begin
  select * into p from app.properties where id = p_property for update;
  v_code := case
    when not authz.has_permission(p_permission) then 'FORBIDDEN'
    when p.id is null or not app.can_read_property(p.area_id) then 'NOT_FOUND'
    when not app.allowed_in(p_permission, p.area_id) then 'FORBIDDEN'
    when p_facts and app.only_collects() and p.added_by is distinct from authz.staff_id() then 'FORBIDDEN'
    when p_version <> p.version then 'STALE_VERSION' end;
  if v_code is null then return null; end if;
  return app.refuse(v_code, p_action, 'property', p_property::text);
end $$;

create or replace function app.document_gate_base(
  p_property uuid, p_deal uuid, p_lead uuid, p_kind text, p_write boolean)
returns text language plpgsql stable set search_path = '' as $$
declare
  p app.properties;
  l app.leads;
  d app.deals;
begin
  if p_deal is not null then
    select * into d from app.deals where id = p_deal;
    if d.id is null or not authz.has_permission('deal.read') or not app.may_see_deal('deal.read', d)
      then return 'NOT_FOUND'; end if;
    return case
      when not p_write then null
      when p_kind not in ('contract', 'payment_proof') or not authz.has_permission('contract.upload')
        or not app.may_see_deal('contract.upload', d) then 'FORBIDDEN'
      when d.stage not in ('documentation', 'completed')
        or (p_kind = 'payment_proof' and d.stage = 'completed') then 'INVALID_TRANSITION' end;
  end if;
  if p_lead is not null then
    select * into l from app.leads where id = p_lead;
    if l.id is null or not (
      (authz.has_permission('lead.read') and app.may_see_lead('lead.read', l))
      or exists (select 1 from app.deals x where x.lead_id = l.id and app.may_see_deal('deal.read', x))
    ) then return 'NOT_FOUND'; end if;
    return case
      when not p_write then null
      when p_kind <> 'agreement_evidence' or not authz.has_permission('deal.manage')
        or not app.may_see_lead('deal.manage', l) then 'FORBIDDEN'
      when l.stage in ('deal', 'closed') then 'LEAD_CLOSED' end;
  end if;
  select * into p from app.properties where id = p_property;
  return case
    when p.id is null or not app.can_read_property(p.area_id) then 'NOT_FOUND'
    -- The papers name the owner, and a collector knows only the owners they entered.
    when p_kind <> 'photo' and app.only_collects() and p.added_by is distinct from authz.staff_id() then 'FORBIDDEN'
    when not p_write then null
    when p.sold_deal_id is not null then 'PROPERTY_SOLD'
    when p_kind = 'owner_agreement' then
      case when not app.allowed_in('agreement.manage', p.area_id) then 'FORBIDDEN' end
    when not app.allowed_in('property.update', p.area_id) then 'FORBIDDEN'
    when p_kind not in ('ownership', 'licence', 'authority', 'photo') then 'FORBIDDEN'
    when not app.takes_papers(p.state, p_kind) then 'PROPERTY_LOCKED' end;
end $$;

create or replace function api.submit_property(p_property uuid, p_version int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_property_command('property.submit', p_property, 'property.create', true, p_version);
  p app.properties;
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into p from app.properties where id = p_property;
  v_code := case
    when p.state not in ('draft', 'returned') then 'PROPERTY_LOCKED'
    when cardinality(app.property_missing(p_property)) > 0 then 'PROPERTY_INCOMPLETE' end;
  if v_code is not null then
    return app.refuse(v_code, 'property.submit', 'property', p_property::text);
  end if;
  perform app.move_property(p_property, 'first_review');
  perform app.write_audit('property.submit', 'property', p_property::text,
    p_detail => jsonb_build_object('round', p.round));
  perform app.notify(array(select s from unnest(app.staff_with('property.review_first', p.area_id)) s
      where s is distinct from p.added_by and s <> authz.staff_id()
        and not exists (select 1 from app.property_editors e where e.property_id = p.id and e.staff_id = s)),
    'property.first_review', 'property', p_property::text);
  return jsonb_build_object('ok', true, 'id', p_property);
end $$;

create or replace function api.review_property(
  p_property uuid, p_version int, p_decision text, p_checklist jsonb, p_documents jsonb, p_notes text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_state text := (select x.state from app.properties x where x.id = p_property);
  v_refusal jsonb;
  p app.properties;
  v_seen uuid[] := array(select jsonb_array_elements_text(p_documents)::uuid order by 1);
  v_open uuid[];
  v_kinds text[];
  v_code text;
begin
  -- Someone may be a reviewer and yet not of this step: the permission follows from the state.
  v_refusal := app.refuse_property_command('property.review', p_property,
    coalesce(app.review_permission(v_state), case when authz.has_permission('property.review_first')
      then 'property.review_first' else 'property.review_second' end), false, p_version);
  if v_refusal is not null then return v_refusal; end if;
  select * into p from app.properties where id = p_property;
  select coalesce(array_agg(d.id order by d.id), '{}'), coalesce(array_agg(d.kind), '{}')
    into v_open, v_kinds
    from app.current_papers(p_property) d where d.kind not in ('photo', 'owner_agreement') and app.document_state(d.id) = 'available';
  v_code := case
    when p.state is distinct from v_state then 'STALE_VERSION'
    when p.state not in ('first_review', 'second_review') then 'PROPERTY_NOT_IN_REVIEW'
    when app.review_blocked(p) is not null then app.review_blocked(p)
    when p_decision = 'return' then
      case when coalesce(length(btrim(p_notes)), 0) not between 3 and 1000 then 'INVALID_PROPERTY' end
    -- A paper that arrived after they opened the page is one they have not seen.
    when v_seen <> v_open then 'STALE_VERSION'
    when not 'ownership' = any (v_kinds) then 'OWNERSHIP_MISSING'
    when (select x.represented from app.property_private x where x.property_id = p_property)
      and (not 'authority' = any (v_kinds) or p_checklist -> 'authority' is distinct from 'true')
      or p_checklist -> 'ownership' is distinct from 'true' or p_checklist -> 'owner' is distinct from 'true'
      or p_checklist ->> 'licence' is null or p_checklist ->> 'licence' not in ('checked', 'not_needed')
      or p_checklist ->> 'licence' = 'checked' and not 'licence' = any (v_kinds)
      then 'CHECKLIST_INCOMPLETE' end;
  if v_code is not null then
    return app.refuse(v_code, 'property.review', 'property', p_property::text);
  end if;
  insert into app.property_reviews
    (property_id, round, step, reviewer_id, decision, checklist, document_ids, notes)
  values (p.id, p.round, case p.state when 'first_review' then 1 else 2 end, authz.staff_id(), p_decision,
    p_checklist, v_seen, nullif(btrim(p_notes), ''));
  perform app.write_audit('property.review', 'property', p_property::text, p_detail => jsonb_build_object(
    'step', case p.state when 'first_review' then 1 else 2 end, 'decision', p_decision, 'round', p.round));
  if p_decision = 'return' then
    perform app.move_property(p_property, 'returned', true);
    perform app.notify(case when p.added_by is null then app.takes_owner_properties(p.area_id)
        else array[p.added_by] end, 'property.returned', 'property', p_property::text);
  elsif p.state = 'first_review' then
    perform app.move_property(p_property, 'second_review');
    perform app.notify(array(select s from unnest(app.staff_with('property.review_second', p.area_id)) s
        where s is distinct from p.added_by and s <> authz.staff_id()
          and not exists (select 1 from app.property_editors e where e.property_id = p.id and e.staff_id = s)),
      'property.second_review', 'property', p_property::text);
  else
    perform app.move_property(p_property, 'verified');
    delete from app.property_editors where property_id = p_property;
    perform app.notify(array[p.added_by], 'property.verified', 'property', p_property::text);
  end if;
  return jsonb_build_object('ok', true, 'id', p_property);
end $$;

create or replace function api.property_consent(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p app.properties;
  v_phone text;
  v_request boolean;
  v_manage boolean;
  v_review boolean;
begin
  if not (authz.has_permission('property.update') or authz.has_permission('property.source_approve')) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  end if;
  select * into p from app.properties where id = p_property;
  if p.id is null or not app.may_see_consent(p) then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;
  v_phone := app.owner_phone(p_property);
  v_request := app.allowed_in('consent.request', p.area_id);
  v_manage := app.allowed_in('agreement.manage', p.area_id);
  v_review := (app.allowed_in('property.review_first', p.area_id)
    or app.allowed_in('property.review_second', p.area_id)) and p.added_by is distinct from authz.staff_id();
  return jsonb_build_object('ok', true,
    'can', jsonb_build_object('request', v_request, 'manage', v_manage, 'check', v_review),
    'ownerProblem', app.owner_problem(p_property),
    'stopped', exists (select 1 from app.message_stops s where s.recipient = v_phone),
    -- T-07: how many other properties carry the same number, in any area.
    'sameNumber', (select count(*) from app.property_private x
      join app.contacts c on c.id = x.owner_contact_id
      where c.phone_e164 = v_phone and x.property_id <> p_property),
    'source', p.source,
    'operations', (select coalesce(jsonb_agg(jsonb_build_object(
        'operation', o.operation,
        'state', app.consent_state(p_property, o.operation),
        'terms', app.owner_terms(p_property, o.operation) ->> 'body',
        'waiting', (select jsonb_build_object('at', c.created_at, 'by', app.staff_name(c.staff_id),
            'delivery', m.state)
          from app.owner_consents c join app.messages m on m.id = c.message_id
          where c.property_id = p_property and c.operation = o.operation and c.phone = v_phone
            and c.state = 'sent' and m.expires_at > now()
          order by c.created_at desc limit 1),
        'last', (select jsonb_build_object('at', c.answered_at, 'by', app.staff_name(c.staff_id),
            'note', c.note)
          from app.owner_consents c
          where c.property_id = p_property and c.operation = o.operation and c.phone = v_phone
            and c.state in ('agreed', 'verbal', 'refused')
          order by c.answered_at desc limit 1),
        'agreement', (select jsonb_build_object('id', a.id, 'refNo', a.ref_no, 'rate', a.rate::text,
            'startsAt', a.starts_at, 'endsAt', a.ends_at, 'allProperties', a.property_id is null,
            'channel', case when a.consent_id is null then 'paper' else 'whatsapp' end,
            -- BR-71: a changed rate is asked again.
            'rateChanged', a.consent_id is not null and a.rate <> (select (v.values ->> case o.operation when 'sale' then 'sale_rate'
              else 'rent_months' end)::numeric from app.current_policy() v))
          from app.live_agreement(p_property, o.operation) a where a.id is not null)
      ) order by o.operation), '[]')
      from (select distinct s.operation from app.scopes s
        where s.property_id = p_property and s.active) o),
    'papers', case when v_manage then (select coalesce(jsonb_agg(jsonb_build_object('id', d.id,
        'refNo', d.ref_no) order by d.uploaded_at), '[]')
      from app.current_papers(p_property) d
      where d.kind = 'owner_agreement' and app.document_state(d.id) = 'available') else '[]' end,
    'representation', (select jsonb_build_object('id', r.id, 'refNo', r.ref_no, 'brokerName', r.broker_name,
        'registrationNo', r.registration_no,
        'state', case when r.phone is distinct from v_phone then 'superseded' else r.state end,
        'at', r.created_at, 'answeredAt', r.answered_at,
        'terms', (select jsonb_build_object('id', t.id, 'refNo', t.ref_no, 'rate', t.rate::text,
            'acceptedBy', t.accepted_by, 'acceptedAt', t.accepted_at)
          from app.broker_terms t where t.representation_id = r.id and t.state = 'active'))
      from app.representations r where r.property_id = p_property
      order by r.created_at desc limit 1),
    'checks', (select coalesce(jsonb_agg(jsonb_build_object('confirmed', k.confirmed, 'note', k.note,
        'by', app.staff_name(k.staff_id), 'at', k.at) order by k.id desc), '[]')
      from app.owner_checks k where k.property_id = p_property and k.phone = v_phone));
end $$;

create or replace function app.sales_events(p_from timestamptz, p_to timestamptz)
returns table (metric text, staff_id uuid, area_id uuid)
language sql stable set search_path = '' as $$
  -- Verified: the second approval, the first time. It counts for whoever added the property.
  select 'verified', p.added_by, p.area_id
    from (select r.property_id, min(r.at) as at from app.property_reviews r
      where r.step = 2 and r.decision = 'approve' group by r.property_id) v
    join app.properties p on p.id = v.property_id
    where v.at >= p_from and v.at < p_to and p.added_by is not null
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

create or replace function app.get_property_base(p_property uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p app.properties;
  x app.property_private;
  r app.property_source_requests;
  v_mine boolean;
  v_facts boolean;
  v_review boolean;
begin
  select * into p from app.properties where id = p_property;
  if not (authz.has_permission('property.update') or authz.has_permission('property.source_approve')) then
    return app.refuse('FORBIDDEN', 'property.read', 'property', p_property::text);
  elsif p.id is null or not app.can_read_property(p.area_id) then
    return app.refuse('NOT_FOUND', 'property.read', 'property', p_property::text);
  end if;
  select * into x from app.property_private where property_id = p.id;
  select * into r from app.property_source_requests where property_id = p.id and state = 'open';
  v_mine := not app.only_collects() or p.added_by is not distinct from authz.staff_id();
  v_facts := v_mine and app.allowed_in('property.update', p.area_id);
  v_review := p.state in ('first_review', 'second_review')
    and app.allowed_in(app.review_permission(p.state), p.area_id);
  return jsonb_build_object('ok', true, 'id', p.id, 'refNo', p.ref_no, 'version', p.version, 'name', p.name,
    'type', (select t.code from app.property_types t where t.id = p.type_id),
    'areaId', p.area_id, 'areaName', (select a.name_ar from app.areas a where a.id = p.area_id),
    'landM2', p.land_m2, 'specs', p.specs, 'state', p.state, 'stateAt', p.state_at, 'round', p.round,
    'addedBy', app.staff_name(p.added_by), 'addedAt', p.created_at,
    'missing', to_jsonb(app.property_missing(p.id)),
    'address', x.address, 'plot', x.plot, 'represented', x.represented,
    'location', case when x.lat is not null then jsonb_build_object('lat', x.lat, 'lng', x.lng) end,
    'owner', case when v_mine and x.owner_contact_id is not null then jsonb_build_object('name', x.owner_name,
      'phone', (select c.phone_e164 from app.contacts c where c.id = x.owner_contact_id)) end,
    'ownerHidden', not v_mine,
    'components', (select jsonb_agg(jsonb_build_object('id', c.id, 'refNo', c.ref_no, 'name', c.name,
        'kind', c.kind, 'areaM2', c.area_m2, 'heightM', c.height_m, 'powerKva', c.power_kva,
        'loadingDoors', c.loading_doors, 'frontageM', c.frontage_m) order by c.position)
      from app.components c where c.property_id = p.id and c.active),
    'facilities', (select coalesce(jsonb_agg(jsonb_build_object('name', f.name, 'capacity', f.capacity,
        'usageRight', f.usage_right) order by f.position), '[]')
      from app.facilities f where f.property_id = p.id),
    'scopes', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'refNo', s.ref_no,
        'operation', s.operation, 'whole', s.whole, 'name', s.name, 'price', s.price_piastres::text,
        'priceAt', s.price_at, 'componentIds', (select jsonb_agg(sc.component_id) from app.scope_components sc
          where sc.scope_id = s.id)) order by s.whole desc, s.operation, s.ref_no), '[]')
      from app.scopes s where s.property_id = p.id and s.active),
    'documents', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'refNo', d.ref_no, 'kind', d.kind,
        'mediaType', d.media_type, 'size', d.size_bytes, 'sha256', d.sha256, 'state', app.document_state(d.id),
        'uploadedAt', d.uploaded_at, 'uploadedBy', app.staff_name(d.uploaded_by),
        'replacesId', d.replaces_id, 'replacedById', null) order by d.uploaded_at), '[]')
      from app.current_papers(p.id) d where v_mine or d.kind = 'photo'),
    'reviews', (select coalesce(jsonb_agg(jsonb_build_object('round', v.round, 'step', v.step,
        'decision', v.decision, 'notes', v.notes, 'by', app.staff_name(v.reviewer_id), 'at', v.at)
        order by v.id desc), '[]') from app.property_reviews v where v.property_id = p.id),
    'source', jsonb_build_object('kind', p.source, 'staff', app.staff_name(p.source_staff_id), 'at', p.source_at),
    'sourceRequest', case when r.id is not null then jsonb_build_object('id', r.id, 'kind', r.source,
      'staff', app.staff_name(r.source_staff_id), 'reason', r.reason, 'by', app.staff_name(r.requested_by),
      'at', r.requested_at) end,
    -- Shown and never decided for the person: the same plot can hold two properties (BR-61).
    'lookAlikes', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'refNo', o.ref_no, 'name', o.name,
        'samePlot', coalesce(y.plot_key = x.plot_key, false),
        'sameOwner', coalesce(y.owner_contact_id = x.owner_contact_id, false)) order by o.created_at), '[]')
      from app.properties o join app.property_private y on y.property_id = o.id
      where o.id <> p.id and o.area_id = p.area_id
        and (y.plot_key = x.plot_key or v_mine and y.owner_contact_id = x.owner_contact_id)),
    'can', jsonb_build_object(
      'edit', v_facts and p.state in ('draft', 'returned'),
      'offer', v_facts, 'price', app.allowed_in('property.update', p.area_id),
      'submit', v_mine and p.state in ('draft', 'returned') and app.allowed_in('property.create', p.area_id),
      'reopen', v_facts and p.state not in ('draft', 'returned')
        and (p.state = 'first_review' or not app.only_collects()),
      'papers', v_facts and app.takes_papers(p.state, 'ownership'),
      'review', v_review, 'reviewBlocked', case when v_review then app.review_blocked(p) end,
      'askSource', v_facts and r.id is null,
      'decideSource', r.id is not null and app.allowed_in('property.source_approve', p.area_id)
        and r.requested_by <> authz.staff_id()
        and r.source_staff_id is distinct from authz.staff_id()),
    -- Who can be named as a source, for the person who asks for a change.
    'sourcePeople', case when v_facts and r.id is null then (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', app.staff_name(s.id),
        'collects', k.collects, 'sells', k.sells) order by app.staff_name(s.id)), '[]')
      from app.staff s cross join lateral (select bool_or(sr.role = 'data_collector') as collects,
          bool_or(sr.role in ('sales', 'sales_manager')) as sells
        from app.staff_roles sr where sr.staff_id = s.id) k
      where s.active and (k.collects or k.sells)) else '[]' end);
end $$;

create or replace function api.property_listings(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p app.properties;
  v_write boolean;
  v_facts boolean;
begin
  if not (authz.has_permission('property.update') or authz.has_permission('property.source_approve')) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  end if;
  select * into p from app.properties where id = p_property;
  if p.id is null or not app.can_read_property(p.area_id) then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;
  v_write := app.allowed_in('property.update', p.area_id);
  v_facts := v_write and (not app.only_collects() or p.added_by is not distinct from authz.staff_id());
  return jsonb_build_object('ok', true,
    'can', jsonb_build_object('create', v_facts and p.state = 'verified', 'edit', v_facts,
      'price', v_write, 'publish', app.allowed_in('listing.publish', p.area_id)),
    'listings', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', l.id, 'refNo', l.ref_no, 'scopeId', l.scope_id, 'state', l.state, 'slug', l.slug,
        'price', l.price_piastres::text, 'askedPrice', s.price_piastres::text, 'version', l.version,
        'publishedAt', l.published_at, 'publishedBy', app.staff_name(l.published_by),
        'confirmedAt', l.availability_confirmed_at, 'everPublished', l.first_published_at is not null,
        'blockers', to_jsonb(app.publish_blockers(l.id)), 'preview', app.public_view(l.id),
        'media', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'documentId', m.document_id)
            order by m.added_at, m.id), '[]')
          from app.listing_media m where m.listing_id = l.id and m.state = 'ready')
      ) order by l.created_at), '[]')
      from app.listings l join app.scopes s on s.id = l.scope_id where l.property_id = p_property));
end $$;

create or replace function app.may_see_consent(p app.properties) returns boolean
language sql stable set search_path = '' as $$
  select app.can_read_property(p.area_id)
    and (not app.only_collects() or p.added_by is not distinct from authz.staff_id())
$$;

create or replace function app.show_blocked_file() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.notify(
    case when d.uploaded_by is not null then array[d.uploaded_by]
      else app.takes_owner_properties((select p.area_id from app.properties p where p.id = d.property_id))
    end, 'document.blocked',
    case when d.property_id is not null then 'property' else 'deal' end,
    coalesce(d.property_id, d.deal_id)::text, jsonb_build_object('verdict', new.verdict))
    from app.documents d where d.id = new.document_id;
  return null;
end $$;

-- ---------------------------------------------------------------- the owner's own submissions

-- Mine: I sent it, and my number is still the owner's.
create function app.my_submission(p app.properties) returns boolean
language sql stable set search_path = '' as $$
  select p.added_by_account = app.external_account() and exists (
    select 1 from app.property_private x join app.accounts a on a.contact_id = x.owner_contact_id
    where x.property_id = p.id and a.id = p.added_by_account and a.status = 'active')
$$;

-- Whether two people ever approved it.
create function app.was_verified(p_property uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.property_reviews r
    where r.property_id = p_property and r.step = 2 and r.decision = 'approve')
$$;

-- The shared start of an owner's changes. Anyone else's property is answered like one that is not there.
create function app.lock_submission(p_property uuid) returns app.properties
language plpgsql set search_path = '' as $$
declare p app.properties;
begin
  select * into p from app.properties where id = p_property for update;
  if p.id is null or not coalesce(app.my_submission(p), false) then return null; end if;
  return p;
end $$;

-- Buildings, floors or units, what they share, and what is offered of them for rent (BR-26, BR-28).
-- Replaces the single part that stood for the whole property. Returns false when it does not fit.
create function app.write_owner_parts(p_property uuid, p_components jsonb, p_facilities jsonb,
  p_parts jsonb) returns boolean
language plpgsql set search_path = '' as $$
declare v_ids uuid[];
begin
  if jsonb_array_length(p_components) not between 1 and 30 or jsonb_array_length(p_facilities) > 20
    or jsonb_array_length(p_parts) > 30
    or (select count(distinct btrim(c ->> 'name')) from jsonb_array_elements(p_components) c)
      <> jsonb_array_length(p_components)
    or exists (select 1 from jsonb_array_elements(p_components) c
      where c ->> 'kind' not in ('building', 'floor', 'unit'))
    or exists (select 1 from jsonb_array_elements(p_parts) s
      where jsonb_array_length(s -> 'components') = 0 or length(btrim(coalesce(s ->> 'name', ''))) = 0
        or exists (select 1 from jsonb_array_elements_text(s -> 'components') i
          where i::int not between 0 and jsonb_array_length(p_components) - 1))
  then
    return false;
  end if;
  delete from app.scope_components where property_id = p_property;
  update app.components set active = false where property_id = p_property and active;
  with made as (
    insert into app.components (property_id, position, name, kind, area_m2, height_m, power_kva)
    select p_property, i.position, btrim(x.name), x.kind, x.area_m2, x.height_m, x.power_kva
    from jsonb_array_elements(p_components) with ordinality i (item, position)
      cross join lateral jsonb_to_record(i.item)
        x (name text, kind text, area_m2 numeric, height_m numeric, power_kva int)
    returning id, position)
  select array_agg(id order by position) into v_ids from made;
  insert into app.scope_components select s.id, c, p_property
    from app.scopes s, unnest(v_ids) c where s.property_id = p_property and s.whole and s.active;
  -- A sale is of the whole property only (D-08), so a part is offered for rent.
  with asked as (
    select btrim(i.item ->> 'name') as name, (i.item ->> 'price')::bigint as price,
      i.item -> 'components' as of_these, i.position
    from jsonb_array_elements(p_parts) with ordinality i (item, position)
  ), made as (
    insert into app.scopes (property_id, operation, whole, name, price_piastres, price_at)
    select p_property, 'rent', false, a.name, a.price, case when a.price is not null then now() end
    from asked a order by a.position returning id, name)
  insert into app.scope_components
    select distinct m.id, v_ids[i::int + 1], p_property from made m join asked a on a.name = m.name
      cross join lateral jsonb_array_elements_text(a.of_these) i;
  delete from app.facilities where property_id = p_property;
  insert into app.facilities (property_id, position, name, capacity, usage_right)
    select p_property, i.position, btrim(x.name), x.capacity, x.usage_right
    from jsonb_array_elements(p_facilities) with ordinality i (item, position)
      cross join lateral jsonb_to_record(i.item) x (name text, capacity text, usage_right text);
  return true;
end $$;

-- The team that completes what owners send: sales in the area, and their managers.
create function app.takes_owner_properties(p_area uuid) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select s from unnest(app.staff_with('property.create', p_area)) s
    where exists (select 1 from app.staff_roles r
      where r.staff_id = s and r.role in ('sales', 'sales_manager')))
$$;

create function api.owner_add_property(p_key uuid, p_data jsonb) returns jsonb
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
  v_component uuid;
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
  v_code := app.property_problem(null, v_data);
  if v_code is null and (v_data ->> 'ownerName' is null
      or jsonb_array_length(v_data -> 'offers') + coalesce(jsonb_array_length(v_data -> 'parts'), 0) = 0
      or exists (select 1 from jsonb_array_elements(v_data -> 'offers') o
        where o ->> 'price' is null)) then
    v_code := 'INVALID_PROPERTY';
  end if;
  if v_code is not null then
    return app.refuse(v_code, 'owner.property.add', 'property', null);
  end if;
  insert into app.properties (type_id, area_id, name, source, added_by_account, buildings)
    select t.id, v_area, btrim(v_data ->> 'name'), 'owner', v_me, (v_data ->> 'buildings')::int
    from app.property_types t where t.code = v_data ->> 'type' returning id into v_id;
  perform app.write_facts(v_id, v_data);
  -- BR-26: one component even when nobody divided the property.
  insert into app.components (property_id, position, name, kind, area_m2, height_m, power_kva,
      loading_doors, frontage_m)
    select v_id, 1, 'العقار كله', 'whole', c.area_m2, c.height_m, c.power_kva, c.loading_doors,
      c.frontage_m
    from jsonb_to_record(v_data -> 'measures') c
      (area_m2 numeric, height_m numeric, power_kva int, loading_doors int, frontage_m numeric)
    returning id into v_component;
  with s as (
    insert into app.scopes (property_id, operation, whole, price_piastres, price_at)
    select v_id, o.operation, true, o.price, now()
    from jsonb_to_recordset(v_data -> 'offers') o (operation text, price bigint) returning id)
  insert into app.scope_components select s.id, v_component, v_id from s;
  -- Nested on purpose: SQL does not promise to stop at the first false condition.
  if jsonb_typeof(v_data -> 'components') = 'array' then
    if not app.write_owner_parts(v_id, v_data -> 'components', v_data -> 'facilities',
        v_data -> 'parts') then
      -- Nothing of it stays: an error here takes the whole command back.
      raise exception 'owner parts do not fit';
    end if;
  end if;
  perform app.write_audit('owner.property.add', 'property', v_id::text,
    p_detail => jsonb_build_object('source', 'owner'));
  perform app.notify(app.takes_owner_properties(v_area), 'property.owner_added', 'property', v_id::text);
  v_result := jsonb_build_object('ok', true, 'id', v_id);
  insert into app.idempotency_keys values (v_me, p_key, v_hash, v_result);
  return v_result;
end $$;

-- "إضافة تفاصيل أو تقسيم العقار": while it is a draft and nobody has divided it yet.
create function api.owner_split_property(p_property uuid, p_version int, p_components jsonb,
  p_facilities jsonb, p_parts jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p app.properties := app.lock_submission(p_property);
  v_code text;
begin
  if p.id is null then
    return app.refuse('NOT_FOUND', 'owner.property.split', 'property', p_property::text);
  end if;
  v_code := case
    when p.version <> p_version then 'STALE_VERSION'
    -- Once verified, its parts may carry listings and deals: from then on staff divide it.
    when p.state <> 'draft' or app.was_verified(p.id) or exists (select 1 from app.components c
      where c.property_id = p.id and c.active and c.kind <> 'whole') then 'PROPERTY_LOCKED' end;
  if v_code is not null then
    return app.refuse(v_code, 'owner.property.split', 'property', p_property::text);
  end if;
  if not app.write_owner_parts(p.id, p_components, p_facilities, p_parts) then
    return app.refuse('INVALID_PROPERTY', 'owner.property.split', 'property', p_property::text);
  end if;
  update app.properties set version = version + 1 where id = p.id;
  perform app.write_audit('owner.property.split', 'property', p_property::text);
  perform app.notify(app.takes_owner_properties(p.area_id), 'property.owner_added', 'property', p.id::text);
  return jsonb_build_object('ok', true, 'id', p.id);
end $$;

-- Photos and the papers of ownership, while the property is still the owner's to add to.
create function api.owner_begin_upload(p_property uuid, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p app.properties := app.lock_submission(p_property);
  v_code text;
  v_id uuid;
begin
  if p.id is null then
    return app.refuse('NOT_FOUND', 'document.upload', 'property', p_property::text);
  end if;
  v_code := case
    when p_kind not in ('photo', 'ownership', 'licence') then 'FORBIDDEN'
    when p.state not in ('draft', 'returned') then 'PROPERTY_LOCKED'
    -- Started uploads count too, so that a failing file cannot be sent without end.
    when (select count(*) from app.document_uploads u where u.property_id = p.id
        and u.uploaded_by_account = p.added_by_account and (u.kind = 'photo') = (p_kind = 'photo'))
      >= case p_kind when 'photo' then 30 else 10 end then 'RATE_LIMITED' end;
  if v_code is not null then
    return app.refuse(v_code, 'document.upload', 'property', p_property::text);
  end if;
  insert into app.document_uploads (property_id, kind, uploaded_by_account)
    values (p.id, p_kind, p.added_by_account) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- What the server needs to scan a file its owner just sent.
create function api.owner_upload_facts(p_document uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d app.documents;
begin
  select * into d from app.documents where id = p_document
    and uploaded_by_account = app.external_account();
  if d.id is null then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  return jsonb_build_object('ok', true, 'id', d.id, 'sha256', d.sha256,
    'state', app.document_state(d.id));
end $$;

alter function api.register_document(uuid, text, int, text) rename to register_staff_document;
alter function api.register_staff_document(uuid, text, int, text) set schema app;
revoke all on function app.register_staff_document(uuid, text, int, text) from public, service_role;

create function api.register_document(p_upload uuid, p_media_type text, p_size int, p_sha256 text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u app.document_uploads;
begin
  select * into u from app.document_uploads where id = p_upload;
  if u.uploaded_by_account is null then
    return app.register_staff_document(p_upload, p_media_type, p_size, p_sha256);
  end if;
  insert into app.documents
    (id, property_id, kind, uploaded_by_account, media_type, size_bytes, sha256)
    values (u.id, u.property_id, u.kind, u.uploaded_by_account, p_media_type, p_size, p_sha256)
    on conflict do nothing;
  if found then
    perform app.write_audit('document.upload', 'document', p_upload::text,
      p_detail => jsonb_build_object('kind', u.kind, 'size', p_size, 'sha256', p_sha256),
      p_actor => u.uploaded_by_account);
  end if;
  if exists (select 1 from app.documents d where d.id = p_upload and d.sha256 = p_sha256) then
    return jsonb_build_object('ok', true, 'id', p_upload);
  end if;
  return app.refuse('STALE_VERSION', 'document.upload', 'document', p_upload::text);
end $$;

-- What I sent and is not published knowledge yet. A verified one shows among my properties.
create function api.owner_submissions() returns jsonb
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
        and p.state <> 'verified' and app.my_submission(p)), '[]'));
end $$;

-- ---------------------------------------------------------------- what staff now see

alter function api.get_property(uuid) rename to get_property_unsent;
alter function api.get_property_unsent(uuid) set schema app;
revoke all on function app.get_property_unsent(uuid) from public, anon, authenticated, service_role;

create function api.get_property(p_property uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb := app.get_property_unsent(p_property);
begin
  if not (v_result ->> 'ok')::boolean then return v_result; end if;
  return v_result || jsonb_build_object(
    'buildings', (select buildings from app.properties where id = p_property));
end $$;

revoke all on function
  api.get_property(uuid), api.owner_add_property(uuid, jsonb),
  api.owner_split_property(uuid, int, jsonb, jsonb, jsonb), api.owner_begin_upload(uuid, text),
  api.owner_upload_facts(uuid), api.owner_submissions(), api.register_document(uuid, text, int, text)
from public;
grant execute on function
  api.get_property(uuid), api.owner_add_property(uuid, jsonb),
  api.owner_split_property(uuid, int, jsonb, jsonb, jsonb), api.owner_begin_upload(uuid, text),
  api.owner_upload_facts(uuid), api.owner_submissions()
to authenticated;
grant execute on function api.register_document(uuid, text, int, text) to service_role;

create or replace function app.waits_for_me(p app.properties) returns boolean
language sql stable set search_path = '' as $$
  select p.state = 'returned' and (p.added_by = authz.staff_id()
      or p.added_by is null and authz.staff_id() = any (app.takes_owner_properties(p.area_id)))
    or p.state in ('first_review', 'second_review')
      and app.allowed_in(app.review_permission(p.state), p.area_id) and app.review_blocked(p) is null
    or app.allowed_in('property.source_approve', p.area_id) and exists (
      select 1 from app.property_source_requests r where r.property_id = p.id and r.state = 'open'
        and r.requested_by <> authz.staff_id() and r.source_staff_id is distinct from authz.staff_id())
$$;
