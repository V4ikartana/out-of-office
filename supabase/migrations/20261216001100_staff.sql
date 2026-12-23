-- OOO migration 0011: managed services (BR-STAFF-01, FSD §6.5).
-- Minimum data about the people who work for the household: a first name or alias, role, pay cycle,
-- a phone only with their consent, notes. No ID numbers, photos, location, ratings or scores.
-- The agreed salary is only ever set by a `staff_terms` proposal every active resident approves (AC3).
-- Paying them posts one shared expense linked to provider + period (AC2). Absences notify the others (AC1).

create type public.staff_role as enum ('cook', 'maid', 'cleaner', 'driver', 'other');
create type public.pay_cycle as enum ('monthly', 'weekly', 'per_visit');
create type public.provider_status as enum ('active', 'paused', 'ended');
create type public.absence_reason as enum ('leave', 'unwell', 'unknown', 'other');
create type public.absence_status as enum ('reported', 'cancelled');

-- Same patterns as src/lib/sensitive.ts containsIdNumber: Aadhaar-like 4-4-4 digits, or a PAN.
create function public.has_id_number(t text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(t ~ '(^|[^0-9])[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}([^0-9]|$)'
    or t ~* '(^|[^a-z0-9])[a-z]{5}[0-9]{4}[a-z]([^a-z0-9]|$)', false);
$$;

create table public.service_providers (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60 and not public.has_id_number(display_name)),
  role public.staff_role not null,
  phone text check (phone ~ '^\+91[6-9][0-9]{9}$'),
  phone_consent_at timestamptz,
  agreed_salary_paise bigint check (agreed_salary_paise > 0 and agreed_salary_paise <= 10000000),
  pay_cycle public.pay_cycle not null default 'monthly',
  terms_proposal_id uuid references public.proposals (id),
  status public.provider_status not null default 'active',
  notes text check (char_length(notes) <= 500 and not public.has_id_number(notes)),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((phone is null) = (phone_consent_at is null)) -- a number is only stored with their consent (AC4)
);
create index service_providers_household on public.service_providers (household_id);

create table public.service_schedule (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  provider_id uuid not null references public.service_providers (id) on delete cascade,
  weekday int not null check (weekday between 1 and 7), -- ISO: 1 = Monday
  start_time time not null,
  end_time time not null,
  tasks text check (char_length(tasks) <= 200 and not public.has_id_number(tasks)),
  check (end_time > start_time)
);
create index service_schedule_provider on public.service_schedule (provider_id);

create table public.service_absences (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  provider_id uuid not null references public.service_providers (id) on delete cascade,
  date_from date not null,
  date_to date not null,
  reason public.absence_reason, -- optional
  replacement_note text check (char_length(replacement_note) <= 200 and not public.has_id_number(replacement_note)),
  status public.absence_status not null default 'reported',
  reported_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  check (date_to >= date_from and date_to <= date_from + 30)
);
create index service_absences_household_dates on public.service_absences (household_id, date_from);

-- Optional "done today". Never used for ratings or penalties; there's no score anywhere.
create table public.service_completions (
  household_id uuid not null references public.households (id) on delete cascade,
  provider_id uuid not null references public.service_providers (id) on delete cascade,
  service_date date not null,
  marked_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  primary key (provider_id, service_date)
);

create table public.service_payments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  provider_id uuid not null references public.service_providers (id),
  period text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$' or period ~ '^\d{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$'
                              or period ~ '^\d{4}-\d{2}-\d{2}$'),
  expense_id uuid not null unique references public.expenses (id),
  amount_paise bigint not null check (amount_paise > 0),
  paid_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index service_payments_provider_period on public.service_payments (provider_id, period);

-- ── Providers and schedule (any resident; nothing here moves money) ──────────
create function public.save_service_provider(
  p_household uuid, p_id uuid, p_name text, p_role public.staff_role, p_phone text, p_phone_consent boolean,
  p_pay_cycle public.pay_cycle, p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.service_providers;
  s_id uuid;
  ph text := nullif(btrim(p_phone), '');
begin
  perform public.assert_member(p_household);
  if ph is not null and not coalesce(p_phone_consent, false) then
    raise exception 'a phone number needs their consent' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.service_providers (household_id, display_name, role, phone, phone_consent_at, pay_cycle, notes, created_by)
      values (p_household, btrim(p_name), p_role, ph, case when ph is not null then now() end, p_pay_cycle,
              nullif(btrim(p_notes), ''), auth.uid())
      returning id into s_id;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (p_household, auth.uid(), 'staff.added', 'service_provider', s_id, 'Service provider added');
    return s_id;
  end if;
  select * into s from public.service_providers where id = p_id and household_id = p_household for update;
  if not found then raise exception 'service provider not found' using errcode = 'P0002'; end if;
  if s.status = 'ended' then raise exception 'this provider has ended' using errcode = '22023'; end if;
  if s.agreed_salary_paise is not null and p_pay_cycle <> s.pay_cycle then
    raise exception 'change the pay cycle with a salary proposal' using errcode = '42501';
  end if;
  update public.service_providers set display_name = btrim(p_name), role = p_role, phone = ph,
    phone_consent_at = case when ph is null then null when ph = s.phone then s.phone_consent_at else now() end,
    pay_cycle = p_pay_cycle, notes = nullif(btrim(p_notes), ''), updated_at = now()
  where id = s.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'staff.updated', 'service_provider', s.id, 'Service provider details updated');
  return s.id;
end;
$$;

create function public.set_provider_status(p_id uuid, p_status public.provider_status)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.service_providers;
begin
  select * into s from public.service_providers where id = p_id for update;
  if not found then raise exception 'service provider not found' using errcode = 'P0002'; end if;
  perform public.assert_member(s.household_id);
  if s.status = 'ended' then raise exception 'this provider has ended' using errcode = '22023'; end if;
  if s.status = p_status then return; end if;
  update public.service_providers set status = p_status, updated_at = now() where id = s.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (s.household_id, auth.uid(), 'staff.' || p_status::text, 'service_provider', s.id,
            case p_status when 'paused' then 'Service paused' when 'active' then 'Service resumed' else 'Service ended' end);
end;
$$;

create function public.save_service_slot(
  p_provider uuid, p_id uuid, p_weekday int, p_start time, p_end time, p_tasks text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.service_providers;
  slot_id uuid;
begin
  select * into s from public.service_providers where id = p_provider;
  if not found then raise exception 'service provider not found' using errcode = 'P0002'; end if;
  perform public.assert_member(s.household_id);
  if s.status = 'ended' then raise exception 'this provider has ended' using errcode = '22023'; end if;
  if p_id is null then
    if (select count(*) from public.service_schedule where provider_id = s.id) >= 21 then
      raise exception 'up to 21 slots a week' using errcode = '22023';
    end if;
    insert into public.service_schedule (household_id, provider_id, weekday, start_time, end_time, tasks)
      values (s.household_id, s.id, p_weekday, p_start, p_end, nullif(btrim(p_tasks), '')) returning id into slot_id;
    return slot_id;
  end if;
  update public.service_schedule set weekday = p_weekday, start_time = p_start, end_time = p_end, tasks = nullif(btrim(p_tasks), '')
    where id = p_id and provider_id = s.id returning id into slot_id;
  if slot_id is null then raise exception 'slot not found' using errcode = 'P0002'; end if;
  return slot_id;
end;
$$;

create function public.delete_service_slot(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare h uuid;
begin
  select household_id into h from public.service_schedule where id = p_id;
  if h is null then return; end if;
  perform public.assert_member(h);
  delete from public.service_schedule where id = p_id;
end;
$$;

-- ── Absences (FSD-STAFF-01-AC1) ──────────────────────────────────────────────
create function public.report_absence(
  p_provider uuid, p_from date, p_to date, p_reason public.absence_reason, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.service_providers;
  a_id uuid;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  last date := coalesce(p_to, p_from);
begin
  select * into s from public.service_providers where id = p_provider;
  if not found then raise exception 'service provider not found' using errcode = 'P0002'; end if;
  perform public.assert_member(s.household_id);
  if s.status = 'ended' then raise exception 'this provider has ended' using errcode = '22023'; end if;
  if p_from < today - 30 or p_from > today + 365 then
    raise exception 'choose a date from the last 30 days up to a year ahead' using errcode = '22023';
  end if;
  insert into public.service_absences (household_id, provider_id, date_from, date_to, reason, replacement_note, reported_by)
    values (s.household_id, s.id, p_from, last, p_reason, nullif(btrim(p_note), ''), auth.uid())
    returning id into a_id;
  perform public.enqueue_event(s.household_id, 'service.absence', a_id, auth.uid(), public.active_member_ids(s.household_id),
    jsonb_build_object('provider_id', s.id, 'role', s.role, 'date_from', p_from, 'date_to', last),
    'service.absence:' || a_id::text);
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (s.household_id, auth.uid(), 'staff.absence', 'service_absence', a_id, 'Absence recorded');
  return a_id;
end;
$$;

-- They turned up after all.
create function public.cancel_absence(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.service_absences;
  r public.staff_role;
begin
  select * into a from public.service_absences where id = p_id for update;
  if not found then raise exception 'absence not found' using errcode = 'P0002'; end if;
  perform public.assert_member(a.household_id);
  if a.status = 'cancelled' then return; end if;
  update public.service_absences set status = 'cancelled', cancelled_at = now() where id = a.id;
  select role into r from public.service_providers where id = a.provider_id;
  perform public.enqueue_event(a.household_id, 'service.absence_cancelled', a.id, auth.uid(),
    public.active_member_ids(a.household_id),
    jsonb_build_object('provider_id', a.provider_id, 'role', r, 'date_from', a.date_from, 'date_to', a.date_to),
    'service.absence_cancelled:' || a.id::text);
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (a.household_id, auth.uid(), 'staff.absence_cancelled', 'service_absence', a.id, 'Absence cancelled');
end;
$$;

create function public.set_service_done(p_provider uuid, p_date date, p_done boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  h uuid;
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select household_id into h from public.service_providers where id = p_provider;
  if h is null then raise exception 'service provider not found' using errcode = 'P0002'; end if;
  perform public.assert_member(h);
  if p_date > today or p_date < today - 7 then
    raise exception 'mark days from the last week only' using errcode = '22023';
  end if;
  if p_done then
    insert into public.service_completions (household_id, provider_id, service_date, marked_by)
      values (h, p_provider, p_date, auth.uid()) on conflict do nothing;
  else
    delete from public.service_completions where provider_id = p_provider and service_date = p_date;
  end if;
end;
$$;

-- ── Salary terms: a proposal every active resident approves (FSD-STAFF-01-AC3) ─
-- One statement, so there's never a moment without the check. Existing rows all pass the wider list.
alter table public.proposals
  drop constraint proposals_kind_check,
  add constraint proposals_kind_check check (kind in (
  'rent_allocation', 'recurring_split', 'membership_add', 'membership_exit',
  'house_rules', 'budget_commitment', 'purchase', 'general', 'staff_terms'));

-- Same as migration 0007, and staff terms can't be made through the generic path either: that path
-- would let a proposer choose fewer approvers.
create or replace function public.create_proposal(
  p_household uuid, p_kind text, p_title text, p_description text, p_payload jsonb,
  p_expires_at timestamptz, p_required uuid[] default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  members uuid[];
  required uuid[];
  new_id uuid;
begin
  perform public.assert_member(p_household);
  if p_kind = 'rent_allocation' then
    raise exception 'rent changes are proposed from the rent builder' using errcode = '22023';
  end if;
  if p_kind = 'staff_terms' then
    raise exception 'salary changes are proposed from the staff page' using errcode = '22023';
  end if;
  members := public.active_member_ids(p_household);
  required := coalesce(p_required, members);
  if p_kind in ('recurring_split', 'membership_add', 'membership_exit', 'house_rules', 'budget_commitment')
     and not (members <@ required) then
    raise exception 'all active residents must approve this kind of change' using errcode = '42501';
  end if;
  if not (required <@ members) then
    raise exception 'approvers must be active residents' using errcode = '22023';
  end if;
  if p_expires_at <= now() or p_expires_at > now() + interval '30 days' then
    raise exception 'deadline must be within the next 30 days' using errcode = '22023';
  end if;
  insert into public.proposals (household_id, kind, title, description, payload, payload_hash, required_approvers, created_by, expires_at)
    values (p_household, p_kind, p_title, p_description, p_payload, public.sha256_hex(p_payload::text), required, auth.uid(), p_expires_at)
    returning id into new_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'proposal.created', 'proposal', new_id, p_title);
  return new_id;
end;
$$;

-- payload (src/domain/staff buildStaffTerms): { provider_id, agreed_salary_paise, pay_cycle }.
-- The stored payload adds the salary it replaces, so approval can't silently overwrite a newer change.
create function public.propose_staff_terms(p_household uuid, p_payload jsonb, p_note text, p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.service_providers;
  salary bigint;
  cycle public.pay_cycle;
  canonical jsonb;
  h text;
  p_id uuid;
begin
  perform public.assert_member(p_household);
  select * into s from public.service_providers where id = (p_payload->>'provider_id')::uuid and household_id = p_household for update;
  if not found then raise exception 'service provider not found' using errcode = 'P0002'; end if;
  if s.status = 'ended' then raise exception 'this provider has ended' using errcode = '22023'; end if;
  salary := (p_payload->>'agreed_salary_paise')::bigint;
  cycle := (p_payload->>'pay_cycle')::public.pay_cycle;
  if salary is null or salary <= 0 or salary > 10000000 then
    raise exception 'salary must be between 1 and 100000 rupees' using errcode = '22023';
  end if;
  if salary = s.agreed_salary_paise and cycle = s.pay_cycle then
    raise exception 'that is already the agreed salary' using errcode = '22023';
  end if;
  if p_expires_at < now() + interval '1 hour' or p_expires_at > now() + interval '30 days' then
    raise exception 'deadline must be within the next 30 days' using errcode = '22023';
  end if;
  if exists (select 1 from public.proposals where household_id = p_household and kind = 'staff_terms'
             and status = 'open' and payload->>'provider_id' = s.id::text) then
    raise exception 'there is already an open salary proposal for them' using errcode = '22023';
  end if;
  if p_note is not null and public.has_id_number(p_note) then
    raise exception 'no ID numbers in notes' using errcode = '22023';
  end if;
  canonical := jsonb_build_object('provider_id', s.id, 'agreed_salary_paise', salary, 'pay_cycle', cycle,
                                  'previous_salary_paise', s.agreed_salary_paise, 'previous_pay_cycle', s.pay_cycle);
  h := public.sha256_hex(canonical::text);
  insert into public.proposals (household_id, kind, title, description, payload, payload_hash, required_approvers, created_by, expires_at)
    values (p_household, 'staff_terms', left('Agreed pay for ' || s.display_name, 140), left(nullif(btrim(p_note), ''), 4000),
            canonical, h, public.active_member_ids(p_household), auth.uid(), p_expires_at)
    returning id into p_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'proposal.created', 'proposal', p_id, 'Staff pay proposed');
  perform public.respond_to_proposal(p_id, 'approve', h, null); -- the proposer approves what they propose (A-04)
  return p_id;
end;
$$;

create function public.apply_staff_terms(p_proposal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  s public.service_providers;
begin
  select * into p from public.proposals where id = p_proposal;
  select * into s from public.service_providers where id = (p.payload->>'provider_id')::uuid and household_id = p.household_id for update;
  if not found or s.status = 'ended' then
    raise exception 'this provider is no longer with the household' using errcode = '22023';
  end if;
  if s.agreed_salary_paise is distinct from (p.payload->>'previous_salary_paise')::bigint then
    raise exception 'their pay changed since this was proposed; propose again' using errcode = '22023';
  end if;
  update public.service_providers set agreed_salary_paise = (p.payload->>'agreed_salary_paise')::bigint,
    pay_cycle = (p.payload->>'pay_cycle')::public.pay_cycle, terms_proposal_id = p.id, updated_at = now()
  where id = s.id;
  update public.proposals set executed_at = now() where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
    values (p.household_id, null, 'staff.terms', 'service_provider', s.id, 'Staff pay approved by every resident', 'system');
end;
$$;

create or replace function public.proposals_after_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'rent_allocation' then
    if new.status = 'approved' then
      perform public.activate_rent_allocation(new.id);
    elsif new.status in ('rejected', 'expired', 'withdrawn') then
      update public.rent_allocations set status = 'rejected' where proposal_id = new.id and status = 'proposed';
    end if;
  elsif new.kind = 'staff_terms' and new.status = 'approved' then
    perform public.apply_staff_terms(new.id);
  end if;
  return null;
end;
$$;

-- ── Paying them (FSD-STAFF-01-AC2) ───────────────────────────────────────────
-- One posted shared expense (category staff) linked to provider + period. A second payment for a period
-- that's already paid (an advance, a bonus) needs p_repeat = true, after the screen has warned.
create function public.post_staff_payment(
  p_household uuid, p_provider uuid, p_period text, p_payload jsonb, p_idempotency_key text, p_repeat boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.service_providers;
  existing uuid;
  x_id uuid;
  total bigint;
begin
  perform public.assert_member(p_household);
  select e.id into existing from public.expenses e join public.ledger_journals j on j.id = e.journal_id
    where j.household_id = p_household and j.idempotency_key = p_idempotency_key;
  if found then return existing; end if;
  select * into s from public.service_providers where id = p_provider and household_id = p_household for update;
  if not found then raise exception 'service provider not found' using errcode = 'P0002'; end if;
  if s.status = 'ended' then raise exception 'this provider has ended' using errcode = '22023'; end if;
  if not coalesce(p_repeat, false) and exists (
      select 1 from public.service_payments sp join public.expenses e on e.id = sp.expense_id
      where sp.provider_id = s.id and sp.period = p_period and e.status = 'posted') then
    raise exception 'already paid for this period' using errcode = '23505';
  end if;
  x_id := public.post_expense(p_household, p_payload || jsonb_build_object('category', 'staff'), p_idempotency_key);
  select total_paise into total from public.expenses where id = x_id;
  insert into public.service_payments (household_id, provider_id, period, expense_id, amount_paise, paid_by)
    values (p_household, s.id, p_period, x_id, total, auth.uid());
  perform public.enqueue_event(p_household, 'service.paid', x_id, auth.uid(), public.active_member_ids(p_household),
    jsonb_build_object('provider_id', s.id, 'role', s.role, 'amount_paise', total, 'period', p_period),
    'service.paid:' || x_id::text);
  return x_id;
end;
$$;

-- ── Notification links and wording for the new events ───────────────────────
create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' else 'system' end,
    'normal'::public.notification_priority,
    case p_type
      when 'guest.created' then 'New guest notice'
      when 'guest.updated' then 'Guest notice updated'
      when 'guest.cancelled' then 'Guest notice cancelled'
      when 'proposal.created' then 'A proposal needs your vote'
      when 'proposal.decided' then 'A proposal was decided'
      when 'settlement.recorded' then 'A payment needs your confirmation'
      when 'settlement.confirmed' then 'Your payment was confirmed'
      when 'settlement.disputed' then 'A recorded payment was flagged'
      when 'service.absence' then 'Staff absence'
      when 'service.absence_cancelled' then 'Staff absence cancelled'
      when 'service.paid' then 'Staff paid'
      else 'Household update' end,
    'OOO',
    case p_type
      when 'guest.created' then 'New guest notice in OOO.'
      when 'guest.updated' then 'A guest notice was updated.'
      when 'guest.cancelled' then 'A guest notice was cancelled.'
      when 'proposal.created' then 'A household proposal needs your vote.'
      when 'proposal.decided' then 'A household proposal was decided.'
      when 'settlement.recorded' then 'A payment needs your confirmation.'
      when 'settlement.confirmed' then 'Your payment was confirmed.'
      when 'settlement.disputed' then 'A recorded payment was flagged.'
      when 'service.absence' then 'Household help is unavailable.'
      when 'service.absence_cancelled' then 'Household help is coming after all.'
      when 'service.paid' then 'A staff payment was added.'
      else 'Something changed in OOO.' end,
    case
      when p_type like 'guest.%' then '/household/guests/' || p_entity::text
      when p_type like 'proposal.%' and p_payload->>'kind' = 'rent_allocation' then '/finance/rent'
      when p_type like 'proposal.%' and p_payload->>'kind' = 'staff_terms' and p_payload->>'provider_id' is not null
        then '/household/staff/' || (p_payload->>'provider_id')
      when p_type like 'settlement.%' then '/finance/settlements'
      when p_type like 'service.%' and p_payload->>'provider_id' is not null then '/household/staff/' || (p_payload->>'provider_id')
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;

-- Staff pay proposals carry the provider so the inbox can link to their page.
create or replace function public.proposals_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid;
  facts jsonb;
begin
  facts := jsonb_build_object('title', new.title, 'kind', new.kind, 'expires_at', new.expires_at, 'status', new.status);
  if new.kind = 'staff_terms' then facts := facts || jsonb_build_object('provider_id', new.payload->>'provider_id'); end if;
  if tg_op = 'INSERT' then
    perform public.enqueue_event(new.household_id, 'proposal.created', new.id, new.created_by,
      array_remove(new.required_approvers, new.created_by), facts, 'proposal.created:' || new.id::text);
  elsif old.status = 'open' and new.status <> 'open' then
    actor := case when new.status = 'expired' then null else auth.uid() end;
    perform public.enqueue_event(new.household_id, 'proposal.decided', new.id, actor,
      array(select distinct u from unnest(new.required_approvers || new.created_by) u), facts,
      'proposal.decided:' || new.id::text);
  end if;
  return null;
end;
$$;

-- ── RLS: every resident reads; all writes go through the functions above ─────
alter table public.service_providers enable row level security;
alter table public.service_schedule enable row level security;
alter table public.service_absences enable row level security;
alter table public.service_completions enable row level security;
alter table public.service_payments enable row level security;
create policy service_providers_select on public.service_providers for select to authenticated using (public.is_member(household_id));
create policy service_schedule_select on public.service_schedule for select to authenticated using (public.is_member(household_id));
create policy service_absences_select on public.service_absences for select to authenticated using (public.is_member(household_id));
create policy service_completions_select on public.service_completions for select to authenticated using (public.is_member(household_id));
create policy service_payments_select on public.service_payments for select to authenticated using (public.is_member(household_id));

-- ── Grants (D-009, D-021) ────────────────────────────────────────────────────
revoke all on public.service_providers, public.service_schedule, public.service_absences, public.service_completions,
  public.service_payments from public, anon, authenticated;
grant select on public.service_providers, public.service_schedule, public.service_absences, public.service_completions,
  public.service_payments to authenticated;

revoke execute on function
  public.has_id_number(text),
  public.save_service_provider(uuid, uuid, text, public.staff_role, text, boolean, public.pay_cycle, text),
  public.set_provider_status(uuid, public.provider_status),
  public.save_service_slot(uuid, uuid, int, time, time, text),
  public.delete_service_slot(uuid),
  public.report_absence(uuid, date, date, public.absence_reason, text),
  public.cancel_absence(uuid),
  public.set_service_done(uuid, date, boolean),
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[]),
  public.propose_staff_terms(uuid, jsonb, text, timestamptz),
  public.apply_staff_terms(uuid),
  public.proposals_after_status(),
  public.post_staff_payment(uuid, uuid, text, jsonb, text, boolean),
  public.notification_meta(text, uuid, jsonb),
  public.proposals_notify()
  from public, anon, authenticated;
grant execute on function
  public.save_service_provider(uuid, uuid, text, public.staff_role, text, boolean, public.pay_cycle, text),
  public.set_provider_status(uuid, public.provider_status),
  public.save_service_slot(uuid, uuid, int, time, time, text),
  public.delete_service_slot(uuid),
  public.report_absence(uuid, date, date, public.absence_reason, text),
  public.cancel_absence(uuid),
  public.set_service_done(uuid, date, boolean),
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[]),
  public.propose_staff_terms(uuid, jsonb, text, timestamptz),
  public.post_staff_payment(uuid, uuid, text, jsonb, text, boolean)
  to authenticated;
