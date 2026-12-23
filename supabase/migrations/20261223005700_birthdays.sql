-- Migration 0057 (D-087): birthdays, planned in secret.
-- The secret is kept here, not on the screen: the birthday person's own rows are refused by policy, every write
-- checks again, and nothing goes in the activity record, which every resident can read.

-- Day and month only. No year is stored, so no age can be worked out.
create table public.birthdays (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  month int not null check (month between 1 and 12),
  day int not null check (day between 1 and 31),
  updated_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

-- The planning space. person_id is whose birthday it is, and on_day the date it falls on that year.
create table public.birthday_ideas (
  id uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  person_id uuid not null references auth.users (id) on delete cascade,
  on_day date not null,
  body text not null check (body = btrim(body) and char_length(body) between 1 and 140),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (created_by <> person_id)
);
create index birthday_ideas_by_person on public.birthday_ideas (household_id, person_id, on_day);

create table public.birthday_idea_votes (
  idea_id uuid not null references public.birthday_ideas (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  person_id uuid not null references auth.users (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (idea_id, user_id),
  check (user_id <> person_id)
);

create table public.birthday_plans (
  household_id uuid not null references public.households (id) on delete cascade,
  person_id uuid not null references auth.users (id) on delete cascade,
  on_day date not null,
  what text not null check (what = btrim(what) and char_length(what) between 1 and 140),
  at_time text check (char_length(at_time) between 1 and 60),
  at_place text check (char_length(at_place) between 1 and 80),
  updated_by uuid not null references auth.users (id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (household_id, person_id, on_day),
  check (updated_by <> person_id)
);

create table public.birthday_notes (
  household_id uuid not null references public.households (id) on delete cascade,
  person_id uuid not null references auth.users (id) on delete cascade,
  on_day date not null,
  author_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (body = btrim(body) and char_length(body) between 1 and 280),
  updated_at timestamptz not null default now(),
  primary key (household_id, person_id, on_day, author_id),
  check (author_id <> person_id)
);

-- ── Dates ────────────────────────────────────────────────────────────────────
-- 29 February falls on the 28th when there isn't one. Mirrored by birthdayOn in src/domain/occasions.
create function public.birthday_on(p_month int, p_day int, p_year int) returns date
language sql immutable set search_path = '' as $$
  select case when p_month = 2 and p_day = 29 and extract(day from make_date(p_year, 3, 1) - 1) < 29
              then make_date(p_year, 2, 28) else make_date(p_year, p_month, p_day) end;
$$;
create function public.next_birthday(p_month int, p_day int, p_from date) returns date
language sql immutable set search_path = '' as $$
  select case when d >= p_from then d else public.birthday_on(p_month, p_day, extract(year from p_from)::int + 1) end
  from (select public.birthday_on(p_month, p_day, extract(year from p_from)::int) d) x;
$$;

-- ── My birthday ──────────────────────────────────────────────────────────────
create function public.wipe_birthday_space(p_household uuid, p_person uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.birthday_ideas where household_id = p_household and person_id = p_person;
  delete from public.birthday_plans where household_id = p_household and person_id = p_person;
  delete from public.birthday_notes where household_id = p_household and person_id = p_person;
$$;

-- Null removes it. Any real change clears whatever was being planned: otherwise someone could move their
-- birthday to today and read it early. The answer is the same whether or not there was a plan.
create function public.set_my_birthday(p_household uuid, p_month int, p_day int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  if exists (select 1 from public.birthdays where household_id = p_household and user_id = auth.uid() and month = p_month and day = p_day) then
    return;
  end if;
  if p_month is not null then perform make_date(2028, p_month, p_day); end if; -- a leap year, so 29 February is allowed
  delete from public.birthdays where household_id = p_household and user_id = auth.uid();
  perform public.wipe_birthday_space(p_household, auth.uid());
  if p_month is not null then
    insert into public.birthdays (household_id, user_id, month, day) values (p_household, auth.uid(), p_month, p_day);
  end if;
end;
$$;

-- Moving out takes the birthday and its planning space with it.
create function public.forget_birthday() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.birthdays where household_id = new.household_id and user_id = new.user_id;
  perform public.wipe_birthday_space(new.household_id, new.user_id);
  return null;
end;
$$;
create trigger memberships_forget_birthday after update of status on public.memberships
  for each row when (new.status = 'left' and old.status <> 'left') execute function public.forget_birthday();

-- ── Planning someone else's ──────────────────────────────────────────────────
-- Internal: the day being planned. One answer for "yours", "too early" and "no birthday", so nothing leaks.
create function public.assert_birthday_planner(p_household uuid, p_person uuid) returns date
language plpgsql stable security definer set search_path = '' as $$
declare d date;
begin
  perform public.assert_member(p_household);
  select public.next_birthday(b.month, b.day, public.ist_today()) into d from public.birthdays b
    where b.household_id = p_household and b.user_id = p_person and p_person <> auth.uid()
      and b.user_id = any (public.active_member_ids(p_household));
  if d is null or d > public.ist_today() + 14 then raise exception 'planning is not open' using errcode = '42501'; end if;
  return d;
end;
$$;

create function public.add_birthday_idea(p_household uuid, p_person uuid, p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare d date := public.assert_birthday_planner(p_household, p_person);
begin
  if (select count(*) from public.birthday_ideas where household_id = p_household and person_id = p_person and on_day = d) >= 30 then
    raise exception 'that is plenty of ideas' using errcode = '22023';
  end if;
  insert into public.birthday_ideas (id, household_id, person_id, on_day, body, created_by)
    values (p_id, p_household, p_person, d, btrim(p_body), auth.uid()) on conflict (id) do nothing;
  if found then
    insert into public.birthday_idea_votes (idea_id, household_id, person_id, user_id) values (p_id, p_household, p_person, auth.uid());
  end if;
end;
$$;

create function public.remove_birthday_idea(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.birthday_ideas i where i.id = p_id and i.created_by = auth.uid() and public.is_member(i.household_id);
end;
$$;

create function public.set_birthday_idea_vote(p_idea uuid, p_in boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.birthday_ideas;
begin
  select * into i from public.birthday_ideas where id = p_idea and person_id <> auth.uid();
  perform public.assert_birthday_planner(i.household_id, i.person_id);
  if p_in then
    insert into public.birthday_idea_votes (idea_id, household_id, person_id, user_id)
      values (i.id, i.household_id, i.person_id, auth.uid()) on conflict do nothing;
  else
    delete from public.birthday_idea_votes where idea_id = i.id and user_id = auth.uid();
  end if;
end;
$$;

-- One plan, which any of the planners can change. An empty "what" clears it.
create function public.set_birthday_plan(p_household uuid, p_person uuid, p_what text, p_time text, p_place text) returns void
language plpgsql security definer set search_path = '' as $$
declare d date := public.assert_birthday_planner(p_household, p_person);
begin
  if coalesce(btrim(p_what), '') = '' then
    delete from public.birthday_plans where household_id = p_household and person_id = p_person and on_day = d;
    return;
  end if;
  insert into public.birthday_plans (household_id, person_id, on_day, what, at_time, at_place, updated_by)
    values (p_household, p_person, d, btrim(p_what), nullif(btrim(p_time), ''), nullif(btrim(p_place), ''), auth.uid())
    on conflict (household_id, person_id, on_day) do update
      set what = excluded.what, at_time = excluded.at_time, at_place = excluded.at_place, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

create function public.set_birthday_note(p_household uuid, p_person uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare d date := public.assert_birthday_planner(p_household, p_person);
begin
  if coalesce(btrim(p_body), '') = '' then
    delete from public.birthday_notes where household_id = p_household and person_id = p_person and on_day = d and author_id = auth.uid();
    return;
  end if;
  insert into public.birthday_notes (household_id, person_id, on_day, author_id, body)
    values (p_household, p_person, d, auth.uid(), btrim(p_body))
    on conflict (household_id, person_id, on_day, author_id) do update set body = excluded.body, updated_at = now();
end;
$$;

-- ── Access ───────────────────────────────────────────────────────────────────
alter table public.birthdays enable row level security;
alter table public.birthday_ideas enable row level security;
alter table public.birthday_idea_votes enable row level security;
alter table public.birthday_plans enable row level security;
alter table public.birthday_notes enable row level security;

-- A resident's connected AI agent carries a client_id and can read what they can (0052). Not this.
create function public.not_an_agent() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'client_id', '') = '';
$$;

create policy birthdays_select on public.birthdays for select to authenticated using (public.is_member(household_id));
-- Ideas are never shown to the birthday person, not even afterwards.
create policy birthday_ideas_select on public.birthday_ideas for select to authenticated
  using (public.is_member(household_id) and public.not_an_agent() and person_id <> auth.uid());
create policy birthday_idea_votes_select on public.birthday_idea_votes for select to authenticated
  using (public.is_member(household_id) and public.not_an_agent() and person_id <> auth.uid());
-- The plan and the notes open to them at midnight in India on the day, for a week.
create policy birthday_plans_select on public.birthday_plans for select to authenticated
  using (public.is_member(household_id) and public.not_an_agent() and (person_id <> auth.uid() or public.ist_today() between on_day and on_day + 7));
create policy birthday_notes_select on public.birthday_notes for select to authenticated
  using (public.is_member(household_id) and public.not_an_agent() and (person_id <> auth.uid() or public.ist_today() between on_day and on_day + 7));

revoke all on public.birthdays, public.birthday_ideas, public.birthday_idea_votes, public.birthday_plans, public.birthday_notes
  from public, anon, authenticated;
grant select on public.birthdays, public.birthday_ideas, public.birthday_idea_votes, public.birthday_plans, public.birthday_notes
  to authenticated;

revoke all on function
  public.not_an_agent(), public.birthday_on(int, int, int), public.next_birthday(int, int, date), public.wipe_birthday_space(uuid, uuid),
  public.forget_birthday(), public.assert_birthday_planner(uuid, uuid),
  public.set_my_birthday(uuid, int, int), public.add_birthday_idea(uuid, uuid, uuid, text), public.remove_birthday_idea(uuid),
  public.set_birthday_idea_vote(uuid, boolean), public.set_birthday_plan(uuid, uuid, text, text, text), public.set_birthday_note(uuid, uuid, text)
from public, anon, authenticated;
grant execute on function
  public.ist_today(), public.not_an_agent(), -- both used by the policies above
  public.set_my_birthday(uuid, int, int), public.add_birthday_idea(uuid, uuid, uuid, text), public.remove_birthday_idea(uuid),
  public.set_birthday_idea_vote(uuid, boolean), public.set_birthday_plan(uuid, uuid, text, text, text), public.set_birthday_note(uuid, uuid, text)
to authenticated;
