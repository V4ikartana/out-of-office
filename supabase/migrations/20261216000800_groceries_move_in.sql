-- OOO migration 0008: shared grocery list with the bought-items → expense link (BR-CART-01, FSD §6.2)
-- and the move-in checklist (BR-ONB-01, FSD §4.4).
-- Private grocery items are owner-only. Every write goes through a function; members get read grants only.
-- No per-person grocery or task statistics exist anywhere (BR-GOV-03).

-- ── Types ────────────────────────────────────────────────────────────────────
create type public.grocery_unit as enum ('pcs', 'kg', 'g', 'l', 'ml', 'pack', 'dozen', 'bunch', 'other');
create type public.grocery_category as enum ('produce', 'dairy', 'staples', 'spices', 'snacks', 'beverages', 'cleaning', 'toiletries', 'other');
create type public.grocery_status as enum ('needed', 'in_cart', 'bought', 'removed');
create type public.move_in_category as enum (
  'deposit_token_brokerage', 'lease', 'rooms', 'furniture', 'moving', 'wifi', 'utilities', 'staff', 'supplies',
  'contacts', 'rules', 'other');
create type public.task_status as enum ('todo', 'in_progress', 'blocked', 'done', 'cancelled');

-- ── Groceries ────────────────────────────────────────────────────────────────
-- Same rule as groceryKey() in src/domain/groceries: lower-case, single spaces, simple singular.
create function public.grocery_key(p_name text) returns text
language plpgsql immutable set search_path = '' as $$
declare k text := lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g'));
begin
  if k ~ '(oes|ches|shes|xes|sses)$' then k := left(k, -2);
  elsif char_length(k) > 3 and k ~ '[^s]s$' then k := left(k, -1);
  end if;
  return k;
end;
$$;

create table public.grocery_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  name_key text not null,
  quantity numeric(10, 3) not null check (quantity > 0 and quantity <= 9999),
  unit public.grocery_unit not null default 'pcs',
  category public.grocery_category not null default 'other',
  note text check (char_length(note) <= 200),
  is_private boolean not null default false,
  status public.grocery_status not null default 'needed',
  purchaser_id uuid references auth.users (id),
  bought_at timestamptz,
  removed_at timestamptz,
  expense_id uuid references public.expenses (id), -- at most one posted expense per item
  source text not null default 'manual' check (source in ('manual', 'ai', 'meal_plan', 'pantry')),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not (is_private and expense_id is not null))
);
create index grocery_items_household_status on public.grocery_items (household_id, status);
create index grocery_items_expense on public.grocery_items (expense_id) where expense_id is not null;

-- Visible = shared items for members, private items for their owner only.
create function public.grocery_visible(i public.grocery_items) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_member(i.household_id) and (not i.is_private or i.created_by = auth.uid());
$$;

create function public.add_grocery_item(
  p_household uuid, p_name text, p_quantity numeric, p_unit public.grocery_unit, p_category public.grocery_category,
  p_note text, p_private boolean, p_merge_into uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  i public.grocery_items;
  new_id uuid;
begin
  perform public.assert_member(p_household);
  if p_quantity is null or p_quantity <= 0 or p_quantity > 9999 then
    raise exception 'quantity must be more than 0 and at most 9999' using errcode = '22023';
  end if;
  if p_merge_into is not null then
    -- "Already on the list (2 kg). Add 1 kg more?" → merge into that item.
    select * into i from public.grocery_items where id = p_merge_into for update;
    if not found or i.household_id <> p_household or not public.grocery_visible(i) then
      raise exception 'item not found' using errcode = 'P0002';
    end if;
    if i.status not in ('needed', 'in_cart') or i.unit <> p_unit or i.name_key <> public.grocery_key(p_name)
       or i.is_private <> coalesce(p_private, false) then
      raise exception 'that item can no longer be merged' using errcode = '22023';
    end if;
    if i.quantity + p_quantity > 9999 then raise exception 'quantity must be more than 0 and at most 9999' using errcode = '22023'; end if;
    update public.grocery_items set quantity = quantity + p_quantity, updated_at = now() where id = i.id;
    return i.id;
  end if;
  insert into public.grocery_items (household_id, name, name_key, quantity, unit, category, note, is_private, created_by)
    values (p_household, regexp_replace(btrim(p_name), '\s+', ' ', 'g'), public.grocery_key(p_name), p_quantity, p_unit,
            p_category, nullif(btrim(p_note), ''), coalesce(p_private, false), auth.uid())
    returning id into new_id;
  -- No notification for ordinary list edits (FSD-CART-01-AC4); private items aren't audited household-wide.
  return new_id;
end;
$$;

-- Moves along the list. Anyone may move a shared item; only its owner moves a private one.
create function public.move_grocery_item(p_item uuid, p_to public.grocery_status)
returns public.grocery_status language plpgsql security definer set search_path = '' as $$
declare i public.grocery_items;
begin
  select * into i from public.grocery_items where id = p_item for update;
  if not found or not public.grocery_visible(i) then raise exception 'item not found' using errcode = 'P0002'; end if;
  perform public.assert_member(i.household_id);
  if i.status = p_to then return p_to; end if; -- a double tap is harmless
  if not (
    (i.status = 'needed' and p_to in ('in_cart', 'bought', 'removed')) or
    (i.status = 'in_cart' and p_to in ('needed', 'bought', 'removed')) or
    (i.status = 'bought' and p_to = 'in_cart') or
    (i.status = 'removed' and p_to = 'needed')
  ) then
    raise exception 'cannot move an item from % to %', i.status, p_to using errcode = '22023';
  end if;
  if i.status = 'bought' and i.expense_id is not null then
    raise exception 'this item is on a posted expense; reverse the expense first' using errcode = '22023';
  end if;
  if i.status = 'removed' and i.removed_at < now() - interval '7 days' then
    raise exception 'removed more than 7 days ago; add it again instead' using errcode = '22023';
  end if;
  update public.grocery_items set
    status = p_to,
    purchaser_id = case when p_to = 'bought' then auth.uid() when p_to in ('needed', 'in_cart') then null else purchaser_id end,
    bought_at = case when p_to = 'bought' then now() when p_to in ('needed', 'in_cart') then null else bought_at end,
    removed_at = case when p_to = 'removed' then now() else null end,
    updated_at = now()
  where id = i.id;
  return p_to;
end;
$$;

-- Post an expense for bought items and link them in the same transaction (FSD-CART-01-AC1).
-- Idempotent through the expense's key; an item already on a posted expense can't be linked again.
create function public.post_grocery_expense(p_household uuid, p_payload jsonb, p_idempotency_key text, p_items uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  existing uuid;
  x_id uuid;
  n int;
begin
  perform public.assert_member(p_household);
  select e.id into existing from public.expenses e join public.ledger_journals j on j.id = e.journal_id
    where j.household_id = p_household and j.idempotency_key = p_idempotency_key;
  if found then return existing; end if;
  if p_items is null or cardinality(p_items) = 0 or cardinality(p_items) > 50 then
    raise exception 'choose between 1 and 50 bought items' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(p_items) x) <> cardinality(p_items) then
    raise exception 'an item is listed twice' using errcode = '22023';
  end if;
  perform 1 from public.grocery_items where id = any (p_items) for update;
  select count(*) into n from public.grocery_items g
    where g.id = any (p_items) and g.household_id = p_household and g.status = 'bought'
      and g.expense_id is null and not g.is_private;
  if n <> cardinality(p_items) then
    raise exception 'every item must be bought, shared and not already on an expense' using errcode = '22023';
  end if;
  x_id := public.post_expense(p_household, p_payload, p_idempotency_key);
  update public.grocery_items set expense_id = x_id, updated_at = now() where id = any (p_items);
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'groceries.expensed', 'expense', x_id, cardinality(p_items) || ' bought grocery items added to an expense');
  return x_id;
end;
$$;

-- Reversing an expense frees its grocery items (they stay bought, unlinked) (FSD-CART-01-AC3).
create function public.expenses_after_reversal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.grocery_items set expense_id = null, updated_at = now() where expense_id = new.id;
  update public.move_in_tasks set linked_expense_id = null, updated_at = now() where linked_expense_id = new.id;
  return null;
end;
$$;

-- ── Move-in checklist ────────────────────────────────────────────────────────
alter table public.households add column move_in_seeded_at timestamptz;

create table public.move_in_tasks (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 3 and 120),
  category public.move_in_category not null,
  owner_id uuid references auth.users (id), -- only ever set by that person themselves
  due_date date,
  status public.task_status not null default 'todo',
  notes text check (char_length(notes) <= 2000),
  linked_expense_id uuid references public.expenses (id),
  from_template boolean not null default false,
  created_by uuid references auth.users (id), -- null for the starter template
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index move_in_tasks_household on public.move_in_tasks (household_id, status);

create trigger expenses_reversal_unlinks after update of status on public.expenses
  for each row when (new.status = 'reversed' and old.status is distinct from 'reversed')
  execute function public.expenses_after_reversal();

-- The generic starter list (same as MOVE_IN_TEMPLATE in src/domain/move-in). Created once per household.
create function public.seed_move_in_tasks(p_household uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.households set move_in_seeded_at = now()
    where id = p_household and move_in_seeded_at is null and status = 'active';
  if not found then return 0; end if;
  insert into public.move_in_tasks (household_id, category, title, from_template)
  select p_household, c::public.move_in_category, t, true from (values
    ('deposit_token_brokerage', 'Agree how the token, deposit and brokerage are split'),
    ('deposit_token_brokerage', 'Record the token and deposit payments as expenses'),
    ('lease', 'Read the lease together before signing'),
    ('lease', 'Keep a copy of the signed lease'),
    ('rooms', 'Decide who takes which room'),
    ('furniture', 'List the furniture and appliances we need'),
    ('moving', 'Book movers or a vehicle'),
    ('wifi', 'Choose a Wi-Fi plan and book installation'),
    ('utilities', 'Set up electricity, water and gas accounts'),
    ('staff', 'Decide whether we need a cook or cleaner'),
    ('supplies', 'Buy first-week supplies'),
    ('contacts', 'Save the landlord, society and emergency contacts'),
    ('rules', 'Agree the first house rules')
  ) v(c, t);
  get diagnostics n = row_count;
  return n;
end;
$$;

create function public.households_after_activate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.seed_move_in_tasks(new.id);
  return null;
end;
$$;
create trigger households_seed_move_in after update of status on public.households
  for each row when (new.status = 'active' and old.status is distinct from 'active')
  execute function public.households_after_activate();

-- Member-callable: households that were already active before this migration get the list once.
create function public.ensure_move_in_checklist(p_household uuid) returns int
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  return public.seed_move_in_tasks(p_household);
end;
$$;

create function public.save_move_in_task(
  p_household uuid, p_id uuid, p_title text, p_category public.move_in_category, p_due date, p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  t public.move_in_tasks;
  t_id uuid;
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform public.assert_member(p_household);
  if p_id is null then
    if p_due is not null and p_due < today then raise exception 'due date cannot be in the past' using errcode = '22023'; end if;
    insert into public.move_in_tasks (household_id, title, category, due_date, notes, created_by)
      values (p_household, btrim(p_title), p_category, p_due, nullif(btrim(p_notes), ''), auth.uid())
      returning id into t_id;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (p_household, auth.uid(), 'task.added', 'move_in_task', t_id, left(btrim(p_title), 120));
    return t_id;
  end if;
  select * into t from public.move_in_tasks where id = p_id and household_id = p_household for update;
  if not found then raise exception 'task not found' using errcode = 'P0002'; end if;
  if p_due is not null and p_due < today and p_due is distinct from t.due_date then
    raise exception 'due date cannot be in the past' using errcode = '22023';
  end if;
  update public.move_in_tasks set title = btrim(p_title), category = p_category, due_date = p_due,
    notes = nullif(btrim(p_notes), ''), updated_at = now() where id = t.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'task.updated', 'move_in_task', t.id, left(btrim(p_title), 120));
  return t.id;
end;
$$;

-- Any member changes status (FSD §4.4 state machine).
create function public.move_move_in_task(p_task uuid, p_to public.task_status)
returns public.task_status language plpgsql security definer set search_path = '' as $$
declare t public.move_in_tasks;
begin
  select * into t from public.move_in_tasks where id = p_task for update;
  if not found then raise exception 'task not found' using errcode = 'P0002'; end if;
  perform public.assert_member(t.household_id);
  if t.status = p_to then return p_to; end if;
  if not (
    (t.status = 'todo' and p_to in ('in_progress', 'blocked', 'cancelled')) or
    (t.status = 'in_progress' and p_to in ('done', 'blocked', 'cancelled')) or
    (t.status = 'blocked' and p_to in ('in_progress', 'cancelled')) or
    (t.status = 'done' and p_to = 'in_progress')
  ) then
    raise exception 'cannot move a task from % to %', t.status, p_to using errcode = '22023';
  end if;
  update public.move_in_tasks set status = p_to, updated_at = now(),
    completed_at = case when p_to = 'done' then now() else null end where id = t.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (t.household_id, auth.uid(), 'task.' || p_to::text, 'move_in_task', t.id, left(t.title, 120));
  return p_to;
end;
$$;

-- Volunteer for a task, or step back from one you own. Nobody can assign someone else (FSD-ONB-01-AC2).
create function public.volunteer_for_task(p_task uuid, p_volunteer boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.move_in_tasks;
begin
  select * into t from public.move_in_tasks where id = p_task for update;
  if not found then raise exception 'task not found' using errcode = 'P0002'; end if;
  perform public.assert_member(t.household_id);
  if p_volunteer then
    if t.owner_id = auth.uid() then return; end if;
    if t.owner_id is not null then raise exception 'someone has already volunteered for this task' using errcode = '22023'; end if;
    update public.move_in_tasks set owner_id = auth.uid(), updated_at = now() where id = t.id;
  else
    if t.owner_id is distinct from auth.uid() then
      raise exception 'only the volunteer can step back from a task' using errcode = '42501';
    end if;
    update public.move_in_tasks set owner_id = null, updated_at = now() where id = t.id;
  end if;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (t.household_id, auth.uid(), case when p_volunteer then 'task.volunteered' else 'task.stepped_back' end,
            'move_in_task', t.id, left(t.title, 120));
end;
$$;

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.grocery_items enable row level security;
alter table public.move_in_tasks enable row level security;

create policy grocery_items_select on public.grocery_items for select to authenticated
  using (public.is_member(household_id) and (not is_private or created_by = auth.uid()));
create policy move_in_tasks_select on public.move_in_tasks for select to authenticated
  using (public.is_member(household_id));

-- ── Grants (D-009, D-021) ────────────────────────────────────────────────────
revoke all on public.grocery_items, public.move_in_tasks from public, anon, authenticated;
grant select on public.grocery_items, public.move_in_tasks to authenticated;

revoke execute on function
  public.grocery_key(text), public.grocery_visible(public.grocery_items),
  public.add_grocery_item(uuid, text, numeric, public.grocery_unit, public.grocery_category, text, boolean, uuid),
  public.move_grocery_item(uuid, public.grocery_status), public.post_grocery_expense(uuid, jsonb, text, uuid[]),
  public.expenses_after_reversal(), public.seed_move_in_tasks(uuid), public.households_after_activate(),
  public.ensure_move_in_checklist(uuid),
  public.save_move_in_task(uuid, uuid, text, public.move_in_category, date, text),
  public.move_move_in_task(uuid, public.task_status), public.volunteer_for_task(uuid, boolean)
  from public, anon, authenticated;
grant execute on function
  public.add_grocery_item(uuid, text, numeric, public.grocery_unit, public.grocery_category, text, boolean, uuid),
  public.move_grocery_item(uuid, public.grocery_status), public.post_grocery_expense(uuid, jsonb, text, uuid[]),
  public.ensure_move_in_checklist(uuid),
  public.save_move_in_task(uuid, uuid, text, public.move_in_category, date, text),
  public.move_move_in_task(uuid, public.task_status), public.volunteer_for_task(uuid, boolean)
  to authenticated;
