-- Migration 0059 (D-089): "I'm away". One entry takes a resident out of every meal between two points.
-- Everyone in the flat sees the dates: that's the point of saying so. There is no reason or place to fill in.
-- Nothing here goes in the activity record, and the dates are deleted once the resident is back.

create table public.away_periods (
  id uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  first_date date not null,        -- the first meal they miss
  first_meal public.meal not null,
  back_date date not null,         -- the first meal they're back for
  back_meal public.meal not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((first_date, first_meal) < (back_date, back_meal)),
  check (back_date - first_date <= 90)
);
create index away_periods_by_person on public.away_periods (household_id, user_id, first_date);

-- ── Meals ────────────────────────────────────────────────────────────────────
-- The next meal that isn't over. Same hours as nextThreeMeals in src/domain/meals; a db test compares them.
create function public.next_meal(p_now timestamptz default now(), out d date, out m public.meal)
language sql stable set search_path = '' as $$
  with t as (select (p_now at time zone 'Asia/Kolkata')::date as day, (p_now at time zone 'Asia/Kolkata')::time as clock)
  select case when clock < '23:00' then day else day + 1 end,
         (case when clock < '11:00' or clock >= '23:00' then 'breakfast' when clock < '16:00' then 'lunch' else 'dinner' end)::public.meal
  from t;
$$;

create function public.is_away(p_household uuid, p_user uuid, p_date date, p_meal public.meal) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.away_periods a where a.household_id = p_household and a.user_id = p_user
    and (p_date, p_meal) >= (a.first_date, a.first_meal) and (p_date, p_meal) < (a.back_date, a.back_meal));
$$;

-- Totals, as before (D-025): a choice for the meal, then away, then the resident's default, then in.
create or replace function public.meal_counts(p_household uuid, p_from date, p_to date)
returns table (slot_date date, meal public.meal, in_count int, late_changes int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  if p_to < p_from or p_to - p_from > 62 then raise exception 'choose up to 62 days' using errcode = '22023'; end if;
  return query
    select d::date, m.meal,
      count(*) filter (where coalesce(p.state,
        case when public.is_away(p_household, mem.user_id, d::date, m.meal) then 'out'::public.meal_state end,
        f.default_meal_state, 'in') = 'in')::int,
      count(*) filter (where p.late)::int
    from generate_series(p_from, p_to, interval '1 day') d
    cross join unnest(enum_range(null::public.meal)) m(meal)
    cross join public.memberships mem
    left join public.meal_participation p
      on p.household_id = p_household and p.slot_date = d::date and p.meal = m.meal and p.user_id = mem.user_id
    left join public.food_preferences f on f.household_id = p_household and f.user_id = mem.user_id
    where mem.household_id = p_household and mem.status in ('active', 'departing')
    group by d, m.meal
    order by d, m.meal;
end;
$$;

-- Internal. Settles my meals between two points after my dates changed. Later meals follow the dates by
-- themselves; an earlier "in" for one is cleared, because "away" is the newer answer. Meals past their cut-off
-- are written down and marked late, so the cook sheet shows it.
create function public.settle_away_meals(p_household uuid, p_from date, p_from_meal public.meal, p_to date, p_to_meal public.meal, p_state public.meal_state)
returns void language plpgsql security definer set search_path = '' as $$
declare
  usual public.meal_state := coalesce((select f.default_meal_state from public.food_preferences f
    where f.household_id = p_household and f.user_id = auth.uid()), 'in');
  soon record := public.next_meal();
  chosen public.meal_state;
  s record;
begin
  if p_state = 'out' then
    delete from public.meal_participation p where p.household_id = p_household and p.user_id = auth.uid() and p.state = 'in'
      and (p.slot_date, p.meal) >= (p_from, p_from_meal) and (p.slot_date, p.meal) < (p_to, p_to_meal)
      and public.meal_cutoff(p.slot_date, p.meal) > now();
  end if;
  for s in select x.d::date as d, y.m from generate_series(greatest(p_from, soon.d), least(p_to, soon.d + 1), interval '1 day') x(d)
           cross join unnest(enum_range(null::public.meal)) y(m)
           where (x.d::date, y.m) >= (p_from, p_from_meal) and (x.d::date, y.m) < (p_to, p_to_meal)
             and (x.d::date, y.m) >= (soon.d, soon.m) and public.meal_cutoff(x.d::date, y.m) <= now() loop
    select p.state into chosen from public.meal_participation p where p.household_id = p_household and p.user_id = auth.uid()
      and p.slot_date = s.d and p.meal = s.m;
    -- Nothing changes for someone who doesn't usually eat that meal and didn't ask for it.
    continue when usual = 'out' and (chosen is null or p_state = 'in');
    insert into public.meal_participation (household_id, slot_date, meal, user_id, state, late)
      values (p_household, s.d, s.m, auth.uid(), p_state, true)
    on conflict (household_id, slot_date, meal, user_id) do update set state = excluded.state, late = true, changed_at = now()
      where public.meal_participation.state is distinct from excluded.state;
  end loop;
end;
$$;

-- ── Saying so ────────────────────────────────────────────────────────────────
-- Internal: tells everyone, once, when nobody will be home for a stretch of meals inside this period.
create function public.tell_if_nobody_home(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.away_periods;
  everyone uuid[];
  soon record := public.next_meal();
  s record;
  from_day date; from_meal public.meal; to_day date; to_meal public.meal;
begin
  select * into a from public.away_periods where id = p_id;
  everyone := public.active_member_ids(a.household_id);
  if a.id is null or cardinality(everyone) < 2 then return; end if;
  for s in select x.d::date as d, y.m,
             (x.d::date, y.m) < (a.back_date, a.back_meal)
               and not exists (select 1 from unnest(everyone) u where not public.is_away(a.household_id, u, x.d::date, y.m)) as nobody
           from generate_series(greatest(a.first_date, soon.d), a.back_date, interval '1 day') x(d)
           cross join unnest(enum_range(null::public.meal)) y(m)
           where (x.d::date, y.m) >= (a.first_date, a.first_meal) and (x.d::date, y.m) >= (soon.d, soon.m)
             and (x.d::date, y.m) <= (a.back_date, a.back_meal)
           order by 1, 2 loop
    if s.nobody and from_day is null then
      from_day := s.d; from_meal := s.m;
    elsif not s.nobody and from_day is not null then
      to_day := s.d; to_meal := s.m;
      exit;
    end if;
  end loop;
  if from_day is not null then
    perform public.enqueue_event(a.household_id, 'away.empty', a.id, null, everyone,
      jsonb_build_object('from', from_day, 'from_meal', from_meal, 'back', to_day, 'back_meal', to_meal),
      'away.empty:' || from_day::text || ':' || from_meal::text || ':' || to_day::text || ':' || to_meal::text);
  end if;
end;
$$;

create function public.add_away(p_household uuid, p_id uuid, p_first date, p_first_meal public.meal, p_back date, p_back_meal public.meal)
returns void language plpgsql security definer set search_path = '' as $$
declare soon record := public.next_meal();
begin
  perform public.assert_member(p_household);
  -- One change at a time per resident, so two taps can't overlap.
  perform 1 from public.memberships m where m.household_id = p_household and m.user_id = auth.uid() for update;
  if exists (select 1 from public.away_periods where id = p_id and household_id = p_household and user_id = auth.uid()) then return; end if;
  if p_first is null or p_first_meal is null or p_back is null or p_back_meal is null or (p_back, p_back_meal) <= (p_first, p_first_meal) then
    raise exception 'back comes after away' using errcode = '22023';
  end if;
  if (p_first, p_first_meal) < (soon.d, soon.m) or p_first > soon.d + 366 then raise exception 'out of range' using errcode = '22023'; end if;
  if p_back - p_first > 90 then raise exception 'too long' using errcode = '22023'; end if;
  if exists (select 1 from public.away_periods a where a.household_id = p_household and a.user_id = auth.uid()
             and (a.first_date, a.first_meal) < (p_back, p_back_meal) and (p_first, p_first_meal) < (a.back_date, a.back_meal)) then
    raise exception 'overlaps' using errcode = '22023';
  end if;
  if (select count(*) from public.away_periods a where a.household_id = p_household and a.user_id = auth.uid()) >= 10 then
    raise exception 'plenty' using errcode = '22023';
  end if;
  insert into public.away_periods (id, household_id, user_id, first_date, first_meal, back_date, back_meal)
    values (p_id, p_household, auth.uid(), p_first, p_first_meal, p_back, p_back_meal);
  perform public.settle_away_meals(p_household, p_first, p_first_meal, p_back, p_back_meal, 'out');
  perform public.enqueue_event(p_household, 'away.added', p_id, auth.uid(), public.active_member_ids(p_household),
    jsonb_build_object('from', p_first, 'from_meal', p_first_meal, 'back', p_back, 'back_meal', p_back_meal), 'away.added:' || p_id::text);
  perform public.tell_if_nobody_home(p_id);
end;
$$;

-- Moves the return. Without a meal it means now: "I'm back", or "cancel" before it starts.
create function public.change_away_back(p_id uuid, p_back date default null, p_back_meal public.meal default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.away_periods;
  soon record := public.next_meal();
  to_day date := coalesce(p_back, soon.d);
  to_meal public.meal := case when p_back is null then soon.m else p_back_meal end;
  gone boolean;
begin
  select * into a from public.away_periods where id = p_id and user_id = auth.uid();
  if a.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  perform public.assert_member(a.household_id);
  perform 1 from public.memberships m where m.household_id = a.household_id and m.user_id = auth.uid() for update;
  select * into a from public.away_periods where id = p_id and user_id = auth.uid();
  if a.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if (a.back_date, a.back_meal) <= (soon.d, soon.m) then raise exception 'already back' using errcode = '22023'; end if;
  if to_meal is null or (to_day, to_meal) < (soon.d, soon.m) then raise exception 'out of range' using errcode = '22023'; end if;
  if (to_day, to_meal) = (a.back_date, a.back_meal) then return; end if;
  gone := (to_day, to_meal) <= (a.first_date, a.first_meal);
  -- A date before the trip isn't a return; only "cancel" (no date) removes one that hasn't started.
  if gone and p_back is not null then raise exception 'back comes after away' using errcode = '22023'; end if;
  if gone then
    delete from public.away_periods where id = p_id;
    perform public.settle_away_meals(a.household_id, a.first_date, a.first_meal, a.back_date, a.back_meal, 'in');
  elsif (to_day, to_meal) < (a.back_date, a.back_meal) then
    update public.away_periods set back_date = to_day, back_meal = to_meal, updated_at = now() where id = p_id;
    perform public.settle_away_meals(a.household_id, to_day, to_meal, a.back_date, a.back_meal, 'in');
  else
    if to_day - a.first_date > 90 then raise exception 'too long' using errcode = '22023'; end if;
    if exists (select 1 from public.away_periods o where o.household_id = a.household_id and o.user_id = auth.uid() and o.id <> p_id
               and (o.first_date, o.first_meal) < (to_day, to_meal) and (a.first_date, a.first_meal) < (o.back_date, o.back_meal)) then
      raise exception 'overlaps' using errcode = '22023';
    end if;
    update public.away_periods set back_date = to_day, back_meal = to_meal, updated_at = now() where id = p_id;
    perform public.settle_away_meals(a.household_id, a.back_date, a.back_meal, to_day, to_meal, 'out');
  end if;
  perform public.enqueue_event(a.household_id, 'away.changed', p_id, auth.uid(), public.active_member_ids(a.household_id),
    case when gone then jsonb_build_object('cancelled', true)
      else jsonb_build_object('from', a.first_date, 'from_meal', a.first_meal, 'back', to_day, 'back_meal', to_meal,
        'here', (to_day, to_meal) = (soon.d, soon.m)) end,
    'away.changed:' || p_id::text || ':' || gen_random_uuid()::text);
  if not gone then perform public.tell_if_nobody_home(p_id); end if;
end;
$$;

-- The day after they're back, the dates go, and so do the notices that mention them.
create function public.away_tick(p_household uuid, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.away_periods where household_id = p_household and back_date < (p_now at time zone 'Asia/Kolkata')::date;
  delete from public.notifications n where n.household_id = p_household and n.event_type like 'away.%'
    and n.created_at < p_now - interval '1 day' and not exists (select 1 from public.away_periods a where a.id = n.entity_id);
  delete from public.event_outbox o where o.household_id = p_household and o.event_type like 'away.%'
    and o.created_at < p_now - interval '1 day' and not exists (select 1 from public.away_periods a where a.id = o.entity_id)
    and not exists (select 1 from public.notifications n where n.outbox_id = o.id);
end;
$$;

-- ── Existing functions, with "away" added ────────────────────────────────────
create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' when 'repair' then 'repairs' when 'poll' then 'decisions' when 'budget' then 'finance' when 'bill' then 'finance' when 'digest' then 'finance' when 'pantry' then 'kitchen' when 'meal' then 'kitchen' when 'rent' then 'finance' when 'asset' then 'repairs' when 'expense' then 'finance' when 'cashback' then 'finance' when 'deposit' then 'finance' when 'calendar' then 'calendar' when 'occasion' then 'occasions' when 'birthday' then 'occasions' when 'away' then 'calendar' else 'system' end,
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
      when 'away.added' then 'A flatmate will be away'
      when 'away.changed' then 'A flatmate''s dates changed'
      when 'away.empty' then 'Nobody will be home'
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
      when 'away.added' then 'A flatmate will be away.'
      when 'away.changed' then 'A flatmate''s away dates changed.'
      when 'away.empty' then 'Nobody will be home soon. Tell the cook and other help.'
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
      when p_type like 'away.%' then '/household/away'
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;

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
    'birthday.soon', 'birthday.today', 'birthday.yours',
    'away.added', 'away.empty');
$$;

-- Cut-off reminders skip residents who are away.
create or replace function public.reminders_tick(p_household uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := public.ist_today();
  r record;
begin
  -- Polls that reached their deadline: the same event and key as closing early, so never twice.
  for r in select p.id, p.eligible from public.polls p
           where p.household_id = p_household and p.status = 'open' and p.deadline <= now()
             and p.deadline > now() - interval '7 days' loop
    perform public.enqueue_event(p_household, 'poll.closed', r.id, null, r.eligible, '{}'::jsonb, 'poll.closed:' || r.id::text);
  end loop;
  -- Pantry items to use soon (FSD §6.3: within two days), once per item per day.
  for r in select i.id from public.pantry_items i
           where i.household_id = p_household and i.archived_at is null and i.quantity > 0
             and i.expiry_date is not null and i.expiry_date <= today + 2 and i.expiry_date >= today - 1 loop
    perform public.enqueue_event(p_household, 'pantry.expiring', r.id, null, public.active_member_ids(p_household),
      '{}'::jsonb, 'pantry.expiring:' || r.id::text || ':' || today::text);
  end loop;
  -- A weekly nudge to whoever volunteered for a repair that's been open a week (FSD §6.7). Only them.
  for r in select i.id, i.volunteer_id from public.repair_issues i
           where i.household_id = p_household and i.status in ('open', 'in_progress') and i.volunteer_id is not null
             and i.updated_at <= now() - interval '7 days' loop
    perform public.enqueue_event(p_household, 'repair.reminder', r.id, null, array[r.volunteer_id], '{}'::jsonb,
      'repair.reminder:' || r.id::text || ':' || to_char(today, 'IYYY-IW'));
  end loop;
  -- One reminder 24 h before a decision closes, only to affected residents who haven't answered the
  -- current version (FSD §4: proposal.vote_reminder). Never shown to anyone else; never "didn't vote".
  for r in select p.id, array_agg(a) filter (where a is not null) who from public.proposals p
           cross join lateral unnest(p.required_approvers) a
           where p.household_id = p_household and p.status = 'open'
             and p.expires_at > now() and p.expires_at <= now() + interval '24 hours'
             and a = any (public.active_member_ids(p_household))
             and not exists (select 1 from public.proposal_votes v
                             where v.proposal_id = p.id and v.user_id = a and v.payload_hash = p.payload_hash)
           group by p.id loop
    if cardinality(r.who) > 0 then
      perform public.enqueue_event(p_household, 'proposal.vote_reminder', r.id, null, r.who, '{}'::jsonb,
        'proposal.vote_reminder:' || r.id::text);
    end if;
  end loop;
  -- Polls: the one 24 h-before-deadline in-app reminder (FSD §6.10), to eligible residents yet to vote.
  for r in select p.id, array_agg(e) filter (where e is not null) who from public.polls p
           cross join lateral unnest(p.eligible) e
           where p.household_id = p_household and p.status = 'open'
             and p.deadline > now() and p.deadline <= now() + interval '24 hours'
             and not exists (select 1 from public.poll_votes v where v.poll_id = p.id and v.user_id = e)
           group by p.id loop
    if cardinality(r.who) > 0 then
      perform public.enqueue_event(p_household, 'poll.closing', r.id, null, r.who, '{}'::jsonb, 'poll.closing:' || r.id::text);
    end if;
  end loop;
  -- Rent due (NOTIFICATION_DESIGN §1.3 rent.due): 3 days before and on the due date, to residents whose share
  -- isn't paid yet. Generic text: no amounts or names in the notification itself.
  for r in select c.id, c.due_date, array_agg(sh.user_id) who from public.rent_charges c
           join public.rent_charge_shares sh on sh.charge_id = c.id and sh.amount_paise > 0
           where c.household_id = p_household and c.due_date in (today, today + 3)
             and sh.user_id = any (public.active_member_ids(p_household))
             and coalesce((select sum(p.amount_paise) from public.rent_payments p
                           where p.charge_id = c.id and p.payer_id = sh.user_id and p.reversed_at is null), 0) < sh.amount_paise
           group by c.id, c.due_date loop
    perform public.enqueue_event(p_household, 'rent.due', r.id, null, r.who,
      jsonb_build_object('due_date', r.due_date, 'today', r.due_date = today),
      'rent.due:' || r.id::text || ':' || (r.due_date - today)::text);
  end loop;
  -- Meal cut-off (§1.6 meal.cutoff_reminder): within two hours of a planned meal's cut-off, only to residents
  -- who switched these reminders on and haven't said in or out for that meal.
  for r in select s.id, s.slot_date, s.meal,
                  array(select f.user_id from public.food_preferences f
                        where f.household_id = p_household and f.meal_reminders
                          and f.user_id = any (public.active_member_ids(p_household))
                          and not exists (select 1 from public.meal_participation mp
                                          where mp.household_id = p_household and mp.slot_date = s.slot_date
                                            and mp.meal = s.meal and mp.user_id = f.user_id)
                          and not public.is_away(p_household, f.user_id, s.slot_date, s.meal)) who
           from public.meal_slots s
           where s.household_id = p_household and s.dish is not null and s.cancelled_at is null
             and s.slot_date between today and today + 1
             and public.meal_cutoff(s.slot_date, s.meal) > now()
             and public.meal_cutoff(s.slot_date, s.meal) <= now() + interval '2 hours' loop
    if cardinality(r.who) > 0 then
      perform public.enqueue_event(p_household, 'meal.cutoff_reminder', r.id, null, r.who,
        jsonb_build_object('date', r.slot_date, 'meal', r.meal), 'meal.cutoff_reminder:' || r.id::text);
    end if;
  end loop;
  -- Warranty ending in 30 days (FSD §6.8): owners only, once per asset and end date.
  for r in select a.id, a.warranty_until, array_agg(o.user_id) who from public.assets a
           join public.asset_owners o on o.asset_id = a.id
           where a.household_id = p_household and a.status in ('active', 'for_replacement')
             and a.warranty_until = today + 30
             and o.user_id = any (public.active_member_ids(p_household))
           group by a.id, a.warranty_until loop
    perform public.enqueue_event(p_household, 'asset.warranty_expiring', r.id, null, r.who,
      jsonb_build_object('until', r.warranty_until), 'asset.warranty_expiring:' || r.id::text || ':' || r.warranty_until::text);
  end loop;
  -- Last month's statement (§1.3 settlement.month_ready): once a month, to residents with a non-zero balance
  -- at the end of it. The amount is on the statement page, not in the notification.
  declare
    last_month date := date_trunc('month', today)::date - interval '1 month';
    who uuid[];
  begin
    select array_agg(x.user_id) into who from (
      select e.user_id from public.ledger_entries e
      join public.ledger_journals j on j.id = e.journal_id
      where j.household_id = p_household and j.period <= last_month
        and e.user_id = any (public.active_member_ids(p_household))
      group by e.user_id having sum(e.amount_paise) <> 0) x;
    if cardinality(who) > 0 then
      perform public.enqueue_event(p_household, 'settlement.month_ready', null, null, who,
        jsonb_build_object('month', last_month), 'settlement.month_ready:' || to_char(last_month, 'YYYY-MM'));
    end if;
  end;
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
      perform public.away_tick(hh);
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

-- ── Access (D-009) ───────────────────────────────────────────────────────────
alter table public.away_periods enable row level security;
create policy away_periods_select on public.away_periods for select to authenticated using (public.is_member(household_id));
revoke all on public.away_periods from public, anon, authenticated;
grant select on public.away_periods to authenticated;

revoke all on function
  public.next_meal(timestamptz), public.is_away(uuid, uuid, date, public.meal),
  public.settle_away_meals(uuid, date, public.meal, date, public.meal, public.meal_state), public.tell_if_nobody_home(uuid),
  public.add_away(uuid, uuid, date, public.meal, date, public.meal), public.change_away_back(uuid, date, public.meal),
  public.away_tick(uuid, timestamptz)
from public, anon, authenticated;
grant execute on function
  public.add_away(uuid, uuid, date, public.meal, date, public.meal), public.change_away_back(uuid, date, public.meal)
to authenticated;
