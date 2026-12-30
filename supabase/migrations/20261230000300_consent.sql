-- Module 2.5: the owner's consent, agreements, representation and broker terms
-- (BR-10, 29, 35, 63, 69, 70, 71, 75; decisions D-07, D-18, D-21, D-50, D-57).

-- ---------------------------------------------------------------- the term of a consent (D-18)

-- A new setting with no default: no consent can be requested until top management sets it.
alter function app.policy_problem(jsonb) rename to policy_problem_base;

create function app.policy_problem(p_values jsonb) returns text
language sql immutable set search_path = '' as $$
  select case
    when jsonb_typeof(p_values) = 'object' and p_values ? 'consent_months'
      and coalesce(p_values ->> 'consent_months', '') !~ '^[1-9]\d{0,2}$'
      then 'consent_months is not a positive whole number'
    else app.policy_problem_base(case when jsonb_typeof(p_values) = 'object'
      then p_values - 'consent_months' else p_values end) end
$$;

alter table app.policy_versions drop constraint policy_values_valid;
alter table app.policy_versions
  add constraint policy_values_valid check (app.policy_problem(values) is null);

-- ---------------------------------------------------------------- messages

-- `owner_record`: the number is the one staff recorded for the owner, who has not ticked a privacy
-- box (pending decision D-67). "إيقاف" still stops these.
alter table app.message_types
  add column owner_record boolean not null default false,
  add column version int not null default 1 check (version > 0);

-- BR-48: which version of the text left.
alter table app.messages add column type_version int;
create function app.stamp_message() returns trigger
language plpgsql set search_path = '' as $$
begin
  select version into new.type_version from app.message_types where code = new.type;
  return new;
end $$;
create trigger messages_stamp before insert on app.messages
  for each row execute function app.stamp_message();

insert into app.message_types (code, audience, channels, valid_for, requested, params, owner_record) values
  ('owner_consent', 'owner', '{whatsapp}', '7 days', false, '{property,commission,example,term}', true),
  ('owner_representation', 'owner', '{whatsapp}', '7 days', false, '{broker,property}', true),
  ('owner_viewing', 'owner', '{whatsapp}', '2 days', false, '{date,time}', true);

-- The base of `begin_message_send` skips who never ticked the privacy box. An owner's type gets
-- the same treatment as a type the person asked for, after the stop list is checked here.
create or replace function app.begin_message_send_base(p_message uuid, p_costs jsonb) returns jsonb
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
    when t.audience <> 'staff' and not t.owner_record and not exists (select 1 from app.privacy_consents p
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

-- ---------------------------------------------------------------- the signed paper

-- The paper an owner signed (BR-69: optional). Not the `authority` paper of someone acting for them.
-- It may arrive at any time, also on a verified property, and is no part of the two reviews.
alter table app.documents
  drop constraint documents_kind_check,
  add constraint documents_kind_check check (kind in
    ('ownership', 'licence', 'contract', 'payment_proof', 'authority', 'owner_agreement', 'photo'));

create or replace function app.takes_papers(p_state text, p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select p_kind in ('photo', 'owner_agreement') or p_state in ('draft', 'returned', 'first_review')
$$;

create or replace function app.document_gate(p_property uuid, p_deal uuid, p_kind text, p_write boolean)
returns text language plpgsql stable set search_path = '' as $$
declare p app.properties;
begin
  select * into p from app.properties where id = p_property;
  return case
    when p.id is null or not app.can_read_property(p.area_id) then 'NOT_FOUND'
    -- The papers name the owner, and a collector knows only the owners they entered.
    when p_kind <> 'photo' and app.only_collects() and p.added_by <> authz.staff_id() then 'FORBIDDEN'
    when not p_write then null
    when p_kind = 'owner_agreement' then
      case when not app.allowed_in('agreement.manage', p.area_id) then 'FORBIDDEN' end
    when not app.allowed_in('property.update', p.area_id) then 'FORBIDDEN'
    when p_kind not in ('ownership', 'licence', 'authority', 'photo') then 'FORBIDDEN'
    when not app.takes_papers(p.state, p_kind) then 'PROPERTY_LOCKED' end;
end $$;

-- As before, without the owner's agreement among the papers a reviewer answers for.
create or replace function api.review_property(
  p_property uuid, p_version int, p_decision text, p_checklist jsonb, p_documents jsonb, p_notes text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_state text := (select x.state from app.properties x where x.id = p_property);
  v_refusal jsonb;
  p app.properties;
  v_seen uuid[] := array(select jsonb_array_elements_text(p_documents)::uuid order by 1);
  v_open uuid[];
  v_kinds text[];
  v_code text;
begin
  -- Someone may be a reviewer and yet not of this step: the permission follows from the state.
  v_refusal := app.refuse_property_command('property.review', p_property,
    coalesce(app.review_permission(v_state), case when authz.has_permission('property.review_first')
      then 'property.review_first' else 'property.review_second' end), false, p_version);
  if v_refusal is not null then return v_refusal; end if;
  select * into p from app.properties where id = p_property;
  select coalesce(array_agg(d.id order by d.id), '{}'), coalesce(array_agg(d.kind), '{}')
    into v_open, v_kinds
    from app.current_papers(p_property) d where d.kind not in ('photo', 'owner_agreement') and app.document_state(d.id) = 'available';
  v_code := case
    when p.state is distinct from v_state then 'STALE_VERSION'
    when p.state not in ('first_review', 'second_review') then 'PROPERTY_NOT_IN_REVIEW'
    when app.review_blocked(p) is not null then app.review_blocked(p)
    when p_decision = 'return' then
      case when coalesce(length(btrim(p_notes)), 0) not between 3 and 1000 then 'INVALID_PROPERTY' end
    -- A paper that arrived after they opened the page is one they have not seen.
    when v_seen <> v_open then 'STALE_VERSION'
    when not 'ownership' = any (v_kinds) then 'OWNERSHIP_MISSING'
    when (select x.represented from app.property_private x where x.property_id = p_property)
      and (not 'authority' = any (v_kinds) or p_checklist -> 'authority' is distinct from 'true')
      or p_checklist -> 'ownership' is distinct from 'true' or p_checklist -> 'owner' is distinct from 'true'
      or p_checklist ->> 'licence' is null or p_checklist ->> 'licence' not in ('checked', 'not_needed')
      or p_checklist ->> 'licence' = 'checked' and not 'licence' = any (v_kinds)
      then 'CHECKLIST_INCOMPLETE' end;
  if v_code is not null then
    return app.refuse(v_code, 'property.review', 'property', p_property::text);
  end if;
  insert into app.property_reviews
    (property_id, round, step, reviewer_id, decision, checklist, document_ids, notes)
  values (p.id, p.round, case p.state when 'first_review' then 1 else 2 end, authz.staff_id(), p_decision,
    p_checklist, v_seen, nullif(btrim(p_notes), ''));
  perform app.write_audit('property.review', 'property', p_property::text, p_detail => jsonb_build_object(
    'step', case p.state when 'first_review' then 1 else 2 end, 'decision', p_decision, 'round', p.round));
  if p_decision = 'return' then
    perform app.move_property(p_property, 'returned', true);
    perform app.notify(array[p.added_by], 'property.returned', 'property', p_property::text);
  elsif p.state = 'first_review' then
    perform app.move_property(p_property, 'second_review');
    perform app.notify(array(select s from unnest(app.staff_with('property.review_second', p.area_id)) s
        where s <> p.added_by and s <> authz.staff_id()
          and not exists (select 1 from app.property_editors e where e.property_id = p.id and e.staff_id = s)),
      'property.second_review', 'property', p_property::text);
  else
    perform app.move_property(p_property, 'verified');
    delete from app.property_editors where property_id = p_property;
    perform app.notify(array[p.added_by], 'property.verified', 'property', p_property::text);
  end if;
  return jsonb_build_object('ok', true, 'id', p_property);
end $$;

-- ---------------------------------------------------------------- tables

-- One question to an owner, or one answer that staff wrote down. It belongs to the number it was
-- about: after the owner's number changes, it counts for nothing.
create table app.owner_consents (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references app.properties (id),
  operation text not null check (operation in ('sale', 'rent')),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  -- `sent` waits for the reply. `verbal` and `refused` never give an owner line (BR-70).
  state text not null check (state in ('sent', 'agreed', 'verbal', 'refused', 'superseded')),
  -- What was asked. Empty when staff wrote down what the owner said.
  body text,
  shown jsonb,
  rate numeric,
  months int,
  message_id uuid references app.messages (id),
  note text check (length(note) between 3 and 500),
  staff_id uuid not null references app.staff (id),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  check (state not in ('sent', 'agreed') or (body is not null and message_id is not null))
);
create index owner_consents_property on app.owner_consents (property_id, operation, created_at desc);
create index owner_consents_message on app.owner_consents (message_id);
create index owner_consents_staff on app.owner_consents (staff_id);

-- AG: what allows a commission line on the owner (BR-39, 69).
create table app.agreements (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('AG'),
  -- Null: every property of this owner. Only a signed paper can say that.
  property_id uuid references app.properties (id),
  operation text not null check (operation in ('sale', 'rent')),
  owner_phone text not null check (owner_phone ~ '^\+[1-9][0-9]{7,14}$'),
  rate numeric not null check (rate > 0),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null check (ends_at > starts_at),
  -- `revoked`: the owner took it back (BR-71). `voided`: Madar found it was never valid. They differ
  -- in what happens to a deal that already exists (D-01, open).
  state text not null default 'active' check (state in ('active', 'revoked', 'voided', 'expired')),
  consent_id uuid references app.owner_consents (id),
  document_id uuid references app.documents (id),
  created_at timestamptz not null default now(),
  check (num_nonnulls(consent_id, document_id) = 1),
  check (property_id is not null or document_id is not null)
);
create unique index agreements_one_active on app.agreements (owner_phone, operation,
  coalesce(property_id, '00000000-0000-0000-0000-000000000000')) where state = 'active';
create index agreements_property on app.agreements (property_id);
create index agreements_consent on app.agreements (consent_id);
create index agreements_document on app.agreements (document_id);

-- The evidence, in the order it happened.
create table app.agreement_events (
  id bigint generated always as identity primary key,
  agreement_id uuid not null references app.agreements (id),
  kind text not null check (kind in ('created', 'revoked', 'voided', 'expired')),
  channel text not null check (channel in ('whatsapp', 'paper', 'staff', 'clock')),
  phone text,
  body text,
  reply text,
  reason text,
  staff_id uuid references app.staff (id),
  at timestamptz not null default now()
);
create index agreement_events_agreement on app.agreement_events (agreement_id);
create index agreement_events_staff on app.agreement_events (staff_id);
select app.make_insert_only('app.agreement_events');

-- BR-35: a broker may act for an owner once the owner's own number says so.
create table app.representations (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('REP'),
  property_id uuid not null references app.properties (id),
  broker_contact_id uuid not null references app.contacts (id),
  broker_name text not null check (length(broker_name) between 2 and 120),
  -- BR-04: the broker's registration, as written on the paper that staff saw.
  registration_no text not null check (length(registration_no) between 2 and 60),
  phone text not null,
  state text not null default 'sent' check (state in ('sent', 'confirmed', 'declined', 'superseded')),
  body text not null,
  message_id uuid not null references app.messages (id),
  staff_id uuid not null references app.staff (id),
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
create index representations_property on app.representations (property_id, created_at desc);
create index representations_broker on app.representations (broker_contact_id);
create index representations_message on app.representations (message_id);
create index representations_staff on app.representations (staff_id);

-- BT: no broker fee line without accepted terms (BR-10). Sale only: the basis of a rent fee is open.
create table app.broker_terms (
  id uuid primary key default gen_random_uuid(),
  ref_no text not null unique default app.next_ref('BT'),
  representation_id uuid not null references app.representations (id),
  fee_type text not null default 'sale_fee' check (fee_type = 'sale_fee'),
  rate numeric not null check (rate > 0),
  accepted_by text not null check (length(accepted_by) between 2 and 120),
  accepted_at timestamptz not null,
  -- How the acceptance reached us, in the words of the person who recorded it.
  evidence text not null check (length(evidence) between 3 and 500),
  state text not null default 'active' check (state in ('active', 'withdrawn')),
  staff_id uuid not null references app.staff (id),
  created_at timestamptz not null default now()
);
create unique index broker_terms_one_active on app.broker_terms (representation_id) where state = 'active';
create index broker_terms_staff on app.broker_terms (staff_id);

-- T-07: a reviewer's own call to the owner.
create table app.owner_checks (
  id bigint generated always as identity primary key,
  property_id uuid not null references app.properties (id),
  phone text not null,
  confirmed boolean not null,
  note text check (length(note) between 3 and 500),
  staff_id uuid not null references app.staff (id),
  at timestamptz not null default now()
);
create index owner_checks_property on app.owner_checks (property_id);
create index owner_checks_staff on app.owner_checks (staff_id);
select app.make_insert_only('app.owner_checks');

do $$
declare t text;
begin
  foreach t in array array['owner_consents', 'agreements', 'agreement_events', 'representations',
    'broker_terms', 'owner_checks'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- where a property stands

create function app.owner_phone(p_property uuid) returns text
language sql stable set search_path = '' as $$
  select c.phone_e164 from app.property_private x join app.contacts c on c.id = x.owner_contact_id
  where x.property_id = p_property
$$;

-- The agreement in force, if any. Time decides, whether or not the job has run.
create function app.live_agreement(p_property uuid, p_operation text) returns app.agreements
language sql stable set search_path = '' as $$
  select a.* from app.agreements a
  where a.operation = p_operation and a.state = 'active' and a.starts_at <= now() and a.ends_at > now()
    and a.owner_phone = app.owner_phone(p_property)
    and (a.property_id = p_property or a.property_id is null)
  order by a.property_id nulls last limit 1
$$;

-- BR-70: one of four for staff. A question that is still waiting is told apart by `app.waiting`.
create function app.consent_state(p_property uuid, p_operation text) returns text
language sql stable set search_path = '' as $$
  select case when (app.live_agreement(p_property, p_operation)).id is not null then 'agreed'
    else coalesce((select case c.state when 'agreed' then 'not_requested' else c.state end
      from app.owner_consents c
      where c.property_id = p_property and c.operation = p_operation
        and c.phone = app.owner_phone(p_property) and c.state in ('agreed', 'verbal', 'refused')
      order by c.answered_at desc, c.created_at desc limit 1), 'not_requested') end
$$;

create function app.representation_confirmed(p_property uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.representations r
    where r.property_id = p_property and r.state = 'confirmed'
      and r.phone = app.owner_phone(p_property))
$$;

create function app.expire_agreements() returns void
language sql set search_path = '' as $$
  with ended as (
    update app.agreements set state = 'expired' where state = 'active' and ends_at <= now()
    returning id, owner_phone)
  insert into app.agreement_events (agreement_id, kind, channel, phone)
    select id, 'expired', 'clock', owner_phone from ended
$$;

create function api.sweep_agreements() returns void
language sql security definer set search_path = '' as $$
  select app.expire_agreements();
$$;
revoke all on function api.sweep_agreements() from public;
grant execute on function api.sweep_agreements() to service_role;

-- ---------------------------------------------------------------- what the owner is shown

-- Null while something that it needs is missing: a price, the tax treatment (D-04), the term (D-18)
-- or the reviewed wording (L-04).
create function app.owner_terms(p_property uuid, p_operation text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  p app.policy_versions := app.current_policy();
  c app.content_versions;
  v_price bigint;
  v_ref text;
  v_vat_rate numeric := (p.values ->> 'vat_rate')::numeric;
  v_mode text := p.values ->> 'vat_mode';
  v_months int := (p.values ->> 'consent_months')::int;
  v_rate numeric := (p.values ->> case p_operation when 'sale' then 'sale_rate' else 'rent_months' end)::numeric;
  v_commission numeric;
  v_total numeric;
  v_rate_line text;
  v_vat_line text;
begin
  select * into c from app.content_versions where id = app.current_content('owner_consent');
  select s.price_piastres into v_price from app.scopes s
    where s.property_id = p_property and s.operation = p_operation and s.active
      and s.price_piastres is not null order by s.whole desc, s.ref_no limit 1;
  if c.id is null or v_vat_rate is null or v_months is null or v_price is null then return null; end if;
  select ref_no into v_ref from app.properties where id = p_property;
  v_commission := round(v_price * v_rate);
  v_total := case when v_mode = 'added' then v_commission + round(v_commission * v_vat_rate)
    else v_commission end;
  v_rate_line := case p_operation
    when 'sale' then format('العمولة %s%% من قيمة العقد النهائية', trim_scale(v_rate * 100))
    else format('العمولة إيجار %s شهر، مرة واحدة', trim_scale(v_rate)) end;
  v_vat_line := format(case v_mode when 'added' then 'ضريبة القيمة المضافة %s%% تتضاف على العمولة'
    else 'العمولة شاملة ضريبة القيمة المضافة %s%%' end, trim_scale(v_vat_rate * 100));
  return jsonb_build_object('rate', v_rate::text, 'months', v_months, 'base', v_price::text,
    'total', v_total::text, 'rateLine', v_rate_line, 'vatLine', v_vat_line,
    'policyVersion', p.version_no, 'contentVersion', c.version_no,
    'body', concat_ws(e'\n', format('العقار %s', v_ref), c.body_ar, v_rate_line, v_vat_line,
      format('اللي بيدفع: أنت، لو العقار %s لعميل جبناه', case p_operation when 'sale' then 'اتباع' else 'اتأجر' end),
      'الدفع بعد توقيع العقد وأول دفعة',
      format('مثال على سعرك %s جنيه: الإجمالي %s جنيه', app.pounds(v_price), app.pounds(v_total)),
      format('الموافقة سارية %s شهر', v_months)));
end $$;

create function app.property_label(p_property uuid) returns text
language sql stable set search_path = '' as $$
  select t.name_ar || ' في ' || a.name_ar || ' (' || p.ref_no || ')' from app.properties p
  join app.property_types t on t.id = p.type_id join app.areas a on a.id = p.area_id
  where p.id = p_property
$$;

-- ---------------------------------------------------------------- the reply

-- A plain word, spelled however it was typed.
create function app.reply_word(p_body text) returns text
language sql immutable set search_path = '' as $$
  select translate(lower(btrim(coalesce(p_body, ''), E' .!\n')), 'إأآ', 'ااا')
$$;

create function app.revoke_agreement(p_agreement uuid, p_kind text, p_channel text, p_reply text,
  p_reason text, p_staff uuid, p_about uuid default null) returns boolean
language plpgsql set search_path = '' as $$
declare a app.agreements;
begin
  update app.agreements set state = p_kind where id = p_agreement and state = 'active' returning * into a;
  if a.id is null then return false; end if;
  insert into app.agreement_events (agreement_id, kind, channel, phone, reply, reason, staff_id)
    values (a.id, p_kind, p_channel, a.owner_phone, p_reply, p_reason, p_staff);
  -- What is already public stays until a person decides (pending decision D-68).
  if p_reason is distinct from 'replaced' then
    perform app.notify(app.staff_with('agreement.manage'), 'agreement.ended', 'property',
      coalesce(a.property_id, p_about)::text);
  end if;
  return true;
end $$;

-- "موافق" or "مش موافق" counts only from the same number and for that exact message (BR-69).
create function app.read_owner_reply() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_word text := app.reply_word(new.body);
  m app.messages;
  c app.owner_consents;
  r app.representations;
  v_agreement uuid;
begin
  if v_word not in ('موافق', 'مش موافق', 'الغاء') then return null; end if;
  select * into m from app.messages
    where id = new.message_id and type in ('owner_consent', 'owner_representation');
  if m.id is null then
    -- An answer to some other message of ours is not the owner's business.
    if new.message_id is not null then return null; end if;
    -- A bare word could answer anything, so a person has to look.
    select * into c from app.owner_consents o
      where o.phone = new.sender
        -- An owner who agreed may cancel without answering the old message (BR-71).
        and o.state = any (case when v_word = 'الغاء' then array['sent', 'agreed'] else array['sent'] end)
      order by o.created_at desc limit 1;
    if c.id is not null then
      perform app.notify(app.staff_with('agreement.manage'), 'consent.reply_unmatched', 'property',
        c.property_id::text);
    end if;
    return null;
  end if;
  -- Meta can hide the number. Without it nothing is accepted.
  if new.sender is null or new.sender <> m.recipient then return null; end if;

  if m.type = 'owner_representation' then
    update app.representations set answered_at = now(),
        state = case when v_word = 'موافق' then 'confirmed' else 'declined' end
      where message_id = m.id and state = 'sent' and phone = app.owner_phone(property_id)
      returning * into r;
    if r.id is not null then
      perform app.notify(array[r.staff_id], 'representation.answered', 'property', r.property_id::text);
    end if;
    return null;
  end if;

  select * into c from app.owner_consents where message_id = m.id for update;
  if c.state = 'agreed' and v_word <> 'موافق' then
    select id into v_agreement from app.agreements where consent_id = c.id and state = 'active';
    perform app.revoke_agreement(v_agreement, 'revoked', 'whatsapp', new.body, null, null);
    return null;
  end if;
  -- A replaced question, a changed number, or a rate that is no longer ours (BR-71) is not answered.
  if c.id is null or c.state <> 'sent' or c.phone is distinct from app.owner_phone(c.property_id)
     or c.rate is distinct from (select (p.values ->> case c.operation when 'sale' then 'sale_rate'
       else 'rent_months' end)::numeric from app.current_policy() p) then
    if c.id is not null and c.state = 'sent' then
      perform app.notify(app.staff_with('agreement.manage'), 'consent.reply_unmatched', 'property',
        c.property_id::text);
    end if;
    return null;
  end if;
  if v_word <> 'موافق' then
    update app.owner_consents set state = 'refused', answered_at = now() where id = c.id;
  else
    update app.owner_consents set state = 'agreed', answered_at = now() where id = c.id;
    perform app.expire_agreements();
    -- The newer word replaces the older agreement on the same property.
    perform app.revoke_agreement(a.id, 'revoked', 'whatsapp', new.body, 'replaced', null)
      from app.agreements a where a.property_id = c.property_id and a.operation = c.operation
        and a.owner_phone = c.phone and a.state = 'active';
    insert into app.agreements (property_id, operation, owner_phone, rate, ends_at, consent_id)
      values (c.property_id, c.operation, c.phone, c.rate, now() + make_interval(months => c.months), c.id)
      returning id into v_agreement;
    insert into app.agreement_events (agreement_id, kind, channel, phone, body, reply)
      values (v_agreement, 'created', 'whatsapp', c.phone, c.body, new.body);
  end if;
  perform app.notify(array[c.staff_id], 'consent.answered', 'property', c.property_id::text);
  return null;
end $$;
create trigger message_replies_owner after insert on app.message_replies
  for each row execute function app.read_owner_reply();

-- An owner can also be a client with a viewing to confirm. What they say about the property must
-- not be read as an answer about the viewing.
create or replace function app.read_reply() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_word text := app.reply_word(new.body);
  a app.acknowledgments;
  m app.messages;
begin
  if v_word in ('ابدا', 'start') and new.sender is not null then
    delete from app.message_stops where recipient = new.sender;
    return null;
  end if;
  if v_word <> 'موافق' then return null; end if;
  select * into m from app.messages where id = new.message_id
    and type in ('ack_disclosure', 'owner_consent', 'owner_representation');
  if m.type in ('owner_consent', 'owner_representation') then return null; end if;
  if m.id is not null and (new.sender is null or new.sender = m.recipient) then
    select * into a from app.acknowledgments where message_id = m.id and state = 'pending';
    -- Meta can hide the number. The quoted message still names the person only if it is theirs.
    if new.sender is not null and a.id is not null
       and app.complete_ack(a.id, 'whatsapp_reply', null, null) then
      return null;
    end if;
    if new.sender is not null then return null; end if;
  end if;
  -- A bare word could answer anything, so a person has to look.
  if exists (select 1 from app.acknowledgments p join app.leads l on l.id = p.lead_id
    where p.state = 'pending' and p.phone = coalesce(new.sender, m.recipient)
      and not exists (select 1 from app.acknowledgments c where c.pending_id = p.id)) then
    perform app.notify(app.staff_with('ack.complete'), 'ack.reply_unmatched', 'lead',
      (select p.lead_id::text from app.acknowledgments p
        where p.state = 'pending' and p.phone = coalesce(new.sender, m.recipient)
        order by p.at desc limit 1));
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------- the owner hears of a viewing (D-57)

-- Announcing a viewing drops the client's waiting messages, and must leave the owner's alone: the
-- trigger below looks after that one.
create or replace function app.drop_viewing_messages(p_viewing uuid) returns void
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  for v_id in select id from app.messages
    where type = 'viewing_confirmed' and record_type = 'viewing' and record_id = p_viewing::text
      and state = 'queued' for update
  loop
    perform app.move_message(v_id, 'skipped', 'viewing_changed');
  end loop;
end $$;

-- Day and hour only: never who is coming (BR-21).
create function app.tell_owner_of_viewing() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_property uuid;
  v_operation text;
  v_phone text;
  v_local timestamp := new.starts_at at time zone 'Africa/Cairo';
  v_message uuid;
  v_id uuid;
begin
  for v_id in select id from app.messages
    where type = 'owner_viewing' and record_id = new.id::text and state = 'queued' for update
  loop
    perform app.move_message(v_id, 'skipped', 'viewing_changed');
  end loop;
  if new.state <> 'scheduled' then return null; end if;
  select l.property_id, s.operation into v_property, v_operation
    from app.listings l join app.scopes s on s.id = l.scope_id where l.id = new.listing_id;
  if app.consent_state(v_property, v_operation) not in ('agreed', 'verbal', 'refused') then
    return null;
  end if;
  v_phone := app.owner_phone(v_property);
  v_message := app.queue_message('owner_viewing', 'whatsapp', v_phone, 'operations',
    jsonb_build_object('date', to_char(v_local, 'YYYY-MM-DD'), 'time', to_char(v_local, 'HH24:MI')),
    (select id from app.contacts where phone_e164 = v_phone), 'viewing', new.id::text);
  update app.messages set expires_at = least(expires_at, greatest(new.starts_at, now() + interval '1 minute'))
    where id = v_message;
  return null;
end $$;
create trigger viewings_owner after insert or update of starts_at, state on app.viewings
  for each row execute function app.tell_owner_of_viewing();

-- ---------------------------------------------------------------- publishing (BR-70, 75; D-50)

-- Advertising needs the owner's recorded answer, whichever it was: agreed, spoken only, or refused
-- the rate. A listing found elsewhere needs the agreement itself, and a broker's unit the owner's
-- confirmation of the broker.
create or replace function app.publish_blockers(p_listing uuid) returns text[]
language sql stable set search_path = '' as $$
  select array_remove(array[
    case when p.state <> 'verified' then 'not_verified' end,
    case when not s.active then 'offer_removed' end,
    case when l.price_piastres is null then 'no_price' end,
    case when app.consent_state(p.id, s.operation) = 'not_requested' then 'owner_consent' end,
    case when p.source = 'external' and app.consent_state(p.id, s.operation) <> 'agreed'
      then 'owner_agreement' end,
    case when p.source = 'broker' and not app.representation_confirmed(p.id)
      then 'representation' end], null)
  from app.listings l join app.properties p on p.id = l.property_id join app.scopes s on s.id = l.scope_id
  where l.id = p_listing
$$;

-- The publisher's own word is needed only after an owner refused the rate: "published if suitable".
create or replace function api.publish_listing(p_listing uuid, p_version int, p_owner_agreed boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_listing_command('listing.publish', p_listing, 'listing.publish', false);
  l app.listings;
  v_consent text;
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into l from app.listings where id = p_listing;
  select app.consent_state(l.property_id, s.operation) into v_consent
    from app.scopes s where s.id = l.scope_id;
  v_code := case
    when l.state not in ('draft', 'paused') then 'LISTING_LIVE'
    when l.version <> p_version then 'STALE_VERSION'
    when cardinality(app.publish_blockers(p_listing)) > 0 then 'LISTING_NOT_READY'
    when v_consent = 'refused' and p_owner_agreed is not true then 'OWNER_NOT_AGREED' end;
  if v_code is not null then
    return app.refuse(v_code, 'listing.publish', 'property', l.property_id::text);
  end if;
  update app.listings set state = 'published', published_at = now(),
    first_published_at = coalesce(first_published_at, now()), published_by = authz.staff_id(),
    availability_confirmed_at = now(), version = version + 1 where id = p_listing;
  insert into app.listing_status_events (listing_id, from_state, to_state, cause, staff_id)
    values (p_listing, l.state, 'published', 'publish', authz.staff_id());
  perform app.write_audit('listing.publish', 'property', l.property_id::text,
    p_detail => jsonb_build_object('price', l.price_piastres, 'consent', v_consent));
  return jsonb_build_object('ok', true, 'id', p_listing);
end $$;

-- ---------------------------------------------------------------- commands

-- Reading: whoever reads the property may see where the consent stands. A collector only for the
-- properties they added (BR-72).
create function app.may_see_consent(p app.properties) returns boolean
language sql stable set search_path = '' as $$
  select app.can_read_property(p.area_id)
    and (not app.only_collects() or p.added_by = authz.staff_id())
$$;

create function app.refuse_consent_command(p_action text, p_property uuid, p_permission text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p app.properties;
begin
  select * into p from app.properties where id = p_property for update;
  if not authz.has_permission(p_permission) then
    return app.refuse('FORBIDDEN', p_action, 'property', p_property::text);
  end if;
  if p.id is null or not app.may_see_consent(p) or not app.allowed_in(p_permission, p.area_id) then
    return app.refuse('NOT_FOUND', p_action, 'property', p_property::text);
  end if;
  return null;
end $$;

-- T-07: the owner's number can never be a number that a member of staff works with.
create function app.owner_problem(p_property uuid) returns text
language sql stable set search_path = '' as $$
  select case
    when app.owner_phone(p_property) is null then 'OWNER_MISSING'
    when exists (select 1 from app.staff s join app.accounts x on x.id = s.account_id
      join app.contacts c on c.id = x.contact_id
      where s.active and c.phone_e164 = app.owner_phone(p_property)) then 'OWNER_IS_STAFF' end
$$;

create function api.send_owner_consent(p_property uuid, p_operation text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_consent_command('consent.send', p_property, 'consent.request');
  v_terms jsonb;
  v_phone text;
  v_message uuid;
  v_id uuid;
  v_code text;
begin
  if v_refusal is not null then return v_refusal; end if;
  v_terms := app.owner_terms(p_property, p_operation);
  v_phone := app.owner_phone(p_property);
  v_code := coalesce(app.owner_problem(p_property), case
    when v_terms is null then 'CONSENT_NOT_READY'
    when exists (select 1 from app.message_stops s where s.recipient = v_phone) then 'OWNER_STOPPED'
    -- One question a day to one owner about one property is enough.
    when exists (select 1 from app.owner_consents c join app.messages m on m.id = c.message_id
      where c.property_id = p_property and c.operation = p_operation and c.phone = v_phone
      and c.state = 'sent' and m.state not in ('failed', 'skipped', 'expired')
      and c.created_at > now() - interval '1 day') then 'CONSENT_WAITING' end);
  if v_code is not null then
    return app.refuse(v_code, 'consent.send', 'property', p_property::text);
  end if;
  update app.owner_consents set state = 'superseded'
    where property_id = p_property and operation = p_operation and state = 'sent';
  v_message := app.queue_message('owner_consent', 'whatsapp', v_phone, 'operations',
    jsonb_build_object('property', app.property_label(p_property),
      'commission', (v_terms ->> 'rateLine') || '، ' || (v_terms ->> 'vatLine'),
      'example', app.pounds((v_terms ->> 'total')::numeric) || ' جنيه',
      'term', (v_terms ->> 'months') || ' شهر'),
    (select id from app.contacts where phone_e164 = v_phone), 'property', p_property::text);
  insert into app.owner_consents
    (property_id, operation, phone, state, body, shown, rate, months, message_id, staff_id)
  values (p_property, p_operation, v_phone, 'sent', v_terms ->> 'body', v_terms - 'body',
    (v_terms ->> 'rate')::numeric, (v_terms ->> 'months')::int, v_message, authz.staff_id())
  returning id into v_id;
  perform app.write_audit('consent.send', 'property', p_property::text,
    p_detail => jsonb_build_object('operation', p_operation));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function api.record_owner_answer(p_property uuid, p_operation text, p_answer text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_consent_command('consent.record', p_property, 'consent.request');
  v_code text;
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  v_code := coalesce(app.owner_problem(p_property), case
    when p_answer not in ('verbal', 'refused') or coalesce(length(btrim(p_note)), 0) < 3
      then 'VALIDATION_FAILED' end);
  if v_code is not null then
    return app.refuse(v_code, 'consent.record', 'property', p_property::text);
  end if;
  update app.owner_consents set state = 'superseded'
    where property_id = p_property and operation = p_operation and state = 'sent';
  insert into app.owner_consents
    (property_id, operation, phone, state, note, staff_id, answered_at)
  values (p_property, p_operation, app.owner_phone(p_property), p_answer, btrim(p_note),
    authz.staff_id(), now()) returning id into v_id;
  perform app.write_audit('consent.record', 'property', p_property::text,
    p_detail => jsonb_build_object('operation', p_operation, 'answer', p_answer));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- A signed paper that was uploaded and scanned (BR-69: optional).
create function api.record_paper_agreement(p_property uuid, p_operation text, p_document uuid,
  p_rate numeric, p_ends_on date, p_all_properties boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_consent_command('agreement.create', p_property, 'agreement.manage');
  d app.documents;
  v_phone text;
  v_ends timestamptz := (p_ends_on + 1)::timestamp at time zone 'Africa/Cairo';
  v_code text;
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into d from app.documents where id = p_document and property_id = p_property
    and kind = 'owner_agreement';
  v_phone := app.owner_phone(p_property);
  v_code := coalesce(app.owner_problem(p_property), case
    when d.id is null or app.document_state(d.id) <> 'available' then 'DOCUMENT_NOT_CLEAN'
    when p_rate is null or p_rate <= 0 or v_ends is null or v_ends <= now()
      -- Sale: a fraction of the value. Rent: months.
      or p_rate > case p_operation when 'sale' then 0.1 else 12 end then 'VALIDATION_FAILED' end);
  if v_code is not null then
    return app.refuse(v_code, 'agreement.create', 'property', p_property::text);
  end if;
  perform app.expire_agreements();
  if exists (select 1 from app.agreements where owner_phone = v_phone and operation = p_operation
    and state = 'active' and property_id is not distinct from
      case when p_all_properties then null else p_property end) then
    return app.refuse('AGREEMENT_EXISTS', 'agreement.create', 'property', p_property::text);
  end if;
  insert into app.agreements (property_id, operation, owner_phone, rate, ends_at, document_id)
    values (case when p_all_properties then null else p_property end, p_operation, v_phone, p_rate,
      v_ends, p_document) returning id into v_id;
  insert into app.agreement_events (agreement_id, kind, channel, phone, staff_id)
    values (v_id, 'created', 'paper', v_phone, authz.staff_id());
  perform app.write_audit('agreement.create', 'property', p_property::text,
    p_detail => jsonb_build_object('operation', p_operation));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function api.end_agreement(p_property uuid, p_agreement uuid, p_kind text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_consent_command('agreement.end', p_property, 'agreement.manage');
  a app.agreements;
begin
  if v_refusal is not null then return v_refusal; end if;
  select * into a from app.agreements g where g.id = p_agreement
    and (g.property_id = p_property
      or g.property_id is null and g.owner_phone = app.owner_phone(p_property));
  if a.id is null then return app.refuse('NOT_FOUND', 'agreement.end', 'property', p_property::text); end if;
  if p_kind not in ('revoked', 'voided') or coalesce(length(btrim(p_reason)), 0) < 3 then
    return app.refuse('VALIDATION_FAILED', 'agreement.end', 'property', p_property::text);
  end if;
  if not app.revoke_agreement(a.id, p_kind, 'staff', null, btrim(p_reason), authz.staff_id(),
      p_property) then
    return app.refuse('AGREEMENT_ENDED', 'agreement.end', 'property', p_property::text);
  end if;
  perform app.write_audit('agreement.end', 'property', p_property::text,
    p_detail => jsonb_build_object('kind', p_kind));
  return jsonb_build_object('ok', true, 'id', a.id);
end $$;

create function api.send_representation(p_property uuid, p_name text, p_phone text, p_registration text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_consent_command('representation.send', p_property, 'agreement.manage');
  v_phone text;
  v_broker uuid;
  v_message uuid;
  v_code text;
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  v_phone := app.owner_phone(p_property);
  v_code := coalesce(app.owner_problem(p_property), case
    when (select source from app.properties where id = p_property) <> 'broker' then 'NOT_BROKER_PROPERTY'
    -- The broker cannot confirm for the owner.
    when p_phone = v_phone then 'BROKER_IS_OWNER'
    when coalesce(length(btrim(p_name)), 0) < 2 or coalesce(length(btrim(p_registration)), 0) < 2
      or coalesce(p_phone, '') !~ '^\+[1-9][0-9]{7,14}$' then 'VALIDATION_FAILED'
    when exists (select 1 from app.message_stops s where s.recipient = v_phone) then 'OWNER_STOPPED'
    when exists (select 1 from app.representations r join app.messages m on m.id = r.message_id
      where r.property_id = p_property and r.state = 'sent' and r.phone = v_phone
      and m.state not in ('failed', 'skipped', 'expired') and r.created_at > now() - interval '1 day')
      then 'CONSENT_WAITING' end);
  if v_code is not null then
    return app.refuse(v_code, 'representation.send', 'property', p_property::text);
  end if;
  v_broker := app.contact_for(p_phone, btrim(p_name));
  update app.representations set state = 'superseded' where property_id = p_property and state = 'sent';
  v_message := app.queue_message('owner_representation', 'whatsapp', v_phone, 'operations',
    jsonb_build_object('broker', btrim(p_name), 'property', app.property_label(p_property)),
    (select id from app.contacts where phone_e164 = v_phone), 'property', p_property::text);
  insert into app.representations (property_id, broker_contact_id, broker_name, registration_no, phone,
      body, message_id, staff_id)
    values (p_property, v_broker, btrim(p_name), btrim(p_registration), v_phone,
      format('%s بيعرض %s على مدار. موافق؟', btrim(p_name), app.property_label(p_property)),
      v_message, authz.staff_id()) returning id into v_id;
  perform app.write_audit('representation.send', 'property', p_property::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function api.accept_broker_terms(p_property uuid, p_representation uuid, p_accepted_by text,
  p_evidence text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_consent_command('broker_terms.accept', p_property, 'agreement.manage');
  v_code text;
  v_id uuid;
begin
  if v_refusal is not null then return v_refusal; end if;
  v_code := case
    when not exists (select 1 from app.representations where id = p_representation
      and property_id = p_property and state = 'confirmed') then 'NOT_FOUND'
    when coalesce(length(btrim(p_accepted_by)), 0) < 2 or coalesce(length(btrim(p_evidence)), 0) < 3
      then 'VALIDATION_FAILED'
    when exists (select 1 from app.broker_terms where representation_id = p_representation
      and state = 'active') then 'AGREEMENT_EXISTS' end;
  if v_code is not null then
    return app.refuse(v_code, 'broker_terms.accept', 'property', p_property::text);
  end if;
  insert into app.broker_terms (representation_id, rate, accepted_by, accepted_at, evidence, staff_id)
    select p_representation, (p.values ->> 'broker_sale_rate')::numeric, btrim(p_accepted_by), now(),
      btrim(p_evidence), authz.staff_id() from app.current_policy() p
    returning id into v_id;
  perform app.write_audit('broker_terms.accept', 'property', p_property::text);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function api.withdraw_broker_terms(p_property uuid, p_terms uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refusal jsonb := app.refuse_consent_command('broker_terms.withdraw', p_property, 'agreement.manage');
begin
  if v_refusal is not null then return v_refusal; end if;
  update app.broker_terms t set state = 'withdrawn' from app.representations r
    where t.id = p_terms and r.id = t.representation_id and r.property_id = p_property
      and t.state = 'active';
  if not found then
    return app.refuse('NOT_FOUND', 'broker_terms.withdraw', 'property', p_property::text);
  end if;
  perform app.write_audit('broker_terms.withdraw', 'property', p_property::text);
  return jsonb_build_object('ok', true, 'id', p_terms);
end $$;

create function api.record_owner_check(p_property uuid, p_confirmed boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p app.properties;
  v_phone text;
begin
  select * into p from app.properties where id = p_property;
  if not (authz.has_permission('property.review_first') or authz.has_permission('property.review_second')) then
    return app.refuse('FORBIDDEN', 'consent.check', 'property', p_property::text);
  elsif p.id is null or not (app.allowed_in('property.review_first', p.area_id)
      or app.allowed_in('property.review_second', p.area_id)) then
    return app.refuse('NOT_FOUND', 'consent.check', 'property', p_property::text);
  end if;
  v_phone := app.owner_phone(p_property);
  if v_phone is null then
    return app.refuse('OWNER_MISSING', 'consent.check', 'property', p_property::text);
  elsif p.added_by = authz.staff_id() then
    return app.refuse('OWN_PROPERTY', 'consent.check', 'property', p_property::text);
  elsif p_confirmed is null or p_note is not null and length(btrim(p_note)) < 3 then
    return app.refuse('VALIDATION_FAILED', 'consent.check', 'property', p_property::text);
  end if;
  insert into app.owner_checks (property_id, phone, confirmed, note, staff_id)
    values (p_property, v_phone, p_confirmed, btrim(p_note), authz.staff_id());
  perform app.write_audit('consent.check', 'property', p_property::text,
    p_detail => jsonb_build_object('result', case when p_confirmed then 'confirmed' else 'not_confirmed' end));
  return jsonb_build_object('ok', true, 'id', p_property);
end $$;

create function api.property_consent(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  p app.properties;
  v_phone text;
  v_request boolean;
  v_manage boolean;
  v_review boolean;
begin
  if not (authz.has_permission('property.update') or authz.has_permission('property.source_approve')) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  end if;
  select * into p from app.properties where id = p_property;
  if p.id is null or not app.may_see_consent(p) then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;
  v_phone := app.owner_phone(p_property);
  v_request := app.allowed_in('consent.request', p.area_id);
  v_manage := app.allowed_in('agreement.manage', p.area_id);
  v_review := (app.allowed_in('property.review_first', p.area_id)
    or app.allowed_in('property.review_second', p.area_id)) and p.added_by <> authz.staff_id();
  return jsonb_build_object('ok', true,
    'can', jsonb_build_object('request', v_request, 'manage', v_manage, 'check', v_review),
    'ownerProblem', app.owner_problem(p_property),
    'stopped', exists (select 1 from app.message_stops s where s.recipient = v_phone),
    -- T-07: how many other properties carry the same number, in any area.
    'sameNumber', (select count(*) from app.property_private x
      join app.contacts c on c.id = x.owner_contact_id
      where c.phone_e164 = v_phone and x.property_id <> p_property),
    'source', p.source,
    'operations', (select coalesce(jsonb_agg(jsonb_build_object(
        'operation', o.operation,
        'state', app.consent_state(p_property, o.operation),
        'terms', app.owner_terms(p_property, o.operation) ->> 'body',
        'waiting', (select jsonb_build_object('at', c.created_at, 'by', app.staff_name(c.staff_id),
            'delivery', m.state)
          from app.owner_consents c join app.messages m on m.id = c.message_id
          where c.property_id = p_property and c.operation = o.operation and c.phone = v_phone
            and c.state = 'sent' and m.expires_at > now()
          order by c.created_at desc limit 1),
        'last', (select jsonb_build_object('at', c.answered_at, 'by', app.staff_name(c.staff_id),
            'note', c.note)
          from app.owner_consents c
          where c.property_id = p_property and c.operation = o.operation and c.phone = v_phone
            and c.state in ('agreed', 'verbal', 'refused')
          order by c.answered_at desc limit 1),
        'agreement', (select jsonb_build_object('id', a.id, 'refNo', a.ref_no, 'rate', a.rate::text,
            'startsAt', a.starts_at, 'endsAt', a.ends_at, 'allProperties', a.property_id is null,
            'channel', case when a.consent_id is null then 'paper' else 'whatsapp' end,
            -- BR-71: a changed rate is asked again.
            'rateChanged', a.consent_id is not null and a.rate <> (select (v.values ->> case o.operation when 'sale' then 'sale_rate'
              else 'rent_months' end)::numeric from app.current_policy() v))
          from app.live_agreement(p_property, o.operation) a where a.id is not null)
      ) order by o.operation), '[]')
      from (select distinct s.operation from app.scopes s
        where s.property_id = p_property and s.active) o),
    'papers', case when v_manage then (select coalesce(jsonb_agg(jsonb_build_object('id', d.id,
        'refNo', d.ref_no) order by d.uploaded_at), '[]')
      from app.current_papers(p_property) d
      where d.kind = 'owner_agreement' and app.document_state(d.id) = 'available') else '[]' end,
    'representation', (select jsonb_build_object('id', r.id, 'refNo', r.ref_no, 'brokerName', r.broker_name,
        'registrationNo', r.registration_no,
        'state', case when r.phone is distinct from v_phone then 'superseded' else r.state end,
        'at', r.created_at, 'answeredAt', r.answered_at,
        'terms', (select jsonb_build_object('id', t.id, 'refNo', t.ref_no, 'rate', t.rate::text,
            'acceptedBy', t.accepted_by, 'acceptedAt', t.accepted_at)
          from app.broker_terms t where t.representation_id = r.id and t.state = 'active'))
      from app.representations r where r.property_id = p_property
      order by r.created_at desc limit 1),
    'checks', (select coalesce(jsonb_agg(jsonb_build_object('confirmed', k.confirmed, 'note', k.note,
        'by', app.staff_name(k.staff_id), 'at', k.at) order by k.id desc), '[]')
      from app.owner_checks k where k.property_id = p_property and k.phone = v_phone));
end $$;

do $$
declare f text;
begin
  foreach f in array array['send_owner_consent(uuid, text)',
    'record_owner_answer(uuid, text, text, text)',
    'record_paper_agreement(uuid, text, uuid, numeric, date, boolean)',
    'end_agreement(uuid, uuid, text, text)', 'send_representation(uuid, text, text, text)',
    'accept_broker_terms(uuid, uuid, text, text)', 'withdraw_broker_terms(uuid, uuid)',
    'record_owner_check(uuid, boolean, text)', 'property_consent(uuid)'] loop
    execute format('revoke all on function api.%s from public', f);
    execute format('grant execute on function api.%s to authenticated', f);
  end loop;
end $$;
