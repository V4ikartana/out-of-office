-- Meals P1 (D-063, FSD §6.1 BR-MEAL-02): an optional recipe per planned meal, meal polls on the poll engine
-- (non-binding: a resident applies the result, FSD-MEAL-02-AC2), and "add ingredients to groceries" after a
-- preview. No calorie counts, diet scores or allergen claims anywhere.

alter table public.meal_slots
  add column recipe_url text check (recipe_url is null or (char_length(recipe_url) <= 500 and recipe_url ~ '^https://[^[:space:]]+$')),
  add column recipe_text text check (recipe_text is null or char_length(recipe_text) between 1 and 4000);

alter table public.polls
  add column meal_date date,
  add column meal public.meal,
  add column meal_applied_at timestamptz,
  add constraint polls_meal_pair check ((meal_date is null) = (meal is null)),
  add constraint polls_meal_or_movie check (meal_date is null or movie_ids is null);

-- Recipe for a planned dish. Any member may set it (equal say); blank clears it.
create function public.save_meal_recipe(p_household uuid, p_date date, p_meal public.meal, p_url text, p_text text)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.meal_slots;
begin
  perform public.assert_member(p_household);
  select * into s from public.meal_slots
    where household_id = p_household and slot_date = p_date and meal = p_meal for update;
  if not found or s.dish is null or s.cancelled_at is not null then
    raise exception 'plan the dish first' using errcode = '22023';
  end if;
  update public.meal_slots set recipe_url = nullif(btrim(p_url), ''), recipe_text = nullif(btrim(p_text), ''),
    updated_by = auth.uid(), updated_at = now()
  where id = s.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'meal.recipe', 'meal_slot', s.id, p_date::text || ' ' || p_meal::text);
end;
$$;

-- A single-choice poll about one meal. It closes by the end of that day and never changes the plan itself.
create function public.create_meal_poll(p_household uuid, p_date date, p_meal public.meal, p_dishes text[], p_deadline timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p_id uuid;
begin
  perform public.assert_member(p_household);
  perform public.assert_meal_date(p_date);
  if p_deadline > ((p_date + 1)::timestamp at time zone 'Asia/Kolkata') then
    raise exception 'close the poll by the end of that day' using errcode = '22023';
  end if;
  p_id := public.create_poll(p_household,
    'What should we have for ' || p_meal::text || ' on ' || to_char(p_date, 'Dy DD Mon') || '?',
    'single_choice', p_dishes, p_deadline, 'after_vote', null, null);
  update public.polls set meal_date = p_date, meal = p_meal where id = p_id;
  return p_id;
end;
$$;

-- A resident puts the chosen dish on the plan once the poll has closed. Keeps the slot's notes and extras.
create function public.apply_meal_poll(p_poll uuid, p_option int)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.polls;
  s public.meal_slots;
begin
  select * into p from public.polls where id = p_poll for update;
  if not found then raise exception 'poll not found' using errcode = 'P0002'; end if;
  perform public.assert_member(p.household_id);
  if p.meal_date is null then raise exception 'this poll is not about a meal' using errcode = '22023'; end if;
  if not (p.status = 'closed' or (p.status = 'open' and p.deadline <= now())) then raise exception 'apply the result once the poll has closed' using errcode = '22023'; end if;
  if p_option is null or p_option < 0 or p_option >= cardinality(p.options) then
    raise exception 'choose one of the options' using errcode = '22023';
  end if;
  select * into s from public.meal_slots where household_id = p.household_id and slot_date = p.meal_date and meal = p.meal;
  perform public.save_meal_slot(p.household_id, p.meal_date, p.meal, left(p.options[p_option + 1], 120),
    s.notes_for_cook, coalesce(s.extra_servings, 0));
  update public.polls set meal_applied_at = now() where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p.household_id, auth.uid(), 'meal.poll_applied', 'poll', p.id, p.meal_date::text || ' ' || p.meal::text);
end;
$$;

-- Ingredients the resident ticked in the preview, added as shared "needed" items in one go. Names already on the
-- list (needed or in the cart) are skipped, not doubled. Returns how many were added.
create function public.add_grocery_items(p_household uuid, p_names text[], p_note text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  n text;
  added int := 0;
begin
  perform public.assert_member(p_household);
  if p_names is null or cardinality(p_names) not between 1 and 30 then
    raise exception 'add between 1 and 30 items' using errcode = '22023';
  end if;
  for n in select distinct on (public.grocery_key(btrim(x))) btrim(x) from unnest(p_names) x where btrim(x) <> '' loop
    if char_length(n) > 60 then raise exception 'keep each item under 60 characters' using errcode = '22023'; end if;
    continue when exists (select 1 from public.grocery_items g
      where g.household_id = p_household and g.status in ('needed', 'in_cart') and not g.is_private
        and g.name_key = public.grocery_key(n));
    perform public.add_grocery_item(p_household, n, 1, 'pcs', 'other', left(nullif(btrim(p_note), ''), 120), false, null);
    added := added + 1;
  end loop;
  return added;
end;
$$;

revoke execute on function
  public.save_meal_recipe(uuid, date, public.meal, text, text),
  public.create_meal_poll(uuid, date, public.meal, text[], timestamptz),
  public.apply_meal_poll(uuid, int),
  public.add_grocery_items(uuid, text[], text)
from public, anon, service_role;
grant execute on function
  public.save_meal_recipe(uuid, date, public.meal, text, text),
  public.create_meal_poll(uuid, date, public.meal, text[], timestamptz),
  public.apply_meal_poll(uuid, int),
  public.add_grocery_items(uuid, text[], text)
to authenticated;
