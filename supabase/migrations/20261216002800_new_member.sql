-- Migration 0028 (D-046, FSD §4.2.2 and §6.12 replacement): inviting a new resident into an active household.
-- A resident proposes an email; everyone living here approves; then any resident creates a one-time invite link
-- (only its hash is stored) to share by hand. The app sends no email. accept_invitation (0001) already refuses
-- an invitation whose membership proposal isn't approved.

create function public.email_is_resident(p_household uuid, p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m join auth.users u on u.id = m.user_id
                 where m.household_id = p_household and m.status in ('active', 'departing') and lower(u.email) = lower(p_email));
$$;

create function public.propose_new_member(p_household uuid, p_email text, p_note text, p_expires_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  payload jsonb;
  h text;
  p_id uuid;
begin
  perform public.assert_member(p_household);
  if (select status from public.households where id = p_household) <> 'active' then
    raise exception 'the household is still being set up' using errcode = '22023';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'that doesn''t look like an email address' using errcode = '22023';
  end if;
  if v_note is not null and (char_length(v_note) > 280 or public.has_id_number(v_note)) then
    raise exception 'keep the note short, with no ID numbers' using errcode = '22023';
  end if;
  if public.email_is_resident(p_household, v_email) then
    raise exception 'that person already lives here' using errcode = '22023';
  end if;
  if exists (select 1 from public.proposals p where p.household_id = p_household and p.kind = 'membership_add'
             and p.status = 'open' and p.payload->>'email' = v_email) then
    raise exception 'that person is already waiting for everyone''s answer' using errcode = '22023';
  end if;
  if p_expires_at < now() + interval '1 hour' or p_expires_at > now() + interval '30 days' then
    raise exception 'deadline must be within the next 30 days' using errcode = '22023';
  end if;
  payload := jsonb_build_object('email', v_email, 'note', v_note);
  h := public.sha256_hex(payload::text);
  insert into public.proposals (household_id, kind, title, description, payload, payload_hash, required_approvers, created_by, expires_at)
    values (p_household, 'membership_add', 'New resident', v_note, payload, h, public.active_member_ids(p_household), auth.uid(), p_expires_at)
    returning id into p_id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'proposal.created', 'proposal', p_id, 'New resident proposed');
  perform public.respond_to_proposal(p_id, 'approve', h, null);
  return p_id;
end;
$$;

-- After everyone approves: a fresh invite link. A new link replaces any earlier one for the same proposal, so a
-- lost link can be reissued; once the person has joined, no more links.
create function public.issue_member_invitation(p_proposal uuid, p_token_hash text)
returns table (invitation_id uuid, email text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  v_email text;
  v_id uuid;
  v_exp timestamptz := now() + interval '7 days';
begin
  select * into p from public.proposals where id = p_proposal for update;
  if not found or not public.is_member(p.household_id) then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  perform public.assert_member(p.household_id);
  if p.kind <> 'membership_add' then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if p.status <> 'approved' then raise exception 'everyone has to approve first' using errcode = '42501'; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'bad token' using errcode = '22023'; end if;
  v_email := p.payload->>'email';
  if exists (select 1 from public.invitations i where i.proposal_id = p.id and i.status = 'accepted')
     or public.email_is_resident(p.household_id, v_email) then
    raise exception 'they have already joined' using errcode = '22023';
  end if;
  update public.invitations i set status = 'revoked'
    where i.household_id = p.household_id and i.status = 'pending' and (i.proposal_id = p.id or i.email = v_email);
  insert into public.invitations as i (household_id, email, token_hash, proposal_id, created_by, expires_at)
    values (p.household_id, v_email, p_token_hash, p.id, auth.uid(), v_exp)
    returning i.id into v_id;
  update public.proposals set executed_at = coalesce(executed_at, now()) where id = p.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p.household_id, auth.uid(), 'invitation.issued', 'proposal', p.id, 'Invite link created for an approved new resident');
  return query select v_id, v_email, v_exp;
end;
$$;

revoke execute on function
  public.email_is_resident(uuid, text),
  public.propose_new_member(uuid, text, text, timestamptz),
  public.issue_member_invitation(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.propose_new_member(uuid, text, text, timestamptz),
  public.issue_member_invitation(uuid, text)
  to authenticated;
