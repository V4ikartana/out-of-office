-- OOO migration 0017: asset registry (BR-ASSET-01, FSD §6.8), slice 11 part 2.
-- No presumed transfer: an asset's owners, and what happens to it at the end, change only through an
-- `asset_change` proposal that every current owner (and, for an owner change, every proposed owner)
-- approves (AC2). Shares always total 100.00%, checked at commit (AC1). Sale money is split by share
-- with D-003 rounding (computed by the app, checked here) and posted as one balanced adjustment
-- journal (AC3). Supabase may flag this file as destructive: it widens the proposal kind check
-- (drop and re-add in one statement, as in 0011) and replaces owner rows when an owner change is applied.

create type public.asset_category as enum ('furniture', 'appliance', 'electronics', 'kitchen', 'decor', 'other');
create type public.asset_condition as enum ('new', 'good', 'fair', 'poor', 'broken');
create type public.asset_location as enum ('living_room', 'kitchen', 'balcony', 'common_other', 'private_room');
create type public.asset_status as enum ('active', 'for_replacement', 'disposed', 'transferred');
create type public.disposition_type as enum ('sold', 'donated', 'discarded', 'taken_by_owner');

create table public.assets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80 and not public.has_id_number(name)),
  category public.asset_category not null,
  purchase_cost_paise bigint check (purchase_cost_paise > 0 and purchase_cost_paise <= 10000000000),
  purchase_date date,
  warranty_until date,
  condition public.asset_condition not null default 'good',
  location public.asset_location not null,
  status public.asset_status not null default 'active',
  notes text check (char_length(notes) <= 500 and not public.has_id_number(notes)),
  disposition_type public.disposition_type,
  disposition_date date,
  proceeds_paise bigint check (proceeds_paise >= 0),
  proceeds_holder uuid references auth.users (id),
  proceeds_journal_id uuid references public.ledger_journals (id),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status in ('disposed', 'transferred')) = (disposition_type is not null and disposition_date is not null)),
  check (warranty_until is null or purchase_date is null or warranty_until >= purchase_date)
);
create index assets_household on public.assets (household_id, status);

create table public.asset_owners (
  asset_id uuid not null references public.assets (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id),
  share_bp int not null check (share_bp between 1 and 10000),
  primary key (asset_id, user_id)
);

-- FSD-ASSET-01-AC1, checked when the transaction commits so owners can be replaced in one go.
-- An asset with no owners yet is one whose first owners haven't agreed.
create function public.asset_owners_total() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  a uuid := coalesce(new.asset_id, old.asset_id);
  total bigint;
  n int;
begin
  select coalesce(sum(share_bp), 0), count(*) into total, n from public.asset_owners where asset_id = a;
  if n > 0 and total <> 10000 then
    raise exception 'ownership shares must total 100%%' using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger asset_owners_total after insert or update or delete on public.asset_owners
  deferrable initially deferred for each row execute function public.asset_owners_total();

-- [{"user_id", "share_bp"}] → checked, sorted owners. Owners must be active residents.
create function public.asset_owner_list(p_household uuid, p_owners jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  members uuid[] := public.active_member_ids(p_household);
  o jsonb;
  seen uuid[] := '{}';
  total bigint := 0;
begin
  if jsonb_typeof(p_owners) <> 'array' or jsonb_array_length(p_owners) < 1 or jsonb_array_length(p_owners) > 20 then
    raise exception 'choose at least one owner' using errcode = '22023';
  end if;
  for o in select * from jsonb_array_elements(p_owners) loop
    if not ((o->>'user_id')::uuid = any (members)) then
      raise exception 'owners must be active residents' using errcode = '22023';
    end if;
    if (o->>'user_id')::uuid = any (seen) then raise exception 'each owner appears once' using errcode = '22023'; end if;
    if (o->>'share_bp')::int not between 1 and 10000 then raise exception 'shares must be above 0%%' using errcode = '22023'; end if;
    seen := seen || (o->>'user_id')::uuid;
    total := total + (o->>'share_bp')::int;
  end loop;
  if total <> 10000 then raise exception 'ownership shares must total 100%%' using errcode = '23514'; end if;
  return (select jsonb_agg(jsonb_build_object('user_id', x->>'user_id', 'share_bp', (x->>'share_bp')::int) order by x->>'user_id')
          from jsonb_array_elements(p_owners) x);
end;
$$;

create function public.current_asset_owners(p_asset uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id::text, 'share_bp', share_bp) order by user_id::text), '[]'::jsonb)
  from public.asset_owners where asset_id = p_asset;
$$;

-- Details (name, condition, location...) any resident can keep up to date; ownership is separate.
create function public.save_asset_details(p_household uuid, p_id uuid, p_asset jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  a_id uuid;
  st public.asset_status := coalesce(nullif(p_asset->>'status', ''), 'active')::public.asset_status;
begin
  perform public.assert_member(p_household);
  if st not in ('active', 'for_replacement') then
    raise exception 'an asset is retired through a proposal' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.assets (household_id, name, category, purchase_cost_paise, purchase_date, warranty_until, condition,
                               location, status, notes, created_by)
      values (p_household, btrim(p_asset->>'name'), (p_asset->>'category')::public.asset_category,
              (p_asset->>'cost_paise')::bigint, (p_asset->>'purchase_date')::date, (p_asset->>'warranty_until')::date,
              (p_asset->>'condition')::public.asset_condition, (p_asset->>'location')::public.asset_location, st,
              nullif(btrim(p_asset->>'notes'), ''), auth.uid())
      returning id into a_id;
  else
    update public.assets set name = btrim(p_asset->>'name'), category = (p_asset->>'category')::public.asset_category,
      purchase_cost_paise = (p_asset->>'cost_paise')::bigint, purchase_date = (p_asset->>'purchase_date')::date,
      warranty_until = (p_asset->>'warranty_until')::date, condition = (p_asset->>'condition')::public.asset_condition,
      location = (p_asset->>'location')::public.asset_location, status = st,
      notes = nullif(btrim(p_asset->>'notes'), ''), updated_at = now()
      where id = p_id and household_id = p_household and status in ('active', 'for_replacement')
      returning id into a_id;
    if a_id is null then raise exception 'asset not found' using errcode = 'P0002'; end if;
  end if;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'asset.saved', 'asset', a_id, 'Asset details saved');
  return a_id;
end;
$$;

-- Owners or disposal. payload:
--   {"asset_id", "change": "owners", "owners": [{user_id, share_bp}]}
--   {"asset_id", "change": "disposal", "type", "date", "proceeds_paise", "holder_id", "shares": [{user_id, share_paise}]}
-- `shares` is the app's D-003 split of the sale money; it is checked against floor(total × share) here.
create function public.propose_asset_change(p_household uuid, p_payload jsonb, p_note text, p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  a public.assets;
  members uuid[] := public.active_member_ids(p_household);
  previous jsonb;
  owners jsonb;
  required uuid[];
  canonical jsonb;
  h text;
  p_id uuid;
  v_change text := p_payload->>'change';
  total bigint;
  s jsonb;
  o jsonb;
  f bigint;
  sum_shares bigint := 0;
  holder uuid;
  title text;
begin
  perform public.assert_member(p_household);
  select * into a from public.assets where id = (p_payload->>'asset_id')::uuid and household_id = p_household for update;
  if not found then raise exception 'asset not found' using errcode = 'P0002'; end if;
  if a.status not in ('active', 'for_replacement') then raise exception 'this asset is already gone' using errcode = '22023'; end if;
  if p_expires_at < now() + interval '1 hour' or p_expires_at > now() + interval '30 days' then
    raise exception 'deadline must be within the next 30 days' using errcode = '22023';
  end if;
  if p_note is not null and public.has_id_number(p_note) then raise exception 'no ID numbers in notes' using errcode = '22023'; end if;
  if exists (select 1 from public.proposals where household_id = p_household and kind = 'asset_change'
             and status = 'open' and payload->>'asset_id' = a.id::text) then
    raise exception 'there is already an open proposal for this asset' using errcode = '22023';
  end if;
  previous := public.current_asset_owners(a.id);
  required := array(select (x->>'user_id')::uuid from jsonb_array_elements(previous) x);

  if v_change = 'owners' then
    owners := public.asset_owner_list(p_household, p_payload->'owners');
    if owners = previous then raise exception 'those are already the owners' using errcode = '22023'; end if;
    required := array(select distinct u from unnest(required || array(select (x->>'user_id')::uuid from jsonb_array_elements(owners) x)) u);
    canonical := jsonb_build_object('asset_id', a.id, 'change', 'owners', 'owners', owners, 'previous_owners', previous);
    title := 'Owners of ' || a.name;
  elsif v_change = 'disposal' then
    if jsonb_array_length(previous) = 0 then raise exception 'agree who owns it first' using errcode = '22023'; end if;
    total := coalesce((p_payload->>'proceeds_paise')::bigint, 0);
    if (p_payload->>'type') = 'sold' then
      if total <= 0 or total > 10000000000 then raise exception 'enter what it sold for' using errcode = '22023'; end if;
      holder := (p_payload->>'holder_id')::uuid;
      if not (holder = any (members)) then raise exception 'the person holding the money must live here' using errcode = '22023'; end if;
      -- AC3: each owner's share must be floor(total × share) or one paisa more, adding up to the total.
      if jsonb_array_length(coalesce(p_payload->'shares', '[]')) <> jsonb_array_length(previous) then
        raise exception 'the sale money split doesn''t match the owners' using errcode = '22023';
      end if;
      for o in select * from jsonb_array_elements(previous) loop
        select x into s from jsonb_array_elements(p_payload->'shares') x where x->>'user_id' = o->>'user_id';
        if s is null then raise exception 'the sale money split doesn''t match the owners' using errcode = '22023'; end if;
        f := (total * (o->>'share_bp')::bigint) / 10000;
        if (s->>'share_paise')::bigint not in (f, f + 1) then
          raise exception 'the sale money split doesn''t follow the shares' using errcode = '22023';
        end if;
        sum_shares := sum_shares + (s->>'share_paise')::bigint;
      end loop;
      if sum_shares <> total then raise exception 'the sale money split doesn''t add up' using errcode = '22023'; end if;
      -- Ledger entries need current residents (post_journal).
      if exists (select 1 from jsonb_array_elements(previous) x where not ((x->>'user_id')::uuid = any (members))) then
        raise exception 'a former resident owns part of this; settle the sale money by hand' using errcode = '22023';
      end if;
    else
      total := 0;
      holder := null;
    end if;
    canonical := jsonb_build_object('asset_id', a.id, 'change', 'disposal', 'type', (p_payload->>'type')::public.disposition_type,
      'date', (p_payload->>'date')::date, 'proceeds_paise', total, 'holder_id', holder,
      'shares', case when total > 0 then (select jsonb_agg(jsonb_build_object('user_id', x->>'user_id', 'share_paise', (x->>'share_paise')::bigint) order by x->>'user_id')
                                         from jsonb_array_elements(p_payload->'shares') x) else '[]'::jsonb end,
      'previous_owners', previous);
    if (p_payload->>'date')::date > (now() at time zone 'Asia/Kolkata')::date then
      raise exception 'the date can''t be in the future' using errcode = '22023';
    end if;
    title := 'What happens to ' || a.name;
  else
    raise exception 'unknown asset change' using errcode = '22023';
  end if;

  if not (required <@ members) then
    raise exception 'a former resident owns part of this; they need to agree outside the app' using errcode = '22023';
  end if;
  h := public.sha256_hex(canonical::text);
  insert into public.proposals (household_id, kind, title, description, payload, payload_hash, required_approvers, created_by, expires_at)
    values (p_household, 'asset_change', left(title, 140), left(nullif(btrim(p_note), ''), 4000), canonical, h, required,
            auth.uid(), p_expires_at)
    returning id into p_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'proposal.created', 'proposal', p_id, 'Asset change proposed');
  if auth.uid() = any (required) then
    perform public.respond_to_proposal(p_id, 'approve', h, null); -- the proposer approves what they propose (A-04)
  end if;
  return p_id;
end;
$$;

-- Record a new asset. Owned only by you: done at once. Anyone else named as an owner must agree, so it's
-- listed with no owners until the proposal passes (no presumed transfer).
create function public.add_asset(p_household uuid, p_asset jsonb, p_owners jsonb, p_expires_at timestamptz)
returns table (asset_id uuid, proposal_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  a_id uuid;
  owners jsonb;
  pr uuid;
begin
  perform public.assert_member(p_household);
  owners := public.asset_owner_list(p_household, p_owners);
  a_id := public.save_asset_details(p_household, null, p_asset);
  if owners = jsonb_build_array(jsonb_build_object('user_id', auth.uid()::text, 'share_bp', 10000)) then
    insert into public.asset_owners (asset_id, household_id, user_id, share_bp) values (a_id, p_household, auth.uid(), 10000);
  else
    pr := public.propose_asset_change(p_household, jsonb_build_object('asset_id', a_id, 'change', 'owners', 'owners', owners),
                                      null, p_expires_at);
  end if;
  return query select a_id, pr;
end;
$$;

create function public.apply_asset_change(p_proposal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  a public.assets;
  entries jsonb;
  j_id uuid;
  holder uuid;
begin
  select * into p from public.proposals where id = p_proposal;
  if not found or p.kind <> 'asset_change' or p.status <> 'approved' then
    raise exception 'only an approved proposal can be applied' using errcode = '42501';
  end if;
  select * into a from public.assets where id = (p.payload->>'asset_id')::uuid and household_id = p.household_id for update;
  if not found or a.status not in ('active', 'for_replacement') then
    raise exception 'this asset is already gone' using errcode = '22023';
  end if;
  if public.current_asset_owners(a.id) <> p.payload->'previous_owners' then
    raise exception 'the owners changed since this was proposed; propose again' using errcode = '22023';
  end if;
  if p.payload->>'change' = 'owners' then
    delete from public.asset_owners where asset_id = a.id;
    insert into public.asset_owners (asset_id, household_id, user_id, share_bp)
      select a.id, a.household_id, (x->>'user_id')::uuid, (x->>'share_bp')::int from jsonb_array_elements(p.payload->'owners') x;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
      values (p.household_id, null, 'asset.owners', 'asset', a.id, 'Asset owners agreed by every owner', 'system');
  else
    holder := (p.payload->>'holder_id')::uuid;
    if (p.payload->>'proceeds_paise')::bigint > 0 then
      -- + the household owes the person, − the person owes: the holder owes every other owner their share.
      select jsonb_agg(e) into entries from (
        select jsonb_build_object('user_id', x->>'user_id', 'amount_paise', (x->>'share_paise')::bigint) e
          from jsonb_array_elements(p.payload->'shares') x
          where (x->>'user_id')::uuid <> holder and (x->>'share_paise')::bigint > 0
        union all
        select jsonb_build_object('user_id', holder::text, 'amount_paise', -sum((x->>'share_paise')::bigint))
          from jsonb_array_elements(p.payload->'shares') x
          where (x->>'user_id')::uuid <> holder
          having sum((x->>'share_paise')::bigint) > 0
      ) t;
      if entries is not null and jsonb_array_length(entries) >= 2 then
        j_id := public.post_journal(p.household_id, 'adjustment', public.current_ist_period(), 'adjustment', a.id, entries,
                                    'asset-proceeds:' || p.id::text, left('Sale of ' || a.name, 200));
      end if;
    end if;
    update public.assets set
      status = case when p.payload->>'type' = 'taken_by_owner' then 'transferred' else 'disposed' end::public.asset_status,
      disposition_type = (p.payload->>'type')::public.disposition_type, disposition_date = (p.payload->>'date')::date,
      proceeds_paise = (p.payload->>'proceeds_paise')::bigint, proceeds_holder = holder, proceeds_journal_id = j_id,
      updated_at = now()
      where id = a.id;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
      values (p.household_id, null, 'asset.retired', 'asset', a.id, 'Asset retired, agreed by every owner', 'system');
  end if;
  update public.proposals set executed_at = now() where id = p.id;
end;
$$;

-- ── Proposals: a new kind, refused on the generic path, applied on approval ──
alter table public.proposals
  drop constraint proposals_kind_check,
  add constraint proposals_kind_check check (kind in (
  'rent_allocation', 'recurring_split', 'membership_add', 'membership_exit',
  'house_rules', 'budget_commitment', 'purchase', 'general', 'staff_terms', 'asset_change'));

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
  end if;
  return null;
end;
$$;

-- ── RLS: every resident reads; all writes go through the functions above ─────
alter table public.assets enable row level security;
alter table public.asset_owners enable row level security;
create policy assets_select on public.assets for select to authenticated using (public.is_member(household_id));
create policy asset_owners_select on public.asset_owners for select to authenticated using (public.is_member(household_id));

-- ── Grants (D-009, D-021) ────────────────────────────────────────────────────
revoke all on public.assets, public.asset_owners from public, anon, authenticated;
grant select on public.assets, public.asset_owners to authenticated;

revoke execute on function
  public.asset_owners_total(),
  public.asset_owner_list(uuid, jsonb),
  public.current_asset_owners(uuid),
  public.save_asset_details(uuid, uuid, jsonb),
  public.propose_asset_change(uuid, jsonb, text, timestamptz),
  public.add_asset(uuid, jsonb, jsonb, timestamptz),
  public.apply_asset_change(uuid),
  public.proposals_after_status()
  from public, anon, authenticated, service_role;
revoke execute on function public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[]) from public, anon;
grant execute on function
  public.save_asset_details(uuid, uuid, jsonb),
  public.propose_asset_change(uuid, jsonb, text, timestamptz),
  public.add_asset(uuid, jsonb, jsonb, timestamptz),
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[])
  to authenticated;
