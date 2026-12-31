-- Companies and the verification of roles (BR-01, BR-02, BR-04).
-- BR-04: the phone for a seeker (done at login), the commercial register and tax card for a company,
-- the brokers register for a broker, the national ID card for a referrer. No paper is named for an
-- owner: ownership is verified per property (BR-29).

create table app.companies (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('CO'),
  -- As first typed, until a request is approved: then as its papers showed. A claim alone never
  -- changes it.
  name text not null check (length(name) between 2 and 120),
  commercial_register_no text not null unique check (commercial_register_no ~ '^[0-9]{1,15}$'),
  tax_card_no text not null check (tax_card_no ~ '^[0-9]{9}$'),
  created_at timestamptz not null default now()
);

-- What a person says their link to a company is. It grants nothing.
create table app.company_members (
  account_id uuid not null,
  kind text not null default 'external' check (kind = 'external'),
  company_id uuid not null references app.companies (id),
  capacity text not null check (capacity in ('representative', 'owner', 'employee')),
  created_at timestamptz not null default now(),
  primary key (account_id, company_id, capacity),
  foreign key (account_id, kind) references app.accounts (id, kind)
);
create index company_members_company on app.company_members (company_id);

create table app.verification_requests (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('VR'),
  account_id uuid not null,
  kind text not null default 'external' check (kind = 'external'),
  subject text not null check (subject in ('broker', 'referrer', 'company')),
  -- As this person typed them, to be compared with the papers.
  claimed_name text not null check (length(claimed_name) between 2 and 120),
  registration_no text check (length(registration_no) between 1 and 40),
  company_id uuid references app.companies (id),
  capacity text check (capacity in ('representative', 'owner', 'employee')),
  register_no text,
  tax_card_no text,
  requested_at timestamptz not null default now(),
  foreign key (account_id, kind) references app.accounts (id, kind),
  check ((subject = 'broker') = (registration_no is not null)),
  check ((subject = 'company') = (company_id is not null and capacity is not null
    and register_no is not null and tax_card_no is not null))
);
create index verification_requests_account on app.verification_requests (account_id, requested_at);
create index verification_requests_company on app.verification_requests (company_id);
select app.make_insert_only('app.verification_requests');

-- One decision for a request: the primary key settles two reviewers deciding at once.
create table app.verification_decisions (
  request_id uuid primary key references app.verification_requests (id),
  verdict text not null check (verdict in ('approved', 'rejected')),
  reason text check (length(reason) between 3 and 300),
  -- The day a broker's registration ends, as the reviewer read it.
  expires_on date,
  decided_by uuid not null references app.staff (id),
  decided_at timestamptz not null default now(),
  check ((verdict = 'rejected') = (reason is not null))
);
create index verification_decisions_staff on app.verification_decisions (decided_by);
select app.make_insert_only('app.verification_decisions');

do $$
declare t text;
begin
  foreach t in array array['companies', 'company_members', 'verification_requests',
    'verification_decisions'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- the papers

-- A document now belongs to a property, a deal, a request of a client, or a verification.
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'app.documents'::regclass
    and contype = 'c' and pg_get_constraintdef(oid) like '%num_nonnulls%' loop
    execute format('alter table app.documents drop constraint %I', c);
  end loop;
end $$;
alter table app.documents
  add column verification_id uuid references app.verification_requests (id),
  add constraint documents_one_record
    check (num_nonnulls(property_id, deal_id, lead_id, verification_id) = 1),
  drop constraint documents_kind_check,
  add constraint documents_kind_check check (kind in ('ownership', 'licence', 'contract',
    'payment_proof', 'authority', 'photo', 'owner_agreement', 'agreement_evidence', 'receipt_proof',
    'commercial_register', 'tax_card', 'broker_registration', 'national_id'));
create index documents_verification on app.documents (verification_id)
  where verification_id is not null;
alter table app.document_uploads
  add column verification_id uuid references app.verification_requests (id);
create index document_uploads_verification on app.document_uploads (verification_id);

create function app.required_papers(p_subject text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_subject
    when 'company' then array['commercial_register', 'tax_card']
    when 'broker' then array['broker_registration']
    when 'referrer' then array['national_id'] end
$$;

-- Null means yes. Only those who verify roles ever learn that such a paper exists.
create function app.verification_gate(p_request uuid, p_kind text, p_write boolean) returns text
language plpgsql stable set search_path = '' as $$
declare r app.verification_requests;
begin
  if authz.staff_id() is null or not authz.is_aal2() then return 'FORBIDDEN'; end if;
  select * into r from app.verification_requests where id = p_request;
  if r.id is null or not authz.has_permission('role.verify') then return 'NOT_FOUND'; end if;
  if not p_write then return null; end if;
  if not p_kind = any (app.required_papers(r.subject)) then return 'FORBIDDEN'; end if;
  if exists (select 1 from app.verification_decisions d where d.request_id = r.id) then
    return 'REQUEST_DECIDED';
  end if;
  return null;
end $$;

-- The three document commands a person calls: a verification's paper takes its own gate, and every
-- other record keeps the answer it had.
alter function api.begin_document_upload(text, uuid, text, uuid) rename to begin_record_upload;
alter function api.begin_record_upload(text, uuid, text, uuid) set schema app;
revoke all on function app.begin_record_upload(text, uuid, text, uuid) from public, authenticated;

create function api.begin_document_upload(
  p_record_type text, p_record_id uuid, p_kind text, p_replaces uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_id uuid;
begin
  if p_record_type is distinct from 'verification' then
    return app.begin_record_upload(p_record_type, p_record_id, p_kind, p_replaces);
  end if;
  v_code := app.verification_gate(p_record_id, p_kind, true);
  if v_code is null and p_replaces is not null and not exists (
    select 1 from app.documents d where d.id = p_replaces and d.kind = p_kind
      and d.verification_id = p_record_id
      and not exists (select 1 from app.documents n where n.replaces_id = d.id)) then
    v_code := 'STALE_VERSION';
  end if;
  if v_code is not null then
    return app.refuse(v_code, 'document.upload', 'verification', p_record_id::text);
  end if;
  insert into app.document_uploads (verification_id, kind, replaces_id, uploaded_by)
    values (p_record_id, p_kind, p_replaces, authz.staff_id()) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

alter function api.register_document(uuid, text, int, text) rename to register_record_document;
alter function api.register_record_document(uuid, text, int, text) set schema app;
revoke all on function app.register_record_document(uuid, text, int, text) from public, service_role;

create function api.register_document(p_upload uuid, p_media_type text, p_size int, p_sha256 text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u app.document_uploads;
begin
  select * into u from app.document_uploads where id = p_upload;
  if u.verification_id is null then
    return app.register_record_document(p_upload, p_media_type, p_size, p_sha256);
  end if;
  -- The same lock as the decision: no paper arrives under a decision already made.
  perform pg_advisory_xact_lock(hashtextextended('app.verification:' || u.verification_id, 0));
  if not exists (select 1 from app.documents d where d.id = p_upload)
     and exists (select 1 from app.verification_decisions x where x.request_id = u.verification_id)
  then
    return app.refuse('REQUEST_DECIDED', 'document.upload', 'document', p_upload::text);
  end if;
  insert into app.documents
    (id, verification_id, kind, replaces_id, uploaded_by, media_type, size_bytes, sha256)
    values (u.id, u.verification_id, u.kind, u.replaces_id, u.uploaded_by, p_media_type, p_size,
      p_sha256)
    on conflict do nothing;
  if found then
    perform app.write_audit('document.upload', 'document', p_upload::text,
      p_detail => jsonb_build_object('kind', u.kind, 'size', p_size, 'sha256', p_sha256),
      p_actor => (select s.account_id from app.staff s where s.id = u.uploaded_by));
  end if;
  if exists (select 1 from app.documents d where d.id = p_upload and d.sha256 = p_sha256) then
    return jsonb_build_object('ok', true, 'id', p_upload);
  end if;
  return app.refuse('STALE_VERSION', 'document.upload', 'document', p_upload::text);
end $$;

create function app.document_facts(p_document uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', d.id, 'refNo', d.ref_no, 'kind', d.kind, 'mediaType', d.media_type, 'size', d.size_bytes,
    'sha256', d.sha256, 'state', app.document_state(d.id), 'uploadedAt', d.uploaded_at,
    'uploadedBy', (select c.name from app.staff s join app.accounts a on a.id = s.account_id
      join app.contacts c on c.id = a.contact_id where s.id = d.uploaded_by),
    'replacesId', d.replaces_id,
    'replacedById', (select n.id from app.documents n where n.replaces_id = d.id))
  from app.documents d where d.id = p_document
$$;

alter function api.get_document(uuid) rename to get_record_document;
alter function api.get_record_document(uuid) set schema app;
revoke all on function app.get_record_document(uuid) from public, authenticated;

create function api.get_document(p_document uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_request uuid; v_code text;
begin
  select verification_id into v_request from app.documents where id = p_document;
  if v_request is null then return app.get_record_document(p_document); end if;
  v_code := app.verification_gate(v_request, null, false);
  if v_code is not null then
    return app.refuse(v_code, 'document.read', 'document', p_document::text);
  end if;
  return jsonb_build_object('ok', true) || app.document_facts(p_document);
end $$;

alter function api.open_document(uuid) rename to open_record_document;
alter function api.open_record_document(uuid) set schema app;
revoke all on function app.open_record_document(uuid) from public, authenticated;

create function api.open_document(p_document uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d app.documents;
  v_code text;
  v_state text;
begin
  select * into d from app.documents where id = p_document;
  if d.verification_id is null then return app.open_record_document(p_document); end if;
  v_code := app.verification_gate(d.verification_id, null, false);
  if v_code is null then
    v_state := app.document_state(p_document);
    v_code := case v_state when 'available' then null when 'scanning' then 'DOCUMENT_NOT_READY'
      else 'DOCUMENT_BLOCKED' end;
  end if;
  if v_code is not null then
    return app.refuse(v_code, 'document.open', 'document', p_document::text);
  end if;
  perform app.write_audit('document.open', 'document', p_document::text);
  return jsonb_build_object('ok', true, 'refNo', d.ref_no, 'mediaType', d.media_type);
end $$;

-- ---------------------------------------------------------------- what a role is worth

-- pending, rejected, expired or verified. Worked out from the decision, so that a registration that
-- ran out stops counting without anyone touching it.
create function app.verification_state(p_request uuid) returns text
language sql stable set search_path = '' as $$
  select case
    when d.request_id is null then 'pending'
    when d.verdict = 'rejected' then 'rejected'
    when d.expires_on < app.cairo_day(now()) then 'expired'
    else 'verified' end
  from app.verification_requests r
  left join app.verification_decisions d on d.request_id = r.id
  where r.id = p_request
$$;

create function app.latest_request(p_account uuid, p_subject text) returns uuid
language sql stable set search_path = '' as $$
  select r.id from app.verification_requests r
  where r.account_id = p_account and r.subject = p_subject
  order by r.requested_at desc, r.ref_no desc limit 1
$$;

-- BR-04: the one test of an external role. A role that is not verified grants nothing.
create function app.role_verified(p_account uuid, p_role text) returns boolean
language sql stable set search_path = '' as $$
  select case
    when p_role = 'seeker' then exists (select 1 from app.account_roles ar
      where ar.account_id = p_account and ar.role = 'seeker' and ar.verification_status = 'verified')
    else coalesce(app.verification_state(app.latest_request(p_account, p_role)) = 'verified', false)
  end
$$;

-- The roles of a customer are the verified ones only.
alter function api.me() rename to me_all_roles;
alter function api.me_all_roles() set schema app;
revoke all on function app.me_all_roles() from public, authenticated;

create function api.me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when m ->> 'kind' = 'external' then jsonb_set(m, '{roles}', coalesce((
    select jsonb_agg(r order by r) from jsonb_array_elements_text(m -> 'roles') r
    where app.role_verified((m ->> 'accountId')::uuid, r)), '[]'))
  else m end
  from (select app.me_all_roles() as m) x
$$;

-- ---------------------------------------------------------------- the person's own side

create function app.external_account() returns uuid
language sql stable set search_path = '' as $$
  select a.id from app.accounts a where a.id = authz.actor_id() and a.kind = 'external'
$$;

create function api.my_account() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_account uuid := app.external_account();
begin
  if v_account is null then
    return app.refuse('FORBIDDEN', 'account.read', 'account', null);
  end if;
  return jsonb_build_object('ok', true,
    'phone', (select c.phone_e164 from app.accounts a join app.contacts c on c.id = a.contact_id
      where a.id = v_account),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('role', s.subject,
        'state', app.verification_state(r.id), 'reason', d.reason) order by s.subject)
      from (select distinct subject from app.verification_requests
        where account_id = v_account and subject <> 'company') s
      join app.verification_requests r on r.id = app.latest_request(v_account, s.subject)
      left join app.verification_decisions d on d.request_id = r.id), '[]'),
    -- Only what this person typed and what was decided on their own request: nothing here says
    -- whether anyone else asked about the same register number.
    'companies', coalesce((select jsonb_agg(jsonb_build_object('name', x.claimed_name,
        'registerNo', x.register_no, 'capacity', x.capacity,
        'state', app.verification_state(x.id), 'reason', d.reason) order by x.requested_at)
      from (select distinct on (company_id, capacity) * from app.verification_requests
        where account_id = v_account and subject = 'company'
        order by company_id, capacity, requested_at desc, ref_no desc) x
      left join app.verification_decisions d on d.request_id = x.id), '[]'));
end $$;

-- What every new request shares: one at a time from a person, and not too many waiting.
create function app.may_request(p_account uuid) returns text
language plpgsql set search_path = '' as $$
begin
  if p_account is null then return 'FORBIDDEN'; end if;
  perform pg_advisory_xact_lock(hashtextextended('app.verification.account:' || p_account, 0));
  if (select count(*) from app.verification_requests r
      where r.account_id = p_account and r.requested_at > now() - interval '1 day') >= 5 then
    return 'RATE_LIMITED';
  end if;
  return null;
end $$;

create function app.announce_request(p_request uuid) returns void
language plpgsql set search_path = '' as $$
declare r app.verification_requests;
begin
  select * into r from app.verification_requests where id = p_request;
  perform app.notify(app.staff_with('role.verify'), 'verification.requested', 'verification',
    r.id::text, jsonb_build_object('refNo', r.ref_no));
  perform app.write_audit('verification.request', 'verification', r.id::text,
    p_detail => jsonb_build_object('subject', r.subject));
end $$;

create function api.request_role(p_role text, p_name text, p_registration_no text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_account uuid := app.external_account();
  v_code text := app.may_request(v_account);
  v_name text := btrim(p_name);
  v_registration text := nullif(btrim(p_registration_no), '');
  v_id uuid;
begin
  if v_code is null then
    v_code := case
      when p_role is null or p_role not in ('broker', 'referrer')
        or coalesce(length(v_name), 0) not between 2 and 120
        or (p_role = 'broker') <> (v_registration is not null)
        or length(v_registration) > 40 then 'VALIDATION_FAILED'
      when app.verification_state(app.latest_request(v_account, p_role)) in ('pending', 'verified')
        then 'ALREADY_REQUESTED' end;
  end if;
  if v_code is not null then
    return app.refuse(v_code, 'verification.request', 'account', v_account::text);
  end if;
  insert into app.account_roles (account_id, role) values (v_account, p_role)
    on conflict (account_id, role) do update set verification_status = 'pending';
  insert into app.verification_requests (account_id, subject, claimed_name, registration_no)
    values (v_account, p_role, v_name, v_registration) returning id into v_id;
  perform app.announce_request(v_id);
  return jsonb_build_object('ok', true);
end $$;

-- BR-01: a company is its own record, and a person is linked to it by a capacity. The answer is the
-- same whether or not the register number is already known.
create function api.request_company(
  p_name text, p_register_no text, p_tax_card_no text, p_capacity text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_account uuid := app.external_account();
  v_code text := app.may_request(v_account);
  v_name text := btrim(p_name);
  v_company uuid;
  v_id uuid;
begin
  if v_code is null and (coalesce(length(v_name), 0) not between 2 and 120
      or coalesce(p_register_no, '') !~ '^[0-9]{1,15}$'
      or coalesce(p_tax_card_no, '') !~ '^[0-9]{9}$'
      or p_capacity is null or p_capacity not in ('representative', 'owner', 'employee')) then
    v_code := 'VALIDATION_FAILED';
  end if;
  if v_code is null and exists (select 1 from app.verification_requests r
      where r.account_id = v_account and r.subject = 'company' and r.register_no = p_register_no
        and r.capacity = p_capacity
        and app.verification_state(r.id) in ('pending', 'verified')) then
    v_code := 'ALREADY_REQUESTED';
  end if;
  if v_code is not null then
    return app.refuse(v_code, 'verification.request', 'account', v_account::text);
  end if;
  insert into app.companies (name, commercial_register_no, tax_card_no)
    values (v_name, p_register_no, p_tax_card_no) on conflict (commercial_register_no) do nothing;
  select id into v_company from app.companies where commercial_register_no = p_register_no;
  insert into app.company_members (account_id, company_id, capacity)
    values (v_account, v_company, p_capacity) on conflict do nothing;
  insert into app.verification_requests
    (account_id, subject, claimed_name, company_id, capacity, register_no, tax_card_no)
    values (v_account, 'company', v_name, v_company, p_capacity, p_register_no, p_tax_card_no)
    returning id into v_id;
  perform app.announce_request(v_id);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- the reviewer's side

create function api.list_verifications(p_state text, p_page int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_total int; v_rows jsonb;
begin
  if not authz.has_permission('role.verify') then
    return app.refuse('FORBIDDEN', 'verification.list', 'verification', null);
  end if;
  with seen as (
    select r.*, d.decided_at from app.verification_requests r
      left join app.verification_decisions d on d.request_id = r.id
    where (p_state = 'decided') = (d.request_id is not null)
  )
  select (select count(*) from seen), coalesce((select jsonb_agg(jsonb_build_object(
      'id', x.id, 'refNo', x.ref_no, 'subject', x.subject, 'name', x.claimed_name,
      'requestedAt', x.requested_at, 'state', app.verification_state(x.id)) order by x.n)
    from (select s.*, row_number() over (order by
        case when p_state = 'decided' then s.decided_at end desc, s.requested_at, s.ref_no) as n
      from seen s order by n limit 25 offset (greatest(p_page, 1) - 1) * 25) x), '[]')
    into v_total, v_rows;
  perform app.write_audit('verification.list', 'verification', null);
  return jsonb_build_object('ok', true, 'total', v_total, 'requests', v_rows);
end $$;

create function api.get_verification(p_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r app.verification_requests;
  d app.verification_decisions;
  c app.companies;
begin
  if not authz.has_permission('role.verify') then
    return app.refuse('FORBIDDEN', 'verification.read', 'verification', p_request::text);
  end if;
  select * into r from app.verification_requests where id = p_request;
  if r.id is null then
    return app.refuse('NOT_FOUND', 'verification.read', 'verification', p_request::text);
  end if;
  select * into d from app.verification_decisions where request_id = r.id;
  select * into c from app.companies where id = r.company_id;
  perform app.write_audit('verification.read', 'verification', r.id::text);
  return jsonb_build_object('ok', true,
    'id', r.id, 'refNo', r.ref_no, 'subject', r.subject, 'name', r.claimed_name,
    'phone', (select ct.phone_e164 from app.accounts a join app.contacts ct on ct.id = a.contact_id
      where a.id = r.account_id),
    'registrationNo', r.registration_no, 'requestedAt', r.requested_at,
    'state', app.verification_state(r.id),
    'company', case when c.id is not null then jsonb_build_object('refNo', c.ref_no,
      'confirmed', exists (select 1 from app.verification_requests o
        join app.verification_decisions x on x.request_id = o.id and x.verdict = 'approved'
        where o.company_id = c.id),
      'recordName', c.name, 'registerNo', r.register_no, 'taxCardNo', r.tax_card_no,
      'recordTaxCardNo', c.tax_card_no, 'capacity', r.capacity,
      -- Other people who asked about the same company: the reviewer should know.
      'otherPeople', (select count(distinct o.account_id) from app.verification_requests o
        where o.company_id = c.id and o.account_id <> r.account_id)) end,
    'decision', case when d.request_id is not null then jsonb_build_object('verdict', d.verdict,
      'reason', d.reason, 'expiresOn', d.expires_on, 'at', d.decided_at,
      'by', (select ct.name from app.staff s join app.accounts a on a.id = s.account_id
        join app.contacts ct on ct.id = a.contact_id where s.id = d.decided_by)) end,
    'required', to_jsonb(app.required_papers(r.subject)),
    'documents', coalesce((select jsonb_agg(app.document_facts(x.id) order by x.kind)
      from app.documents x where x.verification_id = r.id
        and not exists (select 1 from app.documents n where n.replaces_id = x.id)), '[]'));
end $$;

create function api.decide_verification(
  p_request uuid, p_verdict text, p_reason text default null, p_expires_on date default null,
  p_document_ids jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r app.verification_requests;
  v_reason text := nullif(btrim(p_reason), '');
  v_code text;
begin
  if not authz.has_permission('role.verify') then
    return app.refuse('FORBIDDEN', 'verification.decide', 'verification', p_request::text);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app.verification:' || p_request, 0));
  select * into r from app.verification_requests where id = p_request;
  v_code := case
    when r.id is null then 'NOT_FOUND'
    when exists (select 1 from app.verification_decisions where request_id = r.id)
      then 'REQUEST_DECIDED'
    when p_verdict is null or p_verdict not in ('approved', 'rejected') then 'VALIDATION_FAILED'
    when p_verdict = 'rejected' and coalesce(length(v_reason), 0) not between 3 and 300
      then 'VALIDATION_FAILED'
    -- A registration that already ran out cannot be approved.
    when p_verdict = 'approved' and r.subject = 'broker'
      and (p_expires_on is null or p_expires_on < app.cairo_day(now())) then 'VALIDATION_FAILED'
    when p_verdict = 'approved' and exists (
      select 1 from unnest(app.required_papers(r.subject)) k
      where not exists (select 1 from app.documents x
        where x.verification_id = r.id and x.kind = k and app.document_state(x.id) = 'available'
          and not exists (select 1 from app.documents n where n.replaces_id = x.id)))
      then 'PAPERS_MISSING'
    -- What is approved is what the reviewer was looking at, and no newer copy.
    when p_verdict = 'approved' and (
      select coalesce(jsonb_agg(x.id order by x.id::text), '[]') from app.documents x
      where x.verification_id = r.id
        and not exists (select 1 from app.documents n where n.replaces_id = x.id))
      <> (select coalesce(jsonb_agg(i order by i #>> '{}'), '[]')
        from jsonb_array_elements(p_document_ids) i)
      then 'STALE_VERSION' end;
  if v_code is not null then
    return app.refuse(v_code, 'verification.decide', 'verification', p_request::text);
  end if;
  -- The company record carries what the first approved papers showed, not what was typed first.
  if p_verdict = 'approved' and r.subject = 'company' then
    perform 1 from app.companies where id = r.company_id for update;
    if not exists (select 1 from app.verification_requests o
        join app.verification_decisions x on x.request_id = o.id and x.verdict = 'approved'
        where o.company_id = r.company_id) then
      update app.companies set name = r.claimed_name, tax_card_no = r.tax_card_no
        where id = r.company_id;
    end if;
  end if;
  insert into app.verification_decisions (request_id, verdict, reason, expires_on, decided_by)
    values (r.id, p_verdict, case when p_verdict = 'rejected' then v_reason end,
      case when p_verdict = 'approved' and r.subject = 'broker' then p_expires_on end,
      authz.staff_id());
  if r.subject <> 'company' then
    update app.account_roles set verification_status =
      case p_verdict when 'approved' then 'verified' else 'rejected' end
      where account_id = r.account_id and role = r.subject;
  end if;
  perform app.write_audit('verification.decide', 'verification', r.id::text,
    p_detail => jsonb_build_object('verdict', p_verdict, 'subject', r.subject));
  return jsonb_build_object('ok', true);
end $$;

grant execute on function
  api.begin_document_upload(text, uuid, text, uuid), api.get_document(uuid), api.open_document(uuid),
  api.me(), api.my_account(), api.request_role(text, text, text),
  api.request_company(text, text, text, text), api.list_verifications(text, int),
  api.get_verification(uuid), api.decide_verification(uuid, text, text, date, jsonb)
to authenticated;
grant execute on function api.register_document(uuid, text, int, text) to service_role;

-- The audit screen shows a request by its number.
alter function app.audit_record_name(text, text) rename to audit_record_name_base;
create function app.audit_record_name(p_type text, p_id text) returns text
language sql stable set search_path = '' as $$
  select case when p_type = 'verification' and p_id is not null
    then coalesce((select r.ref_no from app.verification_requests r where r.id = p_id::uuid), p_id)
    else app.audit_record_name_base(p_type, p_id) end
$$;
