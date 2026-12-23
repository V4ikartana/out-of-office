-- D-054: the Intern works for each resident who has switched it on for themselves.
-- It no longer waits for every resident. Replaces only the gate; grants stay as they were.
create or replace function public.ai_enabled_for(p_household uuid, p_version text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_member(p_household)
     and exists (select 1 from public.consent_records c
                 where c.household_id = p_household and c.user_id = auth.uid()
                   and c.kind = 'ai_assistant' and c.document_version = p_version and c.withdrawn_at is null);
$$;

create or replace function public.create_action_proposal(p_household uuid, p_thread uuid, p_tool text, p_payload jsonb, p_preview jsonb, p_version text)
returns table (id uuid, payload_hash text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare r public.action_proposals;
begin
  perform public.assert_member(p_household);
  if not public.ai_enabled_for(p_household, p_version) then
    raise exception 'switch the Intern on for yourself first' using errcode = '42501';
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
