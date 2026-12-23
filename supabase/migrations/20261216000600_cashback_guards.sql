-- OOO migration 0006: cashback guards (BR-FIN-03, FSD-FIN-03-AC4, D-022).
-- Replaces register_cashback and book_cashback with stricter versions (same signatures, so
-- existing grants carry over; they are restated below anyway, per D-021) and adds reject_cashback.
--
-- What changes:
--   * Only the cardholder who received the reward (the reward's recipient) can register, credit,
--     claw back or reject it (D-022; confirming for someone else with evidence, A-07, waits for
--     private receipt storage).
--   * Credited cashback across ALL rewards on one expense can never exceed the expense
--     (previously checked per reward only). The expense row is locked so two rewards on the same
--     expense can't race past the limit.
--   * A reversed expense can't take new cashback; registering is audited.

create or replace function public.register_cashback(p_expense uuid, p_recipient uuid, p_program text, p_rate_bp int, p_expected bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare x public.expenses; r_id uuid;
begin
  select * into x from public.expenses where id = p_expense;
  if not found then raise exception 'expense not found' using errcode = 'P0002'; end if;
  perform public.assert_member(x.household_id);
  if p_recipient is distinct from auth.uid() then
    raise exception 'only the person who receives the cashback can add it' using errcode = '42501';
  end if;
  if x.status <> 'posted' then raise exception 'expense was reversed' using errcode = '22023'; end if;
  if not exists (select 1 from public.expense_payers p where p.expense_id = x.id and p.user_id = p_recipient) then
    raise exception 'cashback recipient must be a payer of the expense' using errcode = '22023';
  end if;
  if p_expected is not null and (p_expected <= 0 or p_expected > x.total_paise) then
    raise exception 'expected cashback exceeds the expense' using errcode = '22023';
  end if;
  if p_program is not null and char_length(p_program) > 40 then
    raise exception 'program label too long' using errcode = '22023';
  end if;
  insert into public.cashback_rewards (household_id, expense_id, recipient_id, program_label, expected_rate_bp, expected_paise, created_by)
    values (x.household_id, x.id, p_recipient, nullif(btrim(p_program), ''), p_rate_bp, p_expected, auth.uid())
    returning id into r_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (x.household_id, auth.uid(), 'cashback.expected', 'cashback', r_id, 'Expected cashback added');
  return r_id;
end;
$$;

create or replace function public.book_cashback(p_reward uuid, p_delta bigint, p_entries jsonb, p_idempotency_key text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.cashback_rewards;
  x public.expenses;
  new_total bigint;
  on_expense bigint;
  k public.journal_kind;
  j_id uuid;
  recipient_amt bigint;
begin
  select * into r from public.cashback_rewards where id = p_reward for update;
  if not found then raise exception 'reward not found' using errcode = 'P0002'; end if;
  perform public.assert_member(r.household_id);
  if exists (select 1 from public.ledger_journals j where j.household_id = r.household_id and j.idempotency_key = p_idempotency_key) then
    return (select j.id from public.ledger_journals j where j.household_id = r.household_id and j.idempotency_key = p_idempotency_key);
  end if;
  if r.recipient_id <> auth.uid() then
    raise exception 'only the person who received the cashback can update it' using errcode = '42501';
  end if;
  select * into x from public.expenses where id = r.expense_id for update;
  if x.status = 'reversed' then raise exception 'expense was reversed' using errcode = '22023'; end if;
  new_total := r.credited_paise + p_delta;
  select coalesce(sum(c.credited_paise), 0) into on_expense from public.cashback_rewards c where c.expense_id = x.id;
  if p_delta = 0 or new_total < 0 or on_expense + p_delta > x.total_paise then
    raise exception 'cashback would be out of range' using errcode = '22023';
  end if;
  select coalesce(sum((e->>'amount_paise')::bigint), 0) into recipient_amt
    from jsonb_array_elements(p_entries) e where (e->>'user_id')::uuid = r.recipient_id;
  -- The recipient's entry is −delta plus their own share change; it can never exceed the delta.
  if (p_delta > 0 and recipient_amt > 0) or (p_delta < 0 and recipient_amt < 0) then
    raise exception 'cashback entries are inconsistent with the recipient' using errcode = '22023';
  end if;
  -- Only the expense's beneficiaries (and the recipient) are touched, each in the right direction.
  if exists (
    select 1 from jsonb_array_elements(p_entries) e
    where (e->>'user_id')::uuid <> r.recipient_id and (
      not exists (select 1 from public.expense_splits s where s.expense_id = x.id and s.user_id = (e->>'user_id')::uuid)
      or sign((e->>'amount_paise')::bigint) <> sign(p_delta))
  ) then
    raise exception 'cashback entries must only reduce beneficiaries'' shares' using errcode = '22023';
  end if;
  k := case
         when p_delta < 0 then 'cashback_reversal'
         when public.period_is_closed(r.household_id, public.ist_period(x.expense_date)) then 'cashback_adjustment'
         else 'cashback'
       end;
  j_id := public.post_journal(r.household_id, k, public.current_ist_period(), 'cashback', r.id, p_entries,
                              p_idempotency_key, p_note);
  insert into public.cashback_events (household_id, reward_id, delta_paise, journal_id, note, created_by)
    values (r.household_id, r.id, p_delta, j_id, p_note, auth.uid());
  update public.cashback_rewards set
    credited_paise = new_total,
    status = case when new_total = 0 and p_delta < 0 then 'reversed'::public.cashback_status
                  when r.expected_paise is not null and new_total < r.expected_paise then 'partially_credited'
                  else 'credited' end,
    confirmed_at = now()
  where id = r.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (r.household_id, auth.uid(), 'cashback.' || k::text, 'cashback', r.id, coalesce(p_note, 'Cashback updated'));
  return j_id;
end;
$$;

-- Expected cashback that never arrived. No ledger effect; credited cashback must be clawed back instead.
create function public.reject_cashback(p_reward uuid)
returns public.cashback_status language plpgsql security definer set search_path = '' as $$
declare r public.cashback_rewards;
begin
  select * into r from public.cashback_rewards where id = p_reward for update;
  if not found then raise exception 'reward not found' using errcode = 'P0002'; end if;
  perform public.assert_member(r.household_id);
  if r.recipient_id <> auth.uid() then
    raise exception 'only the person who received the cashback can update it' using errcode = '42501';
  end if;
  if r.status = 'rejected' then return r.status; end if;
  if r.credited_paise > 0 then
    raise exception 'credited cashback must be clawed back instead' using errcode = '22023';
  end if;
  update public.cashback_rewards set status = 'rejected' where id = r.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (r.household_id, auth.uid(), 'cashback.rejected', 'cashback', r.id, 'Expected cashback did not arrive');
  return 'rejected';
end;
$$;

revoke execute on function public.register_cashback(uuid, uuid, text, int, bigint),
  public.book_cashback(uuid, bigint, jsonb, text, text), public.reject_cashback(uuid) from public, anon;
grant execute on function public.register_cashback(uuid, uuid, text, int, bigint),
  public.book_cashback(uuid, bigint, jsonb, text, text), public.reject_cashback(uuid) to authenticated;
