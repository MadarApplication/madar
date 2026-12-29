-- Module 2.3: messages (BR-15, 16, 66, 69; ADR-012, ADR-013; decision D-43: WhatsApp and email, no SMS).

-- What may be sent, to whom, and with which values. Later modules add their own rows.
create table app.message_types (
  code text primary key,
  audience text not null check (audience in ('login', 'seeker', 'owner', 'broker', 'staff')),
  channels text[] not null check (cardinality(channels) > 0 and channels <@ array['whatsapp', 'email']),
  -- After this long the message is worth nothing, for example a reminder of a viewing that is over.
  valid_for interval not null check (valid_for > interval '0'),
  -- The recipient asked for it a moment ago, so it is sent even after "stop".
  requested boolean not null,
  params text[] not null default '{}',
  -- Nobody gets the exact address by message, and an owner or broker never learns who the client is.
  constraint no_address check (not params && array['exact_address', 'location_link']),
  constraint no_client check (audience not in ('owner', 'broker')
    or not params && array['client_name', 'client_phone', 'client_budget'])
);
insert into app.message_types (code, audience, channels, valid_for, requested) values
  ('login_code', 'login', '{whatsapp}', '5 minutes', true);

create table app.messages (
  id uuid primary key default gen_random_uuid(),
  type text not null references app.message_types (code),
  channel text not null check (channel in ('whatsapp', 'email')),
  -- A phone or an email address. Null after the person was erased.
  recipient text check (case channel when 'whatsapp' then recipient ~ '^\+[1-9][0-9]{7,14}$'
    else recipient ~ '^[^@\s]+@[^@\s]+$' end),
  contact_id uuid references app.contacts (id),
  -- Never a login code: those exist only in the memory of the request that made them.
  params jsonb not null default '{}',
  record_type text,
  record_id text,
  reserve text not null check (reserve in ('public', 'operations', 'staff')),
  cost_piastres int check (cost_piastres >= 0),
  charged_at timestamptz,
  -- `accepted` is not delivery. `unknown`: we sent it and got no answer, so it is never sent again.
  state text not null default 'queued' check (state in ('queued', 'sending', 'unknown', 'accepted',
    'sent', 'skipped', 'expired', 'failed', 'delivered', 'read')),
  state_at timestamptz not null default now(),
  attempts int not null default 0,
  provider_id text,
  reason text check (length(reason) between 1 and 100),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  unique (channel, provider_id),
  check ((cost_piastres is null) = (charged_at is null))
);
create index messages_type on app.messages (type);
create index messages_contact on app.messages (contact_id);
create index messages_record on app.messages (record_type, record_id) where record_id is not null;
create index messages_budget on app.messages (reserve, charged_at);
create index messages_open on app.messages (state_at) where state in ('queued', 'sending');

-- Every step, including the ones that came too late to change the state. No personal data here.
create table app.message_events (
  id bigint generated always as identity primary key,
  message_id uuid not null references app.messages (id),
  state text not null,
  reason text,
  at timestamptz not null,
  recorded_at timestamptz not null default now()
);
create index message_events_message on app.message_events (message_id, id);
select app.make_insert_only('app.message_events');

-- What a provider told us, kept until it is processed. The content is then removed and only the key
-- stays, to recognise the same event when it comes again. Providers repeat for up to seven days.
create table app.webhook_events (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('meta', 'resend')),
  event_key text not null check (length(event_key) between 1 and 300),
  data jsonb,
  received_at timestamptz not null default now(),
  tried_at timestamptz,
  processed_at timestamptz,
  unique (provider, event_key),
  check (processed_at is null or data is null)
);
create index webhook_events_waiting on app.webhook_events (coalesce(tried_at, received_at))
  where processed_at is null;

-- Answers from people. Nothing reads a meaning into them yet: module 2.7 does that for "موافق",
-- and it needs to know exactly which message was answered (D-21).
create table app.message_replies (
  id uuid primary key default gen_random_uuid(),
  provider_id text not null unique,
  sender text,
  -- Meta's own id of the person. The only trace of them when it hides the number.
  sender_id text,
  message_id uuid references app.messages (id),
  button text,
  body text,
  at timestamptz not null,
  received_at timestamptz not null default now()
);
create index message_replies_message on app.message_replies (message_id);
create index message_replies_sender on app.message_replies (sender, at);

create table app.message_stops (
  recipient text primary key,
  at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['message_types', 'messages', 'message_events', 'webhook_events',
    'message_replies', 'message_stops'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- state

create function app.message_rank(p_state text) returns int
language sql immutable set search_path = '' as $$
  -- Proof of delivery outweighs a failure, and a late `sent` never hides one.
  select case p_state when 'queued' then 0 when 'sending' then 1 when 'unknown' then 2
    when 'accepted' then 3 when 'sent' then 4 when 'delivered' then 6 when 'read' then 7 else 5 end
$$;

-- Events arrive late, twice and out of order. A state only moves forward.
create function app.move_message(p_message uuid, p_state text, p_reason text, p_at timestamptz default now())
returns void language plpgsql set search_path = '' as $$
declare m app.messages;
begin
  select * into m from app.messages where id = p_message for update;
  insert into app.message_events (message_id, state, reason, at) values (m.id, p_state, p_reason, p_at);
  if app.message_rank(p_state) <= app.message_rank(m.state) then return; end if;
  update app.messages set state = p_state, reason = p_reason, state_at = now() where id = m.id;
  if p_state in ('failed', 'unknown') then
    -- One alert per message, but one per hour for login codes: there may be hundreds of them.
    perform app.emit('alert.message_failed', jsonb_build_object('messageId', m.id, 'type', m.type),
      case m.type when 'login_code' then 'login_failed:' || date_trunc('hour', now())
        else 'message_failed:' || m.id end);
  end if;
end $$;

-- ---------------------------------------------------------------- budget (BR-66)

-- One count for login codes and all other messages, so that neither can spend a reserve twice.
-- The caller's transaction holds the lock until its own cost is written.
create function app.within_budget(p_reserve text, p_cost int, p_spends boolean default true)
returns boolean language plpgsql set search_path = '' as $$
declare
  v_cap bigint := ((app.current_policy()).values ->> ('sms_cap_' || p_reserve || '_piastres'))::bigint;
  v_day timestamptz := date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo';
  v_total bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('app.messages:' || p_reserve, 0));
  select coalesce(sum(m.cost_piastres), 0) + p_cost into v_total
    from app.messages m where m.reserve = p_reserve and m.charged_at >= v_day;
  if v_total > v_cap then
    perform app.emit('alert.message_cap_reached', jsonb_build_object('reserve', p_reserve),
      format('cap100:%s:%s', p_reserve, v_day));
    return false;
  end if;
  if p_spends and v_total * 100 >= v_cap * 80 then
    perform app.emit('alert.message_cap_near', jsonb_build_object('reserve', p_reserve),
      format('cap80:%s:%s', p_reserve, v_day));
  end if;
  return true;
end $$;

-- The cost and the channel now live on the message.
alter table app.otp_sends drop column channel, drop column cost_piastres;

create or replace function api.issue_otp(
  p_challenge_id uuid, p_purpose text, p_phone text, p_code_hmac text, p_key_id text,
  p_device_hash text, p_ip_hash text, p_channel text, p_cost_piastres int,
  p_privacy_version_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_policy jsonb := (app.current_policy()).values;
  v_reserve text := case p_purpose when 'staff_login' then 'staff' else 'public' end;
  v_kind text;
  v_deliver boolean;
  v_hour_ago timestamptz := now() - interval '1 hour';
  v_expires timestamptz := now() + interval '5 minutes';
begin
  if p_purpose = 'customer_login' and p_privacy_version_id is distinct from app.current_content('privacy')
     or p_purpose = 'customer_login' and p_privacy_version_id is null then
    return jsonb_build_object('ok', false, 'code', 'PRIVACY_CONSENT_REQUIRED');
  end if;

  -- Parallel requests must not all read the counters before any of them writes.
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

  -- Applied to undeliverable requests too: a different answer would reveal who is staff.
  if not app.within_budget(v_reserve, p_cost_piastres, v_deliver) then
    return jsonb_build_object('ok', false, 'code', 'MESSAGE_CAP_REACHED');
  end if;

  update app.otp_challenges set state = 'superseded'
    where phone_e164 = p_phone and purpose = p_purpose and state = 'pending';
  insert into app.otp_challenges
    (id, purpose, phone_e164, code_hmac, key_id, deliverable, privacy_version_id, expires_at)
  values (p_challenge_id, p_purpose, p_phone, p_code_hmac, p_key_id, v_deliver, p_privacy_version_id, v_expires);
  insert into app.otp_sends (challenge_id, purpose, reserve, phone_e164, device_hash, ip_hash)
    values (p_challenge_id, p_purpose, v_reserve, p_phone, p_device_hash, p_ip_hash);
  -- Already `sending`: the request that holds the code sends it itself, and nothing else can.
  if v_deliver then
    insert into app.messages
      (id, type, channel, recipient, reserve, cost_piastres, charged_at, state, attempts, expires_at)
    values (p_challenge_id, 'login_code', p_channel, p_phone, v_reserve, p_cost_piastres, now(),
      'sending', 1, v_expires);
  end if;
  return jsonb_build_object('ok', true, 'deliver', v_deliver, 'expiresAt', v_expires);
end $$;

-- ---------------------------------------------------------------- sending

alter table app.outbox add column claimed_at timestamptz;

-- For business commands, inside their own transaction. The message goes out only if they commit.
create function app.queue_message(
  p_type text, p_channel text, p_recipient text, p_reserve text, p_params jsonb default '{}',
  p_contact uuid default null, p_record_type text default null, p_record_id text default null)
returns uuid language plpgsql set search_path = '' as $$
declare
  t app.message_types;
  v_id uuid;
begin
  select * into strict t from app.message_types where code = p_type;
  if t.audience = 'login' or not p_channel = any (t.channels) then
    raise exception 'message type % cannot be queued on %', p_type, p_channel;
  end if;
  -- Exactly the declared values. An extra one could carry what this recipient must not see.
  if not (p_params ?& t.params) or exists (
    select 1 from jsonb_object_keys(p_params) k where k <> all (t.params)) then
    raise exception 'message type % needs exactly these values: %', p_type, t.params;
  end if;
  insert into app.messages
    (type, channel, recipient, contact_id, params, record_type, record_id, reserve, expires_at)
  values (p_type, p_channel, p_recipient, p_contact, p_params, p_record_type, p_record_id, p_reserve,
    now() + t.valid_for) returning id into v_id;
  -- The queue sees the id only (T-22).
  perform app.emit('queue.message', jsonb_build_object('messageId', v_id), 'message:' || v_id);
  return v_id;
end $$;

-- Only messages: the alerts in the same table wait for module 2.4. A claim that was never confirmed
-- opens again, so an id may reach the queue twice. `begin_message_send` makes that harmless.
create function api.claim_outbox(p_limit int default 100) returns jsonb
language sql security definer set search_path = '' as $$
  with taken as (
    update app.outbox set claimed_at = now() where id in (
      select o.id from app.outbox o where o.sent_at is null and o.topic = 'queue.message'
        and (o.claimed_at is null or o.claimed_at < now() - interval '2 minutes')
      order by o.id limit p_limit for update skip locked)
    returning id, payload)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'messageId', payload ->> 'messageId')
    order by id), '[]') from taken
$$;

create function api.mark_outbox_sent(p_ids jsonb) returns void
language sql security definer set search_path = '' as $$
  update app.outbox set sent_at = now()
  where sent_at is null and id in (select jsonb_array_elements_text(p_ids)::bigint)
$$;

-- Decides at the last moment whether the message still goes, and marks it before the provider is
-- called. `send` is true for one caller only.
-- The caller names the price of each channel, because prices are settings of the server.
create function api.begin_message_send(p_message uuid, p_costs jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m app.messages;
  t app.message_types;
  v_no text;
  v_cost int;
begin
  select * into m from app.messages where id = p_message for update;
  if not found or m.state <> 'queued' then return jsonb_build_object('send', false); end if;
  select * into t from app.message_types where code = m.type;
  v_cost := (p_costs ->> m.channel)::int;
  if m.expires_at <= now() then
    perform app.move_message(m.id, 'expired', 'too_late');
    return jsonb_build_object('send', false);
  end if;
  v_no := case
    when m.recipient is null then 'erased'
    when t.requested then null
    when exists (select 1 from app.message_stops s where s.recipient = m.recipient) then 'stopped'
    when t.audience <> 'staff' and not exists (select 1 from app.privacy_consents p
      where p.contact_id = m.contact_id and p.purpose = 'service') then 'no_consent' end;
  if v_no is null and m.charged_at is null and not app.within_budget(m.reserve, v_cost) then
    v_no := 'budget';
  end if;
  if v_no is not null then
    perform app.move_message(m.id, 'skipped', v_no);
    return jsonb_build_object('send', false);
  end if;
  -- Charged once, however many attempts it takes.
  update app.messages set cost_piastres = coalesce(cost_piastres, v_cost),
    charged_at = coalesce(charged_at, now()), attempts = attempts + 1 where id = m.id;
  perform app.move_message(m.id, 'sending', null);
  return jsonb_build_object('send', true, 'type', m.type, 'channel', m.channel, 'to', m.recipient,
    'params', m.params);
end $$;

-- What the provider answered. `retry` is for refusals that will pass, never for a missing answer.
create function api.finish_message_send(
  p_message uuid, p_result text, p_provider_id text default null, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m app.messages;
  v_retry boolean;
begin
  select * into m from app.messages where id = p_message for update;
  if not found then return jsonb_build_object('retry', false); end if;
  v_retry := p_result = 'retry' and m.state = 'sending' and m.type <> 'login_code' and m.attempts < 5;
  if v_retry then
    insert into app.message_events (message_id, state, reason, at)
      values (m.id, 'queued', p_reason, now());
    update app.messages set state = 'queued', state_at = now(), reason = p_reason where id = m.id;
  else
    update app.messages set provider_id = coalesce(provider_id, p_provider_id) where id = m.id;
    perform app.move_message(m.id, case p_result when 'retry' then 'failed' else p_result end, p_reason);
  end if;
  return jsonb_build_object('retry', v_retry, 'attempts', m.attempts);
end $$;

-- For the queue of messages that were tried too often. One that is already `sending` may have
-- reached the provider, so only the sweep and the provider's report decide about it.
create function api.give_up_message(p_message uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from app.messages where id = p_message and state = 'queued' for update;
  if found then perform app.move_message(p_message, 'failed', 'queue_gave_up'); end if;
end $$;

-- ---------------------------------------------------------------- webhooks

-- The server checked the signature. Storing is all that happens before the provider gets its answer.
create function api.receive_webhook(p_provider text, p_events jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into app.webhook_events (provider, event_key, data)
    select p_provider, e ->> 'key', e - 'key' from jsonb_array_elements(p_events) e
  on conflict do nothing
$$;

create function api.process_webhook_events(p_limit int default 200) returns int
language plpgsql security definer set search_path = '' as $$
declare
  e app.webhook_events;
  v_message uuid;
  v_quoted app.messages;
  v_sender text;
  v_done int := 0;
begin
  for e in select * from app.webhook_events w where w.processed_at is null
    order by coalesce(w.tried_at, w.received_at) limit p_limit for update skip locked loop
    -- One event that fails must not hold up all the others.
    begin
      if e.data ->> 'kind' = 'status' then
        select m.id into v_message from app.messages m
          where m.channel = case e.provider when 'meta' then 'whatsapp' else 'email' end
            and (m.id = (e.data ->> 'messageId')::uuid or m.provider_id = e.data ->> 'providerId')
          order by m.id = (e.data ->> 'messageId')::uuid desc nulls last limit 1;
        -- It can arrive before the provider's answer to our own call is saved.
        if v_message is null and e.received_at > now() - interval '1 day' then
          update app.webhook_events set tried_at = now() where id = e.id;
          continue;
        end if;
        if v_message is not null then
          update app.messages set provider_id = coalesce(provider_id, e.data ->> 'providerId')
            where id = v_message;
          perform app.move_message(v_message, e.data ->> 'state', e.data ->> 'reason',
            (e.data ->> 'at')::timestamptz);
        end if;
      elsif e.data ->> 'kind' = 'reply' then
        select * into v_quoted from app.messages m
          where m.channel = 'whatsapp' and m.provider_id = e.data ->> 'quotedId';
        insert into app.message_replies (provider_id, sender, sender_id, message_id, button, body, at)
          values (e.data ->> 'providerId', e.data ->> 'from', e.data ->> 'fromId', v_quoted.id,
            e.data ->> 'button', e.data ->> 'text', (e.data ->> 'at')::timestamptz)
          on conflict (provider_id) do nothing;
        if translate(lower(btrim(coalesce(e.data ->> 'text', ''), E' .!\n')), 'إأآ', 'ااا') in ('ايقاف', 'stop') then
          -- Meta may leave the number out. The message they answered still tells whose it is.
          v_sender := coalesce(e.data ->> 'from', v_quoted.recipient);
          if v_sender is not null then
            insert into app.message_stops (recipient) values (v_sender) on conflict do nothing;
          else
            perform app.emit('alert.message_stop_unmatched',
              jsonb_build_object('reply', e.event_key), 'stop:' || e.event_key);
          end if;
        end if;
      end if;
      update app.webhook_events set processed_at = now(), data = null where id = e.id;
      v_done := v_done + 1;
    exception when others then
      raise warning 'webhook event % failed: %', e.id, sqlerrm;
      update app.webhook_events set tried_at = now() where id = e.id;
    end;
  end loop;
  return v_done;
end $$;

-- Every minute. Puts right what a crash left behind.
create function api.sweep_messages() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_stuck int := 0;
  v_late int := 0;
begin
  -- The call may have reached the provider. Sending again could reach the person twice.
  for v_id in select id from app.messages where state = 'sending'
    and state_at < now() - interval '10 minutes' for update skip locked loop
    perform app.move_message(v_id, 'unknown', 'no_answer');
    v_stuck := v_stuck + 1;
  end loop;
  for v_id in select id from app.messages where state = 'queued'
    and expires_at <= now() for update skip locked loop
    perform app.move_message(v_id, 'expired', 'too_late');
    v_late := v_late + 1;
  end loop;
  delete from app.webhook_events where processed_at < now() - interval '30 days';
  return jsonb_build_object('stuck', v_stuck, 'expired', v_late,
    'events', api.process_webhook_events());
end $$;

-- ---------------------------------------------------------------- scans that did not finish (2.2)

-- Files whose scan was interrupted, oldest first. The minute leaves time for the usual request.
create function api.documents_to_scan() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'sha256', d.sha256)), '[]') from (
    select d.id, d.sha256 from app.documents d
    where d.uploaded_at < now() - interval '1 minute'
      and not exists (select 1 from app.document_scans s where s.document_id = d.id)
    order by d.uploaded_at limit 5) d
$$;

grant execute on function
  api.claim_outbox(int), api.mark_outbox_sent(jsonb), api.begin_message_send(uuid, jsonb),
  api.finish_message_send(uuid, text, text, text), api.give_up_message(uuid), api.receive_webhook(text, jsonb),
  api.process_webhook_events(int), api.sweep_messages(), api.documents_to_scan()
to service_role;
