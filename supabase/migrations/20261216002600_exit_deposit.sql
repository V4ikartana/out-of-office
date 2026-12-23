-- Migration 0026 (D-044, FSD §6.12): settling the deposit when someone moves out.
-- Everyone currently living here approves one plan: each person's share of the landlord's deductions (spelled out,
-- never assumed equal) and the refund to the leaver, which together leave the leaver with nothing held.
-- It reuses the 'membership_exit' proposal kind with payload step 'deposit', so the proposal check is unchanged.

alter table public.exit_cases
  add column deposit_proposal_id uuid references public.proposals (id),
  add column deposit_settled_at timestamptz;

-- What a resident has with the landlord: paid in, less refunds and deductions. Reversed pairs drop out.
create function public.deposit_held(p_household uuid, p_member uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case e.kind when 'contribution' then e.amount_paise else -e.amount_paise end), 0)::bigint
  from public.deposit_entries e
  where e.household_id = p_household and e.member_id = p_member and e.reverses_id is null
    and not exists (select 1 from public.deposit_entries r where r.reverses_id = e.id);
$$;

-- p_lines: [{member, deduction_paise}]. Any resident can propose; the proposer approves it in the same step.
create function public.propose_exit_deposit(p_case uuid, p_lines jsonb, p_refund bigint, p_note text, p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.exit_cases;
  line jsonb;
  m uuid;
  amt bigint;
  held bigint;
  leaver_held bigint;
  leaver_deduction bigint := 0;
  lines jsonb := '[]';
  seen uuid[] := '{}';
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  payload jsonb;
  h text;
  p_id uuid;
begin
  select * into c from public.exit_cases where id = p_case for update;
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
  perform public.assert_member(c.household_id);
  if c.status not in ('agreed', 'settling') then raise exception 'the deposit is settled once the date is agreed' using errcode = '22023'; end if;
  if c.deposit_settled_at is not null then raise exception 'the deposit is already settled' using errcode = '22023'; end if;
  if c.deposit_proposal_id is not null then raise exception 'a deposit plan is already waiting for agreement' using errcode = '22023'; end if;
  leaver_held := public.deposit_held(c.household_id, c.leaving_member);
  if leaver_held <= 0 then raise exception 'they have no deposit with the landlord' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_lines, '[]')) <> 'array' or jsonb_array_length(coalesce(p_lines, '[]')) > 10 then
    raise exception 'list each person''s deduction' using errcode = '22023';
  end if;
  for line in select * from jsonb_array_elements(coalesce(p_lines, '[]')) loop
    m := (line->>'member')::uuid;
    amt := (line->>'deduction_paise')::bigint;
    if m is null or amt is null or amt <= 0 or m = any(seen) then
      raise exception 'list each person''s deduction once, above zero' using errcode = '22023';
    end if;
    if not (m = any(public.active_member_ids(c.household_id))) then
      raise exception 'deductions are only for people living here' using errcode = '22023';
    end if;
    held := public.deposit_held(c.household_id, m);
    if amt > held then raise exception 'a deduction can''t be more than what that person has in' using errcode = '22023'; end if;
    seen := seen || m;
    if m = c.leaving_member then leaver_deduction := amt; end if;
    lines := lines || jsonb_build_object('member', m, 'deduction_paise', amt, 'held_paise', held);
  end loop;
  if p_refund is null or p_refund < 0 or p_refund + leaver_deduction <> leaver_held then
    raise exception 'the refund plus their own deduction must equal what they have in' using errcode = '22023';
  end if;
  if v_note is not null and (char_length(v_note) > 280 or public.has_id_number(v_note)) then
    raise exception 'keep the reason short, with no ID numbers' using errcode = '22023';
  end if;
  if jsonb_array_length(lines) > 0 and v_note is null then raise exception 'say what the landlord deducted for' using errcode = '22023'; end if;
  if p_expires_at < now() + interval '1 hour' or p_expires_at > now() + interval '30 days' then
    raise exception 'deadline must be within the next 30 days' using errcode = '22023';
  end if;
  payload := jsonb_build_object('exit_case_id', c.id, 'step', 'deposit', 'leaving_member', c.leaving_member,
                                'lines', lines, 'refund_paise', p_refund, 'leaver_held_paise', leaver_held, 'note', v_note);
  h := public.sha256_hex(payload::text);
  insert into public.proposals (household_id, kind, title, description, payload, payload_hash, required_approvers, created_by, expires_at)
    values (c.household_id, 'membership_exit', 'Deposit at move-out', v_note, payload, h, public.active_member_ids(c.household_id),
            auth.uid(), p_expires_at)
    returning id into p_id;
  update public.exit_cases set deposit_proposal_id = p_id, updated_at = now() where id = c.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (c.household_id, auth.uid(), 'proposal.created', 'proposal', p_id, 'Deposit plan proposed for a move-out');
  perform public.respond_to_proposal(p_id, 'approve', h, null);
  return p_id;
end;
$$;

-- Runs when everyone has approved. If anyone's deposit changed in the meantime the plan is set aside, not applied.
create function public.apply_exit_deposit(p_proposal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  c public.exit_cases;
  line jsonb;
  today date := public.ist_today();
begin
  select * into p from public.proposals where id = p_proposal;
  if not found or p.kind <> 'membership_exit' or p.payload->>'step' is distinct from 'deposit' or p.status <> 'approved' then
    raise exception 'only an approved proposal can be applied' using errcode = '42501';
  end if;
  select * into c from public.exit_cases where id = (p.payload->>'exit_case_id')::uuid for update;
  if not found or c.deposit_proposal_id is distinct from p.id or c.deposit_settled_at is not null or c.status not in ('agreed', 'settling') then
    raise exception 'this deposit plan is out of date' using errcode = '22023';
  end if;
  if public.deposit_held(c.household_id, c.leaving_member) <> (p.payload->>'leaver_held_paise')::bigint
     or exists (select 1 from jsonb_array_elements(p.payload->'lines') l
                where public.deposit_held(c.household_id, (l->>'member')::uuid) <> (l->>'held_paise')::bigint) then
    update public.exit_cases set deposit_proposal_id = null, updated_at = now() where id = c.id;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
      values (c.household_id, null, 'exit.deposit_outdated', 'exit_case', c.id,
              'Deposit plan set aside: the deposit changed after it was proposed', 'system');
    return;
  end if;
  for line in select * from jsonb_array_elements(p.payload->'lines') loop
    insert into public.deposit_entries (household_id, member_id, kind, amount_paise, entry_date, note, created_by)
      values (c.household_id, (line->>'member')::uuid, 'deduction', (line->>'deduction_paise')::bigint, today,
              coalesce(p.payload->>'note', 'Deduction at move-out'), p.created_by);
  end loop;
  if (p.payload->>'refund_paise')::bigint > 0 then
    insert into public.deposit_entries (household_id, member_id, kind, amount_paise, entry_date, note, created_by)
      values (c.household_id, c.leaving_member, 'refund', (p.payload->>'refund_paise')::bigint, today, 'Refund at move-out', p.created_by);
  end if;
  update public.exit_items set done = true, note = 'Settled by the agreed deposit plan', updated_by = p.created_by, updated_at = now()
    where case_id = c.id and item = 'deposit';
  update public.exit_cases set deposit_proposal_id = null, deposit_settled_at = now(), updated_at = now() where id = c.id;
  update public.proposals set executed_at = now() where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
    values (c.household_id, null, 'exit.deposit_settled', 'exit_case', c.id, 'Deposit plan agreed by everyone and recorded', 'system');
end;
$$;

-- Final settlement now also needs the leaver's deposit settled (nothing left held).
create or replace function public.settle_exit(p_case uuid)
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
  if public.deposit_held(c.household_id, c.leaving_member) > 0 then
    raise exception 'their deposit isn''t settled yet' using errcode = '22023';
  end if;
  update public.exit_cases set status = 'settled', settled_at = now(), updated_at = now() where id = c.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (c.household_id, auth.uid(), 'exit.settled', 'exit_case', c.id, 'Final settlement done');
end;
$$;

-- Copied from 0023 with the deposit step added to the 'membership_exit' branch.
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
  elsif new.kind = 'recurring_split' then
    if new.status = 'approved' then
      perform public.apply_recurring_split(new.id);
    elsif new.status in ('rejected', 'expired', 'withdrawn') then
      update public.bill_templates set status = 'ended', updated_at = now()
        where proposal_id = new.id and status = 'proposed';
    end if;
  elsif new.kind = 'membership_exit' and new.payload->>'step' = 'deposit' then
    if new.status = 'approved' then
      perform public.apply_exit_deposit(new.id);
    elsif new.status in ('rejected', 'expired', 'withdrawn') then
      update public.exit_cases set deposit_proposal_id = null, updated_at = now() where deposit_proposal_id = new.id;
    end if;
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

revoke execute on function
  public.deposit_held(uuid, uuid),
  public.propose_exit_deposit(uuid, jsonb, bigint, text, timestamptz),
  public.apply_exit_deposit(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.propose_exit_deposit(uuid, jsonb, bigint, text, timestamptz) to authenticated;
