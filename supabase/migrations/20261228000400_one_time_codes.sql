-- One-time codes and login (BR-03, 15, 64, 66). See ADR-004 and 10-messaging-whatsapp.md §6.
-- The database never sees a code, only its HMAC. The key lives in the API's secrets.

create table app.otp_challenges (
  id uuid primary key,
  purpose text not null check (purpose in ('customer_login', 'staff_login')),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  code_hmac text not null check (code_hmac ~ '^[0-9a-f]{64}$'),
  key_id text not null,
  -- False when no message may be sent, for example an unknown number on the staff login.
  -- The caller cannot tell the difference, so the form does not reveal who works here.
  deliverable boolean not null,
  privacy_version_id uuid references app.content_versions (id),
  attempts int not null default 0 check (attempts between 0 and 3),
  state text not null default 'pending'
    check (state in ('pending', 'verified', 'exhausted', 'expired', 'superseded')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create unique index otp_one_pending on app.otp_challenges (phone_e164, purpose) where state = 'pending';
create index otp_challenges_privacy on app.otp_challenges (privacy_version_id);

create table app.otp_sends (
  id bigint generated always as identity primary key,
  -- No foreign key: challenges are removed after 24 hours, counters are kept longer.
  challenge_id uuid not null,
  purpose text not null,
  reserve text not null check (reserve in ('public', 'operations', 'staff')),
  phone_e164 text not null,
  device_hash text not null,
  ip_hash text not null,
  channel text not null check (channel in ('sms', 'whatsapp')),
  cost_piastres int not null check (cost_piastres >= 0),
  at timestamptz not null default now()
);
create index otp_sends_phone on app.otp_sends (phone_e164, purpose, at);
create index otp_sends_device on app.otp_sends (device_hash, at);
create index otp_sends_ip on app.otp_sends (ip_hash, at);
create index otp_sends_reserve on app.otp_sends (reserve, at);
select app.make_insert_only('app.otp_sends');

create function api.issue_otp(
  p_challenge_id uuid, p_purpose text, p_phone text, p_code_hmac text, p_key_id text,
  p_device_hash text, p_ip_hash text, p_channel text, p_cost_piastres int,
  p_privacy_version_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_policy jsonb := (app.current_policy()).values;
  v_reserve text := case p_purpose when 'staff_login' then 'staff' else 'public' end;
  v_kind text;
  v_deliver boolean;
  v_cap bigint := (v_policy ->> ('sms_cap_' || v_reserve || '_piastres'))::bigint;
  v_spent bigint;
  v_day_start timestamptz := date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo';
  v_hour_ago timestamptz := now() - interval '1 hour';
  v_expires timestamptz := now() + interval '5 minutes';
begin
  if p_purpose = 'customer_login' and p_privacy_version_id is distinct from app.current_content('privacy')
     or p_purpose = 'customer_login' and p_privacy_version_id is null then
    return jsonb_build_object('ok', false, 'code', 'PRIVACY_CONSENT_REQUIRED');
  end if;

  -- Parallel requests must not all read the counters before any of them writes.
  -- One lock per reserve covers the phone, device, IP and cost counters together.
  perform pg_advisory_xact_lock(hashtextextended('app.otp_sends:' || v_reserve, 0));

  if (select count(*) from app.otp_sends s where s.phone_e164 = p_phone
      and s.purpose = p_purpose and s.at > v_hour_ago) >= 3
    or (select count(*) from app.otp_sends s where s.device_hash = p_device_hash
      and s.reserve = v_reserve and s.at > v_hour_ago) >= (v_policy ->> 'otp_per_device_hour')::int
    or (select count(*) from app.otp_sends s where s.ip_hash = p_ip_hash
      and s.reserve = v_reserve and s.at > v_hour_ago) >= (v_policy ->> 'otp_per_ip_hour')::int then
    return jsonb_build_object('ok', false, 'code', 'OTP_RATE_LIMITED');
  end if;

  select a.kind into v_kind from app.accounts a join app.contacts c on c.id = a.contact_id
    left join app.staff s on s.account_id = a.id
    where c.phone_e164 = p_phone and a.status = 'active' and (a.kind = 'external' or s.active);
  -- A disabled account also blocks a fresh customer login on the same number.
  v_deliver := case p_purpose
    when 'staff_login' then v_kind is not distinct from 'staff'
    else v_kind is not distinct from 'external' or not exists (
      select 1 from app.accounts a join app.contacts c on c.id = a.contact_id
      where c.phone_e164 = p_phone) end;

  select coalesce(sum(s.cost_piastres), 0) into v_spent
    from app.otp_sends s where s.reserve = v_reserve and s.at >= v_day_start;
  -- Applied to undeliverable requests too: a different answer would reveal who is staff.
  if v_spent + p_cost_piastres > v_cap then
    perform app.emit('alert.message_cap_reached', jsonb_build_object('reserve', v_reserve),
      format('cap100:%s:%s', v_reserve, v_day_start));
    return jsonb_build_object('ok', false, 'code', 'MESSAGE_CAP_REACHED');
  end if;
  if v_deliver and (v_spent + p_cost_piastres) * 100 >= v_cap * 80 then
    perform app.emit('alert.message_cap_near', jsonb_build_object('reserve', v_reserve),
      format('cap80:%s:%s', v_reserve, v_day_start));
  end if;

  update app.otp_challenges set state = 'superseded'
    where phone_e164 = p_phone and purpose = p_purpose and state = 'pending';
  insert into app.otp_challenges
    (id, purpose, phone_e164, code_hmac, key_id, deliverable, privacy_version_id, expires_at)
  values (p_challenge_id, p_purpose, p_phone, p_code_hmac, p_key_id, v_deliver, p_privacy_version_id, v_expires);
  insert into app.otp_sends
    (challenge_id, purpose, reserve, phone_e164, device_hash, ip_hash, channel, cost_piastres)
  values (p_challenge_id, p_purpose, v_reserve, p_phone, p_device_hash, p_ip_hash, p_channel,
    case when v_deliver then p_cost_piastres else 0 end);
  return jsonb_build_object('ok', true, 'deliver', v_deliver, 'expiresAt', v_expires);
end $$;

create function api.verify_login_otp(p_challenge_id uuid, p_purpose text, p_phone text, p_code_hmac text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c app.otp_challenges;
  v_contact uuid;
  v_account app.accounts;
begin
  -- The row lock makes parallel guesses queue, so three attempts really means three.
  select * into c from app.otp_challenges
    where id = p_challenge_id and purpose = p_purpose and phone_e164 = p_phone for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'OTP_INVALID');
  elsif c.state = 'exhausted' then
    return jsonb_build_object('ok', false, 'code', 'OTP_EXHAUSTED');
  elsif c.state <> 'pending' or c.expires_at <= now() then
    update app.otp_challenges set state = 'expired' where id = c.id and state = 'pending';
    return jsonb_build_object('ok', false, 'code', 'OTP_EXPIRED');
  elsif c.code_hmac <> p_code_hmac or not c.deliverable then
    update app.otp_challenges set attempts = attempts + 1,
      state = case when attempts + 1 >= 3 then 'exhausted' else 'pending' end where id = c.id;
    return jsonb_build_object('ok', false,
      'code', case when c.attempts + 1 >= 3 then 'OTP_EXHAUSTED' else 'OTP_INVALID' end,
      'attemptsLeft', 2 - c.attempts);
  end if;
  update app.otp_challenges set state = 'verified' where id = c.id;

  if p_purpose = 'customer_login' then
    insert into app.contacts as x (phone_e164, verified_at) values (p_phone, now())
      on conflict (phone_e164) where anonymised_at is null
      do update set verified_at = coalesce(x.verified_at, now()) returning id into v_contact;
    insert into app.privacy_consents (contact_id, content_version_id, purpose, channel)
      values (v_contact, c.privacy_version_id, 'service', 'web');
    insert into app.accounts (contact_id, kind) values (v_contact, 'external')
      on conflict (contact_id) do nothing;
  end if;

  -- Checked again here: the account may have been disabled after the code was sent.
  select a.* into v_account from app.accounts a join app.contacts x on x.id = a.contact_id
    left join app.staff s on s.account_id = a.id
    where x.phone_e164 = p_phone and a.status = 'active'
      and a.kind = case p_purpose when 'staff_login' then 'staff' else 'external' end
      and (a.kind = 'external' or s.active);
  if not found then
    return jsonb_build_object('ok', false, 'code', 'OTP_INVALID');
  end if;
  if v_account.kind = 'external' then
    insert into app.account_roles (account_id, role, verification_status)
      values (v_account.id, 'seeker', 'verified') on conflict do nothing;
  end if;
  perform app.write_audit('login.code_verified', 'account', v_account.id::text,
    p_actor => v_account.id);
  return jsonb_build_object('ok', true, 'accountId', v_account.id, 'authUserId', v_account.auth_user_id);
end $$;

-- Connects an account to its Supabase Auth user, once. It never re-points an existing link.
create function api.link_auth_user(p_account_id uuid, p_auth_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  update app.accounts set auth_user_id = p_auth_user_id
    where id = p_account_id and auth_user_id is null;
  select auth_user_id into v_id from app.accounts where id = p_account_id;
  return jsonb_build_object('ok', v_id is not null, 'authUserId', v_id);
end $$;

create function api.purge_expired_otp() returns int
language sql security definer set search_path = '' as $$
  with gone as (delete from app.otp_challenges where created_at < now() - interval '24 hours' returning 1)
  select count(*)::int from gone
$$;

-- ---------------------------------------------------------------- second factor (BR-68)

-- Supabase checks the authenticator code. It limits guesses per address only, so guesses per
-- person are limited here.
create table app.second_factor_attempts (
  id bigint generated always as identity primary key,
  account_id uuid not null references app.accounts (id),
  at timestamptz not null default now()
);
create index second_factor_attempts_account on app.second_factor_attempts (account_id, at);

-- Call before each check. Five attempts in 15 minutes, then the account waits.
create function api.begin_second_factor() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_account uuid := authz.actor_id();
begin
  if authz.staff_id() is null then
    return app.refuse('FORBIDDEN', 'login.second_factor', 'account', v_account::text);
  end if;
  perform 1 from app.accounts where id = v_account for update;
  if (select count(*) from app.second_factor_attempts a
      where a.account_id = v_account and a.at > now() - interval '15 minutes') >= 5 then
    return app.refuse('SECOND_FACTOR_LOCKED', 'login.second_factor', 'account', v_account::text);
  end if;
  insert into app.second_factor_attempts (account_id) values (v_account);
  return jsonb_build_object('ok', true);
end $$;

-- Call after success. Requires the raised session, so it cannot be used to clear the counter.
create function api.complete_second_factor() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_account uuid := authz.actor_id();
begin
  if authz.staff_id() is null or not authz.is_aal2() then
    return app.refuse('FORBIDDEN', 'login.second_factor', 'account', v_account::text);
  end if;
  delete from app.second_factor_attempts where account_id = v_account;
  perform app.write_audit('login.second_factor', 'account', v_account::text);
  return jsonb_build_object('ok', true);
end $$;
grant execute on function api.begin_second_factor(), api.complete_second_factor() to authenticated;
