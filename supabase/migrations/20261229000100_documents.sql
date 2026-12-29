-- Module 2.2: documents (BR-38, BR-67, ADR-011).

-- Both buckets are private and have no policy, so only the server's secret key reaches them.
-- A new file waits in `quarantine`. It is copied to `documents` after a clean scan, and links are
-- made only for that copy. Every object is named after its document's id and nothing else.
-- Types and size: decision D-28. A test keeps them equal to packages/contracts.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
select b, b, false, 20971520, array['application/pdf', 'image/jpeg', 'image/png']
from unnest(array['quarantine', 'documents']) as b;

create table app.documents (
  id uuid primary key,
  ref_no text not null unique default app.next_ref('DOC'),
  -- A document belongs to a property or to a deal. Modules 2.4 and 3.1 add the foreign keys.
  property_id uuid,
  deal_id uuid,
  kind text not null check (kind in ('ownership', 'licence', 'contract', 'payment_proof')),
  media_type text not null check (media_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes int not null check (size_bytes between 1 and 20971520),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  -- A correction is a new document that names the one before it. Unique: one line, never a fork.
  replaces_id uuid unique references app.documents (id),
  uploaded_by uuid not null references app.staff (id),
  uploaded_at timestamptz not null default now(),
  check (num_nonnulls(property_id, deal_id) = 1),
  check (replaces_id <> id)
);
create index documents_property on app.documents (property_id) where property_id is not null;
create index documents_deal on app.documents (deal_id) where deal_id is not null;
create index documents_uploaded_by on app.documents (uploaded_by);
select app.make_insert_only('app.documents');

-- Permission to send one file, given before any of it is read. Its id becomes the document's id.
-- A row without a document is an upload that never finished, and its file may be removed.
create table app.document_uploads (
  id uuid primary key default gen_random_uuid(),
  property_id uuid,
  deal_id uuid,
  kind text not null,
  replaces_id uuid references app.documents (id),
  uploaded_by uuid not null references app.staff (id),
  created_at timestamptz not null default now()
);
create index document_uploads_replaces on app.document_uploads (replaces_id);
create index document_uploads_uploaded_by on app.document_uploads (uploaded_by);

create table app.document_scans (
  id bigint generated always as identity primary key,
  document_id uuid not null references app.documents (id),
  -- `locked`: a password hides the content, so nobody can say that it is clean.
  verdict text not null check (verdict in ('clean', 'infected', 'locked')),
  finding text check (length(finding) between 1 and 200),
  engine text not null,
  signatures_at timestamptz not null,
  at timestamptz not null default now(),
  unique (document_id, verdict),
  check ((finding is null) = (verdict = 'clean'))
);
select app.make_insert_only('app.document_scans');

do $$
declare t text;
begin
  foreach t in array array['documents', 'document_uploads', 'document_scans'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

-- Worked out and never stored. One bad verdict outweighs any number of clean ones.
create function app.document_state(p_document uuid) returns text
language sql stable set search_path = '' as $$
  select case
    when bool_or(s.verdict = 'infected') then 'infected'
    when bool_or(s.verdict = 'locked') then 'locked'
    when bool_or(s.verdict = 'clean') then 'available'
    else 'scanning' end
  from app.document_scans s where s.document_id = p_document
$$;

-- May the caller read, or add to, the documents of this property or deal? Null means yes, otherwise
-- the refusal: NOT_FOUND outside their scope, FORBIDDEN inside it. There are no properties or deals
-- yet, so nothing is found. Module 2.4 answers here for properties, and module 3.1 for deals.
create function app.document_gate(p_property uuid, p_deal uuid, p_kind text, p_write boolean)
returns text language sql stable set search_path = '' as $$ select 'NOT_FOUND' $$;

-- The checks that every document command shares, whatever the gate answers. A document that does not
-- exist belongs to no property and no deal, and gets the same answer as one outside the scope.
create function app.refuse_document_command(
  p_action text, p_record_type text, p_record_id uuid,
  p_property uuid, p_deal uuid, p_kind text, p_write boolean) returns jsonb
language plpgsql set search_path = '' as $$
declare v_code text;
begin
  v_code := case
    when authz.staff_id() is null or not authz.is_aal2() then 'FORBIDDEN'
    when p_property is null and p_deal is null then 'NOT_FOUND'
    else app.document_gate(p_property, p_deal, p_kind, p_write) end;
  if v_code is null then return null; end if;
  return app.refuse(v_code, p_action, p_record_type, p_record_id::text);
end $$;

create function api.begin_document_upload(
  p_record_type text, p_record_id uuid, p_kind text, p_replaces uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_property uuid := case when p_record_type = 'property' then p_record_id end;
  v_deal uuid := case when p_record_type = 'deal' then p_record_id end;
  v_refusal jsonb := app.refuse_document_command(
    'document.upload', p_record_type, p_record_id, v_property, v_deal, p_kind, true);
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  -- Only the latest version of the same paper can be replaced.
  if p_replaces is not null and not exists (
    select 1 from app.documents d where d.id = p_replaces and d.kind = p_kind
      and d.property_id is not distinct from v_property and d.deal_id is not distinct from v_deal
      and not exists (select 1 from app.documents n where n.replaces_id = d.id)) then
    return app.refuse('STALE_VERSION', 'document.upload', p_record_type, p_record_id::text);
  end if;
  insert into app.document_uploads (property_id, deal_id, kind, replaces_id, uploaded_by)
    values (v_property, v_deal, p_kind, p_replaces, authz.staff_id()) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- For the server only: whoever calls this decides what the file is said to be. Repeating it is safe.
create function api.register_document(p_upload uuid, p_media_type text, p_size int, p_sha256 text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  insert into app.documents
    (id, property_id, deal_id, kind, replaces_id, uploaded_by, media_type, size_bytes, sha256)
    select u.id, u.property_id, u.deal_id, u.kind, u.replaces_id, u.uploaded_by, p_media_type, p_size, p_sha256
    from app.document_uploads u where u.id = p_upload
    on conflict do nothing;
  if found then
    -- The fingerprint is written here too, so that sealing the log also seals the file.
    perform app.write_audit('document.upload', 'document', p_upload::text,
      p_detail => jsonb_build_object('kind', d.kind, 'size', d.size_bytes, 'sha256', d.sha256),
      p_actor => s.account_id)
      from app.documents d join app.staff s on s.id = d.uploaded_by where d.id = p_upload;
  end if;
  if exists (select 1 from app.documents d where d.id = p_upload and d.sha256 = p_sha256) then
    return jsonb_build_object('ok', true, 'id', p_upload);
  end if;
  -- Someone else replaced the same document a moment ago.
  return app.refuse('STALE_VERSION', 'document.upload', 'document', p_upload::text);
end $$;

create function api.get_document(p_document uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d app.documents;
  v_refusal jsonb;
begin
  select * into d from app.documents where id = p_document;
  v_refusal := app.refuse_document_command(
    'document.read', 'document', p_document, d.property_id, d.deal_id, d.kind, false);
  if v_refusal is not null then return v_refusal; end if;
  return jsonb_build_object('ok', true,
    'id', d.id, 'refNo', d.ref_no, 'kind', d.kind, 'mediaType', d.media_type, 'size', d.size_bytes,
    'sha256', d.sha256, 'state', app.document_state(d.id), 'uploadedAt', d.uploaded_at,
    'uploadedBy', (select c.name from app.staff s join app.accounts a on a.id = s.account_id
      join app.contacts c on c.id = a.contact_id where s.id = d.uploaded_by),
    'replacesId', d.replaces_id,
    'replacedById', (select n.id from app.documents n where n.replaces_id = d.id));
end $$;

-- For the server only: a person who could call this could declare their own file clean.
create function api.record_document_scan(
  p_document uuid, p_sha256 text, p_verdict text, p_finding text, p_engine text, p_signatures_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  -- The verdict is about the bytes that were read. They must be the bytes that were registered.
  if not exists (select 1 from app.documents d where d.id = p_document and d.sha256 = p_sha256) then
    return app.refuse('DOCUMENT_CHANGED', 'document.scan', 'document', p_document::text);
  end if;
  insert into app.document_scans (document_id, verdict, finding, engine, signatures_at)
    values (p_document, p_verdict, p_finding, p_engine, p_signatures_at)
    on conflict (document_id, verdict) do nothing;
  if found then
    perform app.write_audit('document.scan', 'document', p_document::text,
      p_detail => jsonb_strip_nulls(jsonb_build_object('verdict', p_verdict, 'finding', p_finding)));
  end if;
  return jsonb_build_object('ok', true, 'state', app.document_state(p_document));
end $$;

-- Recorded before the link is made, so that no file is opened without a trace.
create function api.open_document(p_document uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d app.documents;
  v_refusal jsonb;
  v_state text := app.document_state(p_document);
begin
  select * into d from app.documents where id = p_document;
  v_refusal := app.refuse_document_command(
    'document.open', 'document', p_document, d.property_id, d.deal_id, d.kind, false);
  if v_refusal is not null then return v_refusal; end if;
  if v_state <> 'available' then
    return app.refuse(case v_state when 'scanning' then 'DOCUMENT_NOT_READY' else 'DOCUMENT_BLOCKED' end,
      'document.open', 'document', p_document::text);
  end if;
  perform app.write_audit('document.open', 'document', p_document::text);
  return jsonb_build_object('ok', true, 'refNo', d.ref_no, 'mediaType', d.media_type);
end $$;

grant execute on function
  api.begin_document_upload(text, uuid, text, uuid), api.get_document(uuid), api.open_document(uuid)
to authenticated;
grant execute on function
  api.register_document(uuid, text, int, text),
  api.record_document_scan(uuid, text, text, text, text, timestamptz)
to service_role;
