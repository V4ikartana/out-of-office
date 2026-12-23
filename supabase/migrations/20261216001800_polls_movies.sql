-- OOO migration 0018: polls (BR-DEC-01, FSD §6.10) and movies (BR-FUN-01, FSD §6.11), slice 11 part 3.
-- A poll is advice: nothing here touches a governed setting (AC1). Votes are attributed and changeable
-- until close; nobody is listed as "didn't vote". Movies take user-entered titles only and refuse links
-- (no piracy links, AC2). A closed movie-night poll goes on the calendar only when a resident confirms it (AC3).
-- Ratings are private to the rater; the household sees an average and a count.

create type public.poll_type as enum ('yes_no_abstain', 'single_choice', 'multi_choice');
create type public.poll_show_results as enum ('after_vote', 'after_close');
create type public.poll_status as enum ('open', 'closed', 'cancelled');
create type public.movie_status as enum ('suggested', 'watched', 'removed');
create type public.movie_genre as enum ('action', 'comedy', 'drama', 'thriller', 'horror', 'romance', 'scifi',
                                        'animation', 'documentary', 'other');

-- Same rule as containsLink in src/domain/movies: a scheme, www., or a domain followed by a path.
create function public.has_link(t text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(t ~* '(https?:|ftp:|www\.|[a-z0-9-]+\.[a-z]{2,}/)', false);
$$;

create table public.movies (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120 and not public.has_link(title)),
  year int check (year between 1888 and 2200),
  genres public.movie_genre[] not null default '{}' check (cardinality(genres) <= 5),
  where_to_watch text check (char_length(where_to_watch) between 1 and 80 and not public.has_link(where_to_watch)),
  status public.movie_status not null default 'suggested',
  watched_on date,
  added_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index movies_household on public.movies (household_id, status);

create table public.movie_ratings (
  movie_id uuid not null references public.movies (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  stars int not null check (stars between 1 and 5),
  updated_at timestamptz not null default now(),
  primary key (movie_id, user_id)
);

create table public.polls (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  question text not null check (char_length(question) between 3 and 140 and not public.has_id_number(question)),
  type public.poll_type not null,
  options text[] not null check (cardinality(options) between 2 and 8),
  deadline timestamptz not null,
  show_results public.poll_show_results not null,
  eligible uuid[] not null,
  status public.poll_status not null default 'open',
  closed_at timestamptz,
  movie_ids uuid[],
  night_at timestamptz,
  event_id uuid references public.calendar_events (id),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  check ((movie_ids is null) = (night_at is null)),
  check (movie_ids is null or cardinality(movie_ids) = cardinality(options))
);
create index polls_household on public.polls (household_id, created_at desc);

create table public.poll_votes (
  poll_id uuid not null references public.polls (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  choices int[] not null check (cardinality(choices) between 1 and 8),
  comment text check (char_length(comment) between 1 and 280 and not public.has_id_number(comment)),
  updated_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

-- Open until the deadline passes; no job needed to close it.
create function public.poll_is_open(p public.polls) returns boolean
language sql stable set search_path = '' as $$
  select p.status = 'open' and now() < p.deadline;
$$;

-- Others' votes show after you vote (if the poll says so) or once it closes.
create function public.can_see_poll_votes(p_poll uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.polls p
    where p.id = p_poll and public.is_member(p.household_id)
      and (not public.poll_is_open(p)
           or (p.show_results = 'after_vote'
               and exists (select 1 from public.poll_votes v where v.poll_id = p.id and v.user_id = auth.uid()))));
$$;

create function public.create_poll(
  p_household uuid, p_question text, p_type public.poll_type, p_options text[], p_deadline timestamptz,
  p_show_results public.poll_show_results, p_movie_ids uuid[], p_night_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  opts text[];
  members uuid[] := public.active_member_ids(p_household);
  p_id uuid;
begin
  perform public.assert_member(p_household);
  if p_deadline < now() + interval '1 hour' or p_deadline > now() + interval '30 days' then
    raise exception 'set a deadline between 1 hour and 30 days from now' using errcode = '22023';
  end if;
  if p_movie_ids is not null then
    if p_type = 'yes_no_abstain' then raise exception 'a movie night poll lists films' using errcode = '22023'; end if;
    if cardinality(p_movie_ids) <> cardinality(array(select distinct unnest(p_movie_ids))) then
      raise exception 'each film appears once' using errcode = '22023';
    end if;
    opts := array(select m.title from unnest(p_movie_ids) with ordinality u(id, n)
                  join public.movies m on m.id = u.id and m.household_id = p_household and m.status = 'suggested'
                  order by u.n);
    if cardinality(opts) <> cardinality(p_movie_ids) then
      raise exception 'choose films from the watchlist' using errcode = '22023';
    end if;
    if p_night_at is null or p_night_at < now() or p_night_at > now() + interval '90 days' then
      raise exception 'choose a movie night in the next 90 days' using errcode = '22023';
    end if;
  elsif p_type = 'yes_no_abstain' then
    opts := array['Yes', 'No', 'Abstain'];
  else
    opts := array(select btrim(o) from unnest(p_options) o where btrim(o) <> '');
    if cardinality(opts) not between 2 and 8 then raise exception 'give 2 to 8 options' using errcode = '22023'; end if;
    if exists (select 1 from unnest(opts) o where char_length(o) > 60 or public.has_id_number(o)) then
      raise exception 'keep each option under 60 characters' using errcode = '22023';
    end if;
    if cardinality(opts) <> (select count(distinct lower(o)) from unnest(opts) o) then
      raise exception 'each option must be different' using errcode = '22023';
    end if;
  end if;
  insert into public.polls (household_id, question, type, options, deadline, show_results, eligible, movie_ids, night_at,
                            created_by)
    values (p_household, btrim(p_question), p_type, opts, p_deadline, p_show_results, members, p_movie_ids,
            case when p_movie_ids is null then null else p_night_at end, auth.uid())
    returning id into p_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'poll.created', 'poll', p_id, left(btrim(p_question), 140));
  perform public.enqueue_event(p_household, 'poll.created', p_id, auth.uid(),
    array(select m from unnest(members) m where m <> auth.uid()), '{}'::jsonb, 'poll.created:' || p_id::text);
  return p_id;
end;
$$;

create function public.vote_poll(p_poll uuid, p_choices int[], p_comment text)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.polls;
begin
  select * into p from public.polls where id = p_poll;
  if not found then raise exception 'poll not found' using errcode = 'P0002'; end if;
  perform public.assert_member(p.household_id);
  if not (auth.uid() = any (p.eligible)) then raise exception 'this poll wasn''t open to you' using errcode = '42501'; end if;
  if not public.poll_is_open(p) then raise exception 'this poll has closed' using errcode = '22023'; end if;
  if p_choices is null or cardinality(p_choices) < 1
     or (p.type <> 'multi_choice' and cardinality(p_choices) <> 1)
     or cardinality(p_choices) <> cardinality(array(select distinct unnest(p_choices)))
     or exists (select 1 from unnest(p_choices) c where c < 0 or c >= cardinality(p.options)) then
    raise exception 'choose from the options' using errcode = '22023';
  end if;
  insert into public.poll_votes (poll_id, household_id, user_id, choices, comment)
    values (p.id, p.household_id, auth.uid(), p_choices, nullif(btrim(p_comment), ''))
    on conflict (poll_id, user_id) do update set choices = excluded.choices, comment = excluded.comment, updated_at = now();
end;
$$;

-- Whoever asked can close early or cancel; a poll decides nothing either way.
create function public.end_poll(p_poll uuid, p_status public.poll_status)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.polls;
begin
  select * into p from public.polls where id = p_poll for update;
  if not found then raise exception 'poll not found' using errcode = 'P0002'; end if;
  perform public.assert_member(p.household_id);
  if p.created_by <> auth.uid() then raise exception 'only whoever asked can end it early' using errcode = '42501'; end if;
  if p_status not in ('closed', 'cancelled') then raise exception 'close or cancel' using errcode = '22023'; end if;
  if not public.poll_is_open(p) then raise exception 'this poll has closed' using errcode = '22023'; end if;
  update public.polls set status = p_status, closed_at = now() where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p.household_id, auth.uid(), 'poll.' || p_status::text, 'poll', p.id, left(p.question, 140));
  if p_status = 'closed' then
    perform public.enqueue_event(p.household_id, 'poll.closed', p.id, auth.uid(),
      array(select m from unnest(p.eligible) m where m <> auth.uid()), '{}'::jsonb, 'poll.closed:' || p.id::text);
  end if;
end;
$$;

-- FSD-FUN-01-AC3: a resident confirms which film won, and only then is it put on the calendar.
create function public.confirm_movie_night(p_poll uuid, p_option int, p_starts_at timestamptz, p_snacks text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.polls;
  e_id uuid;
begin
  select * into p from public.polls where id = p_poll for update;
  if not found or p.movie_ids is null then raise exception 'movie night poll not found' using errcode = 'P0002'; end if;
  perform public.assert_member(p.household_id);
  if p.status = 'cancelled' then raise exception 'this poll was cancelled' using errcode = '22023'; end if;
  if public.poll_is_open(p) then raise exception 'wait for the poll to close' using errcode = '22023'; end if;
  if p.event_id is not null then raise exception 'this movie night is already on the calendar' using errcode = '22023'; end if;
  if p_option is null or p_option < 0 or p_option >= cardinality(p.options) then
    raise exception 'choose the film' using errcode = '22023';
  end if;
  if p_snacks is not null and (char_length(p_snacks) > 400 or public.has_link(p_snacks) or public.has_id_number(p_snacks)) then
    raise exception 'keep the snack list short, with no links' using errcode = '22023';
  end if;
  e_id := public.save_calendar_event(p.household_id, null, left('Movie night: ' || p.options[p_option + 1], 80), false,
    p_starts_at, null, null, case when nullif(btrim(p_snacks), '') is null then null else left('Snacks: ' || btrim(p_snacks), 500) end);
  update public.polls set event_id = e_id, status = 'closed', closed_at = coalesce(closed_at, now()) where id = p.id;
  return e_id;
end;
$$;

create function public.add_movie(p_household uuid, p_title text, p_year int, p_genres public.movie_genre[], p_where text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m_id uuid;
begin
  perform public.assert_member(p_household);
  if p_year is not null and p_year > extract(year from now())::int + 2 then
    raise exception 'that year is too far ahead' using errcode = '22023';
  end if;
  insert into public.movies (household_id, title, year, genres, where_to_watch, added_by)
    values (p_household, btrim(p_title), p_year, coalesce(array(select distinct unnest(p_genres)), '{}'),
            nullif(btrim(p_where), ''), auth.uid())
    returning id into m_id;
  return m_id;
end;
$$;

create function public.set_movie_status(p_id uuid, p_status public.movie_status)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.movies;
begin
  select * into m from public.movies where id = p_id for update;
  if not found then raise exception 'film not found' using errcode = 'P0002'; end if;
  perform public.assert_member(m.household_id);
  update public.movies set status = p_status,
    watched_on = case when p_status = 'watched' then coalesce(m.watched_on, (now() at time zone 'Asia/Kolkata')::date)
                      when p_status = 'suggested' then null else m.watched_on end,
    updated_at = now()
  where id = m.id;
end;
$$;

-- Your own rating; null takes it back.
create function public.rate_movie(p_id uuid, p_stars int)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.movies;
begin
  select * into m from public.movies where id = p_id;
  if not found then raise exception 'film not found' using errcode = 'P0002'; end if;
  perform public.assert_member(m.household_id);
  if m.status <> 'watched' then raise exception 'rate it after you''ve watched it' using errcode = '22023'; end if;
  if p_stars is null then
    delete from public.movie_ratings where movie_id = m.id and user_id = auth.uid();
  else
    insert into public.movie_ratings (movie_id, household_id, user_id, stars) values (m.id, m.household_id, auth.uid(), p_stars)
      on conflict (movie_id, user_id) do update set stars = excluded.stars, updated_at = now();
  end if;
end;
$$;

-- The household view of ratings: average and count only (no per-person comparison).
create function public.movie_rating_summary(p_household uuid)
returns table (movie_id uuid, average numeric, ratings int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  return query select r.movie_id, round(avg(r.stars), 1), count(*)::int
    from public.movie_ratings r where r.household_id = p_household group by r.movie_id;
end;
$$;

create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' when 'repair' then 'repairs' when 'poll' then 'decisions' else 'system' end,
    case when p_type = 'repair.urgent' then 'urgent' else 'normal' end::public.notification_priority,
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
      when 'poll.created' then 'New poll'
      when 'poll.closed' then 'Poll closed'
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
      when 'poll.created' then 'There''s a new household poll. Voting is optional.'
      when 'poll.closed' then 'A household poll closed.'
      else 'Something changed in OOO.' end,
    case
      when p_type like 'guest.%' then '/household/guests/' || p_entity::text
      when p_type like 'proposal.%' then '/household/decisions/' || p_entity::text
      when p_type like 'settlement.%' then '/finance/settlements'
      when p_type like 'poll.%' then '/household/polls/' || p_entity::text
      when p_type like 'repair.%' then '/household/issues/' || p_entity::text
      when p_type like 'service.%' and p_payload->>'provider_id' is not null then '/household/staff/' || (p_payload->>'provider_id')
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;

-- ── RLS ─────────────────────────────────────────────────────────────────────
alter table public.movies enable row level security;
alter table public.movie_ratings enable row level security;
alter table public.polls enable row level security;
alter table public.poll_votes enable row level security;
create policy movies_select on public.movies for select to authenticated using (public.is_member(household_id));
create policy movie_ratings_own on public.movie_ratings for select to authenticated using (user_id = auth.uid());
create policy polls_select on public.polls for select to authenticated using (public.is_member(household_id));
create policy poll_votes_select on public.poll_votes for select to authenticated
  using (user_id = auth.uid() or public.can_see_poll_votes(poll_id));

-- ── Grants (D-009, D-021) ────────────────────────────────────────────────────
revoke all on public.movies, public.movie_ratings, public.polls, public.poll_votes from public, anon, authenticated;
grant select on public.movies, public.movie_ratings, public.polls, public.poll_votes to authenticated;

revoke execute on function
  public.has_link(text),
  public.poll_is_open(public.polls),
  public.can_see_poll_votes(uuid),
  public.create_poll(uuid, text, public.poll_type, text[], timestamptz, public.poll_show_results, uuid[], timestamptz),
  public.vote_poll(uuid, int[], text),
  public.end_poll(uuid, public.poll_status),
  public.confirm_movie_night(uuid, int, timestamptz, text),
  public.add_movie(uuid, text, int, public.movie_genre[], text),
  public.set_movie_status(uuid, public.movie_status),
  public.rate_movie(uuid, int),
  public.movie_rating_summary(uuid),
  public.notification_meta(text, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.has_link(text), public.poll_is_open(public.polls), public.can_see_poll_votes(uuid) to authenticated;
grant execute on function
  public.create_poll(uuid, text, public.poll_type, text[], timestamptz, public.poll_show_results, uuid[], timestamptz),
  public.vote_poll(uuid, int[], text),
  public.end_poll(uuid, public.poll_status),
  public.confirm_movie_night(uuid, int, timestamptz, text),
  public.add_movie(uuid, text, int, public.movie_genre[], text),
  public.set_movie_status(uuid, public.movie_status),
  public.rate_movie(uuid, int),
  public.movie_rating_summary(uuid)
  to authenticated;
