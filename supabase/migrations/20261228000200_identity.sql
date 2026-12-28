-- Identity: people, login accounts, staff, roles and permissions (BR-01, 02, 03, 52, 62, 68).

create table app.areas (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9-]+$'),
  name_ar text not null,
  industrial boolean not null default false,
  commercial boolean not null default false,
  active boolean not null default true
);
-- Launch areas named in the specification.
insert into app.areas (code, name_ar, industrial, commercial) values
  ('10th-of-ramadan', 'العاشر من رمضان', true, false),
  ('nasr-city', 'مدينة نصر', false, true),
  ('fifth-settlement', 'التجمع الخامس', true, true);

create table app.contacts (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  name text check (length(name) between 1 and 120),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  anonymised_at timestamptz,
  constraint contact_erased_or_reachable check (
    (anonymised_at is null and phone_e164 is not null)
    or (anonymised_at is not null and phone_e164 is null and name is null))
);
create unique index contacts_phone on app.contacts (phone_e164) where anonymised_at is null;

create table app.accounts (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('ACC'),
  auth_user_id uuid unique,
  -- One phone is one login identity, and it is either a customer or staff, never both (BR-02).
  contact_id uuid not null unique references app.contacts (id),
  kind text not null check (kind in ('external', 'staff')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  unique (id, kind)
);

create table app.account_roles (
  account_id uuid not null,
  kind text not null default 'external' check (kind = 'external'),
  role text not null check (role in ('seeker', 'owner', 'broker', 'referrer')),
  verification_status text not null default 'pending'
    check (verification_status in ('pending', 'verified', 'rejected')),
  created_at timestamptz not null default now(),
  primary key (account_id, role),
  -- The composite key makes a customer role on a staff account impossible.
  foreign key (account_id, kind) references app.accounts (id, kind)
);

create table app.staff (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('STF'),
  account_id uuid not null unique,
  kind text not null default 'staff' check (kind = 'staff'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  deactivated_at timestamptz,
  foreign key (account_id, kind) references app.accounts (id, kind),
  check (active = (deactivated_at is null))
);

create table app.staff_roles (
  staff_id uuid not null references app.staff (id),
  role text not null check (role in ('coordinator', 'sales', 'sales_manager', 'finance',
    'executive', 'data_collector', 'system_reviewer')),
  granted_by uuid references app.staff (id),
  granted_at timestamptz not null default now(),
  primary key (staff_id, role)
);
create index staff_roles_granted_by on app.staff_roles (granted_by);

create table app.staff_areas (
  staff_id uuid not null references app.staff (id),
  area_id uuid not null references app.areas (id),
  primary key (staff_id, area_id)
);
create index staff_areas_area on app.staff_areas (area_id);

-- `scope`: all = every record; area = own area or assigned; own = own figures;
-- conditional = top management standing in for finance (BR-52), decided per deal.
create table app.role_permissions (
  role text not null,
  permission text not null check (permission ~ '^[a-z]+\.[a-z_]+$'),
  scope text not null check (scope in ('all', 'area', 'own', 'conditional')),
  primary key (role, permission)
);

insert into app.role_permissions (role, permission, scope)
select r.role, p.permission, r.scope
from (values
  ('lead.read',               '{"coordinator":"all","sales":"area","sales_manager":"all","executive":"all"}'),
  ('lead.write',              '{"coordinator":"all","sales":"area","sales_manager":"all"}'),
  ('lead.assign',             '{"coordinator":"all","sales_manager":"all","executive":"all"}'),
  ('lead.qualify',            '{"coordinator":"all","sales_manager":"all"}'),
  ('ack.complete',            '{"coordinator":"all"}'),
  ('viewing.schedule',        '{"coordinator":"all","sales":"area","sales_manager":"all"}'),
  ('attendance.record',       '{"coordinator":"all","sales":"area","sales_manager":"all"}'),
  ('property.create',         '{"sales":"area","sales_manager":"all","data_collector":"area"}'),
  ('property.update',         '{"sales":"area","sales_manager":"all","data_collector":"area","system_reviewer":"all"}'),
  ('property.review_first',   '{"system_reviewer":"all"}'),
  ('property.review_second',  '{"sales_manager":"all"}'),
  ('property.source_approve', '{"sales_manager":"all","executive":"all"}'),
  ('consent.request',         '{"sales":"area","sales_manager":"all","data_collector":"area"}'),
  ('agreement.manage',        '{"sales_manager":"all","executive":"all"}'),
  ('listing.publish',         '{"sales_manager":"all"}'),
  ('deal.read',               '{"coordinator":"all","sales":"area","sales_manager":"all","finance":"all","executive":"all"}'),
  ('deal.manage',             '{"sales":"area","sales_manager":"all"}'),
  ('deal.confirm',            '{"coordinator":"all","sales_manager":"all","executive":"all"}'),
  ('contract.upload',         '{"sales":"area","sales_manager":"all"}'),
  ('commission.read',         '{"sales":"area","sales_manager":"all","finance":"all","executive":"all"}'),
  ('commission.approve',      '{"finance":"all","executive":"conditional"}'),
  ('receipt.record',          '{"finance":"all","executive":"conditional"}'),
  ('receipt.reverse_approve', '{"finance":"all","executive":"all"}'),
  ('economics.write',         '{"sales":"area","sales_manager":"all","finance":"all","executive":"all"}'),
  ('protection.decide',       '{"executive":"all"}'),
  ('claim.open',              '{"coordinator":"all","sales_manager":"all","executive":"all"}'),
  ('claim.decide',            '{"executive":"all"}'),
  -- settlement.decide is granted to nobody until decision D-03.
  ('policy.issue',            '{"executive":"all"}'),
  ('staff.manage',            '{"executive":"all"}'),
  ('audit.read',              '{"executive":"all"}'),
  ('report.sales',            '{"coordinator":"own","sales":"own","sales_manager":"all","finance":"all","executive":"all"}'),
  ('role.verify',             '{"coordinator":"all","sales_manager":"all","executive":"all","system_reviewer":"all"}')
) as p (permission, grants)
cross join lateral jsonb_each_text(p.grants::jsonb) as r (role, scope);

-- ---------------------------------------------------------------- who is calling

create function authz.actor_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select a.id from app.accounts a where a.auth_user_id = auth.uid() and a.status = 'active'
$$;

create function authz.staff_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select s.id from app.staff s where s.account_id = authz.actor_id() and s.active
$$;

create function authz.is_aal2() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal' = 'aal2', false)
$$;

-- Read from tables on every call, not from token claims, so removing a role works at once.
create function authz.permission_scope(p_permission text) returns text
language sql stable security definer set search_path = '' as $$
  select rp.scope
  from app.staff_roles sr join app.role_permissions rp using (role)
  where sr.staff_id = authz.staff_id() and authz.is_aal2() and rp.permission = p_permission
  order by array_position(array['all', 'area', 'own', 'conditional'], rp.scope) limit 1
$$;

create function authz.has_permission(p_permission text) returns boolean
language sql stable set search_path = '' as $$
  select authz.permission_scope(p_permission) is not null
$$;

create function authz.in_area(p_area uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.staff_areas sa
    where sa.staff_id = authz.staff_id() and sa.area_id = p_area)
$$;

grant execute on all functions in schema authz to authenticated;

create function app.write_audit(
  p_action text, p_record_type text, p_record_id text, p_result text default 'ok',
  p_detail jsonb default '{}', p_actor uuid default null) returns void
language plpgsql set search_path = '' as $$
declare v_actor uuid := coalesce(p_actor, authz.actor_id());
begin
  insert into app.audit_log
    (actor_account_id, actor_roles, action, record_type, record_id, result, detail, request_id)
  values (v_actor,
    coalesce((select array_agg(sr.role order by sr.role) from app.staff s
      join app.staff_roles sr on sr.staff_id = s.id where s.account_id = v_actor), '{}'),
    p_action, p_record_type, p_record_id, p_result, p_detail,
    left(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-request-id', 64));
end $$;

-- A refusal must be audited, but raising an error would roll the audit row back.
-- Commands therefore return a refusal, and the API turns it into an HTTP status.
create function app.refuse(p_code text, p_action text, p_record_type text, p_record_id text)
returns jsonb language plpgsql set search_path = '' as $$
begin
  perform app.write_audit(p_action, p_record_type, p_record_id, 'refused',
    jsonb_build_object('code', p_code));
  return jsonb_build_object('ok', false, 'code', p_code);
end $$;

create function api.me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'accountId', a.id, 'refNo', a.ref_no, 'kind', a.kind, 'name', c.name, 'phone', c.phone_e164,
    'secondFactor', authz.is_aal2(),
    'roles', case a.kind
      when 'staff' then coalesce((select jsonb_agg(sr.role order by sr.role)
        from app.staff_roles sr where sr.staff_id = authz.staff_id()), '[]')
      else coalesce((select jsonb_agg(ar.role order by ar.role)
        from app.account_roles ar where ar.account_id = a.id), '[]') end,
    'areas', coalesce((select jsonb_agg(ar.code order by ar.code) from app.staff_areas sa
      join app.areas ar on ar.id = sa.area_id where sa.staff_id = authz.staff_id()), '[]'),
    'permissions', coalesce((select jsonb_object_agg(p.permission, authz.permission_scope(p.permission))
      from (select distinct rp.permission from app.role_permissions rp) p
      where authz.has_permission(p.permission)), '{}'))
  from app.accounts a join app.contacts c on c.id = a.contact_id
  where a.id = authz.actor_id() and (a.kind = 'external' or authz.staff_id() is not null)
$$;
grant execute on function api.me() to authenticated;

-- Creates the first executive on an empty system. Useless once any staff member exists.
create function api.bootstrap_first_executive(p_phone text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_contact uuid; v_account uuid; v_staff uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('app.staff.bootstrap', 0));
  if exists (select 1 from app.staff) then
    return app.refuse('STAFF_EXISTS', 'staff.bootstrap', 'staff', null);
  end if;
  insert into app.contacts (phone_e164, name) values (p_phone, p_name) returning id into v_contact;
  insert into app.accounts (contact_id, kind) values (v_contact, 'staff') returning id into v_account;
  insert into app.staff (account_id) values (v_account) returning id into v_staff;
  insert into app.staff_roles (staff_id, role) values (v_staff, 'executive');
  perform app.write_audit('staff.bootstrap', 'staff', v_staff::text);
  return jsonb_build_object('ok', true, 'staffId', v_staff);
end $$;
