-- OOO migration 0013: approved-only apply functions (defence in depth, found while checking 0012 on dev).
-- The functions that apply an approved proposal are only meant to run from the proposals trigger, once
-- every resident has agreed. Residents could never call them, but the server's admin role still could.
-- Now each one refuses unless its proposal is approved, and the admin role can't call them or the
-- other internal notification functions directly. Replacing functions only: no data changes.

create or replace function public.activate_rent_allocation(p_proposal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.rent_allocations;
  prev public.rent_allocations;
  members uuid[];
  line_users uuid[];
begin
  select * into a from public.rent_allocations where proposal_id = p_proposal for update;
  if not found then raise exception 'rent allocation for this proposal is missing' using errcode = 'P0002'; end if;
  if a.status <> 'proposed' then raise exception 'rent allocation is %', a.status using errcode = '22023'; end if;
  if not exists (select 1 from public.proposals where id = p_proposal and status = 'approved') then
    raise exception 'only an approved proposal can be applied' using errcode = '42501';
  end if;

  members := public.active_member_ids(a.household_id);
  select coalesce(array_agg(user_id order by user_id), '{}') into line_users
    from public.rent_allocation_lines where allocation_id = a.id;
  if line_users <> members then
    raise exception 'residents changed since this rent was proposed; withdraw it and propose again' using errcode = '22023';
  end if;
  if exists (select 1 from public.rent_charges c where c.household_id = a.household_id and c.month >= a.effective_from) then
    raise exception 'rent for that month is already set; propose a later start' using errcode = '22023';
  end if;

  select * into prev from public.rent_allocations
    where household_id = a.household_id and status = 'active' for update;
  if found then
    if prev.effective_from >= a.effective_from then
      raise exception 'the new rent must start after the current one' using errcode = '22023';
    end if;
    update public.rent_allocations set status = 'superseded', effective_to = a.effective_from - 1 where id = prev.id;
  end if;
  update public.rent_allocations set status = 'active', activated_at = now() where id = a.id;
  update public.proposals set executed_at = now() where id = p_proposal;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
    values (a.household_id, null, 'rent.activated', 'rent_allocation', a.id, 'Rent plan approved by every resident and now active', 'system');
  perform public.generate_rent_charges(a.household_id);
end;
$$;


create or replace function public.apply_staff_terms(p_proposal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  s public.service_providers;
begin
  select * into p from public.proposals where id = p_proposal;
  if not found or p.kind <> 'staff_terms' or p.status <> 'approved' then
    raise exception 'only an approved proposal can be applied' using errcode = '42501';
  end if;
  select * into s from public.service_providers where id = (p.payload->>'provider_id')::uuid and household_id = p.household_id for update;
  if not found or s.status = 'ended' then
    raise exception 'this provider is no longer with the household' using errcode = '22023';
  end if;
  if s.agreed_salary_paise is distinct from (p.payload->>'previous_salary_paise')::bigint then
    raise exception 'their pay changed since this was proposed; propose again' using errcode = '22023';
  end if;
  update public.service_providers set agreed_salary_paise = (p.payload->>'agreed_salary_paise')::bigint,
    pay_cycle = (p.payload->>'pay_cycle')::public.pay_cycle, terms_proposal_id = p.id, updated_at = now()
  where id = s.id;
  update public.proposals set executed_at = now() where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
    values (p.household_id, null, 'staff.terms', 'service_provider', s.id, 'Staff pay approved by every resident', 'system');
end;
$$;

create or replace function public.apply_house_rules(p_proposal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  current_version int;
begin
  select * into p from public.proposals where id = p_proposal;
  if not found or p.kind <> 'house_rules' or p.status <> 'approved' then
    raise exception 'only an approved proposal can be applied' using errcode = '42501';
  end if;
  perform 1 from public.households where id = p.household_id for update;
  select max(version) into current_version from public.house_rules where household_id = p.household_id;
  if current_version is distinct from (p.payload->>'previous_version')::int then
    raise exception 'the rules changed since this was proposed; propose again' using errcode = '22023';
  end if;
  insert into public.house_rules (household_id, version, body_md, effective_from, proposal_id)
    values (p.household_id, (p.payload->>'version')::int, p.payload->>'body_md', (p.payload->>'effective_from')::date, p.id);
  update public.proposals set executed_at = now() where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary, via)
    values (p.household_id, null, 'house_rules.enacted', 'proposal', p.id,
            'House rules version ' || (p.payload->>'version') || ' agreed by every resident', 'system');
end;
$$;

revoke execute on function
  public.activate_rent_allocation(uuid),
  public.apply_staff_terms(uuid),
  public.apply_house_rules(uuid),
  public.enqueue_event(uuid, text, uuid, uuid, uuid[], jsonb, text),
  public.event_outbox_fan_out(),
  public.proposals_notify(),
  public.settlements_notify(),
  public.proposals_after_status()
  from public, anon, authenticated, service_role;
