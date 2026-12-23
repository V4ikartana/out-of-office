-- OOO migration 0020: moving out (BR-EXIT-01, FSD §6.12), slice 11 part 5.
-- Only the person leaving can start it (AC1). The move-out date passes through a `membership_exit`
-- proposal every current resident approves. Settling is a shared checklist; it can be marked settled
-- only when the leaver's balance is zero (AC4), every item is ticked, they own no shared asset and the
-- current rent plan no longer includes them. Closing makes them a former resident: they stop seeing new
-- household data (AC2, via is_member) and their private data in this household is deleted (AC3);
-- settlement records stay. Their private vault files' paths are returned so the app can remove the files.

create type public.exit_status as enum ('notice_given', 'agreed', 'withdrawn', 'settling', 'settled', 'closed');

create table public.exit_cases (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  leaving_member uuid not null references auth.users (id),
  move_out date not null,
  notice_given_on date not null,
  status public.exit_status not null default 'notice_given',
  proposal_id uuid references public.proposals (id),
  notes text check (char_length(notes) <= 2000 and not public.has_id_number(notes)),
  settled_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index exit_cases_one_live on public.exit_cases (household_id, leaving_member)
  where status not in ('withdrawn', 'closed');

create table public.exit_items (
  case_id uuid not null references public.exit_cases (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  item text not null check (item in ('final_bills', 'deposit', 'assets', 'keys', 'utilities', 'replacement')),
  done boolean not null default false,
  note text check (char_length(note) <= 280 and not public.has_id_number(note)),
  updated_by uuid not null references auth.users (id),
  updated_at timestamptz not null default now(),
  primary key (case_id, item)
);

create function public.exit_items_list() returns text[]
language sql immutable set search_path = '' as $$
  select array['final_bills', 'deposit', 'assets', 'keys', 'utilities', 'replacement'];
$$;

-- A proposal for the move-out date. Everyone currently living here must approve, the leaver included.
create function public.propose_exit_date(p_case uuid, p_move_out date, p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.exit_cases;
  payload jsonb;
  h text;
  p_id uuid;
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into c from public.exit_cases where id = p_case for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  perform public.assert_member(c.household_id);
  if c.leaving_member <> auth.uid() then raise exception 'only the person leaving can propose their date' using errcode = '42501'; end if;
  if c.status not in ('notice_given', 'agreed') then raise exception 'the date can''t change now' using errcode = '22023'; end if;
  if c.proposal_id is not null then raise exception 'a date is already waiting for agreement' using errcode = '22023'; end if;
  if p_move_out < today or p_move_out > today + 180 then
    raise exception 'choose a move-out date from today up to 180 days ahead' using errcode = '22023';
  end if;
  if p_expires_at < now() + interval '1 hour' or p_expires_at > now() + interval '30 days' then
    raise exception 'deadline must be within the next 30 days' using errcode = '22023';
  end if;
  payload := jsonb_build_object('exit_case_id', c.id, 'leaving_member', c.leaving_member, 'move_out', p_move_out,
                                'previous_move_out', c.move_out, 'previous_status', c.status);
  h := public.sha256_hex(payload::text);
  insert into public.proposals (household_id, kind, title, description, payload, payload_hash, required_approvers, created_by, expires_at)
    values (c.household_id, 'membership_exit', 'Move-out date', null, payload, h, public.active_member_ids(c.household_id),
            auth.uid(), p_expires_at)
    returning id into p_id;
  update public.exit_cases set proposal_id = p_id, updated_at = now() where id = c.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (c.household_id, auth.uid(), 'proposal.created', 'proposal', p_id, 'Move-out date proposed');
  perform public.respond_to_proposal(p_id, 'approve', h, null); -- the leaver approves their own date (A-04)
  return p_id;
end;
$$;

-- FSD-EXIT-01-AC1: the case is always for the caller; nobody can start one for someone else.
create function public.start_exit(p_household uuid, p_move_out date, p_notes text, p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c_id uuid;
begin
  perform public.assert_member(p_household);
  if not exists (select 1 from public.memberships where household_id = p_household and user_id = auth.uid() and status = 'active') then
    raise exception 'you''re already moving out' using errcode = '22023';
  end if;
  insert into public.exit_cases (household_id, leaving_member, move_out, notice_given_on, notes)
    values (p_household, auth.uid(), p_move_out, (now() at time zone 'Asia/Kolkata')::date, nullif(btrim(p_notes), ''))
    returning id into c_id;
  insert into public.exit_items (case_id, household_id, item, updated_by)
    select c_id, p_household, i, auth.uid() from unnest(public.exit_items_list()) i;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'exit.notice', 'exit_case', c_id, 'Notice given');
  perform public.propose_exit_date(c_id, p_move_out, p_expires_at);
  return c_id;
end;
$$;

create function public.apply_exit_agreement(p_proposal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  c public.exit_cases;
begin
  select * into p from public.proposals where id = p_proposal;
  if not found or p.kind <> 'membership_exit' or p.status <> 'approved' then
    raise exception 'only an approved proposal can be applied' using errcode = '42501';
  end if;
  select * into c from public.exit_cases where id = (p.payload->>'exit_case_id')::uuid for update;
  if not found or c.proposal_id is distinct from p.id or c.status not in ('notice_given', 'agreed') then
    raise exception 'this move-out proposal is out of date' using errcode = '22023';
  end if;
  update public.exit_cases set move_out = (p.payload->>'move_out')::date, status = 'agreed', proposal_id = null, updated_at = now()
    where id = c.id;
  update public.memberships set status = 'departing' where household_id = c.household_id and user_id = c.leaving_member
    and status = 'active';
  update public.proposals set executed_at = now() where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
    values (c.household_id, null, 'exit.agreed', 'exit_case', c.id, 'Move-out date agreed by everyone', 'system');
end;
$$;

-- The leaver can change their mind until settling starts.
create function public.withdraw_exit(p_case uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.exit_cases;
begin
  select * into c from public.exit_cases where id = p_case for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  perform public.assert_member(c.household_id);
  if c.leaving_member <> auth.uid() then raise exception 'only the person leaving can withdraw' using errcode = '42501'; end if;
  if c.status not in ('notice_given', 'agreed') then raise exception 'settling has started; it can''t be withdrawn now' using errcode = '22023'; end if;
  if c.proposal_id is not null then perform public.withdraw_proposal(c.proposal_id); end if;
  update public.exit_cases set status = 'withdrawn', proposal_id = null, updated_at = now() where id = c.id;
  update public.memberships set status = 'active' where household_id = c.household_id and user_id = c.leaving_member
    and status = 'departing';
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (c.household_id, auth.uid(), 'exit.withdrawn', 'exit_case', c.id, 'Notice withdrawn');
end;
$$;

-- Shared steps: any current resident.
create function public.start_exit_settling(p_case uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.exit_cases;
begin
  select * into c from public.exit_cases where id = p_case for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  perform public.assert_member(c.household_id);
  if c.status <> 'agreed' then raise exception 'agree the move-out date first' using errcode = '22023'; end if;
  update public.exit_cases set status = 'settling', updated_at = now() where id = c.id;
end;
$$;

create function public.set_exit_item(p_case uuid, p_item text, p_done boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.exit_cases;
begin
  select * into c from public.exit_cases where id = p_case;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  perform public.assert_member(c.household_id);
  if c.status not in ('agreed', 'settling') then raise exception 'the checklist opens once the date is agreed' using errcode = '22023'; end if;
  update public.exit_items set done = p_done, note = nullif(btrim(p_note), ''), updated_by = auth.uid(), updated_at = now()
    where case_id = c.id and item = p_item;
  if not found then raise exception 'unknown checklist item' using errcode = '22023'; end if;
end;
$$;

-- What still blocks settling (the same rules as settlementBlockers in src/domain/exit).
create function public.exit_status_check(p_case uuid)
returns table (balance_paise bigint, items_left int, assets_owned int, on_rent_plan boolean)
language plpgsql stable security definer set search_path = '' as $$
declare c public.exit_cases;
begin
  select * into c from public.exit_cases where id = p_case;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  perform public.assert_member(c.household_id);
  return query select
    (select coalesce(sum(e.amount_paise), 0)::bigint from public.ledger_entries e
       where e.household_id = c.household_id and e.user_id = c.leaving_member),
    (select count(*)::int from public.exit_items i where i.case_id = c.id and not i.done),
    (select count(*)::int from public.asset_owners o join public.assets a on a.id = o.asset_id
       where o.user_id = c.leaving_member and a.household_id = c.household_id and a.status in ('active', 'for_replacement')),
    exists (select 1 from public.rent_allocation_lines l join public.rent_allocations r on r.id = l.allocation_id
       where r.household_id = c.household_id and r.status = 'active' and l.user_id = c.leaving_member
         and (r.effective_to is null or r.effective_to >= c.move_out));
end;
$$;

create function public.settle_exit(p_case uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.exit_cases;
  s record;
begin
  select * into c from public.exit_cases where id = p_case for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  perform public.assert_member(c.household_id);
  if c.status <> 'settling' then raise exception 'start settling first' using errcode = '22023'; end if;
  select * into s from public.exit_status_check(c.id);
  if s.balance_paise <> 0 then raise exception 'their balance isn''t zero yet' using errcode = '22023'; end if; -- AC4
  if s.items_left > 0 then raise exception 'the checklist isn''t finished' using errcode = '22023'; end if;
  if s.assets_owned > 0 then raise exception 'they still part-own shared things' using errcode = '22023'; end if;
  if s.on_rent_plan then raise exception 'the rent plan still includes them' using errcode = '22023'; end if;
  update public.exit_cases set status = 'settled', settled_at = now(), updated_at = now() where id = c.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (c.household_id, auth.uid(), 'exit.settled', 'exit_case', c.id, 'Final settlement done');
end;
$$;

-- Ends access (AC2) and deletes the leaver's private data in this household (AC3). Settlement records
-- (ledger, expenses, settlements, audit) stay. Returns the leaver's private vault file paths for removal.
create function public.close_exit(p_case uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  c public.exit_cases;
  u uuid;
  paths text[];
begin
  select * into c from public.exit_cases where id = p_case for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  perform public.assert_member(c.household_id);
  if c.status <> 'settled' then raise exception 'settle up first' using errcode = '22023'; end if;
  if auth.uid() <> c.leaving_member and (now() at time zone 'Asia/Kolkata')::date < c.move_out then
    raise exception 'others can close it from the move-out date' using errcode = '22023';
  end if;
  u := c.leaving_member;
  update public.memberships set status = 'left', left_at = now() where household_id = c.household_id and user_id = u;
  paths := array(select v.storage_path from public.document_versions v join public.documents d on d.id = v.document_id
                 where d.household_id = c.household_id and d.created_by = u and d.scope = 'owner_private');
  delete from public.documents where household_id = c.household_id and created_by = u and scope = 'owner_private';
  delete from public.ai_threads where household_id = c.household_id and user_id = u;
  delete from public.food_preferences where household_id = c.household_id and user_id = u;
  delete from public.notification_preferences where household_id = c.household_id and user_id = u;
  delete from public.notifications where household_id = c.household_id and user_id = u;
  delete from public.usage_counters where household_id = c.household_id and user_id = u;
  delete from public.movie_ratings where household_id = c.household_id and user_id = u;
  if not exists (select 1 from public.memberships where user_id = u and status in ('active', 'departing')) then
    delete from public.push_subscriptions where user_id = u;
    delete from public.notification_settings where user_id = u;
  end if;
  update public.exit_cases set status = 'closed', closed_at = now(), updated_at = now() where id = c.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (c.household_id, auth.uid(), 'exit.closed', 'exit_case', c.id, 'Moved out; access ended and private data deleted');
  return paths;
end;
$$;

create or replace function public.create_proposal(
  p_household uuid, p_kind text, p_title text, p_description text, p_payload jsonb,
  p_expires_at timestamptz, p_required uuid[] default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  members uuid[];
  required uuid[];
  new_id uuid;
begin
  perform public.assert_member(p_household);
  if p_kind = 'rent_allocation' then
    raise exception 'rent changes are proposed from the rent builder' using errcode = '22023';
  end if;
  if p_kind = 'staff_terms' then
    raise exception 'salary changes are proposed from the staff page' using errcode = '22023';
  end if;
  if p_kind = 'house_rules' then
    raise exception 'house rules are proposed from the house rules page' using errcode = '22023';
  end if;
  if p_kind = 'asset_change' then
    raise exception 'asset changes are proposed from the asset page' using errcode = '22023';
  end if;
  if p_kind = 'membership_exit' then
    raise exception 'moving out is started by the person leaving, from their profile' using errcode = '22023';
  end if;
  members := public.active_member_ids(p_household);
  required := coalesce(p_required, members);
  if p_kind in ('recurring_split', 'membership_add', 'membership_exit', 'budget_commitment')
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

create or replace function public.proposals_after_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'rent_allocation' then
    if new.status = 'approved' then
      perform public.activate_rent_allocation(new.id);
    elsif new.status in ('rejected', 'expired', 'withdrawn') then
      update public.rent_allocations set status = 'rejected' where proposal_id = new.id and status = 'proposed';
    end if;
  elsif new.kind = 'staff_terms' and new.status = 'approved' then
    perform public.apply_staff_terms(new.id);
  elsif new.kind = 'house_rules' and new.status = 'approved' then
    perform public.apply_house_rules(new.id);
  elsif new.kind = 'asset_change' and new.status = 'approved' then
    perform public.apply_asset_change(new.id);
  elsif new.kind = 'membership_exit' then
    if new.status = 'approved' then
      perform public.apply_exit_agreement(new.id);
    elsif new.status in ('rejected', 'expired', 'withdrawn') then
      update public.exit_cases set proposal_id = null, updated_at = now() where proposal_id = new.id;
    end if;
  end if;
  return null;
end;
$$;

-- ── RLS: current residents read; the leaver keeps their own case after closing ──
alter table public.exit_cases enable row level security;
alter table public.exit_items enable row level security;
create policy exit_cases_select on public.exit_cases for select to authenticated
  using (public.is_member(household_id) or leaving_member = auth.uid());
create policy exit_items_select on public.exit_items for select to authenticated using (public.is_member(household_id));

-- ── Grants (D-009, D-021) ────────────────────────────────────────────────────
revoke all on public.exit_cases, public.exit_items from public, anon, authenticated;
grant select on public.exit_cases, public.exit_items to authenticated;

revoke execute on function
  public.exit_items_list(),
  public.propose_exit_date(uuid, date, timestamptz),
  public.start_exit(uuid, date, text, timestamptz),
  public.apply_exit_agreement(uuid),
  public.withdraw_exit(uuid),
  public.start_exit_settling(uuid),
  public.set_exit_item(uuid, text, boolean, text),
  public.exit_status_check(uuid),
  public.settle_exit(uuid),
  public.close_exit(uuid),
  public.proposals_after_status()
  from public, anon, authenticated, service_role;
revoke execute on function public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[]) from public, anon;
grant execute on function
  public.propose_exit_date(uuid, date, timestamptz),
  public.start_exit(uuid, date, text, timestamptz),
  public.withdraw_exit(uuid),
  public.start_exit_settling(uuid),
  public.set_exit_item(uuid, text, boolean, text),
  public.exit_status_check(uuid),
  public.settle_exit(uuid),
  public.close_exit(uuid),
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[])
  to authenticated;
