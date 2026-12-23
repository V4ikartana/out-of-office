-- Migration 0047 (D-071): the Intern's missing tools and safeguards.
-- New drafts: expected cashback, writing dishes into the meal plan (refused if a slot changed since the draft),
-- and the requester's own food preferences. Each runs through the same function the manual screens use.
-- Also: a per-household circuit breaker (3 provider failures within 5 minutes pause the Intern for 5 minutes,
-- AI_TOOL_REGISTRY §12) and this month's household token use, for the 80% notice.
create or replace function public.ai_draft_tools() returns text[] language sql immutable set search_path = '' as $$
  select array['draft_add_items', 'draft_guest_notice', 'draft_expense', 'draft_settlement',
               'draft_meal_choice', 'draft_service_absence', 'draft_cashback', 'draft_meal_plan', 'draft_meal_preference'];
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

-- ── Circuit breaker ──────────────────────────────────────────────────────────
create table public.ai_breaker (
  household_id uuid primary key references public.households (id) on delete cascade,
  failures int not null default 0,
  first_failure_at timestamptz,
  open_until timestamptz
);
alter table public.ai_breaker enable row level security;
revoke all on public.ai_breaker from public, anon, authenticated, service_role;

-- When the Intern is paused, until when; null when it isn't.
create function public.ai_breaker_state(p_household uuid) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare t timestamptz;
begin
  perform public.assert_member(p_household);
  select b.open_until into t from public.ai_breaker b where b.household_id = p_household;
  return case when t > now() then t end;
end;
$$;

-- Records one provider call's outcome. Returns the pause end when this failure opened the breaker.
create function public.ai_breaker_note(p_household uuid, p_ok boolean) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare b public.ai_breaker;
begin
  perform public.assert_member(p_household);
  insert into public.ai_breaker (household_id) values (p_household) on conflict do nothing;
  select * into b from public.ai_breaker x where x.household_id = p_household for update;
  if p_ok then
    update public.ai_breaker set failures = 0, first_failure_at = null where household_id = p_household;
    return null;
  end if;
  if b.first_failure_at is null or b.first_failure_at < now() - interval '5 minutes' then
    update public.ai_breaker set failures = 1, first_failure_at = now() where household_id = p_household;
    return null;
  end if;
  if b.failures + 1 >= 3 then
    update public.ai_breaker set failures = 0, first_failure_at = null, open_until = now() + interval '5 minutes'
      where household_id = p_household;
    return now() + interval '5 minutes';
  end if;
  update public.ai_breaker set failures = b.failures + 1 where household_id = p_household;
  return null;
end;
$$;

-- This IST month's household totals (AI_TOOL_REGISTRY §13: the household aggregate is visible to all residents).
create function public.ai_month_usage(p_household uuid)
returns table (input_tokens bigint, output_tokens bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  return query
    select coalesce(sum(u.input_tokens), 0)::bigint, coalesce(sum(u.output_tokens), 0)::bigint
    from public.usage_counters u
    where u.household_id = p_household
      and u.day >= date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
end;
$$;

revoke execute on function public.ai_breaker_state(uuid), public.ai_breaker_note(uuid, boolean), public.ai_month_usage(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.ai_breaker_state(uuid), public.ai_breaker_note(uuid, boolean), public.ai_month_usage(uuid)
  to authenticated;
