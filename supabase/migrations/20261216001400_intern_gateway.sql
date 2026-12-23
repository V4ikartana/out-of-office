-- OOO migration 0014: the Intern gateway, part 1 (BR-AI-01/02/06, AI_TOOL_REGISTRY §7, §12, §13).
-- Consent first: nothing reaches a provider until every current resident has switched the Intern on,
-- because it reads shared household records. Drafts are stored as action proposals and run only when
-- their owner confirms, through the same functions the manual forms use, exactly once.
-- Adds columns and functions only: no data changes.

-- ── Consent ──────────────────────────────────────────────────────────────────
create function public.set_ai_consent(p_household uuid, p_on boolean, p_version text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  if p_on then
    if p_version is null or p_version !~ '^[a-z0-9-]{3,40}$' then
      raise exception 'unknown consent version' using errcode = '22023';
    end if;
    if not exists (select 1 from public.consent_records where household_id = p_household and user_id = auth.uid()
                   and kind = 'ai_assistant' and document_version = p_version and withdrawn_at is null) then
      insert into public.consent_records (household_id, user_id, kind, document_version)
        values (p_household, auth.uid(), 'ai_assistant', p_version);
    end if;
  else
    update public.consent_records set withdrawn_at = now()
      where household_id = p_household and user_id = auth.uid() and kind = 'ai_assistant' and withdrawn_at is null;
    -- Switching off also drops anything still waiting for confirmation.
    update public.action_proposals set status = 'cancelled'
      where household_id = p_household and user_id = auth.uid() and status = 'pending';
  end if;
end;
$$;

-- Counts only: who has or hasn't switched it on stays private (AI consent is owner-only).
create function public.ai_consent_summary(p_household uuid, p_version text)
returns table (mine boolean, switched_on int, residents int)
language plpgsql stable security definer set search_path = '' as $$
declare members uuid[];
begin
  perform public.assert_member(p_household);
  members := public.active_member_ids(p_household);
  return query select
    exists (select 1 from public.consent_records c where c.household_id = p_household and c.user_id = auth.uid()
            and c.kind = 'ai_assistant' and c.document_version = p_version and c.withdrawn_at is null),
    (select count(distinct c.user_id)::int from public.consent_records c where c.household_id = p_household
       and c.user_id = any (members) and c.kind = 'ai_assistant' and c.document_version = p_version and c.withdrawn_at is null),
    coalesce(array_length(members, 1), 0);
end;
$$;

create function public.ai_enabled_for(p_household uuid, p_version text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(array_length(public.active_member_ids(p_household), 1), 0) > 0
     and not exists (
       select 1 from unnest(public.active_member_ids(p_household)) m(uid)
       where not exists (select 1 from public.consent_records c where c.household_id = p_household and c.user_id = m.uid
                         and c.kind = 'ai_assistant' and c.document_version = p_version and c.withdrawn_at is null));
$$;

-- ── Private chat ─────────────────────────────────────────────────────────────
alter table public.ai_messages
  add column provider_id text,
  add column model text,
  add column tool_registry_version text,
  add column input_tokens int,
  add column output_tokens int;

create policy ai_messages_insert_own on public.ai_messages for insert to authenticated
  with check (user_id = auth.uid() and exists (
    select 1 from public.ai_threads t where t.id = thread_id and t.user_id = auth.uid() and public.is_member(t.household_id)));

-- ── Quotas (BR-AI-06): counted per resident per IST day; household tokens per IST month ──
create function public.use_ai_request(p_household uuid, p_max_requests int, p_max_day_tokens bigint, p_max_month_tokens bigint)
returns int language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Kolkata')::date;
  u public.usage_counters;
  month_tokens bigint;
begin
  perform public.assert_member(p_household);
  select coalesce(sum(input_tokens + output_tokens), 0) into month_tokens from public.usage_counters
    where household_id = p_household and day >= date_trunc('month', today)::date;
  if month_tokens >= p_max_month_tokens then
    raise exception 'household monthly AI budget used' using errcode = '54000';
  end if;
  insert into public.usage_counters (household_id, user_id, day, requests) values (p_household, auth.uid(), today, 1)
    on conflict (household_id, user_id, day) do update set requests = public.usage_counters.requests + 1
    returning * into u;
  if u.requests > p_max_requests or u.input_tokens + u.output_tokens >= p_max_day_tokens then
    raise exception 'daily AI limit reached' using errcode = '54000'; -- rolls the increment back too
  end if;
  return u.requests;
end;
$$;

create function public.add_ai_tokens(p_household uuid, p_input int, p_output int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  if p_input < 0 or p_output < 0 or p_input > 1000000 or p_output > 1000000 then
    raise exception 'token counts out of range' using errcode = '22023';
  end if;
  insert into public.usage_counters (household_id, user_id, day, input_tokens, output_tokens)
    values (p_household, auth.uid(), (now() at time zone 'Asia/Kolkata')::date, p_input, p_output)
    on conflict (household_id, user_id, day) do update set
      input_tokens = public.usage_counters.input_tokens + excluded.input_tokens,
      output_tokens = public.usage_counters.output_tokens + excluded.output_tokens;
end;
$$;

-- ── Drafts and confirmation ──────────────────────────────────────────────────
create function public.ai_draft_tools() returns text[] language sql immutable set search_path = '' as $$
  select array['draft_add_items', 'draft_guest_notice'];
$$;

create function public.create_action_proposal(p_household uuid, p_thread uuid, p_tool text, p_payload jsonb, p_preview jsonb, p_version text)
returns table (id uuid, payload_hash text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare r public.action_proposals;
begin
  perform public.assert_member(p_household);
  if not public.ai_enabled_for(p_household, p_version) then
    raise exception 'the Intern is not switched on for everyone' using errcode = '42501';
  end if;
  if not (p_tool = any (public.ai_draft_tools())) then
    raise exception 'unknown tool' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ai_threads t where t.id = p_thread and t.user_id = auth.uid() and t.household_id = p_household) then
    raise exception 'thread not found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_payload) <> 'object' or jsonb_typeof(p_preview) <> 'object'
     or octet_length(p_payload::text) > 20000 or octet_length(p_preview::text) > 8000 then
    raise exception 'draft too large' using errcode = '22023';
  end if;
  if (select count(*) from public.action_proposals a where a.user_id = auth.uid() and a.status = 'pending'
      and a.expires_at > now()) >= 10 then
    raise exception 'too many drafts waiting' using errcode = '54000';
  end if;
  insert into public.action_proposals (household_id, user_id, thread_id, tool_name, payload, payload_hash, preview)
    values (p_household, auth.uid(), p_thread, p_tool, p_payload, public.sha256_hex(p_payload::text), p_preview)
    returning * into r;
  return query select r.id, r.payload_hash, r.expires_at;
end;
$$;

-- Runs a confirmed draft once. The server has already checked the signed token; here the owner,
-- household, status, expiry and payload hash are checked again, under a row lock. A replay returns the
-- first result without running anything (FSD-AI-02-AC3). A failure leaves nothing half-done.
create function public.execute_action_proposal(p_id uuid, p_hash text)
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

create function public.cancel_action_proposal(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  update public.action_proposals set status = 'cancelled' where id = p_id and user_id = auth.uid() and status = 'pending';
end;
$$;

-- "Delete all my Intern history" (FSD-AI-06-AC4): drafts still waiting are cancelled, then every thread
-- and message goes. Executed actions stay, as ordinary household records.
create function public.delete_my_ai_history(p_household uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  update public.action_proposals set status = 'cancelled'
    where household_id = p_household and user_id = auth.uid() and status = 'pending';
  delete from public.ai_threads where household_id = p_household and user_id = auth.uid();
end;
$$;

-- ── Grants (D-009) ───────────────────────────────────────────────────────────
grant insert (thread_id, user_id, role, content, prompt_version, provider_id, model, tool_registry_version, input_tokens, output_tokens)
  on public.ai_messages to authenticated;

revoke execute on function
  public.set_ai_consent(uuid, boolean, text),
  public.ai_consent_summary(uuid, text),
  public.ai_enabled_for(uuid, text),
  public.use_ai_request(uuid, int, bigint, bigint),
  public.add_ai_tokens(uuid, int, int),
  public.ai_draft_tools(),
  public.create_action_proposal(uuid, uuid, text, jsonb, jsonb, text),
  public.execute_action_proposal(uuid, text),
  public.cancel_action_proposal(uuid),
  public.delete_my_ai_history(uuid)
  from public, anon, authenticated;
grant execute on function
  public.set_ai_consent(uuid, boolean, text),
  public.ai_consent_summary(uuid, text),
  public.use_ai_request(uuid, int, bigint, bigint),
  public.add_ai_tokens(uuid, int, int),
  public.create_action_proposal(uuid, uuid, text, jsonb, jsonb, text),
  public.execute_action_proposal(uuid, text),
  public.cancel_action_proposal(uuid),
  public.delete_my_ai_history(uuid)
  to authenticated;
