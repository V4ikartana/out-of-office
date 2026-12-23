-- Migration 0052 (D-081): residents' AI agents over MCP.
-- Each resident switches agents on for themselves. Agent drafts are ordinary action proposals in the resident's
-- own agent thread; they run only when the resident confirms. A token issued to an agent (it carries a
-- `client_id` claim) can read what its resident can read, but can't write except through OOO's own MCP server,
-- which proves itself with the gateway header (PostgREST pre-request guard).

-- Consent ------------------------------------------------------------------------------------------------
create function public.mcp_enabled_for(p_household uuid, p_version text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_member(p_household)
     and exists (select 1 from public.consent_records c
                 where c.household_id = p_household and c.user_id = auth.uid()
                   and c.kind = 'mcp_agent' and c.document_version = p_version and c.withdrawn_at is null);
$$;

create function public.set_mcp_consent(p_household uuid, p_on boolean, p_version text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  if p_on then
    if p_version is null or p_version !~ '^[a-z0-9-]{3,40}$' then
      raise exception 'unknown consent version' using errcode = '22023';
    end if;
    if not exists (select 1 from public.consent_records where household_id = p_household and user_id = auth.uid()
                   and kind = 'mcp_agent' and document_version = p_version and withdrawn_at is null) then
      insert into public.consent_records (household_id, user_id, kind, document_version)
        values (p_household, auth.uid(), 'mcp_agent', p_version);
    end if;
  else
    update public.consent_records set withdrawn_at = now()
      where household_id = p_household and user_id = auth.uid() and kind = 'mcp_agent' and withdrawn_at is null;
    -- Switching off drops agent drafts still waiting for an answer.
    update public.action_proposals a set status = 'cancelled'
      from public.ai_threads t
      where t.id = a.thread_id and t.source = 'agent'
        and a.household_id = p_household and a.user_id = auth.uid() and a.status = 'pending';
  end if;
end;
$$;

-- Agent drafts ---------------------------------------------------------------------------------------------
alter table public.ai_threads add column if not exists source text not null default 'intern';
alter table public.ai_threads add constraint ai_threads_source_check check (source in ('intern', 'agent'));

create function public.agent_thread(p_household uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  perform public.assert_member(p_household);
  select id into t from public.ai_threads
    where household_id = p_household and user_id = auth.uid() and source = 'agent'
    order by created_at limit 1;
  if t is null then
    insert into public.ai_threads (household_id, user_id, source) values (p_household, auth.uid(), 'agent')
      returning id into t;
  end if;
  return t;
end;
$$;

create function public.create_agent_proposal(p_household uuid, p_tool text, p_payload jsonb, p_preview jsonb, p_version text)
returns table (id uuid, payload_hash text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare r public.action_proposals;
begin
  perform public.assert_member(p_household);
  if not public.mcp_enabled_for(p_household, p_version) then
    raise exception 'switch on AI agents for yourself first' using errcode = '42501';
  end if;
  if not (p_tool = any (public.ai_draft_tools())) then
    raise exception 'unknown tool' using errcode = '22023';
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
    values (p_household, auth.uid(), public.agent_thread(p_household), p_tool, p_payload,
            public.sha256_hex(p_payload::text), p_preview)
    returning * into r;
  return query select r.id, r.payload_hash, r.expires_at;
end;
$$;

-- Call limits ----------------------------------------------------------------------------------------------
create table public.agent_calls (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  hour_start timestamptz not null,
  calls int not null default 0,
  primary key (household_id, user_id, hour_start)
);
alter table public.agent_calls enable row level security;
revoke all on public.agent_calls from public, anon, authenticated, service_role;
grant select on public.agent_calls to authenticated;
create policy agent_calls_own on public.agent_calls for select to authenticated
  using (user_id = auth.uid() and public.is_member(household_id));

create function public.use_agent_call(p_household uuid, p_per_hour int, p_per_day int)
returns void language plpgsql security definer set search_path = '' as $$
declare h timestamptz := date_trunc('hour', now());
begin
  perform public.assert_member(p_household);
  if coalesce((select calls from public.agent_calls where household_id = p_household and user_id = auth.uid()
               and hour_start = h), 0) >= p_per_hour then
    raise exception 'too many agent requests this hour' using errcode = '54000';
  end if;
  if coalesce((select sum(calls) from public.agent_calls where household_id = p_household and user_id = auth.uid()
               and hour_start > now() - interval '24 hours'), 0) >= p_per_day then
    raise exception 'too many agent requests today' using errcode = '54000';
  end if;
  insert into public.agent_calls (household_id, user_id, hour_start, calls) values (p_household, auth.uid(), h, 1)
    on conflict (household_id, user_id, hour_start) do update set calls = public.agent_calls.calls + 1;
  delete from public.agent_calls where user_id = auth.uid() and hour_start < now() - interval '2 days';
end;
$$;

-- The write guard ------------------------------------------------------------------------------------------
-- In its own schema, which the API doesn't expose: nobody can call the guard as an RPC or reach the key table.
create schema if not exists ooo_private;
revoke all on schema ooo_private from public;
grant usage on schema ooo_private to anon, authenticated;

-- Only the hash of OOO's gateway key is stored.
create table ooo_private.agent_gateway_keys (key_hash text primary key);
alter table ooo_private.agent_gateway_keys enable row level security; -- no policies: only the guard (its owner) reads it
revoke all on ooo_private.agent_gateway_keys from public, anon, authenticated;

create function ooo_private.guard_agent_request() returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  method text := upper(coalesce(nullif(current_setting('request.method', true), ''), 'GET'));
  headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  key text := headers ->> 'x-ooo-gateway';
begin
  if claims is null or coalesce(claims ->> 'client_id', '') = '' then return; end if; -- not an agent token
  if method in ('GET', 'HEAD') then return; end if;                                  -- reads are allowed
  if key is not null and exists (select 1 from ooo_private.agent_gateway_keys where key_hash = public.sha256_hex(key)) then
    return;                                                                          -- OOO's own MCP server
  end if;
  raise exception 'AI agents can make changes only through OOO, with your confirmation' using errcode = '42501';
end;
$$;

-- Grants (D-009): nothing here is callable by anon.
revoke all on function public.mcp_enabled_for(uuid, text) from public, anon;
revoke all on function public.set_mcp_consent(uuid, boolean, text) from public, anon;
revoke all on function public.agent_thread(uuid) from public, anon, authenticated;
revoke all on function public.create_agent_proposal(uuid, text, jsonb, jsonb, text) from public, anon;
revoke all on function public.use_agent_call(uuid, int, int) from public, anon;
revoke all on function ooo_private.guard_agent_request() from public;
grant execute on function public.mcp_enabled_for(uuid, text) to authenticated;
grant execute on function public.set_mcp_consent(uuid, boolean, text) to authenticated;
grant execute on function public.create_agent_proposal(uuid, text, jsonb, jsonb, text) to authenticated;
grant execute on function public.use_agent_call(uuid, int, int) to authenticated;
-- PostgREST runs the guard as the request's own role, signed in or not.
grant execute on function ooo_private.guard_agent_request() to anon, authenticated;

-- Wire the guard into PostgREST and keep agent tokens out of Storage writes. Only on real Supabase.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator set pgrst.db_pre_request = ''ooo_private.guard_agent_request''';
    perform pg_notify('pgrst', 'reload config');
  end if;
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists agents_no_storage_insert on storage.objects';
    execute 'drop policy if exists agents_no_storage_update on storage.objects';
    execute 'drop policy if exists agents_no_storage_delete on storage.objects';
    execute 'create policy agents_no_storage_insert on storage.objects as restrictive for insert to authenticated '
            'with check ((auth.jwt() ->> ''client_id'') is null)';
    execute 'create policy agents_no_storage_update on storage.objects as restrictive for update to authenticated '
            'using ((auth.jwt() ->> ''client_id'') is null)';
    execute 'create policy agents_no_storage_delete on storage.objects as restrictive for delete to authenticated '
            'using ((auth.jwt() ->> ''client_id'') is null)';
  end if;
end;
$$;
