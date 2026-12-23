-- Migration 0054 (D-082): tell housemates about changes that affect them.
-- Until now a new shared expense, a cancelled dinner or a moved calendar event reached nobody.
-- Triggers sit on the tables, so every way in (forms, the Intern, linked flows) is covered in the same
-- transaction. The person who made the change is never told (rule 2); changes with no signed-in person
-- (jobs, maintenance) are silent here. Proposals already announce rent, splits, rules, membership and
-- move-out dates, so those are not repeated. Grocery list edits stay silent (FSD-CART-01-AC4).

create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' when 'repair' then 'repairs' when 'poll' then 'decisions' when 'budget' then 'finance' when 'bill' then 'finance' when 'digest' then 'finance' when 'pantry' then 'kitchen' when 'meal' then 'kitchen' when 'rent' then 'finance' when 'asset' then 'repairs' when 'expense' then 'finance' when 'cashback' then 'finance' when 'deposit' then 'finance' when 'calendar' then 'calendar' else 'system' end,
    case when p_type = 'repair.urgent' then 'urgent' when p_type in ('pantry.expiring', 'repair.reminder', 'meal.cutoff_reminder', 'meal.plan_published', 'meal.late_change', 'asset.warranty_expiring', 'service.added', 'repair.taken') then 'low' else 'normal' end::public.notification_priority,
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
      when 'repair.reminder' then 'A repair you offered to handle is still open'
      when 'poll.created' then 'New poll'
      when 'poll.closed' then 'Poll closed'
      when 'proposal.vote_reminder' then 'A decision closes in 24 hours'
      when 'poll.closing' then 'A poll closes in 24 hours'
      when 'rent.due' then case when (p_payload->>'today')::boolean then 'Rent is due today' else 'Rent is due in 3 days' end
      when 'meal.cutoff_reminder' then 'A meal plan closes soon'
      when 'meal.plan_published' then 'This week''s menu is up'
      when 'meal.late_change' then 'A meal changed after its cut-off'
      when 'settlement.month_ready' then 'Last month''s statement is ready'
      when 'asset.warranty_expiring' then 'A warranty ends in 30 days'
      when 'budget.near' then 'Budget at 80%'
      when 'budget.over' then 'Budget used up'
      when 'bill.due' then 'A bill is due soon'
      when 'bill.status' then 'A recurring bill changed'
      when 'digest.ready' then 'Last month in one page'
      when 'pantry.expiring' then 'Something in the pantry needs using soon'
      when 'expense.added' then 'New shared expense'
      when 'expense.corrected' then 'Shared expense corrected'
      when 'expense.reversed' then 'Shared expense reversed'
      when 'rent.paid' then 'Rent paid to the landlord'
      when 'rent.reversed' then 'Rent payment undone'
      when 'cashback.credited' then 'Cashback on a shared expense'
      when 'cashback.reversed' then 'Cashback reversed'
      when 'settlement.withdrawn' then 'A payment was withdrawn'
      when 'deposit.recorded' then 'Deposit entry added'
      when 'deposit.reversed' then 'Deposit entry reversed'
      when 'bill.added' then 'New recurring bill'
      when 'bill.changed' then 'Recurring bill changed'
      when 'bill.skipped' then 'Bill skipped'
      when 'budget.changed' then 'Budget changed'
      when 'calendar.added' then 'New on the calendar'
      when 'calendar.updated' then 'Calendar event changed'
      when 'calendar.cancelled' then 'Calendar event cancelled'
      when 'meal.cancelled' then 'Meal cancelled'
      when 'meal.restored' then 'Meal back on'
      when 'repair.taken' then 'Someone is handling a repair'
      when 'repair.stepped_back' then 'A repair needs someone'
      when 'repair.reopened' then 'Repair reopened'
      when 'repair.wont_fix' then 'Repair won''t be fixed'
      when 'service.added' then 'Household help added'
      when 'service.status' then 'Household help changed'
      when 'poll.cancelled' then 'Poll cancelled'
      when 'member.joined' then 'A resident joined'
      when 'member.left' then 'A resident moved out'
      when 'exit.withdrawn' then 'Move-out called off'
      when 'exit.settled' then 'Move-out settled'
      when 'document.shared' then 'Document shared with you'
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
      when 'repair.reminder' then 'A household repair you offered to handle is still open.'
      when 'poll.created' then 'There''s a new household poll. Voting is optional.'
      when 'poll.closed' then 'A household poll closed.'
      when 'proposal.vote_reminder' then 'A household decision you haven''t answered closes in 24 hours.'
      when 'poll.closing' then 'A household poll closes in 24 hours. Voting is optional.'
      when 'rent.due' then 'Rent reminder from OOO.'
      when 'meal.cutoff_reminder' then 'Meal plan closes soon. Opting out needs no reason.'
      when 'meal.plan_published' then 'This week''s menu is up.'
      when 'meal.late_change' then 'A meal''s numbers changed after the cut-off.'
      when 'settlement.month_ready' then 'Your monthly statement is ready.'
      when 'asset.warranty_expiring' then 'A warranty on something you own ends in 30 days.'
      when 'budget.near' then 'A household budget is at 80% this month.'
      when 'budget.over' then 'A household budget is used up this month.'
      when 'bill.due' then 'A household bill is due soon.'
      when 'bill.status' then 'A recurring household bill was paused, resumed or ended.'
      when 'digest.ready' then 'Last month''s household summary is ready.'
      when 'pantry.expiring' then 'Something in the pantry should be used soon.'
      when 'expense.added' then 'New shared expense added.'
      when 'expense.corrected' then 'A shared expense was corrected.'
      when 'expense.reversed' then 'A shared expense was reversed.'
      when 'rent.paid' then 'This month''s rent was paid. Your share is on the books.'
      when 'rent.reversed' then 'A rent payment was undone.'
      when 'cashback.credited' then 'A shared expense got cheaper.'
      when 'cashback.reversed' then 'Cashback on a shared expense was reversed.'
      when 'settlement.withdrawn' then 'A payment recorded to you was withdrawn.'
      when 'deposit.recorded' then 'A deposit entry was added.'
      when 'deposit.reversed' then 'A deposit entry was reversed.'
      when 'bill.added' then 'A recurring bill was added.'
      when 'bill.changed' then 'A recurring bill was changed.'
      when 'bill.skipped' then 'A household bill was skipped.'
      when 'budget.changed' then 'A household budget was changed.'
      when 'calendar.added' then 'Something new is on the household calendar.'
      when 'calendar.updated' then 'A household calendar event changed.'
      when 'calendar.cancelled' then 'A household calendar event was cancelled.'
      when 'meal.cancelled' then 'A household meal was cancelled.'
      when 'meal.restored' then 'A cancelled household meal is back on.'
      when 'repair.taken' then 'Someone is handling a household repair.'
      when 'repair.stepped_back' then 'A household repair needs someone to handle it.'
      when 'repair.reopened' then 'A household repair was reopened.'
      when 'repair.wont_fix' then 'A household repair was closed without a fix.'
      when 'service.added' then 'Household help was added.'
      when 'service.status' then 'Household help was paused, resumed or ended.'
      when 'poll.cancelled' then 'A household poll was cancelled.'
      when 'member.joined' then 'Someone joined the household.'
      when 'member.left' then 'Someone has moved out of the household.'
      when 'exit.withdrawn' then 'A move-out was called off.'
      when 'exit.settled' then 'A move-out''s final settlement is done.'
      when 'document.shared' then 'A household document was shared with you.'
      else 'Something changed in OOO.' end,
    case
      when p_type like 'rent.%' then '/finance/rent'
      when p_type like 'asset.%' then '/household/assets/' || p_entity::text
      when p_type = 'settlement.month_ready' then '/finance/statements/' || left(coalesce(p_payload->>'month', ''), 7)
      when p_type like 'meal.%' and p_payload ? 'date' then '/household/meals?week=' || (p_payload->>'date')
      when p_type like 'meal.%' then '/household/meals'
      when p_type like 'guest.%' then '/household/guests/' || p_entity::text
      when p_type like 'proposal.%' then '/household/decisions/' || p_entity::text
      when p_type like 'settlement.%' then '/finance/settlements'
      when p_type like 'budget.%' then '/finance/budgets'
      when p_type like 'bill.%' then '/finance/bills'
      when p_type = 'digest.ready' then '/finance/digest?month=' || left(coalesce(p_payload->>'month', ''), 7)
      when p_type like 'poll.%' then '/household/polls/' || p_entity::text
      when p_type like 'repair.%' then '/household/issues/' || p_entity::text
      when p_type like 'pantry.%' then '/household/pantry'
      when p_type like 'service.%' and p_payload->>'provider_id' is not null then '/household/staff/' || (p_payload->>'provider_id')
      when p_type like 'expense.%' or p_type like 'cashback.%' then '/finance/expenses/' || p_entity::text
      when p_type like 'deposit.%' then '/finance/deposits'
      when p_type like 'calendar.%' then '/household/calendar'
      when p_type like 'member.%' then '/household/residents'
      when p_type like 'exit.%' then '/household/exit/' || p_entity::text
      when p_type like 'document.%' then '/household/vault/' || p_entity::text
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;

-- Buzzes the phone now; everything else waits for the evening summary. Mirrored in src/domain/notifications/push.ts.
create or replace function public.push_essential(p_type text) returns boolean
language sql immutable set search_path = '' as $$
  select p_type in ('guest.created', 'guest.updated', 'guest.cancelled', 'service.absence',
    'service.absence_cancelled', 'settlement.recorded', 'settlement.disputed', 'bill.due',
    'proposal.created', 'poll.created', 'repair.urgent', 'push.test',
    'expense.added', 'expense.corrected', 'expense.reversed', 'service.paid', 'rent.paid', 'rent.reversed',
    'settlement.withdrawn', 'deposit.recorded', 'deposit.reversed',
    'calendar.added', 'calendar.updated', 'calendar.cancelled', 'meal.cancelled', 'meal.restored',
    'service.status', 'member.joined', 'member.left');
$$;

-- Internal: one notice from the signed-in resident to the others in the list. Each call is one real change.
create function public.tell_housemates(p_household uuid, p_type text, p_entity uuid, p_people uuid[], p_payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare people uuid[] := array(select distinct x from unnest(p_people) x where x is not null and x <> auth.uid());
begin
  if auth.uid() is null or cardinality(people) = 0 then return; end if;
  perform public.enqueue_event(p_household, p_type, p_entity, auth.uid(), people, p_payload, p_type || ':' || gen_random_uuid()::text);
end;
$$;

-- ── Money ────────────────────────────────────────────────────────────────────
create function public.notice_expense_people(p_expense uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select array(select user_id from public.expense_payers where expense_id = p_expense
               union select user_id from public.expense_splits where expense_id = p_expense and share_paise > 0);
$$;

-- Runs at commit, when the payers, shares and any links are in place.
create function public.notice_expense() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  x public.expenses;
  facts jsonb;
begin
  select * into x from public.expenses where id = new.id;
  if not found then return null; end if;
  facts := jsonb_build_object('title', x.title, 'total_paise', x.total_paise,
    'shares', (select coalesce(jsonb_object_agg(user_id, share_paise), '{}') from public.expense_splits where expense_id = x.id));
  if tg_op = 'INSERT' then
    if x.status <> 'posted' or exists (select 1 from public.service_payments where expense_id = x.id) then return null; end if; -- service.paid covers it
    if x.replaces_expense_id is not null then
      perform public.tell_housemates(x.household_id, 'expense.corrected', x.id,
        public.notice_expense_people(x.id) || public.notice_expense_people(x.replaces_expense_id), facts);
    else
      perform public.tell_housemates(x.household_id, 'expense.added', x.id, public.notice_expense_people(x.id), facts);
    end if;
  elsif x.replaced_by_expense_id is null then
    perform public.tell_housemates(x.household_id, 'expense.reversed', x.id, public.notice_expense_people(x.id), facts);
  end if;
  return null;
end;
$$;
create constraint trigger expenses_notice_added after insert on public.expenses
  deferrable initially deferred for each row execute function public.notice_expense();
create constraint trigger expenses_notice_reversed after update of status on public.expenses
  deferrable initially deferred for each row when (old.status = 'posted' and new.status = 'reversed')
  execute function public.notice_expense();

-- Only when one person pays the whole rent does it land on anyone else's balance.
create function public.notice_rent_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c public.rent_charges;
begin
  select * into c from public.rent_charges where id = new.charge_id;
  if c.payment_mode <> 'single_payer' then return null; end if;
  perform public.tell_housemates(new.household_id, case when tg_op = 'INSERT' then 'rent.paid' else 'rent.reversed' end, new.id,
    array(select user_id from public.rent_charge_shares where charge_id = c.id and amount_paise > 0),
    jsonb_build_object('month', c.month, 'amount_paise', new.amount_paise,
      'shares', (select coalesce(jsonb_object_agg(user_id, amount_paise), '{}') from public.rent_charge_shares where charge_id = c.id)));
  return null;
end;
$$;
create trigger rent_payments_notice after insert on public.rent_payments
  for each row execute function public.notice_rent_payment();
create trigger rent_payments_notice_reversed after update of reversed_at on public.rent_payments
  for each row when (old.reversed_at is null and new.reversed_at is not null) execute function public.notice_rent_payment();

create function public.notice_cashback() returns trigger
language plpgsql security definer set search_path = '' as $$
declare x public.expenses;
begin
  select e.* into x from public.expenses e join public.cashback_rewards r on r.expense_id = e.id where r.id = new.reward_id;
  perform public.tell_housemates(new.household_id, case when new.delta_paise > 0 then 'cashback.credited' else 'cashback.reversed' end,
    x.id, public.notice_expense_people(x.id), jsonb_build_object('title', x.title, 'amount_paise', abs(new.delta_paise)));
  return null;
end;
$$;
create trigger cashback_events_notice after insert on public.cashback_events
  for each row execute function public.notice_cashback();

create function public.notice_settlement_withdrawn() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.tell_housemates(new.household_id, 'settlement.withdrawn', new.id, array[new.to_user],
    jsonb_build_object('amount_paise', new.amount_paise));
  return null;
end;
$$;
create trigger settlements_notice_withdrawn after update of status on public.settlements
  for each row when (old.status <> 'cancelled' and new.status = 'cancelled') execute function public.notice_settlement_withdrawn();

create function public.notice_deposit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.tell_housemates(new.household_id, case when new.reverses_id is null then 'deposit.recorded' else 'deposit.reversed' end,
    new.id, public.active_member_ids(new.household_id),
    jsonb_build_object('kind', new.kind, 'member_id', new.member_id, 'amount_paise', new.amount_paise));
  return null;
end;
$$;
create trigger deposit_entries_notice after insert on public.deposit_entries
  for each row execute function public.notice_deposit();

create function public.notice_bill() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t public.bill_templates;
begin
  if tg_table_name = 'bill_instances' then
    select * into t from public.bill_templates where id = new.template_id;
    perform public.tell_housemates(new.household_id, 'bill.skipped', t.id, t.participants, jsonb_build_object('name', t.name, 'due_date', new.due_date));
  elsif new.status <> 'proposed' then -- a proposed bill is announced by its proposal
    perform public.tell_housemates(new.household_id, case when tg_op = 'INSERT' then 'bill.added' else 'bill.changed' end, new.id,
      new.participants, jsonb_build_object('name', new.name, 'amount_paise', new.expected_paise, 'due_day', new.due_day));
  end if;
  return null;
end;
$$;
create trigger bill_templates_notice after insert on public.bill_templates
  for each row execute function public.notice_bill();
create trigger bill_templates_notice_changed after update on public.bill_templates
  for each row when ((old.name, old.expected_paise, old.cadence, old.due_day, old.start_month, old.payer_id)
    is distinct from (new.name, new.expected_paise, new.cadence, new.due_day, new.start_month, new.payer_id))
  execute function public.notice_bill();
create trigger bill_instances_notice_skipped after update of status on public.bill_instances
  for each row when (old.status = 'open' and new.status = 'skipped') execute function public.notice_bill();

-- Agreed budgets are announced by their proposal.
create function public.notice_budget() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b public.budgets := case when tg_op = 'DELETE' then old else new end;
begin
  if b.committed then return null; end if;
  if tg_op = 'UPDATE' and new.amount_paise = old.amount_paise then return null; end if;
  if not exists (select 1 from public.households where id = b.household_id) then return null; end if; -- the household itself is going
  perform public.tell_housemates(b.household_id, 'budget.changed', null, public.active_member_ids(b.household_id),
    jsonb_build_object('category', b.category, 'amount_paise', case when tg_op = 'DELETE' then null else b.amount_paise end));
  return null;
end;
$$;
create trigger budgets_notice after insert or update or delete on public.budgets
  for each row execute function public.notice_budget();

-- ── The house ────────────────────────────────────────────────────────────────
create function public.notice_calendar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_type text := 'calendar.added';
begin
  if tg_op = 'UPDATE' then
    if old.cancelled_at is null and new.cancelled_at is not null then v_type := 'calendar.cancelled';
    elsif (old.title, old.all_day, old.starts_at, old.ends_at, old.location_note)
          is distinct from (new.title, new.all_day, new.starts_at, new.ends_at, new.location_note) then v_type := 'calendar.updated';
    else return null; end if;
  end if;
  perform public.tell_housemates(new.household_id, v_type, new.id, public.active_member_ids(new.household_id),
    jsonb_build_object('title', new.title, 'starts_at', new.starts_at, 'all_day', new.all_day));
  return null;
end;
$$;
create trigger calendar_events_notice after insert or update on public.calendar_events
  for each row execute function public.notice_calendar();

create function public.notice_meal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare was timestamptz := case when tg_op = 'UPDATE' then old.cancelled_at end;
begin
  if (was is null) = (new.cancelled_at is null) then return null; end if;
  perform public.tell_housemates(new.household_id, case when new.cancelled_at is null then 'meal.restored' else 'meal.cancelled' end,
    new.id, public.active_member_ids(new.household_id), jsonb_build_object('date', new.slot_date, 'meal', new.meal));
  return null;
end;
$$;
create trigger meal_slots_notice after insert or update on public.meal_slots
  for each row execute function public.notice_meal();

create function public.notice_repair() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_type text;
begin
  v_type := case
    when old.status = 'resolved' and new.status = 'open' then 'repair.reopened'
    when old.status <> 'wont_fix' and new.status = 'wont_fix' then 'repair.wont_fix'
    when old.volunteer_id is null and new.volunteer_id is not null then 'repair.taken'
    when old.volunteer_id is not null and new.volunteer_id is null and new.status in ('open', 'in_progress') then 'repair.stepped_back' end;
  if v_type is not null then
    perform public.tell_housemates(new.household_id, v_type, new.id, public.active_member_ids(new.household_id),
      jsonb_build_object('title', new.title));
  end if;
  return null;
end;
$$;
create trigger repair_issues_notice after update on public.repair_issues
  for each row execute function public.notice_repair();

-- The role only: staff names never travel in a notice.
create function public.notice_provider() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status = old.status then return null; end if;
  perform public.tell_housemates(new.household_id, case when tg_op = 'INSERT' then 'service.added' else 'service.status' end, new.id,
    public.active_member_ids(new.household_id), jsonb_build_object('provider_id', new.id, 'role', new.role, 'status', new.status));
  return null;
end;
$$;
create trigger service_providers_notice after insert or update of status on public.service_providers
  for each row execute function public.notice_provider();

create function public.notice_poll_cancelled() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.tell_housemates(new.household_id, 'poll.cancelled', new.id, new.eligible, jsonb_build_object('question', new.question));
  return null;
end;
$$;
create trigger polls_notice_cancelled after update of status on public.polls
  for each row when (old.status <> 'cancelled' and new.status = 'cancelled') execute function public.notice_poll_cancelled();

-- ── People and documents ─────────────────────────────────────────────────────
create function public.notice_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status = 'left') then
    perform public.tell_housemates(new.household_id, 'member.joined', null, public.active_member_ids(new.household_id),
      jsonb_build_object('member_id', new.user_id));
  elsif tg_op = 'UPDATE' and new.status = 'left' and old.status <> 'left' then
    perform public.tell_housemates(new.household_id, 'member.left', null, public.active_member_ids(new.household_id),
      jsonb_build_object('member_id', new.user_id));
  end if;
  return null;
end;
$$;
create trigger memberships_notice after insert or update of status on public.memberships
  for each row execute function public.notice_member();

-- Before the date is agreed, the withdrawn proposal already says so.
create function public.notice_exit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.tell_housemates(new.household_id, 'exit.' || new.status::text, new.id, public.active_member_ids(new.household_id),
    jsonb_build_object('member_id', new.leaving_member));
  return null;
end;
$$;
create trigger exit_cases_notice after update of status on public.exit_cases
  for each row when ((old.status = 'agreed' and new.status = 'withdrawn') or (old.status <> 'settled' and new.status = 'settled'))
  execute function public.notice_exit();

-- Tells only people who couldn't open it before. No title: the document may be made private again later.
create function public.notice_document_audience(d public.documents) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select case when d.current_version = 0 or d.archived_at is not null then '{}'::uuid[]
              when d.scope = 'household' then public.active_member_ids(d.household_id)
              when d.scope = 'members' then d.member_ids else '{}'::uuid[] end;
$$;
create function public.notice_document() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.archived_at is not null then return null; end if; -- restoring isn't sharing
  perform public.tell_housemates(new.household_id, 'document.shared', new.id,
    array(select unnest(public.notice_document_audience(new)) except select unnest(public.notice_document_audience(old))), '{}');
  return null;
end;
$$;
create trigger documents_notice after update on public.documents
  for each row when ((old.scope, old.member_ids, old.current_version) is distinct from (new.scope, new.member_ids, new.current_version))
  execute function public.notice_document();

-- Grants (D-009): all internal.
revoke all on function
  public.tell_housemates(uuid, text, uuid, uuid[], jsonb),
  public.notice_expense_people(uuid), public.notice_expense(), public.notice_rent_payment(), public.notice_cashback(),
  public.notice_settlement_withdrawn(), public.notice_deposit(), public.notice_bill(), public.notice_budget(),
  public.notice_calendar(), public.notice_meal(), public.notice_repair(), public.notice_provider(),
  public.notice_poll_cancelled(), public.notice_member(), public.notice_exit(),
  public.notice_document_audience(public.documents), public.notice_document()
from public, anon, authenticated;
