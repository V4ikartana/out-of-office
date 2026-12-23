-- Private expenses (FSD-FIN-02-AC5, D-060). Spending on yourself that you want to keep track of. Owner-only by
-- RLS, never on the shared ledger, never in household totals, and the owner may delete them (soft).

create table public.private_expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  category text not null check (category ~ '^[a-z_]{1,32}$'),
  expense_date date not null,
  amount_paise bigint not null check (amount_paise > 0 and amount_paise <= 100000000),
  notes text check (char_length(notes) <= 280),
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index private_expenses_owner on public.private_expenses (owner_id, expense_date desc);
alter table public.private_expenses enable row level security;
create policy private_expenses_own on public.private_expenses for select to authenticated
  using (owner_id = auth.uid() and public.is_member(household_id) and deleted_at is null);
revoke all on public.private_expenses from public, anon, authenticated;
grant select on public.private_expenses to authenticated;

create function public.add_private_expense(p_household uuid, p_title text, p_category text, p_date date, p_amount bigint, p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare x_id uuid;
begin
  perform public.assert_member(p_household);
  if p_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'the date can''t be in the future' using errcode = '22023'; end if;
  insert into public.private_expenses (household_id, owner_id, title, category, expense_date, amount_paise, notes)
    values (p_household, auth.uid(), btrim(p_title), p_category, p_date, p_amount, nullif(btrim(coalesce(p_notes, '')), ''))
    returning id into x_id;
  return x_id;
end;
$$;

create function public.delete_private_expense(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.private_expenses set deleted_at = now()
    where id = p_id and owner_id = auth.uid() and deleted_at is null;
  if not found then raise exception 'private expense not found' using errcode = 'P0002'; end if;
end;
$$;

revoke execute on function public.add_private_expense(uuid, text, text, date, bigint, text) from public, anon, authenticated, service_role;
revoke execute on function public.delete_private_expense(uuid) from public, anon, authenticated, service_role;
grant execute on function public.add_private_expense(uuid, text, text, date, bigint, text) to authenticated;
grant execute on function public.delete_private_expense(uuid) to authenticated;
