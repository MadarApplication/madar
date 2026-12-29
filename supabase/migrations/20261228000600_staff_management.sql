-- Module 2.1: property types, and staff management (BR-62).

create table app.property_types (
  id uuid primary key default gen_random_uuid(),
  -- Records point here, so a type is switched off or replaced by a new row, never reused.
  code text not null unique check (code ~ '^[a-z0-9-]+$'),
  name_ar text not null,
  segment text not null check (segment in ('industrial', 'commercial')),
  position int not null,
  active boolean not null default true
);
-- The types named in the specification for the public site.
insert into app.property_types (code, name_ar, segment, position) values
  ('factory', 'مصنع', 'industrial', 1),
  ('warehouse', 'مخزن', 'industrial', 2),
  ('industrial-land', 'أرض صناعية', 'industrial', 3),
  ('shop', 'محل', 'commercial', 4),
  ('showroom', 'معرض', 'commercial', 5),
  ('mall-unit', 'وحدة في مول', 'commercial', 6);
alter table app.property_types enable row level security;
alter table app.property_types force row level security;
create policy property_types_public_read on app.property_types
  for select to anon, authenticated using (active);
grant select on app.property_types to anon, authenticated;
create view api.property_types with (security_invoker = true) as
  select code, name_ar, segment, position from app.property_types;
grant select on api.property_types to anon, authenticated;

-- ---------------------------------------------------------------- login identity

-- Names the person at the login service. Changing it leaves every older login, with its sessions
-- and its authenticator, behind for good, even if removing that login there fails.
alter table app.accounts add column login_key uuid not null unique default gen_random_uuid();

-- Same as before, but returns the login key.
create or replace function api.verify_login_otp(p_challenge_id uuid, p_purpose text, p_phone text, p_code_hmac text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c app.otp_challenges;
  v_contact uuid;
  v_account app.accounts;
begin
  -- The row lock makes parallel guesses queue, so three attempts really means three.
  select * into c from app.otp_challenges
    where id = p_challenge_id and purpose = p_purpose and phone_e164 = p_phone for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'OTP_INVALID');
  elsif c.state = 'exhausted' then
    return jsonb_build_object('ok', false, 'code', 'OTP_EXHAUSTED');
  elsif c.state <> 'pending' or c.expires_at <= now() then
    update app.otp_challenges set state = 'expired' where id = c.id and state = 'pending';
    return jsonb_build_object('ok', false, 'code', 'OTP_EXPIRED');
  elsif c.code_hmac <> p_code_hmac or not c.deliverable then
    update app.otp_challenges set attempts = attempts + 1,
      state = case when attempts + 1 >= 3 then 'exhausted' else 'pending' end where id = c.id;
    return jsonb_build_object('ok', false,
      'code', case when c.attempts + 1 >= 3 then 'OTP_EXHAUSTED' else 'OTP_INVALID' end,
      'attemptsLeft', 2 - c.attempts);
  end if;
  update app.otp_challenges set state = 'verified' where id = c.id;

  if p_purpose = 'customer_login' then
    insert into app.contacts as x (phone_e164, verified_at) values (p_phone, now())
      on conflict (phone_e164) where anonymised_at is null
      do update set verified_at = coalesce(x.verified_at, now()) returning id into v_contact;
    insert into app.privacy_consents (contact_id, content_version_id, purpose, channel)
      values (v_contact, c.privacy_version_id, 'service', 'web');
    insert into app.accounts (contact_id, kind) values (v_contact, 'external')
      on conflict (contact_id) do nothing;
  end if;

  -- Checked again here: the account may have been disabled after the code was sent.
  select a.* into v_account from app.accounts a join app.contacts x on x.id = a.contact_id
    left join app.staff s on s.account_id = a.id
    where x.phone_e164 = p_phone and a.status = 'active'
      and a.kind = case p_purpose when 'staff_login' then 'staff' else 'external' end
      and (a.kind = 'external' or s.active);
  if not found then
    return jsonb_build_object('ok', false, 'code', 'OTP_INVALID');
  end if;
  if v_account.kind = 'external' then
    insert into app.account_roles (account_id, role, verification_status)
      values (v_account.id, 'seeker', 'verified') on conflict do nothing;
  end if;
  perform app.write_audit('login.code_verified', 'account', v_account.id::text,
    p_actor => v_account.id);
  return jsonb_build_object('ok', true, 'accountId', v_account.id, 'loginKey', v_account.login_key);
end $$;

drop function api.link_auth_user(uuid, uuid);
-- Connects an account to its login, once. It never re-points an existing link, and it refuses a
-- login that started before the login key changed.
create function api.link_auth_user(p_account_id uuid, p_login_key uuid, p_auth_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  update app.accounts set auth_user_id = p_auth_user_id
    where id = p_account_id and login_key = p_login_key and status = 'active' and auth_user_id is null;
  select auth_user_id into v_id from app.accounts
    where id = p_account_id and login_key = p_login_key and status = 'active';
  return jsonb_build_object('ok', v_id is not null, 'authUserId', v_id);
end $$;
grant execute on function api.link_auth_user(uuid, uuid, uuid) to service_role;

-- Ends every session at once. Returns the login to remove from the login service, if any.
create function app.close_logins(p_account uuid) returns uuid
language plpgsql set search_path = '' as $$
declare v_old uuid;
begin
  select auth_user_id into v_old from app.accounts where id = p_account for update;
  update app.accounts set auth_user_id = null, login_key = gen_random_uuid() where id = p_account;
  delete from app.second_factor_attempts where account_id = p_account;
  return v_old;
end $$;

-- ---------------------------------------------------------------- staff management (BR-62)

alter table app.staff add column version int not null default 1;

-- Open requests and deals that must move to someone else before a person is deactivated.
-- Module 2.7 adds requests here and module 3.1 adds deals, each with its own hand-over.
create function app.staff_open_work(p_staff uuid) returns int
language sql stable set search_path = '' as $$ select 0 where p_staff is not null $$;

-- The checks that every command shares. Returns a refusal, or null when the command may go on.
create function app.refuse_staff_command(p_action text, p_staff uuid) returns jsonb
language plpgsql set search_path = '' as $$
begin
  if not authz.has_permission('staff.manage') then
    return app.refuse('FORBIDDEN', p_action, 'staff', p_staff::text);
  end if;
  -- One command at a time, and the permission is read again after the wait. Together with the
  -- rule below, two executives cannot remove each other, so one always remains.
  perform pg_advisory_xact_lock(hashtextextended('app.staff', 0));
  if not authz.has_permission('staff.manage') then
    return app.refuse('FORBIDDEN', p_action, 'staff', p_staff::text);
  elsif p_staff = authz.staff_id() then
    return app.refuse('SELF_CHANGE', p_action, 'staff', p_staff::text);
  elsif p_staff is not null and not exists (select 1 from app.staff s where s.id = p_staff) then
    return app.refuse('NOT_FOUND', p_action, 'staff', p_staff::text);
  elsif exists (select 1 from app.staff s where s.id = p_staff and not s.active) then
    return app.refuse('STAFF_INACTIVE', p_action, 'staff', p_staff::text);
  end if;
  return null;
end $$;

create function app.staff_problem(p_staff uuid, p_name text, p_roles text[], p_areas uuid[]) returns text
language sql stable set search_path = '' as $$
  select case
    when coalesce(length(btrim(p_name)), 0) not between 2 and 120
      or cardinality(p_roles) = 0
      or exists (select 1 from unnest(p_roles) r (role)
        where not exists (select 1 from app.role_permissions rp where rp.role = r.role))
      -- An area that was switched off stays with those who have it, but is not given out again.
      or exists (select 1 from unnest(p_areas) x (id) where not exists (
        select 1 from app.areas a where a.id = x.id and (a.active or exists (
          select 1 from app.staff_areas sa where sa.staff_id = p_staff and sa.area_id = a.id))))
      then 'INVALID_STAFF'
    -- The specification defines these two roles per area. Without one they could see nothing.
    when p_roles && array['sales', 'data_collector'] and cardinality(p_areas) = 0
      then 'AREA_REQUIRED'
  end
$$;

-- Replaces roles and areas. Untouched ones keep who granted them and when. Returns what changed.
create function app.set_staff_access(p_staff uuid, p_roles text[], p_areas uuid[]) returns jsonb
language sql set search_path = '' as $$
  with roles_removed as (
    delete from app.staff_roles where staff_id = p_staff and role <> all (p_roles) returning role
  ), roles_added as (
    insert into app.staff_roles (staff_id, role, granted_by)
    select p_staff, r, authz.staff_id() from unnest(p_roles) r
    on conflict do nothing returning role
  ), areas_removed as (
    delete from app.staff_areas where staff_id = p_staff and area_id <> all (p_areas) returning area_id
  ), areas_added as (
    insert into app.staff_areas (staff_id, area_id) select p_staff, a from unnest(p_areas) a
    on conflict do nothing returning area_id
  )
  select jsonb_build_object(
    'rolesAdded', (select coalesce(jsonb_agg(role order by role), '[]') from roles_added),
    'rolesRemoved', (select coalesce(jsonb_agg(role order by role), '[]') from roles_removed),
    'areasAdded', (select coalesce(jsonb_agg(a.code order by a.code), '[]')
      from areas_added x join app.areas a on a.id = x.area_id),
    'areasRemoved', (select coalesce(jsonb_agg(a.code order by a.code), '[]')
      from areas_removed x join app.areas a on a.id = x.area_id))
$$;

create function api.list_staff() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not authz.has_permission('staff.manage') then
    return app.refuse('FORBIDDEN', 'staff.list', 'staff', null);
  end if;
  return jsonb_build_object('ok', true, 'staff', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'refNo', s.ref_no, 'name', c.name, 'phone', c.phone_e164, 'active', s.active,
      'version', s.version, 'isSelf', s.id = authz.staff_id(),
      'hasLoggedIn', a.auth_user_id is not null, 'deactivatedAt', s.deactivated_at,
      'roles', (select coalesce(jsonb_agg(sr.role order by sr.role), '[]')
        from app.staff_roles sr where sr.staff_id = s.id),
      'areas', (select coalesce(jsonb_agg(jsonb_build_object('id', ar.id, 'nameAr', ar.name_ar)
          order by ar.name_ar), '[]')
        from app.staff_areas sa join app.areas ar on ar.id = sa.area_id where sa.staff_id = s.id)
    ) order by s.ref_no), '[]')
    from app.staff s join app.accounts a on a.id = s.account_id join app.contacts c on c.id = a.contact_id));
end $$;

create function api.create_staff(p_phone text, p_name text, p_roles jsonb, p_areas jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_roles text[] := array(select distinct jsonb_array_elements_text(p_roles));
  v_areas uuid[] := array(select distinct jsonb_array_elements_text(p_areas)::uuid);
  v_refusal jsonb := app.refuse_staff_command('staff.create', null);
  v_problem text;
  v_contact uuid; v_account uuid; v_staff uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  v_problem := case when p_phone !~ '^\+201[0125][0-9]{8}$' then 'INVALID_STAFF'
    else app.staff_problem(null, p_name, v_roles, v_areas) end;
  if v_problem is not null then
    return app.refuse(v_problem, 'staff.create', 'staff', null);
  end if;
  -- A work number may not belong to a customer, an owner or a former employee (BR-02, D-11).
  -- The unique index decides, so a customer who logs in at this very moment cannot slip through.
  insert into app.contacts (phone_e164, name) values (p_phone, btrim(p_name))
    on conflict (phone_e164) where anonymised_at is null do nothing returning id into v_contact;
  if v_contact is null then
    return app.refuse('PHONE_IN_USE', 'staff.create', 'staff', null);
  end if;
  insert into app.accounts (contact_id, kind) values (v_contact, 'staff') returning id into v_account;
  insert into app.staff (account_id) values (v_account) returning id into v_staff;
  perform app.write_audit('staff.create', 'staff', v_staff::text,
    p_detail => app.set_staff_access(v_staff, v_roles, v_areas));
  return jsonb_build_object('ok', true, 'id', v_staff);
end $$;

create function api.update_staff(p_staff uuid, p_version int, p_name text, p_roles jsonb, p_areas jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_roles text[] := array(select distinct jsonb_array_elements_text(p_roles));
  v_areas uuid[] := array(select distinct jsonb_array_elements_text(p_areas)::uuid);
  v_refusal jsonb := app.refuse_staff_command('staff.update', p_staff);
  v_problem text;
  v_renamed boolean;
begin
  if v_refusal is not null then return v_refusal; end if;
  v_problem := case
    when (select s.version from app.staff s where s.id = p_staff) <> p_version then 'STALE_VERSION'
    else app.staff_problem(p_staff, p_name, v_roles, v_areas) end;
  if v_problem is not null then
    return app.refuse(v_problem, 'staff.update', 'staff', p_staff::text);
  end if;
  update app.contacts c set name = btrim(p_name) from app.staff s join app.accounts a on a.id = s.account_id
    where s.id = p_staff and c.id = a.contact_id and c.name is distinct from btrim(p_name);
  v_renamed := found;
  update app.staff set version = version + 1 where id = p_staff;
  -- The audit log cannot be erased, so it says that the name changed, not what it was.
  perform app.write_audit('staff.update', 'staff', p_staff::text,
    p_detail => app.set_staff_access(p_staff, v_roles, v_areas) || jsonb_build_object('renamed', v_renamed));
  return jsonb_build_object('ok', true, 'id', p_staff);
end $$;

create function api.deactivate_staff(p_staff uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_staff_command('staff.deactivate', p_staff);
  v_account uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  if app.staff_open_work(p_staff) > 0 then
    return app.refuse('STAFF_HAS_OPEN_WORK', 'staff.deactivate', 'staff', p_staff::text);
  end if;
  update app.staff set active = false, deactivated_at = now(), version = version + 1
    where id = p_staff returning account_id into v_account;
  -- Roles stay on record: who could do what in the past must remain answerable.
  update app.accounts set status = 'disabled' where id = v_account;
  perform app.write_audit('staff.deactivate', 'staff', p_staff::text);
  return jsonb_build_object('ok', true, 'id', p_staff, 'closedLogin', app.close_logins(v_account));
end $$;

-- For a lost phone or authenticator app. The next login asks for a new authenticator.
create function api.reset_staff_authenticator(p_staff uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_staff_command('staff.reset_authenticator', p_staff);
begin
  if v_refusal is not null then return v_refusal; end if;
  perform app.write_audit('staff.reset_authenticator', 'staff', p_staff::text);
  return jsonb_build_object('ok', true, 'id', p_staff,
    'closedLogin', app.close_logins((select s.account_id from app.staff s where s.id = p_staff)));
end $$;

grant execute on function
  api.list_staff(),
  api.create_staff(text, text, jsonb, jsonb),
  api.update_staff(uuid, int, text, jsonb, jsonb),
  api.deactivate_staff(uuid),
  api.reset_staff_authenticator(uuid)
to authenticated;
