-- Slice 10 part 2 (D-030): the Intern's money, meals and staff drafts. A confirmed draft runs
-- through the same functions as the manual forms: post_expense, record_settlement,
-- set_meal_participation and report_absence, each of which re-checks membership and its own rules.
-- Only replaces two functions; drops nothing. Existing grants on replaced functions are kept.

create or replace function public.ai_draft_tools() returns text[] language sql immutable set search_path = '' as $$
  select array['draft_add_items', 'draft_guest_notice', 'draft_expense', 'draft_settlement',
               'draft_meal_choice', 'draft_service_absence'];
$$;

create or replace function public.execute_action_proposal(p_id uuid, p_hash text)
returns table (status text, entity_id uuid, error text)
language plpgsql security definer set search_path = '' as $$
declare
  p public.action_proposals;
  item jsonb;
  first_id uuid;
  this_id uuid;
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
