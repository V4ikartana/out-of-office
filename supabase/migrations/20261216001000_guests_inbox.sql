-- OOO migration 0010: notification pipeline (outbox → in-app inbox, BR-COM-02) and guest notices (BR-GUEST-01).
-- Events are written to event_outbox in the same transaction as the change; a trigger fans each one out
-- to the affected residents' inboxes straight away (no scheduler yet, D-010). The actor is never notified.
-- Push is not sent from here: delivery stays off until it's configured and authorised (D-011).

-- ── Inbox items carry the event's minimal facts so the app can word them (NOTIFICATION_DESIGN §0.7) ─
alter table public.notifications
  add column event_type text,
  add column entity_id uuid,
  add column actor_id uuid references auth.users (id),
  add column payload jsonb not null default '{}'::jsonb,
  add column tag text; -- {entity_type}-{entity_id}: later pushes replace earlier ones on the lock screen

-- Category, priority, generic privacy-safe text and link per event type. Unknown types fall back safely.
create function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' else 'system' end,
    'normal'::public.notification_priority,
    case p_type
      when 'guest.created' then 'New guest notice'
      when 'guest.updated' then 'Guest notice updated'
      when 'guest.cancelled' then 'Guest notice cancelled'
      when 'proposal.created' then 'A proposal needs your vote'
      when 'proposal.decided' then 'A proposal was decided'
      when 'settlement.recorded' then 'A payment needs your confirmation'
      when 'settlement.confirmed' then 'Your payment was confirmed'
      when 'settlement.disputed' then 'A recorded payment was flagged'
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
      else 'Something changed in OOO.' end,
    case
      when p_type like 'guest.%' then '/household/guests/' || p_entity::text
      when p_type like 'proposal.%' and p_payload->>'kind' = 'rent_allocation' then '/finance/rent'
      when p_type like 'settlement.%' then '/finance/settlements'
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;

-- Internal: queue an event for the affected residents. Idempotent through the dedupe key.
create function public.enqueue_event(
  p_household uuid, p_type text, p_entity uuid, p_actor uuid, p_recipients uuid[], p_payload jsonb, p_dedupe text)
returns void language sql security definer set search_path = '' as $$
  insert into public.event_outbox (household_id, event_type, entity_id, actor_id, recipients, payload, dedupe_key)
  values (p_household, p_type, p_entity, p_actor, coalesce(p_recipients, '{}'), coalesce(p_payload, '{}'), p_dedupe)
  on conflict (household_id, dedupe_key) do nothing;
$$;

-- Fan-out: one inbox item per current resident in the recipient list, never the actor (rule 2).
create function public.event_outbox_fan_out() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  select * into m from public.notification_meta(new.event_type, new.entity_id, new.payload);
  insert into public.notifications (household_id, user_id, outbox_id, category, priority, title, body, push_title,
                                    push_body, deep_link, event_type, entity_id, actor_id, payload, tag)
  select new.household_id, r, new.id, m.category, m.priority, m.title, m.push_body, m.push_title, m.push_body,
         m.deep_link, new.event_type, new.entity_id, new.actor_id, new.payload, m.tag
  from unnest(new.recipients) r
  join public.memberships mem on mem.household_id = new.household_id and mem.user_id = r
    and mem.status in ('active', 'departing')
  where r is distinct from new.actor_id
  on conflict (outbox_id, user_id) do nothing;
  update public.event_outbox set processed_at = now() where id = new.id;
  return null;
end;
$$;
create trigger event_outbox_fan_out after insert on public.event_outbox
  for each row execute function public.event_outbox_fan_out();

create function public.mark_all_notifications_read() returns int
language sql security invoker set search_path = '' as $$
  with u as (update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null returning 1)
  select count(*)::int from u;
$$;

-- ── Proposals and payments notify the people they affect ──────────────────────
create function public.proposals_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid;
  facts jsonb;
begin
  facts := jsonb_build_object('title', new.title, 'kind', new.kind, 'expires_at', new.expires_at, 'status', new.status);
  if tg_op = 'INSERT' then
    perform public.enqueue_event(new.household_id, 'proposal.created', new.id, new.created_by,
      array_remove(new.required_approvers, new.created_by), facts, 'proposal.created:' || new.id::text);
  elsif old.status = 'open' and new.status <> 'open' then
    -- Expiry has no actor: everyone affected hears about it. Otherwise the last voter (or the proposer
    -- withdrawing) already knows.
    actor := case when new.status = 'expired' then null else auth.uid() end;
    perform public.enqueue_event(new.household_id, 'proposal.decided', new.id, actor,
      array(select distinct u from unnest(new.required_approvers || new.created_by) u), facts,
      'proposal.decided:' || new.id::text);
  end if;
  return null;
end;
$$;
create trigger proposals_notify_insert after insert on public.proposals
  for each row execute function public.proposals_notify();
create trigger proposals_notify_status after update of status on public.proposals
  for each row execute function public.proposals_notify();

create function public.settlements_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare facts jsonb := jsonb_build_object('amount_paise', new.amount_paise);
begin
  if tg_op = 'INSERT' then
    perform public.enqueue_event(new.household_id, 'settlement.recorded', new.id, new.recorded_by,
      array[new.to_user], facts, 'settlement.recorded:' || new.id::text);
  elsif old.status = 'recorded' and new.status in ('confirmed', 'disputed') then
    perform public.enqueue_event(new.household_id, 'settlement.' || new.status::text, new.id, auth.uid(),
      array[new.from_user], facts, 'settlement.' || new.status::text || ':' || new.id::text);
  end if;
  return null;
end;
$$;
create trigger settlements_notify_insert after insert on public.settlements
  for each row execute function public.settlements_notify();
create trigger settlements_notify_status after update of status on public.settlements
  for each row execute function public.settlements_notify();

-- ── Guest notices ────────────────────────────────────────────────────────────
create type public.guest_type as enum ('friend', 'family', 'colleague', 'service_visit', 'other');
create type public.guest_status as enum ('scheduled', 'updated', 'cancelled');

-- Same rules as src/domain/guests: a visit ends at departure, else at midnight IST after arrival;
-- overnight means it runs past 04:00 IST on the day after arrival.
create function public.guest_visit_end(p_arrival timestamptz, p_departure timestamptz) returns timestamptz
language sql immutable set search_path = '' as $$
  select coalesce(p_departure, (((p_arrival at time zone 'Asia/Kolkata')::date + 1)::timestamp) at time zone 'Asia/Kolkata');
$$;
create function public.guest_overnight(p_arrival timestamptz, p_departure timestamptz) returns boolean
language sql immutable set search_path = '' as $$
  select p_departure is not null
    and p_departure > ((((p_arrival at time zone 'Asia/Kolkata')::date + 1) + time '04:00') at time zone 'Asia/Kolkata');
$$;

create table public.guest_notices (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  host_id uuid not null references auth.users (id), -- the creator; never changes
  arrival_at timestamptz not null,
  departure_at timestamptz,
  guest_count int not null default 1 check (guest_count between 1 and 20),
  guest_type public.guest_type, -- null = prefer not to say
  description text check (char_length(description) between 1 and 280), -- "No names needed."
  overnight boolean not null default false,
  status public.guest_status not null default 'scheduled',
  version int not null default 1,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (departure_at is null or (departure_at > arrival_at and departure_at <= arrival_at + interval '60 days'))
);
create index guest_notices_household_arrival on public.guest_notices (household_id, arrival_at);

create function public.save_guest_notice(
  p_household uuid, p_id uuid, p_arrival timestamptz, p_departure timestamptz, p_count int,
  p_type public.guest_type, p_description text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  g public.guest_notices;
  g_id uuid;
  facts jsonb;
begin
  perform public.assert_member(p_household);
  if p_arrival is null or p_arrival < now() - interval '1 hour' or p_arrival > now() + interval '365 days' then
    raise exception 'arrival must be from an hour ago up to a year ahead' using errcode = '22023';
  end if;
  facts := jsonb_build_object('arrival_at', p_arrival, 'guest_count', coalesce(p_count, 1));
  if p_id is null then
    insert into public.guest_notices (household_id, host_id, arrival_at, departure_at, guest_count, guest_type,
                                      description, overnight)
      values (p_household, auth.uid(), p_arrival, p_departure, coalesce(p_count, 1), p_type,
              nullif(btrim(p_description), ''), public.guest_overnight(p_arrival, p_departure))
      returning id into g_id;
    perform public.enqueue_event(p_household, 'guest.created', g_id, auth.uid(),
      public.active_member_ids(p_household), facts, 'guest.created:' || g_id::text || ':1');
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (p_household, auth.uid(), 'guest.created', 'guest_notice', g_id, 'Guest notice posted');
    return g_id;
  end if;

  select * into g from public.guest_notices where id = p_id and household_id = p_household for update;
  if not found then raise exception 'guest notice not found' using errcode = 'P0002'; end if;
  if g.host_id is distinct from auth.uid() then
    raise exception 'only the host can change this notice' using errcode = '42501';
  end if;
  if g.status = 'cancelled' then raise exception 'this notice was cancelled' using errcode = '22023'; end if;
  if now() >= public.guest_visit_end(g.arrival_at, g.departure_at) then
    raise exception 'this visit is already over' using errcode = '22023';
  end if;
  update public.guest_notices set arrival_at = p_arrival, departure_at = p_departure, guest_count = coalesce(p_count, 1),
    guest_type = p_type, description = nullif(btrim(p_description), ''),
    overnight = public.guest_overnight(p_arrival, p_departure), status = 'updated', version = version + 1,
    updated_at = now()
  where id = g.id;
  perform public.enqueue_event(p_household, 'guest.updated', g.id, auth.uid(), public.active_member_ids(p_household),
    facts, 'guest.updated:' || g.id::text || ':' || (g.version + 1)::text);
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'guest.updated', 'guest_notice', g.id, 'Guest notice updated');
  return g.id;
end;
$$;

create function public.cancel_guest_notice(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare g public.guest_notices;
begin
  select * into g from public.guest_notices where id = p_id for update;
  if not found then raise exception 'guest notice not found' using errcode = 'P0002'; end if;
  perform public.assert_member(g.household_id);
  if g.host_id is distinct from auth.uid() then
    raise exception 'only the host can cancel this notice' using errcode = '42501';
  end if;
  if g.status = 'cancelled' then return; end if;
  if now() >= public.guest_visit_end(g.arrival_at, g.departure_at) then
    raise exception 'this visit is already over' using errcode = '22023';
  end if;
  update public.guest_notices set status = 'cancelled', cancelled_at = now(), version = version + 1, updated_at = now()
    where id = g.id;
  perform public.enqueue_event(g.household_id, 'guest.cancelled', g.id, auth.uid(), public.active_member_ids(g.household_id),
    jsonb_build_object('arrival_at', g.arrival_at, 'guest_count', g.guest_count),
    'guest.cancelled:' || g.id::text);
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (g.household_id, auth.uid(), 'guest.cancelled', 'guest_notice', g.id, 'Guest notice cancelled');
end;
$$;

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.guest_notices enable row level security;
-- Everyone can read notices; finished or cancelled ones disappear after 30 days (purging waits for a scheduler).
create policy guest_notices_select on public.guest_notices for select to authenticated
  using (public.is_member(household_id)
    and coalesce(cancelled_at, public.guest_visit_end(arrival_at, departure_at)) > now() - interval '30 days');

-- ── Grants (D-009, D-021) ────────────────────────────────────────────────────
revoke all on public.guest_notices from public, anon, authenticated;
grant select on public.guest_notices to authenticated;

revoke execute on function
  public.notification_meta(text, uuid, jsonb),
  public.enqueue_event(uuid, text, uuid, uuid, uuid[], jsonb, text),
  public.event_outbox_fan_out(), public.proposals_notify(), public.settlements_notify(),
  public.mark_all_notifications_read(),
  public.guest_visit_end(timestamptz, timestamptz), public.guest_overnight(timestamptz, timestamptz),
  public.save_guest_notice(uuid, uuid, timestamptz, timestamptz, int, public.guest_type, text),
  public.cancel_guest_notice(uuid)
  from public, anon, authenticated;
grant execute on function
  public.mark_all_notifications_read(),
  public.guest_visit_end(timestamptz, timestamptz),
  public.save_guest_notice(uuid, uuid, timestamptz, timestamptz, int, public.guest_type, text),
  public.cancel_guest_notice(uuid)
  to authenticated;
