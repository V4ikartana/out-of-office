-- Reminders batch (D-067): rent due, meal cut-off (opt-in), weekly menu published, late meal changes, and
-- "last month's statement is ready". Same pattern as every other event: dedupe keys, generic wording with no
-- amounts, names or reasons, and push following each resident's own settings.

-- Owner-only opt-in for meal cut-off reminders (off by default: they'd come daily).
alter table public.food_preferences add column meal_reminders boolean not null default false;

create function public.set_meal_reminders(p_household uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  insert into public.food_preferences (household_id, user_id, meal_reminders) values (p_household, auth.uid(), coalesce(p_on, false))
  on conflict (household_id, user_id) do update set meal_reminders = excluded.meal_reminders, updated_at = now();
end;
$$;

-- In or out, as before; a change after the cut-off now tells the others (no name, no reason), once per meal per person.
create or replace function public.set_meal_participation(p_household uuid, p_date date, p_meal public.meal, p_state public.meal_state)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  is_late boolean := now() >= public.meal_cutoff(p_date, p_meal);
  changed int;
begin
  perform public.assert_member(p_household);
  perform public.assert_meal_date(p_date);
  insert into public.meal_participation (household_id, slot_date, meal, user_id, state, late)
    values (p_household, p_date, p_meal, auth.uid(), p_state, is_late)
  on conflict (household_id, slot_date, meal, user_id) do update set
    state = excluded.state, late = public.meal_participation.late or excluded.late, changed_at = now()
    where public.meal_participation.state is distinct from excluded.state;
  get diagnostics changed = row_count;
  if is_late and changed > 0 then
    perform public.enqueue_event(p_household, 'meal.late_change', null, auth.uid(), public.active_member_ids(p_household),
      jsonb_build_object('date', p_date, 'meal', p_meal),
      'meal.late_change:' || p_date::text || ':' || p_meal::text || ':' || auth.uid()::text);
  end if;
  return is_late;
end;
$$;

-- "Share this week's menu": tells the others once per week. Needs at least one planned dish that week.
create function public.publish_meal_week(p_household uuid, p_monday date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  if extract(isodow from p_monday) <> 1 then raise exception 'choose a week' using errcode = '22023'; end if;
  if not exists (select 1 from public.meal_slots s where s.household_id = p_household and s.dish is not null
                 and s.cancelled_at is null and s.slot_date between p_monday and p_monday + 6) then
    raise exception 'plan at least one meal first' using errcode = '22023';
  end if;
  perform public.enqueue_event(p_household, 'meal.plan_published', null, auth.uid(), public.active_member_ids(p_household),
    jsonb_build_object('date', p_monday), 'meal.plan_published:' || p_monday::text);
end;
$$;

revoke execute on function public.set_meal_reminders(uuid, boolean), public.publish_meal_week(uuid, date)
  from public, anon, service_role;
grant execute on function public.set_meal_reminders(uuid, boolean), public.publish_meal_week(uuid, date) to authenticated;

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
                                            and mp.meal = s.meal and mp.user_id = f.user_id)) who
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

create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' when 'repair' then 'repairs' when 'poll' then 'decisions' when 'budget' then 'finance' when 'bill' then 'finance' when 'digest' then 'finance' when 'pantry' then 'kitchen' when 'meal' then 'kitchen' when 'rent' then 'finance' else 'system' end,
    case when p_type = 'repair.urgent' then 'urgent' when p_type in ('pantry.expiring', 'repair.reminder', 'meal.cutoff_reminder', 'meal.plan_published', 'meal.late_change') then 'low' else 'normal' end::public.notification_priority,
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
      when 'budget.near' then 'Budget at 80%'
      when 'budget.over' then 'Budget used up'
      when 'bill.due' then 'A bill is due soon'
      when 'bill.status' then 'A recurring bill changed'
      when 'digest.ready' then 'Last month in one page'
      when 'pantry.expiring' then 'Something in the pantry needs using soon'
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
      when 'budget.near' then 'A household budget is at 80% this month.'
      when 'budget.over' then 'A household budget is used up this month.'
      when 'bill.due' then 'A household bill is due soon.'
      when 'bill.status' then 'A recurring household bill was paused, resumed or ended.'
      when 'digest.ready' then 'Last month''s household summary is ready.'
      when 'pantry.expiring' then 'Something in the pantry should be used soon.'
      else 'Something changed in OOO.' end,
    case
      when p_type = 'rent.due' then '/finance/rent'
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
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;
