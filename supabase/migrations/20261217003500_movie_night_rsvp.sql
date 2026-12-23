-- "Who's in" for movie night (D-057). Each resident says whether they're coming, if they want to.
-- Like meals (D-025): your answer is visible only to you; the household sees counts, never names.
-- Not answering is fine and is never shown as "out".

create table public.movie_night_rsvps (
  household_id uuid not null references public.households (id) on delete cascade,
  event_id uuid not null references public.calendar_events (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  going boolean not null,
  updated_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table public.movie_night_rsvps enable row level security;
create policy movie_night_rsvps_own on public.movie_night_rsvps for select to authenticated
  using (user_id = auth.uid() and public.is_member(household_id));
revoke all on public.movie_night_rsvps from public, anon, authenticated;
grant select on public.movie_night_rsvps to authenticated;

-- Say you're in or out, or clear your answer (null). Only for a confirmed movie night that hasn't
-- happened more than a few hours ago.
create function public.set_movie_night_rsvp(p_event uuid, p_going boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.calendar_events;
begin
  select * into e from public.calendar_events where id = p_event;
  if not found then raise exception 'movie night not found' using errcode = 'P0002'; end if;
  perform public.assert_member(e.household_id);
  if not exists (select 1 from public.polls where event_id = p_event and movie_ids is not null) then
    raise exception 'that is not a movie night' using errcode = '22023';
  end if;
  if e.cancelled_at is not null then raise exception 'that movie night was cancelled' using errcode = '22023'; end if;
  if e.starts_at < now() - interval '6 hours' then raise exception 'that movie night is over' using errcode = '22023'; end if;
  if p_going is null then
    delete from public.movie_night_rsvps where event_id = p_event and user_id = auth.uid();
  else
    insert into public.movie_night_rsvps (household_id, event_id, user_id, going)
    values (e.household_id, p_event, auth.uid(), p_going)
    on conflict (event_id, user_id) do update set going = excluded.going, updated_at = now();
  end if;
end;
$$;

-- Counts only: how many said they're in, how many can't, and how many residents there are.
create function public.movie_night_counts(p_event uuid)
returns table (going int, not_going int, residents int)
language plpgsql stable security definer set search_path = '' as $$
declare hh uuid;
begin
  select household_id into hh from public.calendar_events where id = p_event;
  if hh is null then raise exception 'movie night not found' using errcode = 'P0002'; end if;
  perform public.assert_member(hh);
  return query
    select
      (select count(*)::int from public.movie_night_rsvps r join public.memberships m
         on m.household_id = hh and m.user_id = r.user_id and m.status in ('active', 'departing')
       where r.event_id = p_event and r.going),
      (select count(*)::int from public.movie_night_rsvps r join public.memberships m
         on m.household_id = hh and m.user_id = r.user_id and m.status in ('active', 'departing')
       where r.event_id = p_event and not r.going),
      (select count(*)::int from public.memberships where household_id = hh and status in ('active', 'departing'));
end;
$$;

revoke execute on function public.set_movie_night_rsvp(uuid, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.movie_night_counts(uuid) from public, anon, authenticated, service_role;
grant execute on function public.set_movie_night_rsvp(uuid, boolean) to authenticated;
grant execute on function public.movie_night_counts(uuid) to authenticated;
