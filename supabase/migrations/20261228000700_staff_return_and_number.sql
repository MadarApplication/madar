-- D-27: a person returns, or changes their work number.

drop function app.refuse_staff_command(text, uuid);
-- As before, but a command says whether it needs an active person (the usual case) or a former one.
create function app.refuse_staff_command(p_action text, p_staff uuid, p_active boolean default true)
returns jsonb language plpgsql set search_path = '' as $$
declare v_active boolean;
begin
  if not authz.has_permission('staff.manage') then
    return app.refuse('FORBIDDEN', p_action, 'staff', p_staff::text);
  end if;
  -- One command at a time, and the permission is read again after the wait. Together with the
  -- rule below, two executives cannot remove each other, so one always remains.
  perform pg_advisory_xact_lock(hashtextextended('app.staff', 0));
  if not authz.has_permission('staff.manage') then
    return app.refuse('FORBIDDEN', p_action, 'staff', p_staff::text);
  elsif p_staff is null then
    return null;
  elsif p_staff = authz.staff_id() then
    return app.refuse('SELF_CHANGE', p_action, 'staff', p_staff::text);
  end if;
  select s.active into v_active from app.staff s where s.id = p_staff;
  if v_active is null then
    return app.refuse('NOT_FOUND', p_action, 'staff', p_staff::text);
  elsif v_active <> p_active then
    return app.refuse(case when p_active then 'STAFF_INACTIVE' else 'STAFF_ACTIVE' end,
      p_action, 'staff', p_staff::text);
  end if;
  return null;
end $$;

-- False when the number is not free. The unique index decides, so a customer who logs in at this
-- very moment cannot slip through. The caught error undoes only this one update.
create function app.set_staff_phone(p_staff uuid, p_phone text) returns boolean
language plpgsql set search_path = '' as $$
begin
  update app.contacts c set phone_e164 = p_phone, verified_at = null
    from app.staff s join app.accounts a on a.id = s.account_id
    where s.id = p_staff and c.id = a.contact_id;
  return true;
exception when unique_violation then
  return false;
end $$;

-- The new number starts from nothing: every session ends and the authenticator is added again.
create function api.change_staff_phone(p_staff uuid, p_version int, p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_staff_command('staff.change_phone', p_staff);
  s record;
  v_problem text;
begin
  if v_refusal is not null then return v_refusal; end if;
  select x.version, x.account_id, c.phone_e164 as phone into s from app.staff x
    join app.accounts a on a.id = x.account_id join app.contacts c on c.id = a.contact_id
    where x.id = p_staff;
  v_problem := case
    when s.version <> p_version then 'STALE_VERSION'
    when p_phone !~ '^\+201[0125][0-9]{8}$' then 'INVALID_STAFF'
    when s.phone = p_phone then 'PHONE_IN_USE' end;
  if v_problem is null and not app.set_staff_phone(p_staff, p_phone) then
    v_problem := 'PHONE_IN_USE';
  end if;
  if v_problem is not null then
    return app.refuse(v_problem, 'staff.change_phone', 'staff', p_staff::text);
  end if;
  update app.staff set version = version + 1 where id = p_staff;
  perform app.write_audit('staff.change_phone', 'staff', p_staff::text);
  return jsonb_build_object('ok', true, 'id', p_staff, 'closedLogin', app.close_logins(s.account_id));
end $$;

-- Number, roles and areas are given again: the old SIM may belong to a stranger by now, and old
-- powers must not come back without anyone looking at them.
create function api.reopen_staff(p_staff uuid, p_version int, p_phone text, p_name text, p_roles jsonb, p_areas jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_roles text[] := array(select distinct jsonb_array_elements_text(p_roles));
  v_areas uuid[] := array(select distinct jsonb_array_elements_text(p_areas)::uuid);
  v_refusal jsonb := app.refuse_staff_command('staff.reopen', p_staff, false);
  v_problem text;
  v_account uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  v_problem := case
    when (select s.version from app.staff s where s.id = p_staff) <> p_version then 'STALE_VERSION'
    when p_phone !~ '^\+201[0125][0-9]{8}$' then 'INVALID_STAFF'
    else app.staff_problem(p_staff, p_name, v_roles, v_areas) end;
  if v_problem is null and not app.set_staff_phone(p_staff, p_phone) then
    v_problem := 'PHONE_IN_USE';
  end if;
  if v_problem is not null then
    return app.refuse(v_problem, 'staff.reopen', 'staff', p_staff::text);
  end if;
  update app.staff set active = true, deactivated_at = null, version = version + 1
    where id = p_staff returning account_id into v_account;
  update app.accounts set status = 'active' where id = v_account;
  update app.contacts c set name = btrim(p_name) from app.accounts a
    where a.id = v_account and c.id = a.contact_id;
  perform app.write_audit('staff.reopen', 'staff', p_staff::text,
    p_detail => app.set_staff_access(p_staff, v_roles, v_areas));
  return jsonb_build_object('ok', true, 'id', p_staff);
end $$;

grant execute on function
  api.change_staff_phone(uuid, int, text),
  api.reopen_staff(uuid, int, text, text, jsonb, jsonb)
to authenticated;
