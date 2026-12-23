-- OOO migration 0002: finance core — expenses, splits, cashback, ledger, settlements (BR-FIN-02..04, D-002..D-005)
-- Money = bigint paise. Ledger is append-only and every journal sums to zero (checked at commit).
-- Split arithmetic is computed by src/domain/finance (single source of truth); these RPCs
-- re-validate every invariant atomically so no client can post an inconsistent journal.

create type public.journal_kind as enum (
  'expense', 'cashback', 'cashback_adjustment', 'cashback_reversal', 'settlement', 'reversal', 'adjustment');
create type public.expense_status as enum ('posted', 'reversed');
create type public.split_method as enum ('equal', 'fixed', 'percent', 'weight', 'item');
create type public.cashback_status as enum ('expected', 'credited', 'partially_credited', 'reversed', 'rejected');
create type public.settlement_status as enum ('recorded', 'confirmed', 'disputed', 'cancelled');
create type public.payment_method as enum ('upi', 'cash', 'bank_transfer', 'other');

create table public.expense_categories (
  household_id uuid not null references public.households (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9_]{1,32}$'),
  label text not null,
  primary key (household_id, slug)
);

-- Monthly periods (IST business months). A closed period is never rewritten (BR-FIN-03/04).
create table public.ledger_periods (
  household_id uuid not null references public.households (id) on delete cascade,
  period date not null check (extract(day from period) = 1),
  closed_at timestamptz,
  closed_by uuid references auth.users (id),
  primary key (household_id, period)
);

create table public.ledger_journals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  kind public.journal_kind not null,
  period date not null check (extract(day from period) = 1),
  source_type text not null check (source_type in ('expense', 'cashback', 'settlement', 'adjustment')),
  source_id uuid,
  reverses_journal_id uuid references public.ledger_journals (id),
  memo text,
  idempotency_key text not null,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (household_id, idempotency_key)
);
create unique index ledger_journals_one_reversal on public.ledger_journals (reverses_journal_id) where reverses_journal_id is not null;

create table public.ledger_entries (
  id bigint generated always as identity primary key,
  journal_id uuid not null references public.ledger_journals (id),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  amount_paise bigint not null check (amount_paise <> 0), -- + household owes member, − member owes
  created_at timestamptz not null default now(),
  unique (journal_id, user_id)
);
create index ledger_entries_household_user on public.ledger_entries (household_id, user_id);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  category text not null default 'general',
  expense_date date not null,
  total_paise bigint not null check (total_paise > 0),
  split_method public.split_method not null,
  split_spec jsonb not null, -- exact input to computeShares(); persisted for repeatability
  status public.expense_status not null default 'posted',
  journal_id uuid not null references public.ledger_journals (id),
  reversal_journal_id uuid references public.ledger_journals (id),
  receipt_path text, -- private storage object path (never a public URL)
  notes text check (char_length(notes) <= 1000),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  version int not null default 1
);
create index expenses_household_date on public.expenses (household_id, expense_date desc);

create table public.expense_payers (
  expense_id uuid not null references public.expenses (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  amount_paise bigint not null check (amount_paise > 0),
  primary key (expense_id, user_id)
);

create table public.expense_splits (
  expense_id uuid not null references public.expenses (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  share_paise bigint not null check (share_paise >= 0),
  primary key (expense_id, user_id)
);

-- Rewards: expected values are informational only; only credited amounts hit the ledger.
create table public.cashback_rewards (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  expense_id uuid not null references public.expenses (id),
  recipient_id uuid not null references auth.users (id), -- cardholder who receives the reward
  program_label text, -- e.g. "card cashback" — configurable, never hardcoded rates
  expected_rate_bp int check (expected_rate_bp between 0 and 10000),
  expected_paise bigint check (expected_paise >= 0),
  credited_paise bigint not null default 0 check (credited_paise >= 0),
  status public.cashback_status not null default 'expected',
  confirmed_at timestamptz,
  evidence_path text,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (expense_id, recipient_id)
);

create table public.cashback_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  reward_id uuid not null references public.cashback_rewards (id),
  delta_paise bigint not null check (delta_paise <> 0), -- + credited, − reversed/clawed back
  journal_id uuid not null references public.ledger_journals (id),
  note text,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  from_user uuid not null references auth.users (id),
  to_user uuid not null references auth.users (id),
  amount_paise bigint not null check (amount_paise > 0),
  method public.payment_method not null,
  reference_note text check (char_length(reference_note) <= 200), -- e.g. "UPI ref last 4" — never PINs
  status public.settlement_status not null default 'recorded',
  recorded_by uuid not null references auth.users (id),
  idempotency_key text not null,
  journal_id uuid references public.ledger_journals (id), -- booked when the recipient confirms
  confirmed_at timestamptz,
  dispute_reason text,
  created_at timestamptz not null default now(),
  check (from_user <> to_user),
  unique (household_id, idempotency_key)
);

-- ── Ledger integrity ─────────────────────────────────────────────────────────
create trigger ledger_entries_append_only before update or delete on public.ledger_entries
  for each row execute function public.forbid_mutation();
create trigger ledger_journals_append_only before update or delete on public.ledger_journals
  for each row execute function public.forbid_mutation();

create function public.check_journal_balanced() returns trigger
language plpgsql set search_path = '' as $$
declare s bigint; n int;
begin
  select coalesce(sum(amount_paise), 0), count(*) into s, n from public.ledger_entries where journal_id = new.journal_id;
  if s <> 0 then
    raise exception 'journal % is unbalanced by % paise', new.journal_id, s using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger ledger_entries_balanced after insert on public.ledger_entries
  deferrable initially deferred for each row execute function public.check_journal_balanced();

-- Internal: write a balanced journal. entries = [{"user_id":..., "amount_paise":...}]
create function public.post_journal(
  p_household uuid, p_kind public.journal_kind, p_period date, p_source_type text, p_source_id uuid,
  p_entries jsonb, p_idempotency_key text, p_memo text default null, p_reverses uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  j_id uuid;
  e jsonb;
  members uuid[] := public.active_member_ids(p_household);
  total bigint := 0;
begin
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) < 2 then
    raise exception 'a journal needs at least two entries' using errcode = '22023';
  end if;
  insert into public.ledger_journals (household_id, kind, period, source_type, source_id, reverses_journal_id, memo, idempotency_key, created_by)
    values (p_household, p_kind, p_period, p_source_type, p_source_id, p_reverses, p_memo, p_idempotency_key, auth.uid())
    returning id into j_id;
  for e in select * from jsonb_array_elements(p_entries) loop
    if not ((e->>'user_id')::uuid = any (members)) and p_kind not in ('reversal', 'settlement') then
      raise exception 'ledger entries must be for active residents' using errcode = '22023';
    end if;
    total := total + (e->>'amount_paise')::bigint;
    insert into public.ledger_entries (journal_id, household_id, user_id, amount_paise)
      values (j_id, p_household, (e->>'user_id')::uuid, (e->>'amount_paise')::bigint);
  end loop;
  if total <> 0 then
    raise exception 'journal is unbalanced by % paise', total using errcode = '23514';
  end if;
  return j_id;
end;
$$;

create function public.ist_period(d date) returns date
language sql immutable set search_path = '' as $$ select date_trunc('month', d)::date $$;

create function public.current_ist_period() returns date
language sql stable set search_path = '' as $$ select date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date $$;

create function public.period_is_closed(hh uuid, p date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ledger_periods where household_id = hh and period = p and closed_at is not null);
$$;

-- ── Expense RPC ──────────────────────────────────────────────────────────────
-- payload: { id?, title, category, expense_date, total_paise, split_method, split_spec,
--            payers:[{user_id, amount_paise}], shares:[{user_id, share_paise}], notes?, receipt_path? }
-- Idempotent: the same idempotency_key returns the existing expense id.
create function public.post_expense(p_household uuid, p_payload jsonb, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  existing uuid;
  x_id uuid := coalesce((p_payload->>'id')::uuid, gen_random_uuid());
  total bigint := (p_payload->>'total_paise')::bigint;
  paid bigint;
  shared bigint;
  members uuid[];
  net jsonb;
  j_id uuid;
  d date := (p_payload->>'expense_date')::date;
begin
  perform public.assert_member(p_household);
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then
    raise exception 'idempotency key required' using errcode = '22023';
  end if;
  select e.id into existing from public.expenses e
    join public.ledger_journals j on j.id = e.journal_id
    where j.household_id = p_household and j.idempotency_key = p_idempotency_key;
  if found then return existing; end if;

  if total is null or total <= 0 then raise exception 'total must be positive' using errcode = '22023'; end if;
  if d is null or d > (now() at time zone 'Asia/Kolkata')::date + 1 then
    raise exception 'expense date is missing or in the future' using errcode = '22023';
  end if;
  members := public.active_member_ids(p_household);

  select coalesce(sum((p->>'amount_paise')::bigint), 0) into paid from jsonb_array_elements(p_payload->'payers') p;
  select coalesce(sum((s->>'share_paise')::bigint), 0) into shared from jsonb_array_elements(p_payload->'shares') s;
  if paid <> total then raise exception 'payers add up to % but total is %', paid, total using errcode = '22023'; end if;
  if shared <> total then raise exception 'shares add up to % but total is %', shared, total using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_payload->'payers') p where not ((p->>'user_id')::uuid = any (members)))
     or exists (select 1 from jsonb_array_elements(p_payload->'shares') s where not ((s->>'user_id')::uuid = any (members))) then
    raise exception 'payers and beneficiaries must be active residents' using errcode = '22023';
  end if;

  -- Net per member = paid − share; zero-net members are omitted from the journal.
  select coalesce(jsonb_agg(jsonb_build_object('user_id', uid, 'amount_paise', amt) order by uid), '[]'::jsonb) into net
  from (
    select uid, sum(amt) as amt from (
      select (p->>'user_id')::uuid uid, (p->>'amount_paise')::bigint amt from jsonb_array_elements(p_payload->'payers') p
      union all
      select (s->>'user_id')::uuid, -(s->>'share_paise')::bigint from jsonb_array_elements(p_payload->'shares') s
    ) t group by uid having sum(amt) <> 0
  ) n;

  if jsonb_array_length(net) = 0 then
    -- Payer is the only beneficiary: a personal expense. Personal expenses stay out of the shared ledger (BR-FIN-02).
    raise exception 'this is a personal expense (only the payer benefits); it is not added to the shared ledger' using errcode = '22023';
  end if;

  j_id := public.post_journal(p_household, 'expense', public.ist_period(d), 'expense', x_id, net, p_idempotency_key,
                              left(p_payload->>'title', 120));
  insert into public.expenses (id, household_id, title, category, expense_date, total_paise, split_method, split_spec,
                               journal_id, receipt_path, notes, created_by)
    values (x_id, p_household, p_payload->>'title', coalesce(p_payload->>'category', 'general'), d, total,
            (p_payload->>'split_method')::public.split_method, p_payload->'split_spec', j_id,
            p_payload->>'receipt_path', p_payload->>'notes', auth.uid());
  insert into public.expense_payers (expense_id, household_id, user_id, amount_paise)
    select x_id, p_household, (p->>'user_id')::uuid, (p->>'amount_paise')::bigint from jsonb_array_elements(p_payload->'payers') p;
  insert into public.expense_splits (expense_id, household_id, user_id, share_paise)
    select x_id, p_household, (s->>'user_id')::uuid, (s->>'share_paise')::bigint from jsonb_array_elements(p_payload->'shares') s;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
    values (p_household, auth.uid(), 'expense.posted', 'expense', x_id, left(p_payload->>'title', 120),
            coalesce(p_payload->>'via', 'app'));
  return x_id;
end;
$$;

-- Reverse an expense: exact negation journal in the current period; original stays intact.
create function public.reverse_expense(p_expense uuid, p_reason text, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  x public.expenses;
  neg jsonb;
  j_id uuid;
begin
  select * into x from public.expenses where id = p_expense for update;
  if not found then raise exception 'expense not found' using errcode = 'P0002'; end if;
  perform public.assert_member(x.household_id);
  if x.status = 'reversed' then return x.reversal_journal_id; end if;
  if exists (select 1 from public.cashback_rewards r where r.expense_id = x.id and r.credited_paise > 0) then
    raise exception 'reverse the credited cashback first' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('user_id', user_id, 'amount_paise', -amount_paise) order by user_id) into neg
    from public.ledger_entries where journal_id = x.journal_id;
  j_id := public.post_journal(x.household_id, 'reversal', public.current_ist_period(), 'expense', x.id, neg,
                              p_idempotency_key, left('Reversal: ' || coalesce(p_reason, x.title), 200), x.journal_id);
  -- Status change on the expense row is allowed; the ledger itself is never edited.
  update public.expenses set status = 'reversed', reversal_journal_id = j_id, version = version + 1 where id = x.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (x.household_id, auth.uid(), 'expense.reversed', 'expense', x.id, left(coalesce(p_reason, 'Reversed'), 200));
  return j_id;
end;
$$;

-- ── Cashback ─────────────────────────────────────────────────────────────────
-- Record an expected reward (no ledger effect).
create function public.register_cashback(p_expense uuid, p_recipient uuid, p_program text, p_rate_bp int, p_expected bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare x public.expenses; r_id uuid;
begin
  select * into x from public.expenses where id = p_expense;
  if not found then raise exception 'expense not found' using errcode = 'P0002'; end if;
  perform public.assert_member(x.household_id);
  if not exists (select 1 from public.expense_payers p where p.expense_id = x.id and p.user_id = p_recipient) then
    raise exception 'cashback recipient must be a payer of the expense' using errcode = '22023';
  end if;
  if p_expected is not null and p_expected > x.total_paise then
    raise exception 'expected cashback exceeds the expense' using errcode = '22023';
  end if;
  insert into public.cashback_rewards (household_id, expense_id, recipient_id, program_label, expected_rate_bp, expected_paise, created_by)
    values (x.household_id, x.id, p_recipient, p_program, p_rate_bp, p_expected, auth.uid())
    returning id into r_id;
  return r_id;
end;
$$;

-- Book a credited (or reversed, negative delta) reward. Entries are computed by the domain
-- engine (cashbackJournal) and validated here: balanced, recipient carries −delta,
-- cumulative credited stays within [0, total]. Kind is decided by period state, not the client.
create function public.book_cashback(p_reward uuid, p_delta bigint, p_entries jsonb, p_idempotency_key text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.cashback_rewards;
  x public.expenses;
  new_total bigint;
  k public.journal_kind;
  j_id uuid;
  recipient_amt bigint;
begin
  select * into r from public.cashback_rewards where id = p_reward for update;
  if not found then raise exception 'reward not found' using errcode = 'P0002'; end if;
  perform public.assert_member(r.household_id);
  if exists (select 1 from public.ledger_journals j where j.household_id = r.household_id and j.idempotency_key = p_idempotency_key) then
    return (select j.id from public.ledger_journals j where j.household_id = r.household_id and j.idempotency_key = p_idempotency_key);
  end if;
  select * into x from public.expenses where id = r.expense_id;
  if x.status = 'reversed' then raise exception 'expense was reversed' using errcode = '22023'; end if;
  new_total := r.credited_paise + p_delta;
  if p_delta = 0 or new_total < 0 or new_total > x.total_paise then
    raise exception 'cashback would be out of range' using errcode = '22023';
  end if;
  select coalesce(sum((e->>'amount_paise')::bigint), 0) into recipient_amt
    from jsonb_array_elements(p_entries) e where (e->>'user_id')::uuid = r.recipient_id;
  -- The recipient's entry is −delta plus their own share change; it can never exceed the delta.
  if (p_delta > 0 and recipient_amt > 0) or (p_delta < 0 and recipient_amt < 0) then
    raise exception 'cashback entries are inconsistent with the recipient' using errcode = '22023';
  end if;
  -- Only the expense's beneficiaries (and the recipient) are touched, each in the right direction.
  if exists (
    select 1 from jsonb_array_elements(p_entries) e
    where (e->>'user_id')::uuid <> r.recipient_id and (
      not exists (select 1 from public.expense_splits s where s.expense_id = x.id and s.user_id = (e->>'user_id')::uuid)
      or sign((e->>'amount_paise')::bigint) <> sign(p_delta))
  ) then
    raise exception 'cashback entries must only reduce beneficiaries'' shares' using errcode = '22023';
  end if;
  k := case
         when p_delta < 0 then 'cashback_reversal'
         when public.period_is_closed(r.household_id, public.ist_period(x.expense_date)) then 'cashback_adjustment'
         else 'cashback'
       end;
  j_id := public.post_journal(r.household_id, k, public.current_ist_period(), 'cashback', r.id, p_entries,
                              p_idempotency_key, p_note);
  insert into public.cashback_events (household_id, reward_id, delta_paise, journal_id, note, created_by)
    values (r.household_id, r.id, p_delta, j_id, p_note, auth.uid());
  update public.cashback_rewards set
    credited_paise = new_total,
    status = case when new_total = 0 and p_delta < 0 then 'reversed'::public.cashback_status
                  when r.expected_paise is not null and new_total < r.expected_paise then 'partially_credited'
                  else 'credited' end,
    confirmed_at = now()
  where id = r.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (r.household_id, auth.uid(), 'cashback.' || k::text, 'cashback', r.id, coalesce(p_note, 'Cashback updated'));
  return j_id;
end;
$$;

-- ── Settlements ──────────────────────────────────────────────────────────────
create function public.record_settlement(p_household uuid, p_to uuid, p_amount bigint, p_method public.payment_method,
                                         p_reference text, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s_id uuid;
begin
  perform public.assert_member(p_household);
  select id into s_id from public.settlements where household_id = p_household and idempotency_key = p_idempotency_key;
  if found then return s_id; end if;
  if not (p_to = any (public.active_member_ids(p_household))) then
    raise exception 'recipient must be a resident' using errcode = '22023';
  end if;
  insert into public.settlements (household_id, from_user, to_user, amount_paise, method, reference_note, recorded_by, idempotency_key)
    values (p_household, auth.uid(), p_to, p_amount, p_method, p_reference, auth.uid(), p_idempotency_key)
    returning id into s_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'settlement.recorded', 'settlement', s_id, 'Payment recorded, awaiting confirmation');
  return s_id;
end;
$$;

-- Only the recipient confirms receipt (or disputes). Confirmation books the journal once.
create function public.confirm_settlement(p_settlement uuid, p_confirm boolean, p_reason text default null)
returns public.settlement_status language plpgsql security definer set search_path = '' as $$
declare s public.settlements; j_id uuid;
begin
  select * into s from public.settlements where id = p_settlement for update;
  if not found then raise exception 'settlement not found' using errcode = 'P0002'; end if;
  perform public.assert_member(s.household_id);
  if s.to_user <> auth.uid() then
    raise exception 'only the recipient can confirm a payment' using errcode = '42501';
  end if;
  if s.status = 'confirmed' then return s.status; end if; -- idempotent
  if s.status <> 'recorded' and s.status <> 'disputed' then
    raise exception 'settlement is %', s.status using errcode = '22023';
  end if;
  if not p_confirm then
    update public.settlements set status = 'disputed', dispute_reason = left(p_reason, 300) where id = s.id;
    return 'disputed';
  end if;
  j_id := public.post_journal(s.household_id, 'settlement', public.current_ist_period(), 'settlement', s.id,
    jsonb_build_array(
      jsonb_build_object('user_id', s.from_user, 'amount_paise', s.amount_paise),
      jsonb_build_object('user_id', s.to_user, 'amount_paise', -s.amount_paise)),
    'settlement:' || s.id::text);
  update public.settlements set status = 'confirmed', journal_id = j_id, confirmed_at = now() where id = s.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (s.household_id, auth.uid(), 'settlement.confirmed', 'settlement', s.id, 'Payment confirmed by recipient');
  return 'confirmed';
end;
$$;

-- Balances view: security_invoker so the caller's RLS applies.
create view public.member_balances with (security_invoker = true) as
  select household_id, user_id, sum(amount_paise)::bigint as balance_paise
  from public.ledger_entries group by household_id, user_id;

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.expense_categories enable row level security;
alter table public.ledger_periods enable row level security;
alter table public.ledger_journals enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_payers enable row level security;
alter table public.expense_splits enable row level security;
alter table public.cashback_rewards enable row level security;
alter table public.cashback_events enable row level security;
alter table public.settlements enable row level security;

-- Shared financial records: visible to current members; to former members only up to departure.
create policy cat_select on public.expense_categories for select to authenticated using (public.is_member(household_id));
create policy periods_select on public.ledger_periods for select to authenticated using (public.is_member(household_id));
create policy journals_select on public.ledger_journals for select to authenticated
  using (public.is_member(household_id) or public.visible_to_former_member(household_id, created_at));
create policy entries_select on public.ledger_entries for select to authenticated
  using (public.is_member(household_id) or public.visible_to_former_member(household_id, created_at));
create policy expenses_select on public.expenses for select to authenticated
  using (public.is_member(household_id) or public.visible_to_former_member(household_id, created_at));
create policy payers_select on public.expense_payers for select to authenticated using (public.is_member(household_id));
create policy splits_select on public.expense_splits for select to authenticated using (public.is_member(household_id));
create policy cashback_select on public.cashback_rewards for select to authenticated using (public.is_member(household_id));
create policy cashback_events_select on public.cashback_events for select to authenticated using (public.is_member(household_id));
create policy settlements_select on public.settlements for select to authenticated
  using (public.is_member(household_id) or public.visible_to_former_member(household_id, created_at));

-- Members may add categories directly; everything else is RPC-only.
create policy cat_insert on public.expense_categories for insert to authenticated with check (public.is_member(household_id));

grant select on public.expense_categories, public.ledger_periods, public.ledger_journals, public.ledger_entries,
  public.expenses, public.expense_payers, public.expense_splits, public.cashback_rewards, public.cashback_events,
  public.settlements, public.member_balances to authenticated;
grant insert on public.expense_categories to authenticated;

revoke execute on function public.post_journal(uuid, public.journal_kind, date, text, uuid, jsonb, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.check_journal_balanced() from public, anon, authenticated;
grant execute on function public.post_expense(uuid, jsonb, text), public.reverse_expense(uuid, text, text),
  public.register_cashback(uuid, uuid, text, int, bigint), public.book_cashback(uuid, bigint, jsonb, text, text),
  public.record_settlement(uuid, uuid, bigint, public.payment_method, text, text),
  public.confirm_settlement(uuid, boolean, text), public.current_ist_period(), public.ist_period(date) to authenticated;

-- Functions default to EXECUTE for PUBLIC; close that for everything not explicitly granted above.
revoke execute on function public.period_is_closed(uuid, date), public.sha256_hex(text), public.assert_member(uuid),
  public.forbid_mutation() from public, anon;
