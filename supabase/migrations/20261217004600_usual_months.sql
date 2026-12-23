-- Migration 0046 (D-070): "usual month" comparison (FSD §5.5 household summary vs baseline).
-- Any resident can mark a finished month as usual, or unmark it; that's a tracking choice, not a money change,
-- so it needs no proposal. The comparison uses the same net-of-cashback figures as budgets (category_spend).
-- No savings are invented: with no usual months marked there is nothing to compare against.
create table public.usual_months (
  household_id uuid not null references public.households (id) on delete cascade,
  month date not null check (month = date_trunc('month', month)::date),
  marked_by uuid not null references auth.users (id),
  marked_at timestamptz not null default now(),
  primary key (household_id, month)
);

alter table public.usual_months enable row level security;
create policy usual_months_select on public.usual_months for select to authenticated using (public.is_member(household_id));
revoke all on public.usual_months from public, anon, authenticated, service_role;
grant select on public.usual_months to authenticated;

create function public.set_usual_month(p_household uuid, p_month date, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare this_month date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;
begin
  perform public.assert_member(p_household);
  if p_month is null or p_month <> date_trunc('month', p_month)::date then raise exception 'use the first of the month' using errcode = '22023'; end if;
  if p_month >= this_month then raise exception 'only a finished month can be usual' using errcode = '22023'; end if;
  if p_on then
    insert into public.usual_months (household_id, month, marked_by) values (p_household, p_month, auth.uid())
      on conflict do nothing;
    if found then
      insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
        values (p_household, auth.uid(), 'finance.usual_month_marked', 'household', p_household, 'Marked ' || to_char(p_month, 'Mon YYYY') || ' as a usual month');
    end if;
  else
    delete from public.usual_months where household_id = p_household and month = p_month;
    if found then
      insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
        values (p_household, auth.uid(), 'finance.usual_month_unmarked', 'household', p_household, 'Unmarked ' || to_char(p_month, 'Mon YYYY') || ' as a usual month');
    end if;
  end if;
end;
$$;

-- One row per category spent in the month or in any usual month. usual_paise is the rounded average over
-- the usual months (null when none are marked).
create function public.usual_month_comparison(p_household uuid, p_month date)
returns table (category text, month_paise bigint, usual_paise bigint, usual_count int)
language plpgsql stable security definer set search_path = '' as $$
declare n int;
begin
  perform public.assert_member(p_household);
  if p_month <> date_trunc('month', p_month)::date then raise exception 'use the first of the month' using errcode = '22023'; end if;
  select count(*) into n from public.usual_months u where u.household_id = p_household and u.month <> p_month;
  return query
    select c.cat,
           public.category_spend(p_household, c.cat, p_month),
           case when n = 0 then null else
             round((select sum(public.category_spend(p_household, c.cat, u.month))::numeric
                    from public.usual_months u where u.household_id = p_household and u.month <> p_month) / n)::bigint end,
           n
    from (select distinct e.category cat from public.expenses e
          where e.household_id = p_household and e.status = 'posted'
            and (date_trunc('month', e.expense_date)::date = p_month
                 or date_trunc('month', e.expense_date)::date in
                    (select u.month from public.usual_months u where u.household_id = p_household and u.month <> p_month))) c
    order by c.cat;
end;
$$;

revoke execute on function public.set_usual_month(uuid, date, boolean), public.usual_month_comparison(uuid, date)
  from public, anon, authenticated, service_role;
grant execute on function public.set_usual_month(uuid, date, boolean), public.usual_month_comparison(uuid, date) to authenticated;
