-- OOO migration 0021: monthly category budgets (FSD §6.2 "Budgets"), slice 11 part 6.
-- A tracking budget is a target any resident can set or clear. An agreed budget (one the household
-- commits to) changes only through a `budget_commitment` proposal every current resident approves
-- (G-PERM-5, FSD-GOV-02-AC5). Spending = posted shared expenses in the month net of credited cashback.
-- Crossing 80% or 100% sends one in-app notice to every resident, once per category, month and level.

create table public.budgets (
  household_id uuid not null references public.households (id) on delete cascade,
  category text not null check (category ~ '^[a-z_]{1,40}$'),
  amount_paise bigint not null check (amount_paise > 0 and amount_paise <= 100000000),
  committed boolean not null default false,
  proposal_id uuid references public.proposals (id),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  primary key (household_id, category)
);

create function public.category_spend(p_household uuid, p_category text, p_month date)
returns bigint language sql stable security definer set search_path = '' as $$
  select
    coalesce((select sum(e.total_paise) from public.expenses e
              where e.household_id = p_household and e.category = p_category and e.status = 'posted'
                and date_trunc('month', e.expense_date)::date = p_month), 0)
    - coalesce((select sum(c.credited_paise) from public.cashback_rewards c join public.expenses e on e.id = c.expense_id
                where e.household_id = p_household and e.category = p_category and e.status = 'posted'
                  and date_trunc('month', e.expense_date)::date = p_month
                  and c.status in ('credited', 'partially_credited')), 0);
$$;

-- Budget vs actual for one month: every category with a budget or spending.
create function public.budget_vs_actual(p_household uuid, p_month date)
returns table (category text, budget_paise bigint, committed boolean, spent_paise bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  if p_month <> date_trunc('month', p_month)::date then raise exception 'use the first of the month' using errcode = '22023'; end if;
  return query
    select c.cat, b.amount_paise, coalesce(b.committed, false), public.category_spend(p_household, c.cat, p_month)
    from (select b2.category cat from public.budgets b2 where b2.household_id = p_household
          union
          select distinct e.category from public.expenses e where e.household_id = p_household and e.status = 'posted'
            and date_trunc('month', e.expense_date)::date = p_month) c
    left join public.budgets b on b.household_id = p_household and b.category = c.cat
    order by c.cat;
end;
$$;

-- A tracking budget: anyone, at once. An agreed budget can't be changed here.
create function public.set_budget(p_household uuid, p_category text, p_amount_paise bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare b public.budgets;
begin
  perform public.assert_member(p_household);
  select * into b from public.budgets where household_id = p_household and category = p_category for update;
  if found and b.committed then
    raise exception 'an agreed budget changes only through a proposal' using errcode = '22023';
  end if;
  if p_amount_paise is null then
    delete from public.budgets where household_id = p_household and category = p_category;
  else
    insert into public.budgets (household_id, category, amount_paise, updated_by)
      values (p_household, p_category, p_amount_paise, auth.uid())
      on conflict (household_id, category) do update set amount_paise = excluded.amount_paise, updated_by = auth.uid(), updated_at = now();
  end if;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'budget.set', 'budget', null,
            left(p_category || ': ' || coalesce((p_amount_paise / 100)::text, 'cleared'), 140));
end;
$$;

-- Agree a budget (or change or end an agreed one): every current resident approves.
create function public.propose_budget_commitment(p_household uuid, p_category text, p_amount_paise bigint, p_note text,
                                                 p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  b public.budgets;
  v_payload jsonb;
  h text;
  p_id uuid;
begin
  perform public.assert_member(p_household);
  if p_category !~ '^[a-z_]{1,40}$' then raise exception 'choose a category' using errcode = '22023'; end if;
  if p_amount_paise is not null and (p_amount_paise <= 0 or p_amount_paise > 100000000) then
    raise exception 'enter an amount above zero' using errcode = '22023';
  end if;
  if p_expires_at < now() + interval '1 hour' or p_expires_at > now() + interval '30 days' then
    raise exception 'deadline must be within the next 30 days' using errcode = '22023';
  end if;
  if p_note is not null and public.has_id_number(p_note) then raise exception 'no ID numbers in notes' using errcode = '22023'; end if;
  if exists (select 1 from public.proposals where household_id = p_household and kind = 'budget_commitment'
             and status = 'open' and payload->>'category' = p_category) then
    raise exception 'there is already an open proposal for this budget' using errcode = '22023';
  end if;
  select * into b from public.budgets where household_id = p_household and category = p_category;
  if p_amount_paise is null and not (found and b.committed) then raise exception 'there''s no agreed budget to end' using errcode = '22023'; end if;
  v_payload := jsonb_build_object('category', p_category, 'amount_paise', p_amount_paise,
    'previous_amount_paise', case when found then b.amount_paise end, 'previous_committed', coalesce(b.committed, false));
  h := public.sha256_hex(v_payload::text);
  insert into public.proposals (household_id, kind, title, description, payload, payload_hash, required_approvers, created_by, expires_at)
    values (p_household, 'budget_commitment', left('Budget: ' || p_category, 140), left(nullif(btrim(p_note), ''), 4000), v_payload, h,
            public.active_member_ids(p_household), auth.uid(), p_expires_at)
    returning id into p_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'proposal.created', 'proposal', p_id, 'Budget proposed');
  perform public.respond_to_proposal(p_id, 'approve', h, null);
  return p_id;
end;
$$;

create function public.apply_budget_commitment(p_proposal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  b public.budgets;
  cat text;
begin
  select * into p from public.proposals where id = p_proposal;
  if not found or p.kind <> 'budget_commitment' or p.status <> 'approved' then
    raise exception 'only an approved proposal can be applied' using errcode = '42501';
  end if;
  cat := p.payload->>'category';
  select * into b from public.budgets where household_id = p.household_id and category = cat for update;
  if (case when found then b.amount_paise end) is distinct from (p.payload->>'previous_amount_paise')::bigint
     or coalesce(b.committed, false) <> (p.payload->>'previous_committed')::boolean then
    raise exception 'the budget changed since this was proposed; propose again' using errcode = '22023';
  end if;
  if p.payload->>'amount_paise' is null then
    delete from public.budgets where household_id = p.household_id and category = cat;
  else
    insert into public.budgets (household_id, category, amount_paise, committed, proposal_id, updated_by)
      values (p.household_id, cat, (p.payload->>'amount_paise')::bigint, true, p.id, null)
      on conflict (household_id, category) do update set amount_paise = excluded.amount_paise, committed = true,
        proposal_id = p.id, updated_by = null, updated_at = now();
  end if;
  update public.proposals set executed_at = now() where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
    values (p.household_id, null, 'budget.agreed', 'proposal', p.id, 'Budget agreed by everyone', 'system');
end;
$$;

-- 80% / 100% notices when a posted expense pushes a budgeted category over the line.
create function public.expenses_budget_notice() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  b public.budgets;
  m date := date_trunc('month', new.expense_date)::date;
  after_spend bigint;
  before_spend bigint;
  t int;
begin
  if new.status <> 'posted' then return null; end if;
  select * into b from public.budgets where household_id = new.household_id and category = new.category;
  if not found then return null; end if;
  after_spend := public.category_spend(new.household_id, new.category, m);
  before_spend := after_spend - new.total_paise;
  t := case when before_spend * 100 < b.amount_paise * 100 and after_spend * 100 >= b.amount_paise * 100 then 100
            when before_spend * 100 < b.amount_paise * 80 and after_spend * 100 >= b.amount_paise * 80 then 80 end;
  if t is not null then
    perform public.enqueue_event(new.household_id, case t when 100 then 'budget.over' else 'budget.near' end, new.id, null, -- everyone, the payer too
      public.active_member_ids(new.household_id), jsonb_build_object('category', new.category, 'month', m),
      'budget:' || new.household_id::text || ':' || new.category || ':' || m::text || ':' || t::text);
  end if;
  return null;
end;
$$;
create trigger expenses_budget_notice after insert on public.expenses
  for each row execute function public.expenses_budget_notice();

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
  if p_kind = 'budget_commitment' then
    raise exception 'agreed budgets are proposed from the budgets page' using errcode = '22023';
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
  elsif new.kind = 'budget_commitment' and new.status = 'approved' then
    perform public.apply_budget_commitment(new.id);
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

create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' when 'repair' then 'repairs' when 'poll' then 'decisions' when 'budget' then 'finance' else 'system' end,
    case when p_type = 'repair.urgent' then 'urgent' else 'normal' end::public.notification_priority,
    case p_type
      when 'guest.created' then 'New guest notice'
      when 'guest.updated' then 'Guest notice updated'
      when 'guest.cancelled' then 'Guest notice cancelled'
      when 'proposal.created' then 'A proposal needs your vote'
      when 'proposal.decided' then 'A proposal was decided'
      when 'settlement.recorded' then 'A payment needs your confirmation'
      when 'settlement.confirmed' then 'Your payment was confirmed'
      when 'settlement.disputed' then 'A recorded payment was flagged'
      when 'service.absence' then 'Staff absence'
      when 'service.absence_cancelled' then 'Staff absence cancelled'
      when 'service.paid' then 'Staff paid'
      when 'repair.urgent' then 'Urgent repair reported'
      when 'repair.created' then 'Repair reported'
      when 'repair.resolved' then 'Repair marked fixed'
      when 'poll.created' then 'New poll'
      when 'poll.closed' then 'Poll closed'
      when 'budget.near' then 'Budget at 80%'
      when 'budget.over' then 'Budget used up'
      else 'Household update' end,
    'OOO',
    case p_type
      when 'guest.created' then 'New guest notice in OOO.'
      when 'guest.updated' then 'A guest notice was updated.'
      when 'guest.cancelled' then 'A guest notice was cancelled.'
      when 'proposal.created' then 'A household proposal needs your vote.'
      when 'proposal.decided' then 'A household proposal was decided.'
      when 'settlement.recorded' then 'A payment needs your confirmation.'
      when 'settlement.confirmed' then 'Your payment was confirmed.'
      when 'settlement.disputed' then 'A recorded payment was flagged.'
      when 'service.absence' then 'Household help is unavailable.'
      when 'service.absence_cancelled' then 'Household help is coming after all.'
      when 'service.paid' then 'A staff payment was added.'
      when 'repair.urgent' then 'An urgent household repair was reported.'
      when 'repair.created' then 'A household repair was reported.'
      when 'repair.resolved' then 'A household repair was marked fixed.'
      when 'poll.created' then 'There''s a new household poll. Voting is optional.'
      when 'poll.closed' then 'A household poll closed.'
      when 'budget.near' then 'A household budget is at 80% this month.'
      when 'budget.over' then 'A household budget is used up this month.'
      else 'Something changed in OOO.' end,
    case
      when p_type like 'guest.%' then '/household/guests/' || p_entity::text
      when p_type like 'proposal.%' then '/household/decisions/' || p_entity::text
      when p_type like 'settlement.%' then '/finance/settlements'
      when p_type like 'budget.%' then '/finance/budgets'
      when p_type like 'poll.%' then '/household/polls/' || p_entity::text
      when p_type like 'repair.%' then '/household/issues/' || p_entity::text
      when p_type like 'service.%' and p_payload->>'provider_id' is not null then '/household/staff/' || (p_payload->>'provider_id')
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;

-- ── RLS: every resident reads; all writes go through the functions above ─────
alter table public.budgets enable row level security;
create policy budgets_select on public.budgets for select to authenticated using (public.is_member(household_id));

-- ── Grants (D-009, D-021) ────────────────────────────────────────────────────
revoke all on public.budgets from public, anon, authenticated;
grant select on public.budgets to authenticated;

revoke execute on function
  public.category_spend(uuid, text, date),
  public.budget_vs_actual(uuid, date),
  public.set_budget(uuid, text, bigint),
  public.propose_budget_commitment(uuid, text, bigint, text, timestamptz),
  public.apply_budget_commitment(uuid),
  public.expenses_budget_notice(),
  public.proposals_after_status(),
  public.notification_meta(text, uuid, jsonb)
  from public, anon, authenticated, service_role;
revoke execute on function public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[]) from public, anon;
grant execute on function
  public.budget_vs_actual(uuid, date),
  public.set_budget(uuid, text, bigint),
  public.propose_budget_commitment(uuid, text, bigint, text, timestamptz),
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[])
  to authenticated;
