-- Row Level Security and grants. Default is no access; each grant below is deliberate.

do $$
declare t record;
begin
  for t in select c.oid::regclass as name from pg_class c
    join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and c.relkind = 'r' loop
    execute format('alter table %s enable row level security', t.name);
    execute format('alter table %s force row level security', t.name);
  end loop;
end $$;

-- Reads go through security_invoker views, so the caller's own rights and RLS decide.
create policy areas_public_read on app.areas for select to anon, authenticated using (active);
grant select on app.areas to anon, authenticated;
create view api.areas with (security_invoker = true) as
  select id, code, name_ar, industrial, commercial from app.areas;
grant select on api.areas to anon, authenticated;

create policy audit_read on app.audit_log for select to authenticated
  using ((select authz.has_permission('audit.read')));
grant select on app.audit_log to authenticated;
create view api.audit_log with (security_invoker = true) as
  select id, at, actor_account_id, actor_roles, action, record_type, record_id, result, detail, request_id
  from app.audit_log;
grant select on api.audit_log to authenticated;

-- Functions for the server's secret key only. A signed-in user cannot call them.
grant execute on function
  api.issue_otp(uuid, text, text, text, text, text, text, text, int, uuid),
  api.verify_login_otp(uuid, text, text, text),
  api.link_auth_user(uuid, uuid),
  api.bootstrap_first_executive(text, text),
  api.purge_expired_otp(),
  api.seal_audit_log(),
  api.verify_audit_log()
to service_role;
