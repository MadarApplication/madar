-- The copy of each audit seal outside the database (T-21, D-120). The copy is a locked object in
-- storage that this database cannot reach: only the background worker writes it.

create table app.audit_seal_copies (
  seal_id bigint primary key references app.audit_seals (id),
  copied_at timestamptz not null default now()
);
select app.make_insert_only('app.audit_seal_copies');
alter table app.audit_seal_copies enable row level security;
alter table app.audit_seal_copies force row level security;

create function app.seal_copy(s app.audit_seals) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'sealedAt', s.sealed_at, 'rows', s.row_count,
    'prevHash', s.prev_hash, 'hash', s.hash)
$$;

-- The newest seal already copied, to compare with its copy, and the next ones to copy.
create function api.seals_to_copy() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'newest', (select app.seal_copy(s) from app.audit_seal_copies c
      join app.audit_seals s on s.id = c.seal_id order by s.id desc limit 1),
    'waiting', coalesce((select jsonb_agg(app.seal_copy(x) order by x.id) from (
      select s.* from app.audit_seals s
      where not exists (select 1 from app.audit_seal_copies c where c.seal_id = s.id)
      order by s.id limit 20) x), '[]'))
$$;

create function api.mark_seal_copied(p_seal bigint) returns void
language sql security definer set search_path = '' as $$
  insert into app.audit_seal_copies (seal_id) values (p_seal) on conflict do nothing
$$;

-- The copy says something else than the database does.
create function api.report_seal_mismatch(p_seal bigint) returns void
language sql security definer set search_path = '' as $$
  select app.emit('alert.audit_broken', jsonb_build_object('seal', p_seal),
    'audit_copy:' || p_seal || ':' || app.cairo_day(now()))
$$;

grant execute on function api.seals_to_copy(), api.mark_seal_copied(bigint),
  api.report_seal_mismatch(bigint) to service_role;
