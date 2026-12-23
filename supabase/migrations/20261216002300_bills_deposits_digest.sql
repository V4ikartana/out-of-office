-- OOO migration 0023: recurring bills, deposit ledger, monthly digest (FSD §6.2), slice 11 part 9.
-- Bills: a template shared by every current resident is active at once; one shared by only some, or a
-- change to who shares an active one, needs a `recurring_split` proposal everyone approves (G-PERM-5).
-- Due dates become instances when someone opens the bills or money screens (no scheduler yet, D-010),
-- with one in-app reminder each. Paying posts a normal expense split between exactly the agreed people.
-- Deposits: what each resident has with the landlord, append-only, kept apart from the shared ledger.
-- Digest: last month's totals on one page, announced once in the inbox.

create type public.bill_cadence as enum ('monthly', 'bimonthly', 'quarterly', 'yearly');
create type public.bill_template_status as enum ('proposed', 'active', 'paused', 'ended');
create type public.bill_instance_status as enum ('open', 'paid', 'skipped');
create type public.deposit_kind as enum ('contribution', 'refund', 'deduction');

create table public.bill_templates (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  category text not null check (category ~ '^[a-z_]{1,40}$'),
  expected_paise bigint check (expected_paise > 0 and expected_paise <= 100000000),
  cadence public.bill_cadence not null,
  due_day int not null check (due_day between 1 and 28),
  start_month date not null check (start_month = date_trunc('month', start_month)::date),
  payer_id uuid references auth.users (id),
  participants uuid[] not null check (cardinality(participants) between 2 and 20),
  reminder_days int not null default 3 check (reminder_days between 0 and 14),
  status public.bill_template_status not null,
  proposal_id uuid references public.proposals (id),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.bill_instances (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  template_id uuid not null references public.bill_templates (id) on delete cascade,
  due_date date not null,
  status public.bill_instance_status not null default 'open',
  expense_id uuid references public.expenses (id),
  skip_reason text check (char_length(skip_reason) between 1 and 280),
  closed_by uuid references auth.users (id),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (template_id, due_date),
  check ((status = 'paid') = (expense_id is not null)),
  check ((status = 'skipped') = (skip_reason is not null))
);
create index bill_instances_household on public.bill_instances (household_id, due_date);

create table public.deposit_entries (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references auth.users (id),
  kind public.deposit_kind not null,
  amount_paise bigint not null check (amount_paise > 0 and amount_paise <= 100000000),
  entry_date date not null,
  note text check (char_length(note) <= 280),
  reverses_id uuid unique references public.deposit_entries (id),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);
create index deposit_entries_household on public.deposit_entries (household_id, entry_date);

create function public.ist_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;

-- Same rule as isBillMonth() in src/domain/finance/bills.ts.
create function public.is_bill_month(p_cadence public.bill_cadence, p_start date, p_month date) returns boolean
language sql immutable set search_path = '' as $$
  select p_month >= p_start and ((extract(year from p_month) - extract(year from p_start)) * 12
    + extract(month from p_month) - extract(month from p_start))::int
    % case p_cadence when 'monthly' then 1 when 'bimonthly' then 2 when 'quarterly' then 3 else 12 end = 0;
$$;

create function public.check_bill_people(p_household uuid, p_payer uuid, p_participants uuid[]) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_participants is null or cardinality(p_participants) < 2
     or (select count(distinct x) from unnest(p_participants) x) <> cardinality(p_participants)
     or not (p_participants <@ public.active_member_ids(p_household)) then
    raise exception 'pick at least two current residents who share it' using errcode = '22023';
  end if;
  if p_payer is not null and not (p_payer = any (public.active_member_ids(p_household))) then
    raise exception 'the usual payer must be a current resident' using errcode = '22023';
  end if;
end;
$$;

-- Add (p_template null) or edit. Returns {id, proposal_id}. Who shares it changes only by proposal.
create function public.save_bill_template(p_household uuid, p_template uuid, p_name text, p_category text, p_expected bigint,
  p_cadence public.bill_cadence, p_due_day int, p_start_month date, p_payer uuid, p_participants uuid[], p_reminder_days int,
  p_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t public.bill_templates;
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_people uuid[];
  everyone boolean;
  v_payload jsonb;
  h text;
  p_id uuid;
  t_id uuid;
begin
  perform public.assert_member(p_household);
  if char_length(v_name) not between 1 and 80 then raise exception 'name the bill' using errcode = '22023'; end if;
  if public.has_id_number(v_name) then raise exception 'no ID numbers here' using errcode = '22023'; end if;
  if p_category !~ '^[a-z_]{1,40}$' then raise exception 'choose a category' using errcode = '22023'; end if;
  if p_start_month is null or p_start_month <> date_trunc('month', p_start_month)::date then
    raise exception 'start on the first of a month' using errcode = '22023';
  end if;
  perform public.check_bill_people(p_household, p_payer, p_participants);
  select array_agg(x order by x) into v_people from unnest(p_participants) x;
  everyone := v_people = public.active_member_ids(p_household);

  if p_template is null then
    if p_start_month < date_trunc('month', public.ist_today())::date then
      raise exception 'start this month or later' using errcode = '22023';
    end if;
    insert into public.bill_templates (household_id, name, category, expected_paise, cadence, due_day, start_month, payer_id,
                                       participants, reminder_days, status, created_by)
      values (p_household, v_name, p_category, p_expected, p_cadence, p_due_day, p_start_month, p_payer, v_people,
              coalesce(p_reminder_days, 3), case when everyone then 'active' else 'proposed' end::public.bill_template_status, auth.uid())
      returning id into t_id;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (p_household, auth.uid(), 'bill.created', 'bill_template', t_id, left('Recurring bill: ' || v_name, 140));
    if everyone then return jsonb_build_object('id', t_id, 'proposal_id', null); end if;
    v_payload := jsonb_build_object('template_id', t_id, 'participants', to_jsonb(v_people), 'previous_participants', null);
  else
    select * into t from public.bill_templates where id = p_template for update;
    if not found or t.household_id <> p_household then raise exception 'bill not found' using errcode = 'P0002'; end if;
    if t.status not in ('active', 'paused') then raise exception 'only an active or paused bill can be changed' using errcode = '22023'; end if;
    update public.bill_templates set name = v_name, category = p_category, expected_paise = p_expected, cadence = p_cadence,
      due_day = p_due_day, start_month = greatest(p_start_month, t.start_month), payer_id = p_payer,
      reminder_days = coalesce(p_reminder_days, 3), updated_at = now()
      where id = t.id;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (p_household, auth.uid(), 'bill.updated', 'bill_template', t.id, left('Recurring bill changed: ' || v_name, 140));
    t_id := t.id;
    if v_people = t.participants then return jsonb_build_object('id', t_id, 'proposal_id', null); end if;
    v_payload := jsonb_build_object('template_id', t_id, 'participants', to_jsonb(v_people), 'previous_participants', to_jsonb(t.participants));
  end if;

  if exists (select 1 from public.proposals where household_id = p_household and kind = 'recurring_split' and status = 'open'
             and payload->>'template_id' = t_id::text) then
    raise exception 'there is already an open proposal for who shares this bill' using errcode = '22023';
  end if;
  if p_expires_at < now() + interval '1 hour' or p_expires_at > now() + interval '30 days' then
    raise exception 'deadline must be within the next 30 days' using errcode = '22023';
  end if;
  h := public.sha256_hex(v_payload::text);
  insert into public.proposals (household_id, kind, title, description, payload, payload_hash, required_approvers, created_by, expires_at)
    values (p_household, 'recurring_split', left('Who shares: ' || v_name, 140), null, v_payload, h,
            public.active_member_ids(p_household), auth.uid(), p_expires_at)
    returning id into p_id;
  update public.bill_templates set proposal_id = p_id where id = t_id and status = 'proposed';
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'proposal.created', 'proposal', p_id, 'Recurring bill split proposed');
  perform public.respond_to_proposal(p_id, 'approve', h, null);
  return jsonb_build_object('id', t_id, 'proposal_id', p_id);
end;
$$;

create function public.apply_recurring_split(p_proposal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  t public.bill_templates;
  v_people uuid[];
begin
  select * into p from public.proposals where id = p_proposal;
  if not found or p.kind <> 'recurring_split' or p.status <> 'approved' then
    raise exception 'only an approved proposal can be applied' using errcode = '42501';
  end if;
  select * into t from public.bill_templates where id = (p.payload->>'template_id')::uuid for update;
  if not found then raise exception 'bill not found' using errcode = 'P0002'; end if;
  if (p.payload->'previous_participants' = 'null'::jsonb and t.status <> 'proposed')
     or (p.payload->'previous_participants' <> 'null'::jsonb and to_jsonb(t.participants) <> p.payload->'previous_participants') then
    raise exception 'the bill changed since this was proposed; propose again' using errcode = '22023';
  end if;
  select array_agg(x::uuid order by x::uuid) into v_people from jsonb_array_elements_text(p.payload->'participants') x;
  perform public.check_bill_people(t.household_id, null, v_people);
  update public.bill_templates set participants = v_people,
    status = case when status = 'proposed' then 'active' else status end, updated_at = now() where id = t.id;
  update public.proposals set executed_at = now() where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
    values (t.household_id, null, 'bill.split_agreed', 'proposal', p.id, 'Recurring bill split agreed by everyone', 'system');
end;
$$;

create function public.set_bill_template_status(p_template uuid, p_status public.bill_template_status)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.bill_templates;
begin
  select * into t from public.bill_templates where id = p_template for update;
  if not found or not public.is_member(t.household_id) then raise exception 'bill not found' using errcode = 'P0002'; end if;
  perform public.assert_member(t.household_id);
  if t.status = p_status then return; end if;
  if not ((t.status = 'active' and p_status in ('paused', 'ended')) or (t.status = 'paused' and p_status in ('active', 'ended'))) then
    raise exception 'cannot move a bill from % to %', t.status, p_status using errcode = '22023';
  end if;
  update public.bill_templates set status = p_status, updated_at = now() where id = t.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (t.household_id, auth.uid(), 'bill.' || p_status::text, 'bill_template', t.id, left(t.name || ': ' || p_status::text, 140));
  perform public.enqueue_event(t.household_id, 'bill.status', t.id, auth.uid(), public.active_member_ids(t.household_id),
    jsonb_build_object('status', p_status), 'bill-status:' || t.id::text || ':' || p_status::text || ':' || extract(epoch from now())::bigint::text);
end;
$$;

-- Due dates for this month and next, one reminder each, and last month's digest notice. Idempotent;
-- run when a resident opens a money screen (D-010: no scheduler yet).
create function public.refresh_bills(p_household uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := public.ist_today();
  this_month date := date_trunc('month', public.ist_today())::date;
  t public.bill_templates;
  m date;
  i record;
  last_month date := (date_trunc('month', public.ist_today()) - interval '1 month')::date;
begin
  perform public.assert_member(p_household);
  for t in select * from public.bill_templates where household_id = p_household and status = 'active' loop
    foreach m in array array[this_month, (this_month + interval '1 month')::date] loop
      if public.is_bill_month(t.cadence, t.start_month, m) then
        insert into public.bill_instances (household_id, template_id, due_date)
          values (p_household, t.id, m + (t.due_day - 1)) on conflict (template_id, due_date) do nothing;
      end if;
    end loop;
  end loop;
  for i in select bi.id, bi.due_date, bt.participants, bt.name from public.bill_instances bi
             join public.bill_templates bt on bt.id = bi.template_id
            where bi.household_id = p_household and bi.status = 'open' and bt.status = 'active'
              and bi.due_date - bt.reminder_days <= today loop
    perform public.enqueue_event(p_household, 'bill.due', i.id, null, i.participants,
      jsonb_build_object('due_date', i.due_date), 'bill:' || i.id::text);
  end loop;
  if exists (select 1 from public.expenses where household_id = p_household and date_trunc('month', expense_date)::date = last_month) then
    perform public.enqueue_event(p_household, 'digest.ready', null, null, public.active_member_ids(p_household),
      jsonb_build_object('month', last_month), 'digest:' || p_household::text || ':' || last_month::text);
  end if;
end;
$$;

create function public.skip_bill(p_instance uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.bill_instances;
begin
  select * into i from public.bill_instances where id = p_instance for update;
  if not found or not public.is_member(i.household_id) then raise exception 'bill not found' using errcode = 'P0002'; end if;
  perform public.assert_member(i.household_id);
  if i.status <> 'open' then raise exception 'this bill is already settled' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 1 and 280 then raise exception 'say why it''s skipped' using errcode = '22023'; end if;
  update public.bill_instances set status = 'skipped', skip_reason = btrim(p_reason), closed_by = auth.uid(), closed_at = now() where id = i.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (i.household_id, auth.uid(), 'bill.skipped', 'bill_instance', i.id, left('Bill skipped: ' || btrim(p_reason), 140));
end;
$$;

-- Pay a bill: posts the expense and links it in one transaction. Split between exactly the agreed people.
create function public.post_bill_expense(p_household uuid, p_payload jsonb, p_idempotency_key text, p_instance uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  existing uuid;
  i public.bill_instances;
  t public.bill_templates;
  x_id uuid;
  shared uuid[];
begin
  perform public.assert_member(p_household);
  select e.id into existing from public.expenses e join public.ledger_journals j on j.id = e.journal_id
    where j.household_id = p_household and j.idempotency_key = p_idempotency_key;
  if found then return existing; end if;
  select * into i from public.bill_instances where id = p_instance for update;
  if not found or i.household_id <> p_household then raise exception 'bill not found' using errcode = 'P0002'; end if;
  if i.status <> 'open' then raise exception 'this bill is already settled' using errcode = '22023'; end if;
  select * into t from public.bill_templates where id = i.template_id;
  x_id := public.post_expense(p_household, p_payload, p_idempotency_key);
  select array_agg(s.user_id order by s.user_id) into shared from public.expense_splits s where s.expense_id = x_id and s.share_paise > 0;
  if shared is distinct from t.participants then
    raise exception 'a recurring bill is split between the people agreed for it' using errcode = '22023';
  end if;
  update public.bill_instances set status = 'paid', expense_id = x_id, closed_by = auth.uid(), closed_at = now() where id = i.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'bill.paid', 'expense', x_id, left('Bill paid: ' || t.name, 140));
  return x_id;
end;
$$;

-- Reversing the expense reopens the bill.
create function public.expenses_reopen_bill() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.bill_instances set status = 'open', expense_id = null, closed_by = null, closed_at = null where expense_id = new.id;
  return null;
end;
$$;
create trigger expenses_reversal_reopens_bill after update of status on public.expenses
  for each row when (new.status = 'reversed' and old.status is distinct from 'reversed')
  execute function public.expenses_reopen_bill();

-- ── Deposits ────────────────────────────────────────────────────────────────
create function public.record_deposit_entry(p_household uuid, p_member uuid, p_kind public.deposit_kind, p_amount bigint,
  p_date date, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.assert_member(p_household);
  if not exists (select 1 from public.memberships where household_id = p_household and user_id = p_member) then
    raise exception 'choose someone in this household' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'enter an amount above zero' using errcode = '22023'; end if;
  if p_date is null or p_date > public.ist_today() then raise exception 'enter a date up to today' using errcode = '22023'; end if;
  if p_note is not null and (char_length(p_note) > 280 or public.has_id_number(p_note)) then
    raise exception 'keep the note short, with no ID numbers' using errcode = '22023';
  end if;
  insert into public.deposit_entries (household_id, member_id, kind, amount_paise, entry_date, note, created_by)
    values (p_household, p_member, p_kind, p_amount, p_date, nullif(btrim(p_note), ''), auth.uid())
    returning id into v_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'deposit.' || p_kind::text, 'deposit_entry', v_id, 'Deposit entry recorded');
  return v_id;
end;
$$;

create function public.reverse_deposit_entry(p_entry uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  e public.deposit_entries;
  v_id uuid;
begin
  select * into e from public.deposit_entries where id = p_entry for update;
  if not found or not public.is_member(e.household_id) then raise exception 'entry not found' using errcode = 'P0002'; end if;
  perform public.assert_member(e.household_id);
  if e.reverses_id is not null or exists (select 1 from public.deposit_entries where reverses_id = e.id) then
    raise exception 'that entry is already reversed' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 1 and 280 then raise exception 'say why' using errcode = '22023'; end if;
  insert into public.deposit_entries (household_id, member_id, kind, amount_paise, entry_date, note, reverses_id, created_by)
    values (e.household_id, e.member_id, e.kind, e.amount_paise, public.ist_today(), btrim(p_reason), e.id, auth.uid())
    returning id into v_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (e.household_id, auth.uid(), 'deposit.reversed', 'deposit_entry', e.id, 'Deposit entry reversed');
  return v_id;
end;
$$;

-- ── Monthly digest: household totals only, no per-person comparisons ─────────
create function public.monthly_digest(p_household uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  m date := date_trunc('month', p_month)::date;
  r jsonb;
begin
  perform public.assert_member(p_household);
  select jsonb_build_object(
    'month', m,
    'spent_paise', coalesce((select sum(total_paise) from public.expenses where household_id = p_household and status = 'posted'
                             and date_trunc('month', expense_date)::date = m), 0),
    'expense_count', (select count(*) from public.expenses where household_id = p_household and status = 'posted'
                      and date_trunc('month', expense_date)::date = m),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', c, 'paise', s) order by s desc)
                             from (select category c, sum(total_paise) s from public.expenses where household_id = p_household
                                   and status = 'posted' and date_trunc('month', expense_date)::date = m group by category) x), '[]'),
    'cashback_paise', coalesce((select sum(c.credited_paise) from public.cashback_rewards c join public.expenses e on e.id = c.expense_id
                                where e.household_id = p_household and e.status = 'posted'
                                  and date_trunc('month', e.expense_date)::date = m), 0),
    'budgets_over', (select count(*) from public.budget_vs_actual(p_household, m) b where b.budget_paise is not null and b.spent_paise >= b.budget_paise),
    'budgets_near', (select count(*) from public.budget_vs_actual(p_household, m) b where b.budget_paise is not null
                     and b.spent_paise * 100 >= b.budget_paise * 80 and b.spent_paise < b.budget_paise),
    'bills_paid', (select count(*) from public.bill_instances where household_id = p_household and status = 'paid'
                   and date_trunc('month', due_date)::date = m),
    'bills_open', (select count(*) from public.bill_instances where household_id = p_household and status = 'open' and due_date < public.ist_today()),
    'open_proposals', (select count(*) from public.proposals where household_id = p_household and status = 'open'),
    'payments_to_confirm', (select count(*) from public.settlements where household_id = p_household and status = 'recorded')
  ) into r;
  return r;
end;
$$;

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
  if p_kind = 'house_rules' then
    raise exception 'house rules are proposed from the house rules page' using errcode = '22023';
  end if;
  if p_kind = 'asset_change' then
    raise exception 'asset changes are proposed from the asset page' using errcode = '22023';
  end if;
  if p_kind = 'membership_exit' then
    raise exception 'moving out is started by the person leaving, from their profile' using errcode = '22023';
  end if;
  if p_kind = 'recurring_split' then
    raise exception 'who shares a recurring bill is proposed from the bills page' using errcode = '22023';
  end if;
  if p_kind = 'budget_commitment' then
    raise exception 'agreed budgets are proposed from the budgets page' using errcode = '22023';
  end if;
  members := public.active_member_ids(p_household);
  required := coalesce(p_required, members);
  if p_kind in ('recurring_split', 'membership_add', 'membership_exit', 'budget_commitment')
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
  elsif new.kind = 'house_rules' and new.status = 'approved' then
    perform public.apply_house_rules(new.id);
  elsif new.kind = 'asset_change' and new.status = 'approved' then
    perform public.apply_asset_change(new.id);
  elsif new.kind = 'budget_commitment' and new.status = 'approved' then
    perform public.apply_budget_commitment(new.id);
  elsif new.kind = 'recurring_split' then
    if new.status = 'approved' then
      perform public.apply_recurring_split(new.id);
    elsif new.status in ('rejected', 'expired', 'withdrawn') then
      update public.bill_templates set status = 'ended', updated_at = now()
        where proposal_id = new.id and status = 'proposed';
    end if;
  elsif new.kind = 'membership_exit' then
    if new.status = 'approved' then
      perform public.apply_exit_agreement(new.id);
    elsif new.status in ('rejected', 'expired', 'withdrawn') then
      update public.exit_cases set proposal_id = null, updated_at = now() where proposal_id = new.id;
    end if;
  end if;
  return null;
end;
$$;

create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' when 'repair' then 'repairs' when 'poll' then 'decisions' when 'budget' then 'finance' when 'bill' then 'finance' when 'digest' then 'finance' else 'system' end,
    case when p_type = 'repair.urgent' then 'urgent' else 'normal' end::public.notification_priority,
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
      when 'repair.urgent' then 'Urgent repair reported'
      when 'repair.created' then 'Repair reported'
      when 'repair.resolved' then 'Repair marked fixed'
      when 'poll.created' then 'New poll'
      when 'poll.closed' then 'Poll closed'
      when 'budget.near' then 'Budget at 80%'
      when 'budget.over' then 'Budget used up'
      when 'bill.due' then 'A bill is due soon'
      when 'bill.status' then 'A recurring bill changed'
      when 'digest.ready' then 'Last month in one page'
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
      when 'repair.urgent' then 'An urgent household repair was reported.'
      when 'repair.created' then 'A household repair was reported.'
      when 'repair.resolved' then 'A household repair was marked fixed.'
      when 'poll.created' then 'There''s a new household poll. Voting is optional.'
      when 'poll.closed' then 'A household poll closed.'
      when 'budget.near' then 'A household budget is at 80% this month.'
      when 'budget.over' then 'A household budget is used up this month.'
      when 'bill.due' then 'A household bill is due soon.'
      when 'bill.status' then 'A recurring household bill was paused, resumed or ended.'
      when 'digest.ready' then 'Last month''s household summary is ready.'
      else 'Something changed in OOO.' end,
    case
      when p_type like 'guest.%' then '/household/guests/' || p_entity::text
      when p_type like 'proposal.%' then '/household/decisions/' || p_entity::text
      when p_type like 'settlement.%' then '/finance/settlements'
      when p_type like 'budget.%' then '/finance/budgets'
      when p_type like 'bill.%' then '/finance/bills'
      when p_type = 'digest.ready' then '/finance/digest?month=' || left(coalesce(p_payload->>'month', ''), 7)
      when p_type like 'poll.%' then '/household/polls/' || p_entity::text
      when p_type like 'repair.%' then '/household/issues/' || p_entity::text
      when p_type like 'service.%' and p_payload->>'provider_id' is not null then '/household/staff/' || (p_payload->>'provider_id')
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;

-- ── RLS: residents read; writes only through the functions above ────────────
alter table public.bill_templates enable row level security;
alter table public.bill_instances enable row level security;
alter table public.deposit_entries enable row level security;
create policy bill_templates_select on public.bill_templates for select to authenticated using (public.is_member(household_id));
create policy bill_instances_select on public.bill_instances for select to authenticated using (public.is_member(household_id));
create policy deposit_entries_select on public.deposit_entries for select to authenticated
  using (public.is_member(household_id) or (member_id = auth.uid() and public.was_member(household_id)));

revoke all on public.bill_templates, public.bill_instances, public.deposit_entries from public, anon, authenticated;
grant select on public.bill_templates, public.bill_instances, public.deposit_entries to authenticated;

revoke execute on function
  public.ist_today(),
  public.is_bill_month(public.bill_cadence, date, date),
  public.check_bill_people(uuid, uuid, uuid[]),
  public.save_bill_template(uuid, uuid, text, text, bigint, public.bill_cadence, int, date, uuid, uuid[], int, timestamptz),
  public.apply_recurring_split(uuid),
  public.set_bill_template_status(uuid, public.bill_template_status),
  public.refresh_bills(uuid),
  public.skip_bill(uuid, text),
  public.post_bill_expense(uuid, jsonb, text, uuid),
  public.expenses_reopen_bill(),
  public.record_deposit_entry(uuid, uuid, public.deposit_kind, bigint, date, text),
  public.reverse_deposit_entry(uuid, text),
  public.monthly_digest(uuid, date),
  public.proposals_after_status(),
  public.notification_meta(text, uuid, jsonb)
  from public, anon, authenticated, service_role;
revoke execute on function public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[]) from public, anon;
grant execute on function
  public.save_bill_template(uuid, uuid, text, text, bigint, public.bill_cadence, int, date, uuid, uuid[], int, timestamptz),
  public.set_bill_template_status(uuid, public.bill_template_status),
  public.refresh_bills(uuid),
  public.skip_bill(uuid, text),
  public.post_bill_expense(uuid, jsonb, text, uuid),
  public.record_deposit_entry(uuid, uuid, public.deposit_kind, bigint, date, text),
  public.reverse_deposit_entry(uuid, text),
  public.monthly_digest(uuid, date),
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[])
  to authenticated;
