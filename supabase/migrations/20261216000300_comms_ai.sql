-- OOO migration 0003: notifications (outbox, inbox, preferences, push) and AI assistant
-- storage (threads, messages, action proposals, tool audit, usage). (BR-COM-02, BR-AI-02/06, D-011, D-012)
-- Owner-private: notification prefs, push subscriptions, inbox items, AI threads/messages/proposals.

create type public.notification_priority as enum ('low', 'normal', 'urgent');
create type public.delivery_channel as enum ('web_push');
create type public.delivery_status as enum ('pending', 'sent', 'failed', 'gave_up', 'suppressed');
create type public.action_proposal_status as enum ('pending', 'executed', 'cancelled', 'expired', 'failed');

-- Transactional outbox: written in the same transaction as the domain change.
create table public.event_outbox (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  event_type text not null check (event_type ~ '^[a-z_]+\.[a-z_]+$'),
  entity_id uuid,
  actor_id uuid references auth.users (id),
  recipients uuid[] not null, -- affected members only; resolved at write time
  payload jsonb not null default '{}'::jsonb, -- no private details
  dedupe_key text not null,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (household_id, dedupe_key)
);
create index event_outbox_unprocessed on public.event_outbox (created_at) where processed_at is null;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  outbox_id bigint references public.event_outbox (id),
  category text not null,
  priority public.notification_priority not null default 'normal',
  title text not null,
  body text not null,
  push_title text not null, -- privacy-safe lock-screen text
  push_body text not null,
  deep_link text not null check (deep_link like '/%'), -- internal paths only
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (outbox_id, user_id)
);
create index notifications_inbox on public.notifications (user_id, created_at desc);

create table public.notification_preferences (
  user_id uuid not null references auth.users (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  category text not null,
  push_enabled boolean not null default true,
  in_app_enabled boolean not null default true, -- urgent items are always kept in-app
  primary key (user_id, household_id, category)
);

create table public.notification_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  quiet_start time, -- interpreted in Asia/Kolkata
  quiet_end time,
  digest boolean not null default false,
  lock_screen_detail boolean not null default false, -- false = privacy-safe previews
  updated_at timestamptz not null default now()
);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%'),
  p256dh text not null,
  auth_secret text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count int not null default 0
);

create table public.delivery_attempts (
  id bigint generated always as identity primary key,
  notification_id uuid not null references public.notifications (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  subscription_id uuid references public.push_subscriptions (id) on delete set null,
  channel public.delivery_channel not null default 'web_push',
  status public.delivery_status not null default 'pending',
  attempt int not null default 1,
  next_attempt_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);

-- ── AI (Unpaid Intern) ───────────────────────────────────────────────────────
create table public.ai_threads (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days' -- proposed retention (NFR-07)
);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.ai_threads (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'tool')),
  content jsonb not null,
  prompt_version text,
  created_at timestamptz not null default now()
);

-- A drafted mutation awaiting human confirmation. Single use (status transition + unique audit).
create table public.action_proposals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  thread_id uuid references public.ai_threads (id) on delete set null,
  tool_name text not null,
  payload jsonb not null,
  payload_hash text not null,
  preview jsonb not null,
  status public.action_proposal_status not null default 'pending',
  expires_at timestamptz not null default now() + interval '5 minutes',
  executed_at timestamptz,
  result_entity_id uuid,
  error text,
  created_at timestamptz not null default now()
);

-- Audit of committed AI actions only (no raw prompts).
create table public.tool_audit (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  proposal_id uuid not null unique references public.action_proposals (id), -- replay → unique violation
  tool_name text not null,
  outcome text not null check (outcome in ('executed', 'rejected', 'failed')),
  entity_id uuid,
  created_at timestamptz not null default now()
);

create table public.usage_counters (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  requests int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_micro_usd bigint not null default 0,
  primary key (household_id, user_id, day)
);

create trigger tool_audit_append_only before update or delete on public.tool_audit
  for each row execute function public.forbid_mutation();

-- Mark own notification read.
create function public.mark_notifications_read(p_ids uuid[])
returns int language sql security invoker set search_path = '' as $$
  with u as (
    update public.notifications set read_at = now()
    where id = any (p_ids) and user_id = auth.uid() and read_at is null returning 1)
  select count(*)::int from u;
$$;

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.event_outbox enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notification_settings enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.delivery_attempts enable row level security;
alter table public.ai_threads enable row level security;
alter table public.ai_messages enable row level security;
alter table public.action_proposals enable row level security;
alter table public.tool_audit enable row level security;
alter table public.usage_counters enable row level security;

-- event_outbox: no client access at all (dispatcher uses the service role server-side).

create policy notif_select_own on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notif_update_own on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy notif_pref_own on public.notification_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member(household_id));
create policy notif_settings_own on public.notification_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy push_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy delivery_own on public.delivery_attempts for select to authenticated using (user_id = auth.uid());

create policy ai_threads_own on public.ai_threads for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_member(household_id));
create policy ai_messages_own on public.ai_messages for select to authenticated using (user_id = auth.uid());
create policy ai_messages_delete_own on public.ai_messages for delete to authenticated using (user_id = auth.uid());
create policy action_proposals_own on public.action_proposals for select to authenticated using (user_id = auth.uid());
create policy tool_audit_own on public.tool_audit for select to authenticated using (user_id = auth.uid());
create policy usage_own on public.usage_counters for select to authenticated using (user_id = auth.uid());

grant select, update (read_at) on public.notifications to authenticated;
grant select, insert, update, delete on public.notification_preferences, public.notification_settings, public.push_subscriptions to authenticated;
grant select on public.delivery_attempts, public.action_proposals, public.tool_audit, public.usage_counters to authenticated;
grant select, insert, update, delete on public.ai_threads to authenticated;
grant select, delete on public.ai_messages to authenticated;

revoke execute on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

-- ── Function privileges (all migrations so far) ──────────────────────────────
-- Postgres grants EXECUTE to PUBLIC by default; anon must not be able to call any RPC.
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_member(uuid), public.was_member(uuid), public.visible_to_former_member(uuid, timestamptz),
  public.active_member_ids(uuid), public.accept_invitation(text, text),
  public.respond_to_proposal(uuid, public.proposal_response, text, text),
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[]),
  public.post_expense(uuid, jsonb, text), public.reverse_expense(uuid, text, text),
  public.register_cashback(uuid, uuid, text, int, bigint), public.book_cashback(uuid, bigint, jsonb, text, text),
  public.record_settlement(uuid, uuid, bigint, public.payment_method, text, text),
  public.confirm_settlement(uuid, boolean, text), public.current_ist_period(), public.ist_period(date),
  public.mark_notifications_read(uuid[])
  to authenticated;
-- Future functions: no implicit PUBLIC execute.
alter default privileges in schema public revoke execute on functions from public;
