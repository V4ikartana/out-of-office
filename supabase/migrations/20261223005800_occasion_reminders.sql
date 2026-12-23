-- Migration 0058 (D-087): reminders for days off, festivals and birthdays.
-- Each goes out once, inside a window after its time. A day off added late skips what it missed instead of
-- sending it all at once. A birthday's reminders never reach the person whose birthday it is, bar their own.

create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' when 'repair' then 'repairs' when 'poll' then 'decisions' when 'budget' then 'finance' when 'bill' then 'finance' when 'digest' then 'finance' when 'pantry' then 'kitchen' when 'meal' then 'kitchen' when 'rent' then 'finance' when 'asset' then 'repairs' when 'expense' then 'finance' when 'cashback' then 'finance' when 'deposit' then 'finance' when 'calendar' then 'calendar' when 'occasion' then 'occasions' when 'birthday' then 'occasions' else 'system' end,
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
      when 'occasion.bridge' then 'Take ' || coalesce(p_payload->>'leave', 'a few') || case when p_payload->>'leave' = '1' then ' day' else ' days' end || ' off and get ' || coalesce(p_payload->>'days', 'more') || ' in a row'
      when 'occasion.soon' then case when (p_payload->>'off')::boolean then coalesce(p_payload->>'weekday', 'A day') || ' is off' else 'A festival is coming up' end
      when 'occasion.today' then 'No office today'
      when 'occasion.wish' then 'A wish from a flatmate'
      when 'occasion.idea' then 'New idea for a day off'
      when 'birthday.soon' then 'A birthday is coming up'
      when 'birthday.today' then 'There''s a birthday today'
      when 'birthday.yours' then 'Happy birthday'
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
      when 'occasion.bridge' then 'Take ' || coalesce(p_payload->>'leave', 'a few') || case when p_payload->>'leave' = '1' then ' day' else ' days' end || ' off and get ' || coalesce(p_payload->>'days', 'more') || ' in a row.'
      when 'occasion.soon' then case when (p_payload->>'off')::boolean then coalesce(p_payload->>'weekday', 'A day') || ' is off.' else 'A festival is coming up.' end
        || case when (p_payload->>'quiet')::boolean then '' else ' Any plans?' end
      when 'occasion.today' then 'No office today.'
      when 'occasion.wish' then 'A flatmate sent you a festival wish.'
      when 'occasion.idea' then 'Someone has an idea for a day off.'
      when 'birthday.soon' then 'A birthday is coming up.'
      when 'birthday.today' then 'There''s a birthday today.'
      when 'birthday.yours' then 'Happy birthday.'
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
      when p_type like 'occasion.%' then '/household/days-off/' || p_entity::text
      when p_type like 'birthday.%' then '/household/birthdays/' || p_entity::text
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
    'service.status', 'member.joined', 'member.left',
    'occasion.bridge', 'occasion.soon', 'occasion.today', 'occasion.wish',
    'birthday.soon', 'birthday.today', 'birthday.yours');
$$;

-- ── Long weekends ────────────────────────────────────────────────────────────
create function public.is_day_off(p_household uuid, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select extract(isodow from p_day) >= 6 or exists (select 1 from public.holidays h
    where h.household_id = p_household and h.office_closed and p_day between h.first_day and h.last_day);
$$;

-- Walks to the last day off in one direction.
create function public.day_off_reach(p_household uuid, p_from date, p_step int) returns date
language plpgsql stable security definer set search_path = '' as $$
declare d date := p_from;
begin
  while public.is_day_off(p_household, d + p_step) loop d := d + p_step; end loop;
  return d;
end;
$$;

-- The best 1 to 3 days of leave around a run of days off. Mirrors bestBridge in src/domain/occasions; a db test compares them.
create function public.holiday_bridge(p_household uuid, p_first date, p_last date)
returns table (leave int, days int, from_day date, to_day date)
language plpgsql stable security definer set search_path = '' as $$
declare
  base_from date := public.day_off_reach(p_household, p_first, -1);
  base_to date := public.day_off_reach(p_household, p_last, 1);
  a date;
  z date;
  gain int := 1;
begin
  for n in 1..3 loop
    for before in reverse n..0 loop
      a := base_from;
      z := base_to;
      for i in 1..before loop a := public.day_off_reach(p_household, a - 1, -1); end loop;
      for i in 1..(n - before) loop z := public.day_off_reach(p_household, z + 1, 1); end loop;
      if (z - a) - (base_to - base_from) - n > gain then
        gain := (z - a) - (base_to - base_from) - n;
        leave := n; days := z - a + 1; from_day := a; to_day := z;
      end if;
    end loop;
  end loop;
  if gain > 1 then return next; end if;
end;
$$;

-- ── The tick ─────────────────────────────────────────────────────────────────
create function public.occasions_tick(p_household uuid, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare
  today date := (p_now at time zone 'Asia/Kolkata')::date;
  clock time := (p_now at time zone 'Asia/Kolkata')::time;
  everyone uuid[] := public.active_member_ids(p_household);
  quiet constant text[] := array['goodfriday', 'shivratri', 'gandhi']; -- as in src/domain/occasions/looks.ts
  h public.holidays;
  g record;
  r record;
begin
  if clock >= '10:00' and clock < '13:00' then
    -- Three weeks ahead, only when a little leave makes a long break. Two holidays in one break share a reminder.
    for h in select * from public.holidays where household_id = p_household and office_closed and first_day = today + 21 loop
      select * into g from public.holiday_bridge(p_household, h.first_day, h.last_day);
      if found then
        perform public.enqueue_event(p_household, 'occasion.bridge', h.id, null, everyone,
          jsonb_build_object('name', h.name, 'leave', g.leave, 'days', g.days, 'from', g.from_day, 'to', g.to_day),
          'occasion.bridge:' || g.from_day::text || ':' || g.to_day::text);
      end if;
    end loop;
    for h in select * from public.holidays where household_id = p_household and first_day = today + 3 loop
      perform public.enqueue_event(p_household, 'occasion.soon', h.id, null, everyone,
        jsonb_build_object('name', h.name, 'date', h.first_day, 'weekday', to_char(h.first_day, 'FMDay'),
          'off', h.office_closed and extract(isodow from h.first_day) < 6, 'quiet', h.look = any (quiet)),
        'occasion.soon:' || h.id::text || ':' || h.first_day::text);
    end loop;
    for r in select b.user_id, today + 7 as on_day from public.birthdays b where b.household_id = p_household
             and b.user_id = any (everyone) and public.next_birthday(b.month, b.day, today) = today + 7 loop
      perform public.enqueue_event(p_household, 'birthday.soon', r.user_id, null, array_remove(everyone, r.user_id),
        jsonb_build_object('person_id', r.user_id, 'date', r.on_day), 'birthday.soon:' || r.user_id::text || ':' || r.on_day::text);
    end loop;
  end if;
  if clock >= '08:00' and clock < '11:00' then
    -- The first office day the holiday covers.
    for h in select * from public.holidays x where x.household_id = p_household and x.office_closed
             and today between x.first_day and x.last_day and extract(isodow from today) < 6
             and not exists (select 1 from generate_series(x.first_day, today - 1, interval '1 day') d where extract(isodow from d) < 6) loop
      perform public.enqueue_event(p_household, 'occasion.today', h.id, null, everyone,
        jsonb_build_object('name', h.name, 'quiet', h.look = any (quiet)), 'occasion.today:' || h.id::text || ':' || h.first_day::text);
    end loop;
    for r in select b.user_id from public.birthdays b where b.household_id = p_household
             and b.user_id = any (everyone) and public.next_birthday(b.month, b.day, today) = today loop
      perform public.enqueue_event(p_household, 'birthday.yours', r.user_id, null, array[r.user_id],
        jsonb_build_object('person_id', r.user_id), 'birthday.yours:' || r.user_id::text || ':' || today::text);
      perform public.enqueue_event(p_household, 'birthday.today', r.user_id, null, array_remove(everyone, r.user_id),
        jsonb_build_object('person_id', r.user_id), 'birthday.today:' || r.user_id::text || ':' || today::text);
    end loop;
  end if;
  -- A birthday's planning space goes 30 days after it.
  delete from public.birthday_ideas where household_id = p_household and on_day < today - 30;
  delete from public.birthday_plans where household_id = p_household and on_day < today - 30;
  delete from public.birthday_notes where household_id = p_household and on_day < today - 30;
end;
$$;

create or replace function public.run_scheduled_jobs() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  run_id bigint;
  hh uuid;
  n int := 0;
  bad int := 0;
  err text;
begin
  insert into public.scheduler_runs default values returning id into run_id;
  for hh in select id from public.households where status = 'active' order by id loop
    begin
      perform public.expire_proposals_tick(hh);
      perform public.generate_rent_charges(hh);
      perform public.bills_tick(hh);
      perform public.reminders_tick(hh);
      perform public.occasions_tick(hh);
      n := n + 1;
    exception when others then
      bad := bad + 1;
      err := left(sqlerrm, 200);
    end;
  end loop;
  begin
    perform public.retention_tick();
  exception when others then
    bad := bad + 1;
    err := left(sqlerrm, 200);
  end;
  delete from public.scheduler_runs where started_at < now() - interval '30 days';
  update public.scheduler_runs set finished_at = now(), households = n, failures = bad, last_error = err where id = run_id;
  return run_id;
end;
$$;

-- Grants (D-009): all internal.
revoke all on function
  public.is_day_off(uuid, date), public.day_off_reach(uuid, date, int), public.holiday_bridge(uuid, date, date),
  public.occasions_tick(uuid, timestamptz)
from public, anon, authenticated;
