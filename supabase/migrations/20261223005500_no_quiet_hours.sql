-- 0055: no quiet hours (D-084). Alerts that buzz a phone go out straight away, at any hour.
-- Saved times stay in notification_settings.quiet_start/quiet_end but nothing reads them any more.
-- Pushes already held keep the time they were given.

create or replace function public.notifications_plan_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.push_essential(new.event_type) and new.priority <> 'urgent' then return null; end if; -- digest
  if new.priority <> 'urgent' and new.event_type <> 'push.test'
     and not public.push_category_on(new.user_id, new.household_id, new.category) then return null; end if;
  insert into public.delivery_attempts (notification_id, user_id, subscription_id, status)
  select new.id, new.user_id, s.id, 'pending' from public.push_subscriptions s where s.user_id = new.user_id;
  if found then perform public.push_ping(); end if;
  return null;
end;
$$;

drop function public.push_quiet_until(time, time, timestamptz);
