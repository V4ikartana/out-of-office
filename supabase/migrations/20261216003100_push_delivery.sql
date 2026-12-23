-- Migration 0031 (D-050): push delivery. Planning happens here, sending happens in the app.
-- A new inbox item for an essential event (household choice B) gets one delivery attempt per phone the
-- resident has subscribed, deferred to the end of their quiet hours unless it's urgent. The database
-- then pings the app's /api/push/sweep through pg_net (when configured); the app claims due attempts,
-- sends them and reports back. Non-essential items wait for one count-only digest push at 20:00 IST.
-- Push stays off until PUSH_ENABLED=true in the app: attempts are only planned, never sent, before that.

alter table public.delivery_attempts
  add column claimed_until timestamptz, -- a sender's short lease, so two sweeps never send the same push
  add column defer_reason text check (defer_reason in ('quiet_hours')),
  add column http_status int;
create index delivery_attempts_due on public.delivery_attempts (next_attempt_at)
  where status in ('pending', 'failed');

-- One digest per resident per India day.
create table public.push_digests (
  user_id uuid not null references auth.users (id) on delete cascade,
  ist_date date not null,
  item_count int not null check (item_count > 0),
  created_at timestamptz not null default now(),
  primary key (user_id, ist_date)
);
alter table public.push_digests enable row level security;
revoke all on public.push_digests from public, anon, authenticated;

-- Debounce for the ping: at most one call to the app every few seconds.
create table public.push_ping_state (
  id int primary key default 1 check (id = 1),
  last_at timestamptz not null default 'epoch'
);
insert into public.push_ping_state default values;
alter table public.push_ping_state enable row level security;
revoke all on public.push_ping_state from public, anon, authenticated;

-- ── Rules (mirrored in src/domain/notifications/push.ts) ──────────────────────
create function public.push_essential(p_type text) returns boolean
language sql immutable set search_path = '' as $$
  select p_type in ('guest.created', 'guest.updated', 'guest.cancelled', 'service.absence',
    'service.absence_cancelled', 'settlement.recorded', 'settlement.disputed', 'bill.due',
    'proposal.created', 'poll.created', 'repair.urgent', 'push.test');
$$;

-- End of the quiet window if p_at falls inside it (India time), else null. Crosses midnight; start = end is off.
create function public.push_quiet_until(p_start time, p_end time, p_at timestamptz) returns timestamptz
language sql immutable set search_path = '' as $$
  select case
    when p_start is null or p_end is null or p_start = p_end then null
    when p_start < p_end then
      case when (p_at at time zone 'Asia/Kolkata')::time >= p_start and (p_at at time zone 'Asia/Kolkata')::time < p_end
        then (((p_at at time zone 'Asia/Kolkata')::date + p_end) at time zone 'Asia/Kolkata') end
    when (p_at at time zone 'Asia/Kolkata')::time >= p_start
      then ((((p_at at time zone 'Asia/Kolkata')::date + 1) + p_end) at time zone 'Asia/Kolkata')
    when (p_at at time zone 'Asia/Kolkata')::time < p_end
      then (((p_at at time zone 'Asia/Kolkata')::date + p_end) at time zone 'Asia/Kolkata')
  end;
$$;

create function public.push_backoff_minutes(p_attempt int) returns int
language sql immutable set search_path = '' as $$
  select (array[1, 5, 30, 120])[p_attempt];
$$;

-- A resident's settings, with the household's defaults when they haven't saved any:
-- quiet hours 23:00–07:00 IST and the digest on.
create function public.push_settings_for(p_user uuid)
returns table (quiet_start time, quiet_end time, digest boolean)
language sql stable set search_path = '' as $$
  select s.quiet_start, s.quiet_end, s.digest from public.notification_settings s where s.user_id = p_user
  union all
  select time '23:00', time '07:00', true
  where not exists (select 1 from public.notification_settings s where s.user_id = p_user)
  limit 1;
$$;

create function public.push_category_on(p_user uuid, p_household uuid, p_category text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select p.push_enabled from public.notification_preferences p
                   where p.user_id = p_user and p.household_id = p_household and p.category = p_category), true);
$$;

-- ── Ping the app (pg_net), never failing the action that caused it ────────────
create function public.push_ping(p_force boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  if to_regproc('net.http_post') is null or to_regclass('vault.decrypted_secrets') is null then return; end if;
  update public.push_ping_state set last_at = now()
    where id = 1 and (p_force or last_at < now() - interval '3 seconds');
  if not found then return; end if;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'ooo_push_sweep_url'$q$ into v_url;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'ooo_push_sweep_secret'$q$ into v_secret;
  if v_url is null or v_secret is null then return; end if;
  execute $q$select net.http_post(url := $1, body := '{}'::jsonb,
            headers := jsonb_build_object('Content-Type', 'application/json', 'x-ooo-sweep', $2),
            timeout_milliseconds := 10000)$q$ using v_url, v_secret;
exception when others then
  return; -- the timer's next sweep picks up anything a failed ping missed
end;
$$;

-- ── Planning: a new inbox item → delivery attempts ───────────────────────────
create function public.notifications_plan_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  st record;
  v_until timestamptz;
  v_bypass boolean := new.priority = 'urgent' or new.event_type = 'push.test';
begin
  if not public.push_essential(new.event_type) and new.priority <> 'urgent' then return null; end if; -- digest
  if not v_bypass and not public.push_category_on(new.user_id, new.household_id, new.category) then return null; end if;
  select * into st from public.push_settings_for(new.user_id);
  v_until := case when v_bypass then null else public.push_quiet_until(st.quiet_start, st.quiet_end, now()) end;
  insert into public.delivery_attempts (notification_id, user_id, subscription_id, status, next_attempt_at, defer_reason)
  select new.id, new.user_id, s.id, 'pending', v_until, case when v_until is not null then 'quiet_hours' end
  from public.push_subscriptions s where s.user_id = new.user_id;
  if found and v_until is null then perform public.push_ping(); end if;
  return null;
end;
$$;
create trigger notifications_plan_push after insert on public.notifications
  for each row execute function public.notifications_plan_push();

-- ── Sending (service role only: the app's server) ────────────────────────────
create function public.claim_push_attempts(p_limit int default 50)
returns table (attempt_id bigint, endpoint text, p256dh text, auth_secret text, title text, body text,
               deep_link text, tag text, urgent boolean)
language plpgsql security definer set search_path = '' as $$
begin
  -- Never deliver yesterday's news: a day-old attempt, or one whose phone is gone, is given up.
  update public.delivery_attempts set status = 'gave_up', error = 'stale', claimed_until = null
   where status in ('pending', 'failed') and created_at < now() - interval '24 hours';
  update public.delivery_attempts set status = 'gave_up', error = 'unsubscribed', claimed_until = null
   where status in ('pending', 'failed') and subscription_id is null;
  return query
  with due as (
    select a.id from public.delivery_attempts a
     where a.status in ('pending', 'failed')
       and (a.next_attempt_at is null or a.next_attempt_at <= now())
       and (a.claimed_until is null or a.claimed_until < now())
     order by a.id
     limit greatest(1, least(p_limit, 200))
     for update skip locked
  ), claimed as (
    update public.delivery_attempts a set claimed_until = now() + interval '2 minutes'
      from due where a.id = due.id
    returning a.id, a.subscription_id, a.notification_id
  )
  select c.id, s.endpoint, s.p256dh, s.auth_secret, n.push_title, n.push_body, n.deep_link,
         coalesce(n.tag, 'ooo-' || n.id::text), n.priority = 'urgent'
    from claimed c
    join public.push_subscriptions s on s.id = c.subscription_id
    join public.notifications n on n.id = c.notification_id;
end;
$$;

create function public.finish_push_attempt(p_attempt bigint, p_outcome text, p_status int, p_error text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.delivery_attempts;
  v_wait int;
begin
  select * into a from public.delivery_attempts where id = p_attempt for update;
  if not found then return; end if;
  if p_outcome = 'sent' then
    update public.delivery_attempts set status = 'sent', http_status = p_status, error = null, claimed_until = null
      where id = a.id;
    update public.push_subscriptions set last_success_at = now(), failure_count = 0 where id = a.subscription_id;
  elsif p_outcome = 'gone' then
    update public.delivery_attempts set status = 'gave_up', http_status = p_status, error = 'unsubscribed',
      claimed_until = null where id = a.id;
    delete from public.push_subscriptions where id = a.subscription_id;
  elsif p_outcome = 'retry' then
    v_wait := public.push_backoff_minutes(a.attempt);
    update public.delivery_attempts set
      status = case when v_wait is null then 'gave_up' else 'failed' end::public.delivery_status,
      attempt = a.attempt + 1,
      next_attempt_at = case when v_wait is null then null else now() + make_interval(mins => v_wait) end,
      http_status = p_status, error = left(p_error, 200), claimed_until = null
      where id = a.id;
    update public.push_subscriptions set failure_count = failure_count + 1 where id = a.subscription_id;
  elsif p_outcome = 'drop' then
    update public.delivery_attempts set status = 'gave_up', http_status = p_status, error = left(p_error, 200),
      claimed_until = null where id = a.id;
  else
    raise exception 'unknown push outcome' using errcode = '22023';
  end if;
end;
$$;

-- From 20:00 IST, once per India day, a count-only digest for residents with non-urgent,
-- non-essential unread items from the last day in categories they haven't switched off.
create function public.claim_push_digests(p_now timestamptz default now())
returns table (user_id uuid, item_count int, subscriptions jsonb)
language plpgsql security definer set search_path = '' as $$
declare v_today date := (p_now at time zone 'Asia/Kolkata')::date;
begin
  if extract(hour from p_now at time zone 'Asia/Kolkata') < 20 then return; end if;
  return query
  with counts as (
    select n.user_id, count(*)::int as c
      from public.notifications n
     where n.created_at > p_now - interval '24 hours' and n.created_at <= p_now and n.read_at is null
       and n.priority <> 'urgent' and not public.push_essential(coalesce(n.event_type, ''))
       and public.push_category_on(n.user_id, n.household_id, n.category)
       and exists (select 1 from public.push_subscriptions s where s.user_id = n.user_id)
       and (select d.digest from public.push_settings_for(n.user_id) d)
     group by n.user_id
  ), fresh as (
    insert into public.push_digests (user_id, ist_date, item_count)
    select counts.user_id, v_today, counts.c from counts
    on conflict do nothing
    returning push_digests.user_id, push_digests.item_count
  )
  select f.user_id, f.item_count,
         (select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth_secret))
            from public.push_subscriptions s where s.user_id = f.user_id)
    from fresh f;
end;
$$;

create function public.forget_push_subscription(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where id = p_id;
$$;

-- Is there anything for a sweep to do? Lets the timer skip calling the app when idle.
create function public.push_work_due() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.delivery_attempts a where a.status in ('pending', 'failed')
                   and (a.next_attempt_at is null or a.next_attempt_at <= now())
                   and (a.claimed_until is null or a.claimed_until < now()))
      or (extract(hour from now() at time zone 'Asia/Kolkata') >= 20
          and exists (select 1 from public.push_subscriptions s
                       where not exists (select 1 from public.push_digests d where d.user_id = s.user_id
                                           and d.ist_date = (now() at time zone 'Asia/Kolkata')::date)));
$$;

create function public.push_timer() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.push_work_due() then perform public.push_ping(true); end if;
end;
$$;

-- ── "Send a test notification" (a resident, for their own phones) ─────────────
create function public.push_test() returns int
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  h uuid;
  phones int;
begin
  if me is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select m.household_id into h from public.memberships m
   where m.user_id = me and m.status in ('active', 'departing') order by m.joined_at nulls last limit 1;
  if h is null then raise exception 'not a resident' using errcode = '42501'; end if;
  if exists (select 1 from public.notifications n where n.user_id = me and n.event_type = 'push.test'
               and n.created_at > now() - interval '1 minute') then
    raise exception 'one test a minute' using errcode = '22023';
  end if;
  select count(*)::int into phones from public.push_subscriptions s where s.user_id = me;
  insert into public.notifications (household_id, user_id, category, priority, title, body, push_title, push_body,
                                    deep_link, event_type, tag)
  values (h, me, 'system', 'normal', 'Test notification', 'You asked OOO for a test notification.', 'OOO',
          'Test notification: phone notifications are working.', '/profile/notifications', 'push.test', 'push-test');
  return phones;
end;
$$;

revoke execute on function
  public.push_essential(text), public.push_quiet_until(time, time, timestamptz), public.push_backoff_minutes(int),
  public.push_settings_for(uuid), public.push_category_on(uuid, uuid, text), public.push_ping(boolean),
  public.notifications_plan_push(), public.claim_push_attempts(int), public.finish_push_attempt(bigint, text, int, text),
  public.claim_push_digests(timestamptz), public.forget_push_subscription(uuid), public.push_work_due(), public.push_timer(),
  public.push_test()
  from public, anon, authenticated, service_role;
grant execute on function public.claim_push_attempts(int), public.finish_push_attempt(bigint, text, int, text),
  public.claim_push_digests(timestamptz), public.forget_push_subscription(uuid) to service_role;
grant execute on function public.push_test() to authenticated;

-- The timer: every 5 minutes, call the app only when something is due. Skipped where pg_cron is missing.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('ooo-push-sweep', '*/5 * * * *', 'select public.push_timer()');
  end if;
end;
$$;
