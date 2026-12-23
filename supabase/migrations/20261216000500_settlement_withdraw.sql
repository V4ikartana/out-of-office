-- OOO migration 0005: the payer can withdraw a payment they recorded (FSD §5.4.2), e.g. wrong
-- amount or wrong person. Only before the recipient confirms; a withdrawn payment never touched
-- the ledger (journals are booked on confirmation), so nothing needs reversing.

create function public.withdraw_settlement(p_settlement uuid)
returns public.settlement_status language plpgsql security definer set search_path = '' as $$
declare s public.settlements;
begin
  select * into s from public.settlements where id = p_settlement for update;
  if not found then raise exception 'settlement not found' using errcode = 'P0002'; end if;
  perform public.assert_member(s.household_id);
  if s.from_user <> auth.uid() then
    raise exception 'only the person who paid can withdraw a payment' using errcode = '42501';
  end if;
  if s.status = 'cancelled' then return s.status; end if; -- idempotent
  if s.status = 'confirmed' then
    raise exception 'a confirmed payment cannot be withdrawn' using errcode = '22023';
  end if;
  update public.settlements set status = 'cancelled' where id = s.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (s.household_id, auth.uid(), 'settlement.withdrawn', 'settlement', s.id, 'Payment withdrawn by the payer');
  return 'cancelled';
end;
$$;

-- D-021: functions must never inherit EXECUTE for PUBLIC; grant exactly what is intended.
revoke execute on function public.withdraw_settlement(uuid) from public, anon;
grant execute on function public.withdraw_settlement(uuid) to authenticated;
