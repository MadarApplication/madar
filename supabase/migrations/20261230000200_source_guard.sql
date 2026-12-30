-- D-61: "referrer" and "external" come from a referral or an advert, never from a person's choice.
-- D-65: a number that is waiting on a referral or an advert cannot be taken by adding it by hand.

-- The functions of 2.4 stay as they are, behind the two rules. Only the functions below call them.
alter function api.create_property(uuid, jsonb) set schema app;
alter function api.update_property(uuid, int, jsonb) set schema app;
alter function api.request_source_change(uuid, text, uuid, text) set schema app;
revoke all on function app.create_property(uuid, jsonb), app.update_property(uuid, int, jsonb),
  app.request_source_change(uuid, text, uuid, text) from authenticated;

-- A referral or advert with this number that has not become a property yet. It waits for any
-- submission of the same number, as app.number_already_from does.
create function app.number_waiting_on(p_phone text) returns text
language plpgsql set search_path = '' as $$
begin
  if p_phone is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('app.owner:' || p_phone, 0));
  return (select ref_no from app.prospects
    where owner_phone = p_phone and state in ('new', 'contacted', 'agreed')
    order by created_at limit 1);
end $$;

create function api.create_property(p_key uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  -- A repeat of an answered form, and a person who may not add, get the answer they always got.
  if authz.has_permission('property.create') and not exists (select 1 from app.idempotency_keys
      where account_id = authz.actor_id() and key = p_key) then
    if p_data ->> 'source' in ('referrer', 'external') then
      return app.refuse('INVALID_PROPERTY', 'property.create', 'property', null);
    end if;
    if app.number_waiting_on(p_data ->> 'ownerPhone') is not null then
      return app.refuse('OWNER_NUMBER_KNOWN', 'property.create', 'property', null);
    end if;
  end if;
  return app.create_property(p_key, p_data);
end $$;

-- The same number typed in later is the same way round the rule.
create function api.update_property(p_property uuid, p_version int, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from app.properties p where p.id = p_property
        and app.allowed_in('property.update', p.area_id))
     and p_data ->> 'ownerPhone' is distinct from (select c.phone_e164 from app.property_private y
        join app.contacts c on c.id = y.owner_contact_id where y.property_id = p_property)
     and app.number_waiting_on(p_data ->> 'ownerPhone') is not null then
    return app.refuse('OWNER_NUMBER_KNOWN', 'property.update', 'property', p_property::text);
  end if;
  return app.update_property(p_property, p_version, p_data);
end $$;

create function api.request_source_change(p_property uuid, p_source text, p_staff uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_source in ('referrer', 'external') then
    return app.refuse('INVALID_PROPERTY', 'source.request', 'property', p_property::text);
  end if;
  return app.request_source_change(p_property, p_source, p_staff, p_reason);
end $$;

create or replace function api.draft_from_prospect(p_prospect uuid, p_key uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p app.prospects;
  v_source text;
  v_made jsonb;
begin
  if not authz.has_permission('property.create') then
    return app.refuse('FORBIDDEN', 'prospect.convert', 'prospect', p_prospect::text);
  end if;
  select * into p from app.prospects where id = p_prospect for update;
  if p.id is null or not app.may_see_prospect(p) then
    return app.refuse('NOT_FOUND', 'prospect.convert', 'prospect', p_prospect::text);
  end if;
  if p.state = 'converted' then
    return jsonb_build_object('ok', true, 'id', p.property_id);
  end if;
  if p.state <> 'agreed' then
    return app.refuse('VALIDATION_FAILED', 'prospect.convert', p.kind, p.id::text);
  end if;
  -- BR-33: a number typed here for the first time must not already be someone else's.
  if p_data ->> 'ownerPhone' is distinct from p.owner_phone
     and app.number_already_from(p_data ->> 'ownerPhone') is not null then
    return app.refuse('OWNER_NUMBER_KNOWN', 'prospect.convert', p.kind, p.id::text);
  end if;
  v_source := case p.kind when 'referral' then 'referrer' else 'external' end;
  v_made := app.create_property(p_key, p_data || jsonb_build_object('source', v_source));
  if not (v_made ->> 'ok')::boolean then return v_made; end if;
  -- create_property records a collector as the source of what they add. The first proven source
  -- here is the referrer or the advert.
  update app.properties set source = v_source, source_staff_id = null
    where id = (v_made ->> 'id')::uuid;
  update app.prospects set state = 'converted', property_id = (v_made ->> 'id')::uuid,
    version = version + 1 where id = p.id;
  insert into app.prospect_events (prospect_id, state, staff_id)
    values (p.id, 'converted', authz.staff_id());
  perform app.write_audit('prospect.convert', p.kind, p.id::text,
    p_detail => jsonb_build_object('source', v_source));
  return v_made;
end $$;

grant execute on function api.create_property(uuid, jsonb), api.update_property(uuid, int, jsonb),
  api.request_source_change(uuid, text, uuid, text) to authenticated;
