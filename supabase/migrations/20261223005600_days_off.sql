-- Migration 0056 (D-087): days off and festivals.
-- A holiday closes the office; a festival doesn't. Residents keep the list themselves. Answers say who is up
-- for plans: everyone can see them, and nobody is ever listed as not having answered.

create type public.holiday_answer as enum ('in', 'maybe', 'out');

create table public.holidays (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  first_day date not null,
  last_day date not null,
  look text not null check (look ~ '^[a-z]{2,20}$'),
  office_closed boolean not null default true,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, household_id),
  check (last_day between first_day and first_day + 6)
);
create index holidays_by_day on public.holidays (household_id, first_day);

create table public.holiday_answers (
  holiday_id uuid not null,
  household_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  answer public.holiday_answer not null,
  updated_at timestamptz not null default now(),
  primary key (holiday_id, user_id),
  foreign key (holiday_id, household_id) references public.holidays (id, household_id) on delete cascade
);

create table public.holiday_ideas (
  id uuid primary key,
  holiday_id uuid not null,
  household_id uuid not null,
  body text not null check (body = btrim(body) and char_length(body) between 1 and 140),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (id, household_id),
  foreign key (holiday_id, household_id) references public.holidays (id, household_id) on delete cascade
);
create index holiday_ideas_by_holiday on public.holiday_ideas (holiday_id);

create table public.holiday_idea_votes (
  idea_id uuid not null,
  household_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (idea_id, user_id),
  foreign key (idea_id, household_id) references public.holiday_ideas (id, household_id) on delete cascade
);

-- One wish each per festival, sent by a tap.
create table public.holiday_wishes (
  holiday_id uuid not null,
  household_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (holiday_id, user_id),
  foreign key (holiday_id, household_id) references public.holidays (id, household_id) on delete cascade
);

-- ── The list ─────────────────────────────────────────────────────────────────
-- Internal: refuses a clash. Callers hold the household's row, so two people can't add the same day at once.
create function public.assert_holiday_free(p_household uuid, p_first date, p_last date, p_except uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from public.holidays h where h.household_id = p_household and h.id is distinct from p_except
             and h.first_day <= p_last and p_first <= h.last_day) then
    raise exception 'overlaps another day off' using errcode = '23P01';
  end if;
  if p_last < public.ist_today() or p_first > public.ist_today() + 730 then
    raise exception 'date out of range' using errcode = '22023';
  end if;
end;
$$;

-- Adds several at once, all or none. Sending the same list twice changes nothing: the dates are taken.
create function public.add_holidays(p_household uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  i jsonb;
  h_id uuid;
begin
  perform public.assert_member(p_household);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 60 then
    raise exception 'send 1 to 60 days' using errcode = '22023';
  end if;
  perform 1 from public.households where id = p_household for update;
  for i in select * from jsonb_array_elements(p_items) loop
    perform public.assert_holiday_free(p_household, (i->>'first_day')::date, (i->>'last_day')::date, null);
    insert into public.holidays (household_id, name, first_day, last_day, look, office_closed, created_by)
      values (p_household, btrim(i->>'name'), (i->>'first_day')::date, (i->>'last_day')::date, i->>'look',
              (i->>'office_closed')::boolean, auth.uid())
      returning id into h_id;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (p_household, auth.uid(), 'holiday.added', 'holiday', h_id, btrim(i->>'name') || ', ' || (i->>'first_day'));
  end loop;
  return jsonb_array_length(p_items);
end;
$$;

create function public.update_holiday(p_id uuid, p_name text, p_first date, p_last date, p_look text, p_closed boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.holidays;
begin
  select * into h from public.holidays where id = p_id;
  perform public.assert_member(h.household_id);
  perform 1 from public.households where id = h.household_id for update;
  perform public.assert_holiday_free(h.household_id, p_first, p_last, h.id);
  update public.holidays set name = btrim(p_name), first_day = p_first, last_day = p_last, look = p_look,
    office_closed = p_closed, updated_at = now() where id = h.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (h.household_id, auth.uid(), 'holiday.changed', 'holiday', h.id, btrim(p_name) || ', ' || p_first::text);
end;
$$;

create function public.remove_holiday(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.holidays;
begin
  select * into h from public.holidays where id = p_id;
  perform public.assert_member(h.household_id);
  delete from public.holidays where id = h.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (h.household_id, auth.uid(), 'holiday.removed', 'holiday', h.id, h.name || ', ' || h.first_day::text);
end;
$$;

-- ── Who's in, ideas and wishes ───────────────────────────────────────────────
-- Internal: the entry, if the caller lives there and it isn't over.
create function public.open_holiday(p_id uuid) returns public.holidays
language plpgsql stable security definer set search_path = '' as $$
declare h public.holidays;
begin
  select * into h from public.holidays where id = p_id;
  perform public.assert_member(h.household_id);
  if h.last_day < public.ist_today() then raise exception 'that day is over' using errcode = '22023'; end if;
  return h;
end;
$$;

-- A null answer clears it.
create function public.set_holiday_answer(p_holiday uuid, p_answer public.holiday_answer) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.holidays := public.open_holiday(p_holiday);
begin
  perform public.assert_member(h.household_id);
  if p_answer is null then
    delete from public.holiday_answers where holiday_id = h.id and user_id = auth.uid();
  else
    insert into public.holiday_answers (holiday_id, household_id, user_id, answer) values (h.id, h.household_id, auth.uid(), p_answer)
      on conflict (holiday_id, user_id) do update set answer = excluded.answer, updated_at = now();
  end if;
end;
$$;

-- p_id comes from the form, so a double tap adds one idea. Whoever has the idea is in.
create function public.add_holiday_idea(p_holiday uuid, p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.holidays := public.open_holiday(p_holiday);
begin
  perform public.assert_member(h.household_id);
  if (select count(*) from public.holiday_ideas where holiday_id = h.id) >= 30 then
    raise exception 'that is plenty of ideas' using errcode = '22023';
  end if;
  insert into public.holiday_ideas (id, holiday_id, household_id, body, created_by)
    values (p_id, h.id, h.household_id, btrim(p_body), auth.uid()) on conflict (id) do nothing;
  if not found then return; end if;
  insert into public.holiday_idea_votes (idea_id, household_id, user_id) values (p_id, h.household_id, auth.uid());
  perform public.tell_housemates(h.household_id, 'occasion.idea', h.id, public.active_member_ids(h.household_id),
    jsonb_build_object('name', h.name, 'idea', btrim(p_body)));
end;
$$;

create function public.remove_holiday_idea(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.holiday_ideas i where i.id = p_id and i.created_by = auth.uid() and public.is_member(i.household_id);
end;
$$;

create function public.set_holiday_idea_vote(p_idea uuid, p_in boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.holiday_ideas;
begin
  select * into i from public.holiday_ideas where id = p_idea;
  perform public.assert_member(i.household_id);
  perform public.open_holiday(i.holiday_id);
  if p_in then
    insert into public.holiday_idea_votes (idea_id, household_id, user_id) values (i.id, i.household_id, auth.uid()) on conflict do nothing;
  else
    delete from public.holiday_idea_votes where idea_id = i.id and user_id = auth.uid();
  end if;
end;
$$;

-- Only while the day is on, once each. The others are told; the list of wishes never says who hasn't.
create function public.send_holiday_wish(p_holiday uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare h public.holidays := public.open_holiday(p_holiday);
begin
  perform public.assert_member(h.household_id);
  if h.first_day > public.ist_today() then raise exception 'not yet' using errcode = '22023'; end if;
  insert into public.holiday_wishes (holiday_id, household_id, user_id) values (h.id, h.household_id, auth.uid()) on conflict do nothing;
  if found then
    perform public.tell_housemates(h.household_id, 'occasion.wish', h.id, public.active_member_ids(h.household_id),
      jsonb_build_object('name', h.name, 'look', h.look));
  end if;
end;
$$;

-- ── Access (D-009) ───────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['holidays', 'holiday_answers', 'holiday_ideas', 'holiday_idea_votes', 'holiday_wishes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member(household_id))', t || '_select', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end;
$$;

revoke all on function
  public.assert_holiday_free(uuid, date, date, uuid), public.open_holiday(uuid),
  public.add_holidays(uuid, jsonb), public.update_holiday(uuid, text, date, date, text, boolean), public.remove_holiday(uuid),
  public.set_holiday_answer(uuid, public.holiday_answer), public.add_holiday_idea(uuid, uuid, text), public.remove_holiday_idea(uuid),
  public.set_holiday_idea_vote(uuid, boolean), public.send_holiday_wish(uuid)
from public, anon, authenticated;
grant execute on function
  public.add_holidays(uuid, jsonb), public.update_holiday(uuid, text, date, date, text, boolean), public.remove_holiday(uuid),
  public.set_holiday_answer(uuid, public.holiday_answer), public.add_holiday_idea(uuid, uuid, text), public.remove_holiday_idea(uuid),
  public.set_holiday_idea_vote(uuid, boolean), public.send_holiday_wish(uuid)
to authenticated;
