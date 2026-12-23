-- Migration 0050 (D-076): the Intern's last twelve tools, and leftovers.
-- Seven new drafts run through the same functions the manual screens use: recording a grocery purchase (with
-- an optional expense), changing or cancelling your own guest notice (refused if it changed since the draft),
-- reporting a repair, starting a poll, adding a film to the watchlist and starting a movie-night vote.
-- The five new read tools (menu ideas, shopping list, film ideas, budgets, savings) need no database change.
--
-- Leftovers (BR-MEAL-01): what is left after a meal, how many portions and until when. Anyone can log some,
-- take a portion or clear it. Nobody is recorded as having eaten anything; there are no notifications.

create or replace function public.ai_draft_tools() returns text[] language sql immutable set search_path = '' as $$
  select array['draft_add_items', 'draft_guest_notice', 'draft_expense', 'draft_settlement',
               'draft_meal_choice', 'draft_service_absence', 'draft_cashback', 'draft_meal_plan', 'draft_meal_preference',
               'draft_purchase', 'draft_guest_update', 'draft_guest_cancel', 'draft_issue', 'draft_poll',
               'draft_watchlist_item', 'draft_movie_poll'];
$$;

create or replace function public.execute_action_proposal(p_id uuid, p_hash text)
returns table (status text, entity_id uuid, error text)
language plpgsql security definer set search_path = '' as $$
declare
  p public.action_proposals;
  item jsonb;
  first_id uuid;
  this_id uuid;
  slot public.meal_slots;
  g public.grocery_items;
  gn public.guest_notices;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into p from public.action_proposals a where a.id = p_id for update;
  if not found or p.user_id <> auth.uid() then
    raise exception 'draft not found' using errcode = 'P0002';
  end if;
  perform public.assert_member(p.household_id);
  if p.status <> 'pending' then
    return query select p.status::text, p.result_entity_id, p.error;
    return;
  end if;
  if p.expires_at <= now() then
    update public.action_proposals a set status = 'expired' where a.id = p.id;
    return query select 'expired'::text, null::uuid, null::text;
    return;
  end if;
  if p_hash is distinct from p.payload_hash or p.payload_hash <> public.sha256_hex(p.payload::text) then
    raise exception 'draft changed' using errcode = '42501';
  end if;
  begin
    if p.tool_name = 'draft_add_items' then
      for item in select * from jsonb_array_elements(p.payload->'items') loop
        this_id := public.add_grocery_item(p.household_id, item->>'name', (item->>'quantity')::numeric,
          (item->>'unit')::public.grocery_unit, (item->>'category')::public.grocery_category, null,
          coalesce((item->>'private')::boolean, false), nullif(item->>'merge_into', '')::uuid);
        first_id := coalesce(first_id, this_id);
      end loop;
    elsif p.tool_name = 'draft_guest_notice' then
      first_id := public.save_guest_notice(p.household_id, null, (p.payload->>'arrival')::timestamptz,
        (p.payload->>'departure')::timestamptz, (p.payload->>'count')::int, null, p.payload->>'description');
    elsif p.tool_name = 'draft_expense' then
      -- The draft's own id is the expense id, so the idempotency key is stable (FSD §2.5).
      first_id := public.post_expense(p.household_id, p.payload->'expense',
        'expense:' || (p.payload->'expense'->>'id'));
    elsif p.tool_name = 'draft_settlement' then
      -- From is always the requester (auth.uid()); the recipient confirms in the app as usual.
      first_id := public.record_settlement(p.household_id, (p.payload->>'to')::uuid, (p.payload->>'amount')::bigint,
        (p.payload->>'method')::public.payment_method, p.payload->>'reference', 'settlement:' || (p.payload->>'id'));
    elsif p.tool_name = 'draft_meal_choice' then
      perform public.set_meal_participation(p.household_id, (p.payload->>'date')::date,
        (p.payload->>'meal')::public.meal, (p.payload->>'state')::public.meal_state);
    elsif p.tool_name = 'draft_cashback' then
      -- Expected only; the recipient is always the requester (D-071).
      first_id := public.register_cashback((p.payload->>'expense_id')::uuid, auth.uid(), p.payload->>'program', null,
        (p.payload->>'expected')::bigint);
    elsif p.tool_name = 'draft_meal_plan' then
      for item in select * from jsonb_array_elements(p.payload->'entries') loop
        select * into slot from public.meal_slots s
          where s.household_id = p.household_id and s.slot_date = (item->>'date')::date and s.meal = (item->>'meal')::public.meal
          for update;
        if found and slot.cancelled_at is not null then
          raise exception 'a meal in this draft was cancelled; plan it on the Meals screen' using errcode = '22023';
        end if;
        if lower(case when found then slot.dish end) is distinct from lower(nullif(item->>'basis', '')) then
          raise exception 'the meal plan changed since this draft; ask again' using errcode = '40001';
        end if;
        this_id := public.save_meal_slot(p.household_id, (item->>'date')::date, (item->>'meal')::public.meal, item->>'dish',
          coalesce(nullif(item->>'notes', ''), case when found then slot.notes_for_cook end),
          case when found then slot.extra_servings else 0 end);
        first_id := coalesce(first_id, this_id);
      end loop;
    elsif p.tool_name = 'draft_meal_preference' then
      -- Own preferences only (auth.uid()); confirming the preview is the consent to save them.
      perform public.save_food_preferences(p.household_id, nullif(p.payload->>'diet', '')::public.diet,
        array(select jsonb_array_elements_text(p.payload->'allergies')),
        array(select jsonb_array_elements_text(p.payload->'dislikes')),
        (p.payload->>'share_household')::boolean, (p.payload->>'share_cook')::boolean, true);
    elsif p.tool_name = 'draft_service_absence' then
      -- Never a reason or a note from the Intern (FSD §6.18).
      first_id := public.report_absence((p.payload->>'provider_id')::uuid, (p.payload->>'from')::date,
        (p.payload->>'to')::date, null, null);
    elsif p.tool_name = 'draft_purchase' then
      -- Records a purchase the requester made (never buys anything). Items must still be needed or in the cart.
      for item in select * from jsonb_array_elements(p.payload->'items') loop
        select * into g from public.grocery_items gi
          where gi.id = (item->>'id')::uuid and gi.household_id = p.household_id for update;
        if not found or not public.grocery_visible(g) then
          raise exception 'an item in this draft is no longer on the list' using errcode = 'P0002';
        end if;
        if g.status not in ('needed', 'in_cart') then
          raise exception 'an item in this draft was already bought or removed; ask again' using errcode = '40001';
        end if;
        perform public.move_grocery_item(g.id, 'bought');
        first_id := coalesce(first_id, g.id);
      end loop;
      if jsonb_typeof(p.payload->'expense') = 'object' then
        -- Same function and idempotency key as the manual "Add as an expense" (one item, one expense).
        first_id := public.post_grocery_expense(p.household_id, p.payload->'expense',
          'expense:' || (p.payload->'expense'->>'id'),
          array(select (x->>'id')::uuid from jsonb_array_elements(p.payload->'items') x));
      end if;
    elsif p.tool_name in ('draft_guest_update', 'draft_guest_cancel') then
      select * into gn from public.guest_notices x
        where x.id = (p.payload->>'id')::uuid and x.household_id = p.household_id for update;
      if not found then raise exception 'guest notice not found' using errcode = 'P0002'; end if;
      if gn.version <> (p.payload->>'version')::int then
        raise exception 'the guest notice changed since this draft; ask again' using errcode = '40001';
      end if;
      -- Host only: both functions refuse anyone else.
      if p.tool_name = 'draft_guest_update' then
        first_id := public.save_guest_notice(p.household_id, gn.id, (p.payload->>'arrival')::timestamptz,
          (p.payload->>'departure')::timestamptz, (p.payload->>'count')::int, gn.guest_type, p.payload->>'description');
      else
        perform public.cancel_guest_notice(gn.id);
        first_id := gn.id;
      end if;
    elsif p.tool_name = 'draft_issue' then
      first_id := public.report_issue(p.household_id, p.payload->>'title', (p.payload->>'category')::public.issue_category,
        (p.payload->>'severity')::public.issue_severity, nullif(p.payload->>'details', ''), null);
      -- Volunteering is only ever the requester themself.
      if coalesce((p.payload->>'volunteer')::boolean, false) then
        perform public.volunteer_for_issue(first_id, true);
      end if;
    elsif p.tool_name = 'draft_poll' then
      -- A poll is advice only: it approves nothing (D-006).
      first_id := public.create_poll(p.household_id, p.payload->>'question', (p.payload->>'type')::public.poll_type,
        array(select jsonb_array_elements_text(p.payload->'options')), (p.payload->>'deadline')::timestamptz,
        'after_vote', null, null);
    elsif p.tool_name = 'draft_watchlist_item' then
      first_id := public.add_movie(p.household_id, p.payload->>'title', nullif(p.payload->>'year', '')::int,
        array(select jsonb_array_elements_text(p.payload->'genres'))::public.movie_genre[], nullif(p.payload->>'where', ''));
    elsif p.tool_name = 'draft_movie_poll' then
      first_id := public.create_poll(p.household_id, 'Which film for movie night?', 'single_choice', '{}',
        (p.payload->>'deadline')::timestamptz, 'after_vote',
        array(select jsonb_array_elements_text(p.payload->'films'))::uuid[], (p.payload->>'night_at')::timestamptz);
    else
      raise exception 'unknown tool' using errcode = '22023';
    end if;
  exception when others then
    update public.action_proposals a set status = 'failed', error = left(sqlerrm, 200) where a.id = p.id;
    insert into public.tool_audit (household_id, user_id, proposal_id, tool_name, outcome)
      values (p.household_id, p.user_id, p.id, p.tool_name, 'failed');
    return query select 'failed'::text, null::uuid, left(sqlerrm, 200);
    return;
  end;
  update public.action_proposals a set status = 'executed', executed_at = now(), result_entity_id = first_id where a.id = p.id;
  -- tool_audit.proposal_id is unique: a second execution can't be recorded, and none can happen.
  insert into public.tool_audit (household_id, user_id, proposal_id, tool_name, outcome, entity_id)
    values (p.household_id, p.user_id, p.id, p.tool_name, 'executed', first_id);
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
    values (p.household_id, p.user_id, 'ai.' || p.tool_name, 'action_proposal', p.id, 'Confirmed an Intern draft', 'ai_confirmed');
  return query select 'executed'::text, first_id, null::text;
end;
$$;


-- ── Leftovers ────────────────────────────────────────────────────────────────
create table public.meal_leftovers (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  dish text not null check (char_length(dish) between 1 and 80),
  portions int not null check (portions between 0 and 30),
  cooked_on date not null,
  meal public.meal,
  use_by date not null,
  note text check (note is null or char_length(note) <= 140),
  added_by uuid not null references auth.users (id),
  gone_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (use_by >= cooked_on and use_by <= cooked_on + 5)
);
create index meal_leftovers_live on public.meal_leftovers (household_id, use_by) where gone_at is null;

alter table public.meal_leftovers enable row level security;
create policy meal_leftovers_select on public.meal_leftovers for select to authenticated using (public.is_member(household_id));
revoke all on public.meal_leftovers from public, anon, authenticated;
grant select on public.meal_leftovers to authenticated;

-- Log leftovers from a meal in the last 3 days. Use-by defaults to the day after cooking, at most 5 days on.
create function public.add_leftover(p_household uuid, p_dish text, p_portions int, p_cooked_on date, p_meal public.meal,
  p_use_by date, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Kolkata')::date;
  v_dish text := regexp_replace(btrim(coalesce(p_dish, '')), '\s+', ' ', 'g');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_use_by date := coalesce(p_use_by, p_cooked_on + 1);
  v_id uuid;
begin
  perform public.assert_member(p_household);
  if char_length(v_dish) not between 1 and 80 then raise exception 'say what the dish is' using errcode = '22023'; end if;
  if p_portions is null or p_portions not between 1 and 30 then raise exception 'portions must be 1 to 30' using errcode = '22023'; end if;
  if p_cooked_on is null or p_cooked_on > today or p_cooked_on < today - 3 then
    raise exception 'leftovers from the last 3 days only' using errcode = '22023';
  end if;
  if v_use_by < p_cooked_on or v_use_by > p_cooked_on + 5 then
    raise exception 'use-by must be within 5 days of cooking' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 140 then raise exception 'keep the note short' using errcode = '22023'; end if;
  if public.has_id_number(v_dish) or public.has_id_number(coalesce(v_note, '')) then
    raise exception 'no ID numbers here' using errcode = '22023';
  end if;
  insert into public.meal_leftovers (household_id, dish, portions, cooked_on, meal, use_by, note, added_by)
    values (p_household, v_dish, p_portions, p_cooked_on, p_meal, v_use_by, v_note, auth.uid())
    returning id into v_id;
  return v_id;
end;
$$;

-- Take portions. Who took them isn't recorded. At zero it's gone. Returns what's left.
create function public.take_leftover(p_id uuid, p_portions int)
returns int language plpgsql security definer set search_path = '' as $$
declare l public.meal_leftovers;
begin
  select * into l from public.meal_leftovers where id = p_id for update;
  if not found or not public.is_member(l.household_id) then raise exception 'leftover not found' using errcode = 'P0002'; end if;
  if l.gone_at is not null then raise exception 'that''s already finished' using errcode = '22023'; end if;
  if p_portions is null or p_portions not between 1 and 30 then raise exception 'portions must be 1 to 30' using errcode = '22023'; end if;
  update public.meal_leftovers set portions = greatest(0, portions - p_portions),
    gone_at = case when portions - p_portions <= 0 then now() end, updated_at = now()
  where id = l.id;
  return greatest(0, l.portions - p_portions);
end;
$$;

-- Finished or thrown out.
create function public.clear_leftover(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare l public.meal_leftovers;
begin
  select * into l from public.meal_leftovers where id = p_id for update;
  if not found or not public.is_member(l.household_id) then raise exception 'leftover not found' using errcode = 'P0002'; end if;
  if l.gone_at is not null then return; end if;
  update public.meal_leftovers set gone_at = now(), updated_at = now() where id = l.id;
end;
$$;

revoke execute on function
  public.add_leftover(uuid, text, int, date, public.meal, date, text),
  public.take_leftover(uuid, int),
  public.clear_leftover(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.add_leftover(uuid, text, int, date, public.meal, date, text),
  public.take_leftover(uuid, int),
  public.clear_leftover(uuid)
  to authenticated;
