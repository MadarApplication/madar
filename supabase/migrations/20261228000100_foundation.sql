-- Foundation: schemas, shared helpers, audit log, outbox and reference numbers.
-- `app` holds tables and is never exposed through the Data API. `api` is the only exposed schema.
-- `authz` answers "who is calling and what may they do".

create schema app;
create schema api;
create schema authz;

revoke all on schema app, api, authz from public;
grant usage on schema app, api, authz to authenticated, service_role;
grant usage on schema app, api to anon;

-- PostgreSQL lets everyone execute new functions unless told otherwise.
alter default privileges revoke execute on functions from public;

-- ---------------------------------------------------------------- helpers

create function app.forbid_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'app.% is insert-only', tg_table_name using errcode = 'restrict_violation';
end $$;

-- Makes a table insert-only (class "I" in docs/architecture/06-database.md).
create function app.make_insert_only(p_table regclass) returns void
language plpgsql set search_path = '' as $$
begin
  execute format(
    'create trigger forbid_row_change before update or delete on %s
       for each row execute function app.forbid_change()', p_table);
  execute format(
    'create trigger forbid_truncate before truncate on %s
       for each statement execute function app.forbid_change()', p_table);
end $$;

create table app.ref_counters (
  prefix text not null check (prefix ~ '^[A-Z]+$'),
  year int not null,
  last_no int not null check (last_no > 0),
  primary key (prefix, year)
);

create function app.next_ref(p_prefix text) returns text
language plpgsql set search_path = '' as $$
declare
  v_year int := extract(year from now() at time zone 'Africa/Cairo');
  v_no int;
begin
  insert into app.ref_counters as c (prefix, year, last_no) values (p_prefix, v_year, 1)
  on conflict (prefix, year) do update set last_no = c.last_no + 1
  returning last_no into v_no;
  return format('%s-%s-%s', p_prefix, v_year, lpad(v_no::text, 6, '0'));
end $$;

-- ---------------------------------------------------------------- audit (BR-37)

create table app.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_account_id uuid,
  actor_roles text[] not null default '{}',
  action text not null,
  record_type text,
  record_id text,
  result text not null check (result in ('ok', 'refused')),
  -- Never put names, phones or codes here: this table cannot be erased.
  detail jsonb not null default '{}',
  request_id text
);
create index audit_log_record on app.audit_log (record_type, record_id, at);
create index audit_log_actor on app.audit_log (actor_account_id, at);
select app.make_insert_only('app.audit_log');

-- Tamper evidence. Rows are sealed in batches by a job instead of being chained on insert:
-- chaining on insert would make every audited transaction wait for the previous one, and that
-- shared lock could deadlock with deal and property locks.
create table app.audit_seals (
  id bigint generated always as identity primary key,
  sealed_at timestamptz not null default now(),
  row_count int not null check (row_count > 0),
  prev_hash text not null,
  hash text not null unique
);
create table app.audit_seal_items (
  audit_id bigint primary key references app.audit_log (id),
  seal_id bigint not null references app.audit_seals (id)
);
create index audit_seal_items_seal on app.audit_seal_items (seal_id);
select app.make_insert_only('app.audit_seals');
select app.make_insert_only('app.audit_seal_items');

create function app.audit_batch_hash(p_prev text, p_ids bigint[]) returns text
language sql stable set search_path = '' as $$
  select encode(sha256(convert_to(
    p_prev || coalesce(string_agg(
      jsonb_build_array(a.id, extract(epoch from a.at), a.actor_account_id, a.actor_roles, a.action,
                        a.record_type, a.record_id, a.result, a.detail, a.request_id)::text,
      E'\n' order by a.id), ''), 'UTF8')), 'hex')
  from app.audit_log a where a.id = any (p_ids)
$$;

create function api.seal_audit_log() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ids bigint[];
  v_prev text;
  v_hash text;
  v_seal bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('app.audit_seals', 0));
  select array_agg(x.id) into v_ids from (
    select a.id from app.audit_log a
    where not exists (select 1 from app.audit_seal_items i where i.audit_id = a.id)
    order by a.id limit 5000
  ) x;
  if v_ids is null then
    return jsonb_build_object('ok', true, 'sealed', 0);
  end if;
  v_prev := coalesce((select s.hash from app.audit_seals s order by s.id desc limit 1), 'genesis');
  v_hash := app.audit_batch_hash(v_prev, v_ids);
  insert into app.audit_seals (row_count, prev_hash, hash)
    values (cardinality(v_ids), v_prev, v_hash) returning id into v_seal;
  insert into app.audit_seal_items (audit_id, seal_id) select unnest(v_ids), v_seal;
  return jsonb_build_object('ok', true, 'sealed', cardinality(v_ids), 'head', v_hash);
end $$;

-- Returns the first broken seal, or null when the whole chain is intact.
create function api.verify_audit_log() returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare
  s record;
  v_prev text := 'genesis';
  v_ids bigint[];
begin
  for s in select * from app.audit_seals order by id loop
    select array_agg(i.audit_id) into v_ids from app.audit_seal_items i where i.seal_id = s.id;
    if s.prev_hash <> v_prev or coalesce(cardinality(v_ids), 0) <> s.row_count
       or app.audit_batch_hash(v_prev, v_ids) <> s.hash then
      return s.id;
    end if;
    v_prev := s.hash;
  end loop;
  return null;
end $$;

-- ---------------------------------------------------------------- outbox

create table app.outbox (
  id bigint generated always as identity primary key,
  topic text not null,
  payload jsonb not null default '{}',
  dedupe_key text unique,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index outbox_unsent on app.outbox (id) where sent_at is null;

create function app.emit(p_topic text, p_payload jsonb, p_dedupe_key text default null) returns void
language sql set search_path = '' as $$
  insert into app.outbox (topic, payload, dedupe_key) values (p_topic, p_payload, p_dedupe_key)
  on conflict (dedupe_key) do nothing
$$;
