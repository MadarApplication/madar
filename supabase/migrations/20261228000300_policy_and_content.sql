-- Versioned policy values and legal texts (BR-12, 14, 42, 48, 64).

create table app.policy_versions (
  id uuid primary key default gen_random_uuid(),
  version_no int not null unique check (version_no > 0),
  -- Rates are strings of decimal digits so that no reader turns them into floating point.
  values jsonb not null,
  effective_at timestamptz not null,
  reason text not null check (length(reason) between 3 and 500),
  issued_by uuid references app.staff (id),
  created_at timestamptz not null default now()
);
create index policy_versions_issued_by on app.policy_versions (issued_by);
select app.make_insert_only('app.policy_versions');

-- The complete list of settings. Settled rules (BR-11, 13, 24, 39) have no key here, and an
-- unknown key is rejected, so they cannot become settings by accident (BR-42).
create function app.policy_problem(p_values jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  k record;
  v text;
begin
  if jsonb_typeof(p_values) is distinct from 'object' then return 'not an object'; end if;
  for k in select key from jsonb_object_keys(p_values) as t (key) loop
    if k.key not in ('sale_rate', 'rent_months', 'broker_sale_rate', 'vat_rate', 'vat_mode',
      'protection_months', 'provisional_days', 'overdue_days', 'availability_days',
      'otp_per_device_hour', 'otp_per_ip_hour',
      'sms_cap_public_piastres', 'sms_cap_operations_piastres', 'sms_cap_staff_piastres') then
      return 'unknown setting ' || k.key;
    end if;
  end loop;
  foreach v in array array['sale_rate', 'broker_sale_rate', 'rent_months'] loop
    if coalesce(p_values ->> v, '') !~ '^\d{1,2}(\.\d{1,6})?$' then return v || ' is not a decimal'; end if;
  end loop;
  if (p_values ->> 'sale_rate')::numeric not between 0 and 0.1
     or (p_values ->> 'broker_sale_rate')::numeric not between 0 and 0.1 then
    return 'rate must be a fraction up to 0.1';
  end if;
  foreach v in array array['protection_months', 'provisional_days', 'overdue_days', 'availability_days',
    'otp_per_device_hour', 'otp_per_ip_hour', 'sms_cap_public_piastres',
    'sms_cap_operations_piastres', 'sms_cap_staff_piastres'] loop
    if coalesce(p_values ->> v, '') !~ '^[1-9]\d{0,9}$' then return v || ' is not a positive whole number'; end if;
  end loop;
  -- VAT stays empty until the accountant answers D-04. Rate and mode are set together.
  if (p_values ->> 'vat_rate' is null) <> (p_values ->> 'vat_mode' is null) then
    return 'vat_rate and vat_mode go together';
  end if;
  if p_values ->> 'vat_rate' is not null and (p_values ->> 'vat_rate' !~ '^0(\.\d{1,6})?$'
     or p_values ->> 'vat_mode' not in ('added', 'included')) then
    return 'vat is invalid';
  end if;
  return null;
end $$;

alter table app.policy_versions
  add constraint policy_values_valid check (app.policy_problem(values) is null);

-- Version 1. Commercial values come from the specification. The otp_* and sms_cap_* numbers
-- are PROPOSED (the specification asks for these limits but gives no values).
insert into app.policy_versions (version_no, effective_at, reason, values) values (1, now(),
  'Initial values from specification v1.2', '{
    "sale_rate": "0.0125", "rent_months": "0.25", "broker_sale_rate": "0.0025",
    "protection_months": 12, "provisional_days": 7, "overdue_days": 30, "availability_days": 30,
    "otp_per_device_hour": 6, "otp_per_ip_hour": 60,
    "sms_cap_public_piastres": 50000, "sms_cap_operations_piastres": 30000,
    "sms_cap_staff_piastres": 10000 }');

create function app.current_policy() returns app.policy_versions
language sql stable set search_path = '' as $$
  select * from app.policy_versions where effective_at <= now() order by version_no desc limit 1
$$;

create function api.current_policy() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('versionNo', p.version_no, 'effectiveAt', p.effective_at, 'values',
    case when authz.has_permission('policy.issue') then p.values
    else p.values - array['otp_per_device_hour', 'otp_per_ip_hour', 'sms_cap_public_piastres',
      'sms_cap_operations_piastres', 'sms_cap_staff_piastres'] end)
  from app.current_policy() p where authz.actor_id() is not null
$$;
grant execute on function api.current_policy() to authenticated;

create function api.issue_policy_version(p_values jsonb, p_reason text, p_effective_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_no int; v_problem text;
begin
  if not authz.has_permission('policy.issue') then
    return app.refuse('FORBIDDEN', 'policy.issue', 'policy', null);
  end if;
  v_problem := app.policy_problem(p_values);
  if v_problem is not null or coalesce(length(p_reason), 0) not between 3 and 500
     or p_effective_at < now() then
    return app.refuse('INVALID_POLICY', 'policy.issue', 'policy', null)
      || jsonb_build_object('problem', coalesce(v_problem, 'reason or date'));
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.policy_versions', 0));
  select max(version_no) + 1 into v_no from app.policy_versions;
  insert into app.policy_versions (version_no, values, effective_at, reason, issued_by)
    values (v_no, p_values, coalesce(p_effective_at, now()), p_reason, authz.staff_id());
  perform app.write_audit('policy.issue', 'policy', v_no::text);
  return jsonb_build_object('ok', true, 'versionNo', v_no);
end $$;
grant execute on function api.issue_policy_version(jsonb, text, timestamptz) to authenticated;

create table app.content_versions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('privacy', 'terms', 'ack', 'owner_consent')),
  version_no int not null check (version_no > 0),
  body_ar text not null check (length(body_ar) > 0),
  published_at timestamptz not null default now(),
  unique (kind, version_no)
);
select app.make_insert_only('app.content_versions');

create function app.current_content(p_kind text) returns uuid
language sql stable set search_path = '' as $$
  select id from app.content_versions where kind = p_kind and published_at <= now()
  order by version_no desc limit 1
$$;

create function api.content(p_kind text, p_version_no int default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'kind', c.kind, 'versionNo', c.version_no,
    'body', c.body_ar, 'publishedAt', c.published_at)
  from app.content_versions c
  where c.kind = p_kind and c.published_at <= now()
    and (p_version_no is null or c.version_no = p_version_no)
  order by c.version_no desc limit 1
$$;
grant execute on function api.content(text, int) to anon, authenticated;

create table app.privacy_consents (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references app.contacts (id),
  content_version_id uuid not null references app.content_versions (id),
  purpose text not null check (purpose in ('service', 'marketing')),
  channel text not null check (channel in ('web')),
  at timestamptz not null default now()
);
create index privacy_consents_contact on app.privacy_consents (contact_id);
create index privacy_consents_content on app.privacy_consents (content_version_id);
select app.make_insert_only('app.privacy_consents');
