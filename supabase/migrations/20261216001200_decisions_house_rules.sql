-- OOO migration 0012: decisions and house rules (BR-GOV-02, FSD §4.2.3–4.2.4).
-- House rules are versioned and enacted only by a proposal every active resident approves (FSD-GOV-02-AC5).
-- Each resident accepts each new version separately, as its own consent record (FSD-GOV-02-AC2).
-- Proposal notifications now open the decision itself.

-- The generic path refuses every kind that has its own builder, so a payload can't skip validation
-- and a proposer can't choose fewer approvers.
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

-- ── House rules ──────────────────────────────────────────────────────────────
-- payload (src/domain/governance buildHouseRules): { body_md, effective_from }. Stored with the next version
-- number and the version it replaces, so approval can never overwrite a newer version.
create function public.propose_house_rules(p_household uuid, p_payload jsonb, p_note text, p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  body text := btrim(p_payload->>'body_md', E' \n\r\t');
  eff date := (p_payload->>'effective_from')::date;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  current_version int;
  canonical jsonb;
  h text;
  p_id uuid;
begin
  perform public.assert_member(p_household);
  if body is null or char_length(body) < 50 or char_length(body) > 20000 then
    raise exception 'rules must be 50 to 20000 characters' using errcode = '22023';
  end if;
  if public.has_id_number(body) or public.has_id_number(p_note) then
    raise exception 'no ID numbers in house rules' using errcode = '22023';
  end if;
  if eff is null or eff < today or eff > today + 90 then
    raise exception 'start date must be from today up to 90 days ahead' using errcode = '22023';
  end if;
  if p_expires_at < now() + interval '1 hour' or p_expires_at > now() + interval '30 days' then
    raise exception 'deadline must be within the next 30 days' using errcode = '22023';
  end if;
  perform 1 from public.households where id = p_household for update; -- one proposal at a time, even under races
  if exists (select 1 from public.proposals where household_id = p_household and kind = 'house_rules'
             and status = 'open' and expires_at > now()) then
    raise exception 'there is already an open house rules proposal' using errcode = '22023';
  end if;
  select max(version) into current_version from public.house_rules where household_id = p_household;
  if current_version is not null and body = (select body_md from public.house_rules
      where household_id = p_household and version = current_version) then
    raise exception 'that is already the current version' using errcode = '22023';
  end if;
  canonical := jsonb_build_object('body_md', body, 'effective_from', eff,
                                  'version', coalesce(current_version, 0) + 1, 'previous_version', current_version);
  h := public.sha256_hex(canonical::text);
  insert into public.proposals (household_id, kind, title, description, payload, payload_hash, required_approvers, created_by, expires_at)
    values (p_household, 'house_rules', 'House rules, version ' || (coalesce(current_version, 0) + 1),
            left(nullif(btrim(p_note), ''), 4000), canonical, h, public.active_member_ids(p_household), auth.uid(), p_expires_at)
    returning id into p_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'proposal.created', 'proposal', p_id, 'House rules proposed');
  perform public.respond_to_proposal(p_id, 'approve', h, null); -- the proposer approves what they propose (A-04)
  return p_id;
end;
$$;

create function public.apply_house_rules(p_proposal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  current_version int;
begin
  select * into p from public.proposals where id = p_proposal;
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
  end if;
  return null;
end;
$$;

-- Accept the newest version, as its own consent record. Repeating it is harmless.
create function public.accept_house_rules(p_household uuid, p_version int)
returns void language plpgsql security definer set search_path = '' as $$
declare latest int;
begin
  perform public.assert_member(p_household);
  select max(version) into latest from public.house_rules where household_id = p_household;
  if latest is null or p_version is distinct from latest then
    raise exception 'accept the newest version of the rules' using errcode = '22023';
  end if;
  if exists (select 1 from public.consent_records where household_id = p_household and user_id = auth.uid()
             and kind = 'house_rules' and document_version = 'v' || latest and withdrawn_at is null) then
    return;
  end if;
  insert into public.consent_records (household_id, user_id, kind, document_version)
    values (p_household, auth.uid(), 'house_rules', 'v' || latest);
end;
$$;

-- ── Proposal notifications open the decision ─────────────────────────────────
create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' else 'system' end,
    'normal'::public.notification_priority,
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
      else 'Something changed in OOO.' end,
    case
      when p_type like 'guest.%' then '/household/guests/' || p_entity::text
      when p_type like 'proposal.%' then '/household/decisions/' || p_entity::text
      when p_type like 'settlement.%' then '/finance/settlements'
      when p_type like 'service.%' and p_payload->>'provider_id' is not null then '/household/staff/' || (p_payload->>'provider_id')
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;

-- ── Grants (D-009, D-021) ────────────────────────────────────────────────────
revoke execute on function
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[]),
  public.propose_house_rules(uuid, jsonb, text, timestamptz),
  public.apply_house_rules(uuid),
  public.proposals_after_status(),
  public.accept_house_rules(uuid, int),
  public.notification_meta(text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function
  public.create_proposal(uuid, text, text, text, jsonb, timestamptz, uuid[]),
  public.propose_house_rules(uuid, jsonb, text, timestamptz),
  public.accept_house_rules(uuid, int)
  to authenticated;
