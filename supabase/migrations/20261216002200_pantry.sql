-- OOO migration 0022: pantry (FSD §6.3, BR-CART-02), slice 11 part 7.
-- Optional, lightweight stock. Status is derived (in stock / low / out) from quantity against an optional
-- threshold. Running low never creates a grocery item by itself (FSD-CART-02-AC1): a resident taps
-- "Add to groceries". A bought shared grocery item can top up the matching pantry item once.
-- Dropping the pantry leaves groceries untouched (FSD-CART-02-AC2): groceries never read this table.

create type public.pantry_location as enum ('kitchen', 'fridge', 'freezer', 'store', 'other');

create table public.pantry_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  name_key text not null,
  quantity numeric(10, 3) not null default 0 check (quantity >= 0 and quantity <= 9999),
  unit public.grocery_unit not null default 'pcs',
  low_threshold numeric(10, 3) check (low_threshold >= 0 and low_threshold <= 9999),
  expiry_date date,
  location public.pantry_location not null default 'kitchen',
  archived_at timestamptz,
  created_by uuid not null references auth.users (id),
  updated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index pantry_items_live_name on public.pantry_items (household_id, name_key, unit) where archived_at is null;

alter table public.grocery_items add column pantry_item_id uuid references public.pantry_items (id),
  add column pantry_restocked_at timestamptz;

create function public.pantry_status(i public.pantry_items) returns text
language sql immutable set search_path = '' as $$
  select case when i.archived_at is not null then 'archived'
              when i.quantity = 0 then 'out'
              when i.low_threshold is not null and i.quantity <= i.low_threshold then 'low'
              else 'in_stock' end;
$$;

-- Add (p_item null) or edit an item.
create function public.save_pantry_item(p_household uuid, p_item uuid, p_name text, p_quantity numeric,
  p_unit public.grocery_unit, p_low_threshold numeric, p_expiry date, p_location public.pantry_location)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  i public.pantry_items;
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_id uuid;
begin
  perform public.assert_member(p_household);
  if char_length(v_name) not between 1 and 80 then raise exception 'give it a name' using errcode = '22023'; end if;
  if public.has_id_number(v_name) then raise exception 'no ID numbers here' using errcode = '22023'; end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 9999 then raise exception 'quantity must be 0 to 9999' using errcode = '22023'; end if;
  if p_low_threshold is not null and (p_low_threshold < 0 or p_low_threshold > 9999) then
    raise exception 'threshold must be 0 to 9999' using errcode = '22023';
  end if;
  if exists (select 1 from public.pantry_items where household_id = p_household and archived_at is null
             and name_key = public.grocery_key(v_name) and unit = p_unit and id is distinct from p_item) then
    raise exception 'that''s already in the pantry' using errcode = '23505';
  end if;
  if p_item is null then
    insert into public.pantry_items (household_id, name, name_key, quantity, unit, low_threshold, expiry_date, location, created_by, updated_by)
      values (p_household, v_name, public.grocery_key(v_name), p_quantity, p_unit, p_low_threshold, p_expiry, p_location, auth.uid(), auth.uid())
      returning id into v_id;
    return v_id;
  end if;
  select * into i from public.pantry_items where id = p_item for update;
  if not found or i.household_id <> p_household then raise exception 'item not found' using errcode = 'P0002'; end if;
  if i.archived_at is not null then raise exception 'restore it first' using errcode = '22023'; end if;
  update public.pantry_items set name = v_name, name_key = public.grocery_key(v_name), quantity = p_quantity, unit = p_unit,
    low_threshold = p_low_threshold, expiry_date = p_expiry, location = p_location, updated_by = auth.uid(), updated_at = now()
    where id = i.id;
  return i.id;
end;
$$;

-- Quick + / − (never below zero).
create function public.adjust_pantry_quantity(p_item uuid, p_delta numeric)
returns numeric language plpgsql security definer set search_path = '' as $$
declare i public.pantry_items;
begin
  select * into i from public.pantry_items where id = p_item for update;
  if not found or not public.is_member(i.household_id) then raise exception 'item not found' using errcode = 'P0002'; end if;
  perform public.assert_member(i.household_id);
  if i.archived_at is not null then raise exception 'restore it first' using errcode = '22023'; end if;
  if p_delta is null or abs(p_delta) > 9999 then raise exception 'invalid change' using errcode = '22023'; end if;
  update public.pantry_items set quantity = least(9999, greatest(0, quantity + p_delta)), updated_by = auth.uid(), updated_at = now()
    where id = i.id returning quantity into i.quantity;
  return i.quantity;
end;
$$;

create function public.set_pantry_archived(p_item uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.pantry_items;
begin
  select * into i from public.pantry_items where id = p_item for update;
  if not found or not public.is_member(i.household_id) then raise exception 'item not found' using errcode = 'P0002'; end if;
  perform public.assert_member(i.household_id);
  if not p_archived and exists (select 1 from public.pantry_items where household_id = i.household_id and archived_at is null
                                and name_key = i.name_key and unit = i.unit and id <> i.id) then
    raise exception 'that''s already in the pantry' using errcode = '23505';
  end if;
  update public.pantry_items set archived_at = case when p_archived then coalesce(archived_at, now()) end,
    updated_by = auth.uid(), updated_at = now() where id = i.id;
end;
$$;

-- "Add to groceries": a resident's tap, never automatic (FSD-CART-02-AC1). Reuses the grocery
-- list's own rules; an item already needed or in the cart isn't added twice.
create function public.add_pantry_to_groceries(p_item uuid, p_quantity numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  i public.pantry_items;
  existing uuid;
  g uuid;
begin
  select * into i from public.pantry_items where id = p_item;
  if not found or not public.is_member(i.household_id) then raise exception 'item not found' using errcode = 'P0002'; end if;
  perform public.assert_member(i.household_id);
  select id into existing from public.grocery_items where household_id = i.household_id and not is_private
    and status in ('needed', 'in_cart') and name_key = i.name_key and unit = i.unit limit 1;
  if existing is not null then return existing; end if;
  g := public.add_grocery_item(i.household_id, i.name, coalesce(p_quantity, 1), i.unit, 'other', null, false, null);
  update public.grocery_items set source = 'pantry', pantry_item_id = i.id where id = g;
  return g;
end;
$$;

-- "Update pantry" after buying: adds a bought shared grocery item's quantity to the matching pantry
-- item (same name and unit), once per grocery item. Returns the pantry item, or null if none matches.
create function public.restock_pantry_from_grocery(p_grocery uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  g public.grocery_items;
  p uuid;
begin
  select * into g from public.grocery_items where id = p_grocery for update;
  if not found or not public.grocery_visible(g) then raise exception 'item not found' using errcode = 'P0002'; end if;
  perform public.assert_member(g.household_id);
  if g.status <> 'bought' or g.is_private then raise exception 'only a bought shared item can update the pantry' using errcode = '22023'; end if;
  if g.pantry_restocked_at is not null then raise exception 'already added to the pantry' using errcode = '22023'; end if;
  select id into p from public.pantry_items where household_id = g.household_id and archived_at is null
    and name_key = g.name_key and unit = g.unit for update;
  if p is null then return null; end if;
  update public.pantry_items set quantity = least(9999, quantity + g.quantity), updated_by = auth.uid(), updated_at = now() where id = p;
  update public.grocery_items set pantry_restocked_at = now(), pantry_item_id = p where id = g.id;
  return p;
end;
$$;

-- ── RLS: every resident reads; writes go through the functions above ────────
alter table public.pantry_items enable row level security;
create policy pantry_items_select on public.pantry_items for select to authenticated using (public.is_member(household_id));

revoke all on public.pantry_items from public, anon, authenticated;
grant select on public.pantry_items to authenticated;

revoke execute on function
  public.pantry_status(public.pantry_items),
  public.save_pantry_item(uuid, uuid, text, numeric, public.grocery_unit, numeric, date, public.pantry_location),
  public.adjust_pantry_quantity(uuid, numeric),
  public.set_pantry_archived(uuid, boolean),
  public.add_pantry_to_groceries(uuid, numeric),
  public.restock_pantry_from_grocery(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.pantry_status(public.pantry_items),
  public.save_pantry_item(uuid, uuid, text, numeric, public.grocery_unit, numeric, date, public.pantry_location),
  public.adjust_pantry_quantity(uuid, numeric),
  public.set_pantry_archived(uuid, boolean),
  public.add_pantry_to_groceries(uuid, numeric),
  public.restock_pantry_from_grocery(uuid)
  to authenticated;
