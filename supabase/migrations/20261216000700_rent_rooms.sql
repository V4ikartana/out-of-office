-- OOO migration 0007: rooms, rent allocations through proposals, monthly rent charges and payments
-- (BR-FIN-01, BR-GOV-02, FSD §5.1, §4.2.4).
--
-- No defaults: this migration creates no room, rent amount, allocation or effective date
-- (FSD-FIN-01-AC4). Rent changes only when every affected resident approves a proposal; the
-- approval applies the stored payload in the same transaction as the last vote (FSD-GOV-02-AC5).
-- Drafts live in the builder screen only; an allocation row exists from the moment it's proposed.
-- Charge status (due / partly paid / paid, overdue flag) is derived from payments, not stored.

-- ── Types ────────────────────────────────────────────────────────────────────
alter type public.journal_kind add value if not exists 'rent';
create type public.rent_method as enum ('fixed', 'percentage', 'custom');
create type public.rent_payment_mode as enum ('single_payer', 'direct');
create type public.rent_allocation_status as enum ('proposed', 'active', 'superseded', 'rejected');

alter table public.ledger_journals drop constraint ledger_journals_source_type_check;
alter table public.ledger_journals add constraint ledger_journals_source_type_check
  check (source_type in ('expense', 'cashback', 'settlement', 'adjustment', 'rent'));

-- ── Tables ───────────────────────────────────────────────────────────────────
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  features text[] not null default '{}' check (features <@ array[
    'attached_washroom', 'external_washroom_exclusive', 'private_balcony', 'common_balcony_access',
    'large_window', 'wardrobe', 'air_conditioner']::text[]),
  feature_note text check (char_length(feature_note) <= 500),
  area_sq_ft int check (area_sq_ft between 1 and 5000),
  notes text check (char_length(notes) <= 1000),
  archived_at timestamptz,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index rooms_name_unique on public.rooms (household_id, lower(name)) where archived_at is null;

create table public.rent_allocations (
  id uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  proposal_id uuid not null unique references public.proposals (id),
  total_paise bigint not null check (total_paise > 0 and total_paise <= 10000000000),
  method public.rent_method not null,
  effective_from date not null check (extract(day from effective_from) = 1),
  effective_to date check (effective_to >= effective_from),
  due_day int not null check (due_day between 1 and 28),
  payment_mode public.rent_payment_mode not null,
  landlord_payer_id uuid references auth.users (id),
  note text check (char_length(note) <= 500),
  status public.rent_allocation_status not null default 'proposed',
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  check ((payment_mode = 'single_payer') = (landlord_payer_id is not null))
);
create unique index rent_allocations_one_active on public.rent_allocations (household_id) where status = 'active';

create table public.rent_allocation_lines (
  allocation_id uuid not null references public.rent_allocations (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  room_id uuid references public.rooms (id),
  amount_paise bigint not null check (amount_paise >= 0),
  bp int check (bp between 0 and 10000),
  primary key (allocation_id, user_id)
);

-- One charge per household per month: a frozen copy of the allocation for that month.
create table public.rent_charges (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  allocation_id uuid not null references public.rent_allocations (id),
  month date not null check (extract(day from month) = 1),
  due_date date not null,
  total_paise bigint not null check (total_paise > 0),
  payment_mode public.rent_payment_mode not null,
  landlord_payer_id uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (household_id, month)
);

create table public.rent_charge_shares (
  charge_id uuid not null references public.rent_charges (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  amount_paise bigint not null check (amount_paise >= 0),
  primary key (charge_id, user_id)
);

create table public.rent_payments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  charge_id uuid not null references public.rent_charges (id),
  payer_id uuid not null references auth.users (id),
  amount_paise bigint not null check (amount_paise > 0),
  paid_on date not null,
  method public.payment_method not null,
  reference text check (char_length(reference) <= 60), -- e.g. "UPI ref ending 4821"; never PINs or card numbers
  journal_id uuid references public.ledger_journals (id), -- single payer only
  reversed_at timestamptz,
  reversal_reason text check (char_length(reversal_reason) <= 200),
  reversal_journal_id uuid references public.ledger_journals (id),
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique (household_id, idempotency_key)
);
create index rent_payments_charge on public.rent_payments (charge_id);

-- Allocation and charge rows are written only by the functions below; these guard the frozen parts.
create function public.rent_frozen_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% is frozen once written', tg_table_name using errcode = '42501';
end;
$$;
create trigger rent_allocation_lines_frozen before update or delete on public.rent_allocation_lines
  for each row execute function public.rent_frozen_guard();
create trigger rent_charge_shares_frozen before update or delete on public.rent_charge_shares
  for each row execute function public.rent_frozen_guard();
create trigger rent_charges_frozen before update or delete on public.rent_charges
  for each row execute function public.rent_frozen_guard();

-- ── Proposals: dedicated builders, withdraw, expiry sweep ───────────────────
-- Rent allocations have their own RPC (validated payload + allocation rows). The generic one refuses them,
-- so no proposal can claim to be a rent change without the rows the approval applies.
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

-- The proposer withdraws an open proposal (FSD §4.2.4). Terminal states never change.
create function public.withdraw_proposal(p_id uuid)
returns public.proposal_status language plpgsql security definer set search_path = '' as $$
declare p public.proposals;
begin
  select * into p from public.proposals where id = p_id for update;
  if not found then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  perform public.assert_member(p.household_id);
  if p.created_by <> auth.uid() then
    raise exception 'only the person who proposed this can withdraw it' using errcode = '42501';
  end if;
  if p.status = 'withdrawn' then return p.status; end if;
  if p.status <> 'open' then raise exception 'proposal is %', p.status using errcode = '22023'; end if;
  update public.proposals set status = 'withdrawn', decided_at = now() where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p.household_id, auth.uid(), 'proposal.withdrawn', 'proposal', p.id, 'Withdrawn: ' || p.title);
  return 'withdrawn';
end;
$$;

-- Open proposals past their deadline become expired: silence is never approval (FSD-GOV-02-AC3).
-- Idempotent; run when residents open the rent screens (a scheduled job can call it later, D-010).
create function public.expire_due_proposals(p_household uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform public.assert_member(p_household);
  with expired as (
    update public.proposals set status = 'expired', decided_at = now()
      where household_id = p_household and status = 'open' and expires_at <= now()
      returning id, household_id, title
  ), logged as (
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
      select household_id, null, 'proposal.expired', 'proposal', id, 'Expired without everyone agreeing: ' || title, 'system'
      from expired returning 1
  )
  select count(*) into n from logged;
  return n;
end;
$$;

-- ── Rent charges ─────────────────────────────────────────────────────────────
-- Internal: create any missing monthly charges for allocations in force, up to the current IST month.
create function public.generate_rent_charges(p_household uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  a record;
  m date;
  last_month date;
  c_id uuid;
  n int := 0;
begin
  for a in select * from public.rent_allocations
           where household_id = p_household and status in ('active', 'superseded') order by effective_from loop
    last_month := least(coalesce(public.ist_period(a.effective_to), public.current_ist_period()), public.current_ist_period());
    m := a.effective_from;
    while m <= last_month loop
      insert into public.rent_charges (household_id, allocation_id, month, due_date, total_paise, payment_mode, landlord_payer_id)
        values (p_household, a.id, m, m + (a.due_day - 1), a.total_paise, a.payment_mode, a.landlord_payer_id)
        on conflict (household_id, month) do nothing
        returning id into c_id;
      if c_id is not null then
        insert into public.rent_charge_shares (charge_id, household_id, user_id, amount_paise)
          select c_id, p_household, l.user_id, l.amount_paise from public.rent_allocation_lines l where l.allocation_id = a.id;
        n := n + 1;
        c_id := null;
      end if;
      m := (m + interval '1 month')::date;
    end loop;
  end loop;
  return n;
end;
$$;

-- Member-callable housekeeping for the rent screens: sweep expired proposals, then create charges.
create function public.refresh_rent(p_household uuid)
returns int language plpgsql security definer set search_path = '' as $$
begin
  perform public.expire_due_proposals(p_household);
  return public.generate_rent_charges(p_household);
end;
$$;

-- ── Activation (runs inside the transaction of the last approving vote) ─────
create function public.activate_rent_allocation(p_proposal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.rent_allocations;
  prev public.rent_allocations;
  members uuid[];
  line_users uuid[];
begin
  select * into a from public.rent_allocations where proposal_id = p_proposal for update;
  if not found then raise exception 'rent allocation for this proposal is missing' using errcode = 'P0002'; end if;
  if a.status <> 'proposed' then raise exception 'rent allocation is %', a.status using errcode = '22023'; end if;

  members := public.active_member_ids(a.household_id);
  select coalesce(array_agg(user_id order by user_id), '{}') into line_users
    from public.rent_allocation_lines where allocation_id = a.id;
  if line_users <> members then
    raise exception 'residents changed since this rent was proposed; withdraw it and propose again' using errcode = '22023';
  end if;
  if exists (select 1 from public.rent_charges c where c.household_id = a.household_id and c.month >= a.effective_from) then
    raise exception 'rent for that month is already set; propose a later start' using errcode = '22023';
  end if;

  select * into prev from public.rent_allocations
    where household_id = a.household_id and status = 'active' for update;
  if found then
    if prev.effective_from >= a.effective_from then
      raise exception 'the new rent must start after the current one' using errcode = '22023';
    end if;
    update public.rent_allocations set status = 'superseded', effective_to = a.effective_from - 1 where id = prev.id;
  end if;
  update public.rent_allocations set status = 'active', activated_at = now() where id = a.id;
  update public.proposals set executed_at = now() where id = p_proposal;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
    values (a.household_id, null, 'rent.activated', 'rent_allocation', a.id, 'Rent plan approved by every resident and now active', 'system');
  perform public.generate_rent_charges(a.household_id);
end;
$$;

-- Apply or close the target record whenever a proposal's status changes.
create function public.proposals_after_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'rent_allocation' then
    if new.status = 'approved' then
      perform public.activate_rent_allocation(new.id);
    elsif new.status in ('rejected', 'expired', 'withdrawn') then
      update public.rent_allocations set status = 'rejected' where proposal_id = new.id and status = 'proposed';
    end if;
  end if;
  return null;
end;
$$;
create trigger proposals_apply after update of status on public.proposals
  for each row when (new.status is distinct from old.status) execute function public.proposals_after_status();

-- ── Propose a rent allocation ────────────────────────────────────────────────
-- payload (built by src/domain/finance/rent.ts): { allocation_id, total_paise, method, effective_from,
--   due_day, payment_mode, landlord_payer_id, note, lines: [{user_id, room_id, amount_paise, bp}] }
-- Every rule is re-checked here. The stored payload is rebuilt from the validated values, so the hash
-- the residents approve is exactly what activation applies. The proposer's own approval is recorded (A-04).
create function public.propose_rent_allocation(
  p_household uuid, p_payload jsonb, p_title text, p_description text, p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  a_id uuid := (p_payload->>'allocation_id')::uuid;
  existing uuid;
  members uuid[];
  total bigint := (p_payload->>'total_paise')::bigint;
  meth public.rent_method := (p_payload->>'method')::public.rent_method;
  eff date := (p_payload->>'effective_from')::date;
  due int := (p_payload->>'due_day')::int;
  mode public.rent_payment_mode := (p_payload->>'payment_mode')::public.rent_payment_mode;
  payer uuid := nullif(p_payload->>'landlord_payer_id', '')::uuid;
  note text := nullif(btrim(coalesce(p_payload->>'note', '')), '');
  line_users uuid[];
  amount_sum bigint;
  bp_sum bigint;
  active_from date;
  canonical jsonb;
  p_id uuid;
  h text;
begin
  perform public.assert_member(p_household);
  if a_id is null then raise exception 'allocation id required' using errcode = '22023'; end if;
  select proposal_id into existing from public.rent_allocations where id = a_id and household_id = p_household;
  if found then return existing; end if; -- same form submitted twice
  if exists (select 1 from public.rent_allocations where id = a_id) then
    raise exception 'allocation id already used' using errcode = '22023';
  end if;

  members := public.active_member_ids(p_household);
  if total is null or total <= 0 or total > 10000000000 then
    raise exception 'rent must be more than zero and at most 1 crore' using errcode = '22023';
  end if;
  if eff is null or extract(day from eff) <> 1 or eff < public.current_ist_period()
     or eff > (public.current_ist_period() + interval '24 months')::date then
    raise exception 'rent must start on the first of this month or a later month' using errcode = '22023';
  end if;
  if due is null or due < 1 or due > 28 then raise exception 'due day must be 1 to 28' using errcode = '22023'; end if;
  if mode = 'single_payer' and (payer is null or not (payer = any (members))) then
    raise exception 'the landlord payer must be a resident' using errcode = '22023';
  end if;
  if mode = 'direct' then payer := null; end if;
  if note is not null and char_length(note) > 500 then raise exception 'note is too long' using errcode = '22023'; end if;
  if p_expires_at < now() + interval '23 hours' or p_expires_at > now() + interval '30 days' then
    raise exception 'deadline must be between one and 30 days away' using errcode = '22023';
  end if;

  if jsonb_typeof(p_payload->'lines') <> 'array' then raise exception 'lines required' using errcode = '22023'; end if;
  select coalesce(array_agg((l->>'user_id')::uuid order by (l->>'user_id')::uuid), '{}'),
         coalesce(sum((l->>'amount_paise')::bigint), 0),
         coalesce(sum((l->>'bp')::bigint), 0)
    into line_users, amount_sum, bp_sum
    from jsonb_array_elements(p_payload->'lines') l;
  if line_users <> members then
    raise exception 'every resident needs exactly one line' using errcode = '22023';
  end if;
  if amount_sum <> total then
    raise exception 'shares add up to % but the rent is %', amount_sum, total using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_payload->'lines') l where (l->>'amount_paise')::bigint < 0) then
    raise exception 'shares cannot be negative' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_payload->'lines') l
    where nullif(l->>'room_id', '') is not null and not exists (
      select 1 from public.rooms r where r.id = (l->>'room_id')::uuid and r.household_id = p_household and r.archived_at is null)
  ) then
    raise exception 'rooms must be current rooms of this household' using errcode = '22023';
  end if;
  if meth = 'fixed' and exists (select 1 from jsonb_array_elements(p_payload->'lines') l where nullif(l->>'room_id', '') is null) then
    raise exception 'by room: every line needs a room' using errcode = '22023';
  end if;
  if meth = 'percentage' then
    if bp_sum <> 10000 or exists (
      select 1 from jsonb_array_elements(p_payload->'lines') l
      where l->>'bp' is null or (l->>'bp')::int not between 0 and 10000
         -- Largest remainder: each share is its exact share rounded down, or up by one paisa.
         or (l->>'amount_paise')::bigint not between (total * (l->>'bp')::bigint) / 10000 and (total * (l->>'bp')::bigint) / 10000 + 1
    ) then
      raise exception 'percentages must total 100%% and match the shares' using errcode = '22023';
    end if;
  end if;

  if exists (select 1 from public.rent_charges c where c.household_id = p_household and c.month >= eff) then
    raise exception 'rent for that month is already set; propose a later start' using errcode = '22023';
  end if;
  select effective_from into active_from from public.rent_allocations where household_id = p_household and status = 'active';
  if active_from is not null and eff <= active_from then
    raise exception 'the new rent must start after the current one' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'allocation_id', a_id, 'total_paise', total, 'method', meth, 'effective_from', eff, 'due_day', due,
    'payment_mode', mode, 'landlord_payer_id', payer, 'note', note,
    'lines', jsonb_agg(jsonb_build_object(
      'user_id', (l->>'user_id')::uuid, 'room_id', nullif(l->>'room_id', '')::uuid,
      'amount_paise', (l->>'amount_paise')::bigint,
      'bp', case when meth = 'percentage' then (l->>'bp')::int end) order by (l->>'user_id')::uuid))
    into canonical from jsonb_array_elements(p_payload->'lines') l;

  h := public.sha256_hex(canonical::text);
  insert into public.proposals (household_id, kind, title, description, payload, payload_hash, required_approvers, created_by, expires_at)
    values (p_household, 'rent_allocation', left(coalesce(nullif(btrim(p_title), ''), 'Rent plan'), 140),
            left(p_description, 4000), canonical, h, members, auth.uid(), p_expires_at)
    returning id into p_id;
  insert into public.rent_allocations (id, household_id, proposal_id, total_paise, method, effective_from, due_day,
                                       payment_mode, landlord_payer_id, note, created_by)
    values (a_id, p_household, p_id, total, meth, eff, due, mode, payer, note, auth.uid());
  insert into public.rent_allocation_lines (allocation_id, household_id, user_id, room_id, amount_paise, bp)
    select a_id, p_household, (l->>'user_id')::uuid, nullif(l->>'room_id', '')::uuid, (l->>'amount_paise')::bigint,
           case when meth = 'percentage' then (l->>'bp')::int end
    from jsonb_array_elements(canonical->'lines') l;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'proposal.created', 'proposal', p_id, 'Rent plan proposed');
  -- The proposer approves what they propose (A-04). With a one-person household this activates it.
  perform public.respond_to_proposal(p_id, 'approve', h, null);
  return p_id;
end;
$$;

-- ── Rooms ────────────────────────────────────────────────────────────────────
create function public.save_room(
  p_household uuid, p_id uuid, p_name text, p_features text[], p_feature_note text, p_area int, p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r_id uuid;
begin
  perform public.assert_member(p_household);
  if p_id is null then
    insert into public.rooms (household_id, name, features, feature_note, area_sq_ft, notes, created_by)
      values (p_household, btrim(p_name), coalesce(p_features, '{}'), nullif(btrim(p_feature_note), ''), p_area,
              nullif(btrim(p_notes), ''), auth.uid())
      returning id into r_id;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (p_household, auth.uid(), 'room.added', 'room', r_id, 'Room added: ' || left(btrim(p_name), 60));
  else
    update public.rooms set name = btrim(p_name), features = coalesce(p_features, '{}'),
        feature_note = nullif(btrim(p_feature_note), ''), area_sq_ft = p_area, notes = nullif(btrim(p_notes), ''),
        updated_at = now()
      where id = p_id and household_id = p_household and archived_at is null
      returning id into r_id;
    if r_id is null then raise exception 'room not found' using errcode = 'P0002'; end if;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (p_household, auth.uid(), 'room.updated', 'room', r_id, 'Room updated: ' || left(btrim(p_name), 60));
  end if;
  return r_id;
exception when unique_violation then
  raise exception 'another room already has that name' using errcode = '23505';
end;
$$;

-- Archive, not delete: allocations that named the room keep pointing at it.
create function public.archive_room(p_room uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = p_room for update;
  if not found then raise exception 'room not found' using errcode = 'P0002'; end if;
  perform public.assert_member(r.household_id);
  if r.archived_at is not null then return; end if;
  if exists (
    select 1 from public.rent_allocation_lines l join public.rent_allocations a on a.id = l.allocation_id
    where l.room_id = r.id and a.status in ('proposed', 'active')
  ) then
    raise exception 'this room is part of the current or a proposed rent plan' using errcode = '22023';
  end if;
  update public.rooms set archived_at = now(), updated_at = now() where id = r.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (r.household_id, auth.uid(), 'room.archived', 'room', r.id, 'Room archived: ' || r.name);
end;
$$;

-- ── Rent payments ────────────────────────────────────────────────────────────
-- single_payer: only the landlord payer records the full rent; this books a 'rent' journal
--   (payer is owed everyone else's share). direct: each resident records their own payment,
--   up to their share; status only, no inter-resident journal (FSD §5.1 "Ledger effect").
create function public.record_rent_payment(
  p_charge uuid, p_amount bigint, p_paid_on date, p_method public.payment_method, p_reference text, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.rent_charges;
  existing uuid;
  pay_id uuid := gen_random_uuid();
  paid bigint;
  my_share bigint;
  my_paid bigint;
  entries jsonb;
  j_id uuid;
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into c from public.rent_charges where id = p_charge for update;
  if not found then raise exception 'rent charge not found' using errcode = 'P0002'; end if;
  perform public.assert_member(c.household_id);
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then
    raise exception 'idempotency key required' using errcode = '22023';
  end if;
  select id into existing from public.rent_payments where household_id = c.household_id and idempotency_key = p_idempotency_key;
  if found then return existing; end if;

  if p_amount is null or p_amount <= 0 then raise exception 'amount must be positive' using errcode = '22023'; end if;
  if p_paid_on is null or p_paid_on > today or p_paid_on < today - 366 then
    raise exception 'payment date must be within the last year and not in the future' using errcode = '22023';
  end if;
  if p_reference is not null and char_length(p_reference) > 60 then
    raise exception 'reference is too long' using errcode = '22023';
  end if;
  select coalesce(sum(amount_paise), 0) into paid from public.rent_payments where charge_id = c.id and reversed_at is null;

  if c.payment_mode = 'single_payer' then
    if auth.uid() <> c.landlord_payer_id then
      raise exception 'only the landlord payer records this rent' using errcode = '42501';
    end if;
    if paid > 0 then raise exception 'this rent is already paid' using errcode = '22023'; end if;
    if p_amount <> c.total_paise then
      raise exception 'record the full rent when one person pays' using errcode = '22023';
    end if;
    select jsonb_agg(e order by e->>'user_id') into entries from (
      select jsonb_build_object('user_id', c.landlord_payer_id, 'amount_paise', sum(s.amount_paise)) e
        from public.rent_charge_shares s where s.charge_id = c.id and s.user_id <> c.landlord_payer_id
        having sum(s.amount_paise) > 0
      union all
      select jsonb_build_object('user_id', s.user_id, 'amount_paise', -s.amount_paise)
        from public.rent_charge_shares s where s.charge_id = c.id and s.user_id <> c.landlord_payer_id and s.amount_paise > 0
    ) t;
    if entries is not null and jsonb_array_length(entries) >= 2 then
      j_id := public.post_journal(c.household_id, 'rent', c.month, 'rent', pay_id, entries, 'rent:' || p_idempotency_key,
                                  'Rent for ' || to_char(c.month, 'Mon YYYY'));
    end if;
  else
    select amount_paise into my_share from public.rent_charge_shares where charge_id = c.id and user_id = auth.uid();
    if my_share is null then raise exception 'you have no share in this rent' using errcode = '42501'; end if;
    select coalesce(sum(amount_paise), 0) into my_paid from public.rent_payments
      where charge_id = c.id and payer_id = auth.uid() and reversed_at is null;
    if my_paid + p_amount > my_share then
      raise exception 'that is more than what is left of your share' using errcode = '22023';
    end if;
  end if;

  insert into public.rent_payments (id, household_id, charge_id, payer_id, amount_paise, paid_on, method, reference,
                                    journal_id, idempotency_key)
    values (pay_id, c.household_id, c.id, auth.uid(), p_amount, p_paid_on, p_method, nullif(btrim(p_reference), ''),
            j_id, p_idempotency_key);
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (c.household_id, auth.uid(), 'rent.paid', 'rent_payment', pay_id, 'Rent payment recorded for ' || to_char(c.month, 'Mon YYYY'));
  return pay_id;
end;
$$;

-- The person who recorded a payment reverses it (a mistake, a bounced transfer). Single payer: an exact
-- negation journal in the current period; the original stays in the ledger (D-004).
create function public.reverse_rent_payment(p_payment uuid, p_reason text, p_idempotency_key text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.rent_payments;
  neg jsonb;
  j_id uuid;
begin
  select * into p from public.rent_payments where id = p_payment for update;
  if not found then raise exception 'rent payment not found' using errcode = 'P0002'; end if;
  perform public.assert_member(p.household_id);
  if p.payer_id <> auth.uid() then
    raise exception 'only the person who recorded this payment can reverse it' using errcode = '42501';
  end if;
  if p.reversed_at is not null then return; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 or char_length(p_reason) > 200 then
    raise exception 'give a short reason' using errcode = '22023';
  end if;
  if p.journal_id is not null then
    select jsonb_agg(jsonb_build_object('user_id', user_id, 'amount_paise', -amount_paise) order by user_id) into neg
      from public.ledger_entries where journal_id = p.journal_id;
    j_id := public.post_journal(p.household_id, 'reversal', public.current_ist_period(), 'rent', p.id, neg,
                                p_idempotency_key, left('Reversal: ' || btrim(p_reason), 200), p.journal_id);
  end if;
  update public.rent_payments set reversed_at = now(), reversal_reason = btrim(p_reason), reversal_journal_id = j_id
    where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p.household_id, auth.uid(), 'rent.payment_reversed', 'rent_payment', p.id, left(btrim(p_reason), 200));
end;
$$;

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.rooms enable row level security;
alter table public.rent_allocations enable row level security;
alter table public.rent_allocation_lines enable row level security;
alter table public.rent_charges enable row level security;
alter table public.rent_charge_shares enable row level security;
alter table public.rent_payments enable row level security;

create policy rooms_select on public.rooms for select to authenticated using (public.is_member(household_id));
create policy rent_allocations_select on public.rent_allocations for select to authenticated
  using (public.is_member(household_id) or public.visible_to_former_member(household_id, created_at));
create policy rent_allocation_lines_select on public.rent_allocation_lines for select to authenticated
  using (public.is_member(household_id) or exists (
    select 1 from public.rent_allocations a where a.id = allocation_id
      and public.visible_to_former_member(a.household_id, a.created_at)));
create policy rent_charges_select on public.rent_charges for select to authenticated
  using (public.is_member(household_id) or public.visible_to_former_member(household_id, created_at));
create policy rent_charge_shares_select on public.rent_charge_shares for select to authenticated
  using (public.is_member(household_id) or exists (
    select 1 from public.rent_charges c where c.id = charge_id
      and public.visible_to_former_member(c.household_id, c.created_at)));
create policy rent_payments_select on public.rent_payments for select to authenticated
  using (public.is_member(household_id) or public.visible_to_former_member(household_id, created_at));

-- ── Grants (D-009): read only; every write goes through the functions above ─
revoke all on public.rooms, public.rent_allocations, public.rent_allocation_lines, public.rent_charges,
  public.rent_charge_shares, public.rent_payments from public, anon, authenticated;
grant select on public.rooms, public.rent_allocations, public.rent_allocation_lines, public.rent_charges,
  public.rent_charge_shares, public.rent_payments to authenticated;

revoke execute on function
  public.rent_frozen_guard(), public.generate_rent_charges(uuid), public.activate_rent_allocation(uuid),
  public.proposals_after_status(), public.withdraw_proposal(uuid), public.expire_due_proposals(uuid),
  public.refresh_rent(uuid), public.propose_rent_allocation(uuid, jsonb, text, text, timestamptz),
  public.save_room(uuid, uuid, text, text[], text, int, text), public.archive_room(uuid),
  public.record_rent_payment(uuid, bigint, date, public.payment_method, text, text),
  public.reverse_rent_payment(uuid, text, text),
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[])
  from public, anon, authenticated;
grant execute on function
  public.withdraw_proposal(uuid), public.expire_due_proposals(uuid), public.refresh_rent(uuid),
  public.propose_rent_allocation(uuid, jsonb, text, text, timestamptz),
  public.save_room(uuid, uuid, text, text[], text, int, text), public.archive_room(uuid),
  public.record_rent_payment(uuid, bigint, date, public.payment_method, text, text),
  public.reverse_rent_payment(uuid, text, text),
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[])
  to authenticated;
