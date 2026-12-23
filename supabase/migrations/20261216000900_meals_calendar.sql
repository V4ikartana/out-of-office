-- OOO migration 0009: meals (BR-MEAL-01, FSD §6.1) and the household calendar's own events (BR-CAL-01, FSD §6.6).
-- Meal choices and food preferences are owner-only. The household sees serving totals, never who is in or
-- out (D-025). Calendar events from rent, decisions, move-in tasks and meals are derived on read, so they
-- need no table here; only manual social events are stored, with their edit history.

-- ── Types ────────────────────────────────────────────────────────────────────
create type public.meal as enum ('breakfast', 'lunch', 'dinner');
create type public.meal_state as enum ('in', 'out');
create type public.diet as enum ('vegetarian', 'eggetarian', 'non_vegetarian', 'vegan', 'jain', 'other');

-- Same rule as mealCutoff() in src/domain/meals (OD-14 open): breakfast 21:00 IST the day before,
-- lunch 09:00, dinner 15:00 the same day.
create function public.meal_cutoff(p_date date, p_meal public.meal) returns timestamptz
language sql immutable set search_path = '' as $$
  select case p_meal
    when 'breakfast' then ((p_date - 1) + time '21:00') at time zone 'Asia/Kolkata'
    when 'lunch' then (p_date + time '09:00') at time zone 'Asia/Kolkata'
    else (p_date + time '15:00') at time zone 'Asia/Kolkata'
  end;
$$;

-- ── Meal plan ────────────────────────────────────────────────────────────────
create table public.meal_slots (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  slot_date date not null,
  meal public.meal not null,
  dish text check (char_length(dish) between 1 and 120),
  notes_for_cook text check (char_length(notes_for_cook) between 1 and 500),
  extra_servings int not null default 0 check (extra_servings between 0 and 20),
  cancelled_at timestamptz,
  updated_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, slot_date, meal)
);

-- My in/out for one meal. No reason column exists (FSD-MEAL-01-AC2). Owner-only.
create table public.meal_participation (
  household_id uuid not null references public.households (id) on delete cascade,
  slot_date date not null,
  meal public.meal not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  state public.meal_state not null,
  late boolean not null default false, -- changed after the cut-off; the cook sheet shows a count
  changed_at timestamptz not null default now(),
  primary key (household_id, slot_date, meal, user_id)
);

-- Owner-private. default_meal_state is a personal setting (A-10); the rest needs consent first.
create table public.food_preferences (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  default_meal_state public.meal_state not null default 'in',
  diet public.diet,
  allergies text[] not null default '{}' check (cardinality(allergies) <= 20),
  dislikes text[] not null default '{}' check (cardinality(dislikes) <= 20),
  share_with_household boolean not null default false,
  share_with_cook_sheet boolean not null default false,
  consented_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create function public.valid_food_tags(p text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(bool_and(char_length(t) between 1 and 40), true) from unnest(p) t;
$$;
alter table public.food_preferences add check (public.valid_food_tags(allergies) and public.valid_food_tags(dislikes));

create function public.assert_meal_date(p_date date) returns void
language plpgsql stable set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if p_date is null or p_date < today or p_date > today + 56 then
    raise exception 'meals can be planned from today up to 8 weeks ahead' using errcode = '22023';
  end if;
end;
$$;

-- Any member plans any slot (equal say). Blank dish = "Not planned".
create function public.save_meal_slot(
  p_household uuid, p_date date, p_meal public.meal, p_dish text, p_notes text, p_extra int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s_id uuid;
begin
  perform public.assert_member(p_household);
  perform public.assert_meal_date(p_date);
  insert into public.meal_slots (household_id, slot_date, meal, dish, notes_for_cook, extra_servings, updated_by)
    values (p_household, p_date, p_meal, nullif(btrim(p_dish), ''), nullif(btrim(p_notes), ''), coalesce(p_extra, 0), auth.uid())
  on conflict (household_id, slot_date, meal) do update set
    dish = excluded.dish, notes_for_cook = excluded.notes_for_cook, extra_servings = excluded.extra_servings,
    updated_by = excluded.updated_by, updated_at = now()
  returning id into s_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'meal.planned', 'meal_slot', s_id, p_date::text || ' ' || p_meal::text);
  return s_id;
end;
$$;

create function public.cancel_meal_slot(p_household uuid, p_date date, p_meal public.meal, p_cancel boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare s_id uuid;
begin
  perform public.assert_member(p_household);
  perform public.assert_meal_date(p_date);
  insert into public.meal_slots (household_id, slot_date, meal, cancelled_at, updated_by)
    values (p_household, p_date, p_meal, case when p_cancel then now() end, auth.uid())
  on conflict (household_id, slot_date, meal) do update set
    cancelled_at = case when p_cancel then coalesce(public.meal_slots.cancelled_at, now()) end,
    updated_by = excluded.updated_by, updated_at = now()
  returning id into s_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), case when p_cancel then 'meal.cancelled' else 'meal.restored' end, 'meal_slot', s_id,
            p_date::text || ' ' || p_meal::text);
end;
$$;

-- In or out, for yourself only, no reason. Allowed after the cut-off but flagged late (FSD §6.1).
create function public.set_meal_participation(p_household uuid, p_date date, p_meal public.meal, p_state public.meal_state)
returns boolean language plpgsql security definer set search_path = '' as $$
declare is_late boolean := now() >= public.meal_cutoff(p_date, p_meal);
begin
  perform public.assert_member(p_household);
  perform public.assert_meal_date(p_date);
  insert into public.meal_participation (household_id, slot_date, meal, user_id, state, late)
    values (p_household, p_date, p_meal, auth.uid(), p_state, is_late)
  on conflict (household_id, slot_date, meal, user_id) do update set
    state = excluded.state, late = public.meal_participation.late or excluded.late, changed_at = now()
    where public.meal_participation.state is distinct from excluded.state;
  -- Late changes notify the household in slice 8 (meal.late_change); nothing is sent yet.
  return is_late;
end;
$$;

-- Serving totals per slot for a date range: active residents whose choice (or default) is "in".
-- Counts only, never names (D-025).
create function public.meal_counts(p_household uuid, p_from date, p_to date)
returns table (slot_date date, meal public.meal, in_count int, late_changes int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  if p_to < p_from or p_to - p_from > 62 then raise exception 'choose up to 62 days' using errcode = '22023'; end if;
  return query
    select d::date, m.meal,
      count(*) filter (where coalesce(p.state, f.default_meal_state, 'in') = 'in')::int,
      count(*) filter (where p.late)::int
    from generate_series(p_from, p_to, interval '1 day') d
    cross join unnest(enum_range(null::public.meal)) m(meal)
    cross join public.memberships mem
    left join public.meal_participation p
      on p.household_id = p_household and p.slot_date = d::date and p.meal = m.meal and p.user_id = mem.user_id
    left join public.food_preferences f on f.household_id = p_household and f.user_id = mem.user_id
    where mem.household_id = p_household and mem.status in ('active', 'departing')
    group by d, m.meal
    order by d, m.meal;
end;
$$;

-- Diet and allergies residents chose to share. user_id is filled only with share_with_household;
-- cook-sheet rows are anonymous (weak with three people; the screen says so, BR-GOV-03).
create function public.shared_food_notes(p_household uuid)
returns table (user_id uuid, diet public.diet, allergies text[], on_cook_sheet boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  return query
    select case when f.share_with_household then f.user_id end, f.diet, f.allergies, f.share_with_cook_sheet
    from public.food_preferences f
    join public.memberships mem on mem.household_id = f.household_id and mem.user_id = f.user_id
      and mem.status in ('active', 'departing')
    where f.household_id = p_household and f.consented_at is not null
      and (f.share_with_household or f.share_with_cook_sheet)
    order by f.user_id;
end;
$$;

create function public.set_meal_default(p_household uuid, p_state public.meal_state)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  insert into public.food_preferences (household_id, user_id, default_meal_state) values (p_household, auth.uid(), p_state)
  on conflict (household_id, user_id) do update set default_meal_state = excluded.default_meal_state, updated_at = now();
end;
$$;

create function public.save_food_preferences(
  p_household uuid, p_diet public.diet, p_allergies text[], p_dislikes text[],
  p_share_household boolean, p_share_cook boolean, p_consent boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare had_consent boolean;
begin
  perform public.assert_member(p_household);
  select consented_at is not null into had_consent from public.food_preferences
    where household_id = p_household and user_id = auth.uid();
  if not coalesce(had_consent, false) and not coalesce(p_consent, false) then
    raise exception 'consent is needed before saving food preferences' using errcode = '22023';
  end if;
  insert into public.food_preferences (household_id, user_id, diet, allergies, dislikes, share_with_household,
                                       share_with_cook_sheet, consented_at)
    values (p_household, auth.uid(), p_diet, coalesce(p_allergies, '{}'), coalesce(p_dislikes, '{}'),
            coalesce(p_share_household, false), coalesce(p_share_cook, false), now())
  on conflict (household_id, user_id) do update set
    diet = excluded.diet, allergies = excluded.allergies, dislikes = excluded.dislikes,
    share_with_household = excluded.share_with_household, share_with_cook_sheet = excluded.share_with_cook_sheet,
    consented_at = coalesce(public.food_preferences.consented_at, now()), updated_at = now();
  -- Health-adjacent: no audit event carries the content.
end;
$$;

-- Remove diet, allergies and dislikes, and withdraw consent. The meal default stays.
create function public.clear_food_preferences(p_household uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  update public.food_preferences set diet = null, allergies = '{}', dislikes = '{}', share_with_household = false,
    share_with_cook_sheet = false, consented_at = null, updated_at = now()
  where household_id = p_household and user_id = auth.uid();
end;
$$;

-- ── Calendar: manual social events ───────────────────────────────────────────
create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  all_day boolean not null default false,
  starts_at timestamptz not null,
  ends_at timestamptz,
  location_note text check (char_length(location_note) between 1 and 80),
  description text check (char_length(description) between 1 and 500),
  created_by uuid not null references auth.users (id),
  updated_by uuid not null references auth.users (id),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at),
  check (not all_day or ends_at is null)
);
create index calendar_events_household_start on public.calendar_events (household_id, starts_at);

-- Every edit or cancellation keeps the previous version (equal rights, with history).
create table public.calendar_event_revisions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.calendar_events (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  revised_by uuid not null references auth.users (id),
  revised_at timestamptz not null default now(),
  previous jsonb not null
);
create index calendar_event_revisions_event on public.calendar_event_revisions (event_id, revised_at);

create function public.save_calendar_event(
  p_household uuid, p_id uuid, p_title text, p_all_day boolean, p_starts_at timestamptz, p_ends_at timestamptz,
  p_location text, p_description text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  e public.calendar_events;
  e_id uuid;
begin
  perform public.assert_member(p_household);
  if p_starts_at < now() - interval '2 days' or p_starts_at > now() + interval '367 days' then
    raise exception 'events can be added from yesterday up to a year ahead' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.calendar_events (household_id, title, all_day, starts_at, ends_at, location_note, description,
                                        created_by, updated_by)
      values (p_household, btrim(p_title), coalesce(p_all_day, false), p_starts_at, p_ends_at,
              nullif(btrim(p_location), ''), nullif(btrim(p_description), ''), auth.uid(), auth.uid())
      returning id into e_id;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (p_household, auth.uid(), 'calendar.added', 'calendar_event', e_id, left(btrim(p_title), 80));
    return e_id;
  end if;
  select * into e from public.calendar_events where id = p_id and household_id = p_household for update;
  if not found then raise exception 'event not found' using errcode = 'P0002'; end if;
  if e.cancelled_at is not null then raise exception 'this event was cancelled' using errcode = '22023'; end if;
  insert into public.calendar_event_revisions (event_id, household_id, revised_by, previous)
    values (e.id, e.household_id, auth.uid(), to_jsonb(e));
  update public.calendar_events set title = btrim(p_title), all_day = coalesce(p_all_day, false), starts_at = p_starts_at,
    ends_at = p_ends_at, location_note = nullif(btrim(p_location), ''), description = nullif(btrim(p_description), ''),
    updated_by = auth.uid(), updated_at = now()
  where id = e.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'calendar.updated', 'calendar_event', e.id, left(btrim(p_title), 80));
  return e.id;
end;
$$;

create function public.cancel_calendar_event(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.calendar_events;
begin
  select * into e from public.calendar_events where id = p_id for update;
  if not found then raise exception 'event not found' using errcode = 'P0002'; end if;
  perform public.assert_member(e.household_id);
  if e.cancelled_at is not null then return; end if;
  insert into public.calendar_event_revisions (event_id, household_id, revised_by, previous)
    values (e.id, e.household_id, auth.uid(), to_jsonb(e));
  update public.calendar_events set cancelled_at = now(), updated_by = auth.uid(), updated_at = now() where id = e.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (e.household_id, auth.uid(), 'calendar.cancelled', 'calendar_event', e.id, left(e.title, 80));
end;
$$;

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.meal_slots enable row level security;
alter table public.meal_participation enable row level security;
alter table public.food_preferences enable row level security;
alter table public.calendar_events enable row level security;
alter table public.calendar_event_revisions enable row level security;

create policy meal_slots_select on public.meal_slots for select to authenticated
  using (public.is_member(household_id));
create policy meal_participation_select_own on public.meal_participation for select to authenticated
  using (user_id = auth.uid() and public.is_member(household_id));
create policy food_preferences_select_own on public.food_preferences for select to authenticated
  using (user_id = auth.uid() and public.was_member(household_id));
create policy calendar_events_select on public.calendar_events for select to authenticated
  using (public.is_member(household_id));
create policy calendar_event_revisions_select on public.calendar_event_revisions for select to authenticated
  using (public.is_member(household_id));

-- ── Grants (D-009, D-021) ────────────────────────────────────────────────────
revoke all on public.meal_slots, public.meal_participation, public.food_preferences, public.calendar_events,
  public.calendar_event_revisions from public, anon, authenticated;
grant select on public.meal_slots, public.meal_participation, public.food_preferences, public.calendar_events,
  public.calendar_event_revisions to authenticated;

revoke execute on function
  public.meal_cutoff(date, public.meal), public.valid_food_tags(text[]), public.assert_meal_date(date),
  public.save_meal_slot(uuid, date, public.meal, text, text, int),
  public.cancel_meal_slot(uuid, date, public.meal, boolean),
  public.set_meal_participation(uuid, date, public.meal, public.meal_state),
  public.meal_counts(uuid, date, date), public.shared_food_notes(uuid),
  public.set_meal_default(uuid, public.meal_state),
  public.save_food_preferences(uuid, public.diet, text[], text[], boolean, boolean, boolean),
  public.clear_food_preferences(uuid),
  public.save_calendar_event(uuid, uuid, text, boolean, timestamptz, timestamptz, text, text),
  public.cancel_calendar_event(uuid)
  from public, anon, authenticated;
grant execute on function
  public.save_meal_slot(uuid, date, public.meal, text, text, int),
  public.cancel_meal_slot(uuid, date, public.meal, boolean),
  public.set_meal_participation(uuid, date, public.meal, public.meal_state),
  public.meal_counts(uuid, date, date), public.shared_food_notes(uuid),
  public.set_meal_default(uuid, public.meal_state),
  public.save_food_preferences(uuid, public.diet, text[], text[], boolean, boolean, boolean),
  public.clear_food_preferences(uuid),
  public.save_calendar_event(uuid, uuid, text, boolean, timestamptz, timestamptz, text, text),
  public.cancel_calendar_event(uuid)
  to authenticated;
