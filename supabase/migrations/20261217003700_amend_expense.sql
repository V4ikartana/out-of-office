-- Edit an expense (D-059). The ledger stays append-only (D-004): an edit reverses the original and
-- posts the corrected expense in one transaction, linked both ways, so history shows what changed.
-- Only someone who paid for or shares the original may edit it (same rule as reversing).

alter table public.expenses
  add column replaces_expense_id uuid references public.expenses (id),
  add column replaced_by_expense_id uuid references public.expenses (id);
create unique index expenses_replaces_once on public.expenses (replaces_expense_id) where replaces_expense_id is not null;
grant select (replaces_expense_id, replaced_by_expense_id) on public.expenses to authenticated;

create function public.amend_expense(p_expense uuid, p_reason text, p_payload jsonb, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  x public.expenses;
  new_id uuid;
begin
  select * into x from public.expenses where id = p_expense for update;
  if not found then raise exception 'expense not found' using errcode = 'P0002'; end if;
  perform public.assert_member(x.household_id);
  -- A retry after success returns the same corrected expense.
  if x.replaced_by_expense_id is not null then return x.replaced_by_expense_id; end if;
  if x.status = 'reversed' then raise exception 'that expense was already reversed' using errcode = '22023'; end if;
  if not exists (select 1 from public.expense_payers where expense_id = x.id and user_id = auth.uid())
     and not exists (select 1 from public.expense_splits where expense_id = x.id and user_id = auth.uid()) then
    raise exception 'only someone who paid for or shares this expense can edit it' using errcode = '42501';
  end if;
  if exists (select 1 from public.grocery_items where expense_id = x.id)
     or exists (select 1 from public.bill_instances where expense_id = x.id)
     or exists (select 1 from public.service_payments where expense_id = x.id)
     or exists (select 1 from public.repair_issues where expense_id = x.id)
     or exists (select 1 from public.move_in_tasks where linked_expense_id = x.id) then
    raise exception 'this expense is linked to groceries, a bill, staff, a repair or move-in; reverse it there instead' using errcode = '22023';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 280 then
    raise exception 'say what changed, in up to 280 characters' using errcode = '22023';
  end if;

  perform public.reverse_expense(x.id, 'Edited: ' || btrim(p_reason), p_idempotency_key || ':reverse');
  new_id := public.post_expense(x.household_id, p_payload, p_idempotency_key || ':post');
  update public.expenses set replaces_expense_id = x.id where id = new_id;
  update public.expenses set replaced_by_expense_id = new_id where id = x.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (x.household_id, auth.uid(), 'expense.amended', 'expense', new_id, left(btrim(p_reason), 200));
  return new_id;
end;
$$;
revoke execute on function public.amend_expense(uuid, text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.amend_expense(uuid, text, jsonb, text) to authenticated;
