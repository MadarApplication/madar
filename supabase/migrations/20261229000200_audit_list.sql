-- Module 2.2: reading the audit log (BR-37, D-37). Reading only: nothing here can write or delete.

-- The log holds ids. Names are looked up when it is read, so erasing a person also erases them here.
-- Customers appear by reference number only.
create function app.audit_record_name(p_type text, p_id text) returns text
language plpgsql stable set search_path = '' as $$
begin
  if p_id is null or p_type not in ('staff', 'account', 'document') then return p_id; end if;
  return case p_type
    when 'staff' then (select c.name from app.staff s join app.accounts a on a.id = s.account_id
      join app.contacts c on c.id = a.contact_id where s.id = p_id::uuid)
    when 'account' then (select case a.kind when 'staff' then c.name else a.ref_no end
      from app.accounts a join app.contacts c on c.id = a.contact_id where a.id = p_id::uuid)
    else (select d.ref_no from app.documents d where d.id = p_id::uuid) end;
end $$;

-- Newest first. `p_before` is the id of the last row already seen: rows added meanwhile change nothing.
create function api.list_audit(
  p_before bigint default null, p_limit int default 50, p_since timestamptz default null,
  p_staff uuid default null, p_record_type text default null, p_record_id text default null,
  p_result text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_limit int := least(greatest(p_limit, 1), 100);
  v_rows jsonb;
begin
  if not authz.has_permission('audit.read') then
    return app.refuse('FORBIDDEN', 'audit.list', 'audit', null);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'at', x.at, 'action', x.action, 'result', x.result, 'detail', x.detail,
      'recordType', x.record_type, 'recordId', x.record_id,
      'recordName', app.audit_record_name(x.record_type, x.record_id),
      'actor', case when x.actor_account_id is not null then jsonb_build_object(
        'id', x.actor_account_id, 'name', app.audit_record_name('account', x.actor_account_id::text),
        'roles', x.actor_roles) end) order by x.id desc), '[]')
    into v_rows
  from (
    select * from app.audit_log a
    where (p_before is null or a.id < p_before)
      and (p_since is null or a.at >= p_since)
      and (p_staff is null or a.actor_account_id = (select s.account_id from app.staff s where s.id = p_staff))
      and (p_record_type is null or a.record_type = p_record_type)
      and (p_record_id is null or a.record_id = p_record_id)
      and (p_result is null or a.result = p_result)
    order by a.id desc limit v_limit + 1
  ) x;
  return jsonb_build_object('ok', true,
    'entries', case when jsonb_array_length(v_rows) > v_limit then v_rows - v_limit else v_rows end,
    'nextBefore', case when jsonb_array_length(v_rows) > v_limit then v_rows -> (v_limit - 1) -> 'id' end);
end $$;
grant execute on function
  api.list_audit(bigint, int, timestamptz, uuid, text, text, text) to authenticated;
