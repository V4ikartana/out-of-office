-- D-063: a recipe belongs to its dish. When a meal's dish changes (by hand or from a meal poll), its recipe is
-- cleared so the cook never sees the old dish's recipe. Same signature and behaviour as before otherwise.
create or replace function public.save_meal_slot(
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
    recipe_url = case when lower(coalesce(meal_slots.dish, '')) = lower(coalesce(excluded.dish, '')) then meal_slots.recipe_url end,
    recipe_text = case when lower(coalesce(meal_slots.dish, '')) = lower(coalesce(excluded.dish, '')) then meal_slots.recipe_text end,
    updated_by = excluded.updated_by, updated_at = now()
  returning id into s_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'meal.planned', 'meal_slot', s_id, p_date::text || ' ' || p_meal::text);
  return s_id;
end;
$$;
