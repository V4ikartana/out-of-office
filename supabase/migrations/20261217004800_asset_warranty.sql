-- Migration 0048 (D-072): assets from an expense, warranty documents, and warranty reminders.
-- An asset can record the shared expense it was bought on (shares default to that expense's split, in the app,
-- and are still agreed by every owner as before). A warranty can point at a household-scoped vault document
-- (never a private one, so nobody sees the title of a file they can't open). 30 days before a warranty ends,
-- its owners get a low-priority note.
alter table public.assets
  add column source_expense_id uuid references public.expenses (id),
  add column warranty_doc_id uuid references public.documents (id);

create or replace function public.save_asset_details(p_household uuid, p_id uuid, p_asset jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  a_id uuid;
  st public.asset_status := coalesce(nullif(p_asset->>'status', ''), 'active')::public.asset_status;
begin
  perform public.assert_member(p_household);
  -- Bought on a shared expense (D-072): the link is set once, when the asset is recorded.
  if p_id is null and nullif(p_asset->>'expense_id', '') is not null and not exists (
      select 1 from public.expenses e where e.id = (p_asset->>'expense_id')::uuid and e.household_id = p_household and e.status = 'posted') then
    raise exception 'that expense isn''t a posted shared expense here' using errcode = '22023';
  end if;
  if st not in ('active', 'for_replacement') then
    raise exception 'an asset is retired through a proposal' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.assets (household_id, name, category, purchase_cost_paise, purchase_date, warranty_until, condition,
                               location, status, notes, created_by, source_expense_id)
      values (p_household, btrim(p_asset->>'name'), (p_asset->>'category')::public.asset_category,
              (p_asset->>'cost_paise')::bigint, (p_asset->>'purchase_date')::date, (p_asset->>'warranty_until')::date,
              (p_asset->>'condition')::public.asset_condition, (p_asset->>'location')::public.asset_location, st,
              nullif(btrim(p_asset->>'notes'), ''), auth.uid(), nullif(p_asset->>'expense_id', '')::uuid)
      returning id into a_id;
  else
    update public.assets set name = btrim(p_asset->>'name'), category = (p_asset->>'category')::public.asset_category,
      purchase_cost_paise = (p_asset->>'cost_paise')::bigint, purchase_date = (p_asset->>'purchase_date')::date,
      warranty_until = (p_asset->>'warranty_until')::date, condition = (p_asset->>'condition')::public.asset_condition,
      location = (p_asset->>'location')::public.asset_location, status = st,
      notes = nullif(btrim(p_asset->>'notes'), ''), updated_at = now()
      where id = p_id and household_id = p_household and status in ('active', 'for_replacement')
      returning id into a_id;
    if a_id is null then raise exception 'asset not found' using errcode = 'P0002'; end if;
  end if;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'asset.saved', 'asset', a_id, 'Asset details saved');
  return a_id;
end;
$$;

-- Any resident can attach or clear the warranty document, like the other details.
create function public.set_asset_warranty_doc(p_asset uuid, p_doc uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.assets;
begin
  select * into a from public.assets where id = p_asset for update;
  if not found or not public.is_member(a.household_id) then raise exception 'asset not found' using errcode = 'P0002'; end if;
  perform public.assert_member(a.household_id);
  if a.status not in ('active', 'for_replacement') then raise exception 'this asset is already gone' using errcode = '22023'; end if;
  if p_doc is not null and not exists (
      select 1 from public.documents d where d.id = p_doc and d.household_id = a.household_id
        and d.scope = 'household' and d.archived_at is null and d.current_version > 0) then
    raise exception 'choose a document everyone in the household can open' using errcode = '22023';
  end if;
  update public.assets set warranty_doc_id = p_doc, updated_at = now() where id = a.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (a.household_id, auth.uid(), 'asset.warranty_doc', 'asset', a.id,
            case when p_doc is null then 'Warranty document removed' else 'Warranty document linked' end);
end;
$$;
revoke execute on function public.set_asset_warranty_doc(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.set_asset_warranty_doc(uuid, uuid) to authenticated;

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

create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' when 'repair' then 'repairs' when 'poll' then 'decisions' when 'budget' then 'finance' when 'bill' then 'finance' when 'digest' then 'finance' when 'pantry' then 'kitchen' when 'meal' then 'kitchen' when 'rent' then 'finance' when 'asset' then 'repairs' else 'system' end,
    case when p_type = 'repair.urgent' then 'urgent' when p_type in ('pantry.expiring', 'repair.reminder', 'meal.cutoff_reminder', 'meal.plan_published', 'meal.late_change', 'asset.warranty_expiring') then 'low' else 'normal' end::public.notification_priority,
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
      else 'Something changed in OOO.' end,
    case
      when p_type = 'rent.due' then '/finance/rent'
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
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;
