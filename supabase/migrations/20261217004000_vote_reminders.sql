-- Vote reminders (D-062). One in-app reminder 24 hours before a decision or poll closes, only to the
-- residents who haven't answered yet (FSD §4, §6.10). Same dedupe-key pattern as the other reminders, so a
-- reminder is sent at most once. Push follows each resident's own settings, as for every other event.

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
end;
$$;

create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' when 'repair' then 'repairs' when 'poll' then 'decisions' when 'budget' then 'finance' when 'bill' then 'finance' when 'digest' then 'finance' when 'pantry' then 'kitchen' else 'system' end,
    case when p_type = 'repair.urgent' then 'urgent' when p_type in ('pantry.expiring', 'repair.reminder') then 'low' else 'normal' end::public.notification_priority,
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
      when 'budget.near' then 'A household budget is at 80% this month.'
      when 'budget.over' then 'A household budget is used up this month.'
      when 'bill.due' then 'A household bill is due soon.'
      when 'bill.status' then 'A recurring household bill was paused, resumed or ended.'
      when 'digest.ready' then 'Last month''s household summary is ready.'
      when 'pantry.expiring' then 'Something in the pantry should be used soon.'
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
      when p_type like 'pantry.%' then '/household/pantry'
      when p_type like 'service.%' and p_payload->>'provider_id' is not null then '/household/staff/' || (p_payload->>'provider_id')
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;
