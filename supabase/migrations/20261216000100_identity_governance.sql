-- OOO migration 0001: identity, membership, consent, governance (BR-GOV-01..03, D-006, D-013)
-- Conventions: every household-scoped table has household_id; RLS on; explicit GRANTs (D-009);
-- SECURITY DEFINER functions set search_path = '' and re-check membership.
-- No admin/owner role exists anywhere.

-- ── Types ────────────────────────────────────────────────────────────────────
create type public.household_status as enum ('forming', 'active', 'archived');
create type public.membership_status as enum ('active', 'departing', 'left');
create type public.invitation_status as enum ('pending', 'accepted', 'revoked', 'expired');
create type public.consent_kind as enum ('membership', 'privacy_notice', 'house_rules', 'notifications', 'ai_assistant');
create type public.proposal_status as enum ('open', 'approved', 'rejected', 'expired', 'withdrawn', 'executed');
create type public.proposal_response as enum ('approve', 'reject', 'abstain');

-- ── Tables ───────────────────────────────────────────────────────────────────
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  status public.household_status not null default 'forming',
  timezone text not null default 'Asia/Kolkata',
  is_demo boolean not null default false, -- demo data is clearly separated (BR-ONB-01)
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  plain_language boolean not null default false, -- humour off (BR-UX-02)
  reduced_motion boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status public.membership_status not null default 'active',
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  unique (household_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id) where status <> 'left';

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  email text not null check (email = lower(email) and position('@' in email) > 1),
  token_hash text not null unique, -- sha256 hex of the one-time token; raw token never stored
  founding boolean not null default false,
  status public.invitation_status not null default 'pending',
  proposal_id uuid, -- required when household is active (FK added below)
  created_by uuid references auth.users (id),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_by uuid references auth.users (id),
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index invitations_one_pending_per_email on public.invitations (household_id, email) where status = 'pending';

create table public.consent_records (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind public.consent_kind not null,
  document_version text not null,
  accepted_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
create index consent_records_lookup on public.consent_records (household_id, user_id, kind);

create table public.house_rules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  version int not null,
  body_md text not null,
  effective_from date not null,
  proposal_id uuid, -- the approved proposal that enacted this version
  created_at timestamptz not null default now(),
  unique (household_id, version)
);

-- Proposals: sensitive shared configuration changes need explicit approval from every
-- affected member. Expiry or silence is never approval (BR-GOV-02).
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null check (kind in (
    'rent_allocation', 'recurring_split', 'membership_add', 'membership_exit',
    'house_rules', 'budget_commitment', 'purchase', 'general')),
  title text not null check (char_length(title) between 1 and 140),
  description text,
  payload jsonb not null default '{}'::jsonb,
  payload_hash text not null, -- sha256 of canonical payload; responses bind to it
  required_approvers uuid[] not null check (cardinality(required_approvers) >= 1),
  status public.proposal_status not null default 'open',
  created_by uuid not null references auth.users (id),
  expires_at timestamptz not null,
  decided_at timestamptz,
  executed_at timestamptz,
  created_at timestamptz not null default now()
);
create index proposals_household_status on public.proposals (household_id, status);

alter table public.invitations
  add constraint invitations_proposal_fk foreign key (proposal_id) references public.proposals (id);
alter table public.house_rules
  add constraint house_rules_proposal_fk foreign key (proposal_id) references public.proposals (id);

create table public.proposal_votes (
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  response public.proposal_response not null,
  payload_hash text not null, -- what the voter actually saw
  comment text check (char_length(comment) <= 500),
  responded_at timestamptz not null default now(),
  primary key (proposal_id, user_id)
);

-- Shared, append-only audit trail of household-visible actions (no private content).
create table public.audit_events (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  actor_id uuid references auth.users (id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  summary text not null,
  via text not null default 'app' check (via in ('app', 'ai_confirmed', 'system')),
  created_at timestamptz not null default now()
);
create index audit_events_household on public.audit_events (household_id, created_at desc);

-- ── Helper functions ─────────────────────────────────────────────────────────
-- Active member of a household? SECURITY DEFINER to avoid RLS recursion on memberships.
create function public.is_member(hh uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.household_id = hh and m.user_id = auth.uid() and m.status in ('active', 'departing')
  );
$$;

-- Member who may still read records for final settlement/export after leaving (BR-GOV-02).
create function public.was_member(hh uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m where m.household_id = hh and m.user_id = auth.uid()
  );
$$;

-- Records created before the member left stay visible to them; newer ones don't.
create function public.visible_to_former_member(hh uuid, created timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.household_id = hh and m.user_id = auth.uid() and m.status = 'left'
      and created < coalesce(m.left_at, now())
  );
$$;

create function public.active_member_ids(hh uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.user_id order by m.user_id), '{}')
  from public.memberships m where m.household_id = hh and m.status in ('active', 'departing');
$$;

create function public.assert_member(hh uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not public.is_member(hh) then
    raise exception 'not a member of this household' using errcode = '42501';
  end if;
end;
$$;

create function public.sha256_hex(input text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(input, 'UTF8')), 'hex');
$$;

-- ── RPCs ─────────────────────────────────────────────────────────────────────
-- Accept an invitation with the raw one-time token (sent by email link).
create function public.accept_invitation(raw_token text, display_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  inv public.invitations;
  hh public.households;
  caller_email text;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into inv from public.invitations
    where token_hash = public.sha256_hex(raw_token) for update;
  if not found or inv.status <> 'pending' then
    raise exception 'invitation is not valid' using errcode = '22023';
  end if;
  if inv.expires_at < now() then
    update public.invitations set status = 'expired' where id = inv.id;
    raise exception 'invitation has expired' using errcode = '22023';
  end if;
  select lower(u.email) into caller_email from auth.users u where u.id = auth.uid();
  if caller_email is distinct from inv.email then
    raise exception 'invitation was issued to a different email' using errcode = '42501';
  end if;
  select * into hh from public.households where id = inv.household_id for update;
  if hh.status = 'active' and not inv.founding then
    -- Adding a member to an active household requires an executed membership proposal.
    if inv.proposal_id is null or not exists (
      select 1 from public.proposals p where p.id = inv.proposal_id and p.status = 'approved'
    ) then
      raise exception 'membership has not been approved by the household' using errcode = '42501';
    end if;
  end if;

  insert into public.profiles (id, display_name) values (auth.uid(), display_name)
    on conflict (id) do nothing;
  insert into public.memberships (household_id, user_id) values (inv.household_id, auth.uid())
    on conflict (household_id, user_id) do update set status = 'active', left_at = null;
  update public.invitations set status = 'accepted', accepted_by = auth.uid(), accepted_at = now()
    where id = inv.id;
  insert into public.consent_records (household_id, user_id, kind, document_version)
    values (inv.household_id, auth.uid(), 'membership', 'v1');
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (inv.household_id, auth.uid(), 'membership.joined', 'membership', auth.uid(), 'A resident joined the household');

  -- Forming → active once every founding invitation is accepted (D-013).
  if hh.status = 'forming' and not exists (
    select 1 from public.invitations i where i.household_id = hh.id and i.founding and i.status = 'pending'
  ) then
    update public.households set status = 'active' where id = hh.id;
  end if;
  return inv.household_id;
end;
$$;

-- Vote on a proposal. Status is decided deterministically: any reject → rejected;
-- all required approvers approve → approved. Abstain does not count as approval.
create function public.respond_to_proposal(p_id uuid, p_response public.proposal_response, p_payload_hash text, p_comment text default null)
returns public.proposal_status language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  approvals int;
begin
  select * into p from public.proposals where id = p_id for update;
  if not found then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  perform public.assert_member(p.household_id);
  if p.status <> 'open' then raise exception 'proposal is %', p.status using errcode = '22023'; end if;
  if p.expires_at < now() then
    update public.proposals set status = 'expired', decided_at = now() where id = p.id;
    return 'expired';
  end if;
  if p_payload_hash is distinct from p.payload_hash then
    raise exception 'proposal changed since you viewed it' using errcode = '40001';
  end if;
  insert into public.proposal_votes (proposal_id, household_id, user_id, response, payload_hash, comment)
    values (p.id, p.household_id, auth.uid(), p_response, p_payload_hash, p_comment)
    on conflict (proposal_id, user_id) do update
      set response = excluded.response, comment = excluded.comment, responded_at = now();

  if exists (select 1 from public.proposal_votes v where v.proposal_id = p.id and v.response = 'reject'
             and v.user_id = any (p.required_approvers)) then
    update public.proposals set status = 'rejected', decided_at = now() where id = p.id;
    return 'rejected';
  end if;
  select count(*) into approvals from public.proposal_votes v
    where v.proposal_id = p.id and v.response = 'approve' and v.user_id = any (p.required_approvers);
  if approvals = cardinality(p.required_approvers) then
    update public.proposals set status = 'approved', decided_at = now() where id = p.id;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
      values (p.household_id, null, 'proposal.approved', 'proposal', p.id, 'Proposal approved by all affected residents: ' || p.title, 'system');
    return 'approved';
  end if;
  return 'open';
end;
$$;

-- Create a proposal. Affected members default to all active members; the creator cannot
-- exclude an active member from a membership/rent/rules decision.
create function public.create_proposal(
  p_household uuid, p_kind text, p_title text, p_description text, p_payload jsonb,
  p_expires_at timestamptz, p_required uuid[] default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  members uuid[];
  required uuid[];
  new_id uuid;
begin
  perform public.assert_member(p_household);
  members := public.active_member_ids(p_household);
  required := coalesce(p_required, members);
  if p_kind in ('rent_allocation', 'recurring_split', 'membership_add', 'membership_exit', 'house_rules', 'budget_commitment')
     and not (members <@ required) then
    raise exception 'all active residents must approve this kind of change' using errcode = '42501';
  end if;
  if not (required <@ members) then
    raise exception 'approvers must be active residents' using errcode = '22023';
  end if;
  if p_expires_at <= now() or p_expires_at > now() + interval '30 days' then
    raise exception 'deadline must be within the next 30 days' using errcode = '22023';
  end if;
  insert into public.proposals (household_id, kind, title, description, payload, payload_hash, required_approvers, created_by, expires_at)
    values (p_household, p_kind, p_title, p_description, p_payload, public.sha256_hex(p_payload::text), required, auth.uid(), p_expires_at)
    returning id into new_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'proposal.created', 'proposal', new_id, p_title);
  return new_id;
end;
$$;

-- ── Append-only guards ───────────────────────────────────────────────────────
create function public.forbid_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% is append-only; post a correction instead', tg_table_name using errcode = '42501';
end;
$$;
create trigger audit_events_append_only before update or delete on public.audit_events
  for each row execute function public.forbid_mutation();
create trigger proposal_votes_no_delete before delete on public.proposal_votes
  for each row execute function public.forbid_mutation();

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.households enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;
alter table public.consent_records enable row level security;
alter table public.house_rules enable row level security;
alter table public.proposals enable row level security;
alter table public.proposal_votes enable row level security;
alter table public.audit_events enable row level security;

create policy households_select on public.households for select to authenticated
  using (public.was_member(id));

-- Profiles: yourself, plus people you share (or shared) a household with.
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or exists (
    select 1 from public.memberships mine join public.memberships theirs on theirs.household_id = mine.household_id
    where mine.user_id = auth.uid() and theirs.user_id = profiles.id));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy memberships_select on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.is_member(household_id));

create policy invitations_select on public.invitations for select to authenticated
  using (public.is_member(household_id));

-- Shared governance consents are household-visible; AI/notification consents are private.
create policy consent_select on public.consent_records for select to authenticated
  using (user_id = auth.uid() or (public.is_member(household_id) and kind in ('membership', 'privacy_notice', 'house_rules')));
create policy consent_insert_own on public.consent_records for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(household_id));
create policy consent_withdraw_own on public.consent_records for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy house_rules_select on public.house_rules for select to authenticated
  using (public.is_member(household_id));
create policy proposals_select on public.proposals for select to authenticated
  using (public.is_member(household_id) or public.visible_to_former_member(household_id, created_at));
create policy proposal_votes_select on public.proposal_votes for select to authenticated
  using (public.is_member(household_id));
create policy audit_select on public.audit_events for select to authenticated
  using (public.is_member(household_id) or public.visible_to_former_member(household_id, created_at));

-- ── Grants (explicit, D-009). anon gets nothing. Writes go through RPCs unless granted. ──
revoke all on all tables in schema public from anon, authenticated;
grant select on public.households, public.memberships, public.invitations, public.house_rules,
  public.proposals, public.proposal_votes, public.audit_events to authenticated;
grant select, update (display_name, plain_language, reduced_motion, updated_at) on public.profiles to authenticated;
grant select, insert on public.consent_records to authenticated;
grant update (withdrawn_at) on public.consent_records to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.is_member(uuid), public.was_member(uuid), public.visible_to_former_member(uuid, timestamptz),
  public.active_member_ids(uuid), public.accept_invitation(text, text),
  public.respond_to_proposal(uuid, public.proposal_response, text, text),
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[]) to authenticated;
