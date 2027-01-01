-- D-113: the identity card of a person who was anonymised stays as evidence and is never opened
-- again. Deleting it waits for the lawyer (BR-38, L-03).

create function app.identity_paper_closed(p_document uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.documents d
    join app.verification_requests r on r.id = d.verification_id
    join app.accounts a on a.id = r.account_id
    join app.contacts c on c.id = a.contact_id
    where d.id = p_document and d.kind = 'national_id' and c.anonymised_at is not null)
$$;

create or replace function app.document_facts(p_document uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', d.id, 'refNo', d.ref_no, 'kind', d.kind, 'mediaType', d.media_type, 'size', d.size_bytes,
    'sha256', d.sha256,
    'state', case when app.identity_paper_closed(d.id) then 'erased'
      else app.document_state(d.id) end,
    'uploadedAt', d.uploaded_at,
    'uploadedBy', (select c.name from app.staff s join app.accounts a on a.id = s.account_id
      join app.contacts c on c.id = a.contact_id where s.id = d.uploaded_by),
    'replacesId', d.replaces_id,
    'replacedById', (select n.id from app.documents n where n.replaces_id = d.id))
  from app.documents d where d.id = p_document
$$;

create or replace function api.open_document(p_document uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d app.documents;
  v_code text;
  v_state text;
begin
  select * into d from app.documents where id = p_document;
  if d.verification_id is null then return app.open_record_document(p_document); end if;
  v_code := app.verification_gate(d.verification_id, null, false);
  if v_code is null and app.identity_paper_closed(p_document) then
    v_code := 'DOCUMENT_ERASED';
  end if;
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
