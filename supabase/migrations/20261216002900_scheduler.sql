-- Migration 0029 (D-010 accepted as D-047): the scheduler. A timer inside Postgres (pg_cron) runs
-- public.run_scheduled_jobs() every 15 minutes. It only writes inbox items and tidies data: it calls no app
-- endpoint, uses no secret and sends no push (D-011: push stays off). Every job is idempotent through
-- dedupe keys, so a missed or doubled run is harmless. The timer itself is set up separately (see D-047),
-- because pg_cron exists on Supabase but not in the PGlite tests.

create table public.scheduler_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  households int not null default 0,
  failures int not null default 0,
  last_error text
);
alter table public.scheduler_runs enable row level security; -- no policies: no client can read or write it
revoke all on public.scheduler_runs from public, anon, authenticated;

-- ── Internal versions of the screen-time refreshes, without the membership check ──
create function public.expire_proposals_tick(p_household uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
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

create or replace function public.expire_due_proposals(p_household uuid)
returns int language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  return public.expire_proposals_tick(p_household);
end;
$$;

create function public.bills_tick(p_household uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  today date := public.ist_today();
  this_month date := date_trunc('month', public.ist_today())::date;
  t public.bill_templates;
  m date;
  i record;
  last_month date := (date_trunc('month', public.ist_today()) - interval '1 month')::date;
begin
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


create or replace function public.refresh_bills(p_household uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  perform public.bills_tick(p_household);
end;
$$;

-- ── Reminders that only a clock can raise ──
create function public.reminders_tick(p_household uuid)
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
end;
$$;

-- ── Retention: what the screens used to clean up only when someone opened them ──
create function public.retention_tick() returns void
language sql security definer set search_path = '' as $$
  delete from public.ai_threads where expires_at < now(); -- Intern chats: 90 days (NFR-07)
$$;

-- The one entry point. Each household runs on its own, so one failure doesn't stop the rest.
create function public.run_scheduled_jobs() returns bigint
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

-- When did the scheduler last finish? Residents see a neutral "may be delayed" note if it's stale.
create function public.scheduler_last_run() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select max(finished_at) from public.scheduler_runs;
$$;

-- Wording for the new events (privacy-safe, as everywhere else).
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

revoke execute on function
  public.expire_proposals_tick(uuid),
  public.bills_tick(uuid),
  public.reminders_tick(uuid),
  public.retention_tick(),
  public.run_scheduled_jobs(),
  public.scheduler_last_run()
  from public, anon, authenticated, service_role;
grant execute on function public.scheduler_last_run() to authenticated;
