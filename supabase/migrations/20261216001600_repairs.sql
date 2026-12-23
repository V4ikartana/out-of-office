-- OOO migration 0016: repairs and household contacts (BR-CARE-01, FSD §6.7), slice 11 part 1.
-- Anyone can report, volunteer for, or move an issue on (equal say). Urgent reports notify everyone
-- else at once with neutral text (AC1). One posted shared expense per repair (AC3). Contacts are
-- archived rather than removed, so old issues keep their link. Photos and weekly reminders are not built.

create type public.issue_category as enum ('plumbing', 'electrical', 'appliance', 'internet', 'furniture', 'pest',
  'structural', 'security', 'other');
create type public.issue_severity as enum ('low', 'medium', 'high', 'urgent');
-- 'closed' is never stored: a fixed issue reads as closed 7 days after it was fixed.
create type public.issue_status as enum ('open', 'in_progress', 'resolved', 'wont_fix');
create type public.contact_kind as enum ('building', 'landlord', 'plumber', 'electrician', 'appliance', 'utility',
  'medical', 'other');

create table public.household_contacts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60 and not public.has_id_number(name)),
  kind public.contact_kind not null,
  phone text not null check (phone ~ '^(\+?[0-9]{10,14}|[0-9]{3,5})$'),
  note text check (char_length(note) <= 200 and not public.has_id_number(note)),
  archived_at timestamptz,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index household_contacts_household on public.household_contacts (household_id);

create table public.repair_issues (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 3 and 120 and not public.has_id_number(title)),
  category public.issue_category not null,
  severity public.issue_severity not null,
  details text check (char_length(details) <= 1000 and not public.has_id_number(details)),
  status public.issue_status not null default 'open',
  volunteer_id uuid references auth.users (id),
  contact_id uuid references public.household_contacts (id),
  resolution text check (char_length(resolution) between 1 and 1000 and not public.has_id_number(resolution)),
  wont_fix_reason text check (char_length(wont_fix_reason) between 1 and 280 and not public.has_id_number(wont_fix_reason)),
  expense_id uuid unique references public.expenses (id),
  reported_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (status <> 'resolved' or (resolution is not null and resolved_at is not null)),
  check (status <> 'wont_fix' or wont_fix_reason is not null)
);
create index repair_issues_household on public.repair_issues (household_id, status);

-- ── Contacts ─────────────────────────────────────────────────────────────────
create function public.save_contact(p_household uuid, p_id uuid, p_name text, p_kind public.contact_kind,
  p_phone text, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c_id uuid;
begin
  perform public.assert_member(p_household);
  if p_id is null then
    insert into public.household_contacts (household_id, name, kind, phone, note, created_by)
      values (p_household, btrim(p_name), p_kind, p_phone, nullif(btrim(p_note), ''), auth.uid())
      returning id into c_id;
  else
    update public.household_contacts set name = btrim(p_name), kind = p_kind, phone = p_phone,
      note = nullif(btrim(p_note), '')
      where id = p_id and household_id = p_household and archived_at is null
      returning id into c_id;
    if c_id is null then raise exception 'contact not found' using errcode = 'P0002'; end if;
  end if;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'contact.saved', 'household_contact', c_id, 'Contact saved');
  return c_id;
end;
$$;

create function public.archive_contact(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.household_contacts;
begin
  select * into c from public.household_contacts where id = p_id for update;
  if not found then raise exception 'contact not found' using errcode = 'P0002'; end if;
  perform public.assert_member(c.household_id);
  update public.household_contacts set archived_at = coalesce(archived_at, now()) where id = c.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (c.household_id, auth.uid(), 'contact.archived', 'household_contact', c.id, 'Contact removed from the list');
end;
$$;

-- ── Issues ───────────────────────────────────────────────────────────────────
create function public.report_issue(p_household uuid, p_title text, p_category public.issue_category,
  p_severity public.issue_severity, p_details text, p_contact uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  i_id uuid;
  others uuid[];
begin
  perform public.assert_member(p_household);
  if p_contact is not null and not exists (select 1 from public.household_contacts c
      where c.id = p_contact and c.household_id = p_household and c.archived_at is null) then
    raise exception 'contact not found' using errcode = 'P0002';
  end if;
  insert into public.repair_issues (household_id, title, category, severity, details, contact_id, reported_by)
    values (p_household, btrim(p_title), p_category, p_severity, nullif(btrim(p_details), ''), p_contact, auth.uid())
    returning id into i_id;
  others := array(select m from unnest(public.active_member_ids(p_household)) m where m <> auth.uid());
  if p_severity in ('high', 'urgent') then
    perform public.enqueue_event(p_household, case when p_severity = 'urgent' then 'repair.urgent' else 'repair.created' end,
      i_id, auth.uid(), others, jsonb_build_object('category', p_category, 'severity', p_severity),
      'repair.created:' || i_id::text);
  end if;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'repair.reported', 'repair_issue', i_id, 'Repair reported');
  return i_id;
end;
$$;

-- Volunteering is self-assignment only: nobody is given a job by someone else.
create function public.volunteer_for_issue(p_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.repair_issues;
begin
  select * into r from public.repair_issues where id = p_id for update;
  if not found then raise exception 'issue not found' using errcode = 'P0002'; end if;
  perform public.assert_member(r.household_id);
  if r.status not in ('open', 'in_progress') then raise exception 'this issue is finished' using errcode = '22023'; end if;
  if p_on then
    if r.volunteer_id is not null and r.volunteer_id <> auth.uid() then
      raise exception 'someone already volunteered' using errcode = '23505';
    end if;
    update public.repair_issues set volunteer_id = auth.uid(), updated_at = now() where id = r.id;
  elsif r.volunteer_id = auth.uid() then
    update public.repair_issues set volunteer_id = null, updated_at = now() where id = r.id;
  end if;
end;
$$;

-- Same moves as src/domain/repairs canMoveTo. A fixed issue can be reopened until it closes (7 days).
create function public.set_issue_status(p_id uuid, p_status public.issue_status, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.repair_issues;
  note text := nullif(btrim(p_note), '');
  allowed boolean;
  tell uuid[];
begin
  select * into r from public.repair_issues where id = p_id for update;
  if not found then raise exception 'issue not found' using errcode = 'P0002'; end if;
  perform public.assert_member(r.household_id);
  allowed := case r.status
    when 'open' then p_status in ('in_progress', 'resolved', 'wont_fix')
    when 'in_progress' then p_status in ('open', 'resolved', 'wont_fix')
    when 'resolved' then p_status = 'open' and r.resolved_at > now() - interval '7 days'
    else false end;
  if not allowed then raise exception 'this issue can''t move to that status' using errcode = '22023'; end if;
  if p_status = 'resolved' and note is null then raise exception 'say how it was fixed' using errcode = '22023'; end if;
  if p_status = 'wont_fix' and note is null then raise exception 'say why it won''t be fixed' using errcode = '22023'; end if;
  update public.repair_issues set
    status = p_status,
    resolution = case when p_status = 'resolved' then note else resolution end,
    resolved_at = case when p_status = 'resolved' then now() when p_status = 'open' then null else resolved_at end,
    wont_fix_reason = case when p_status = 'wont_fix' then left(note, 280) else wont_fix_reason end,
    updated_at = now()
    where id = r.id;
  if p_status = 'resolved' then
    tell := array(select distinct m from unnest(array[r.reported_by, r.volunteer_id]) m
                  where m is not null and m <> auth.uid() and m = any (public.active_member_ids(r.household_id)));
    if cardinality(tell) > 0 then
      perform public.enqueue_event(r.household_id, 'repair.resolved', r.id, auth.uid(), tell, '{}'::jsonb,
        'repair.resolved:' || r.id::text || ':' || extract(epoch from now())::bigint::text);
    end if;
  end if;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (r.household_id, auth.uid(), 'repair.status', 'repair_issue', r.id, 'Repair status changed to ' || p_status::text);
end;
$$;

-- FSD-CARE-01-AC3: the repair cost is one posted shared expense (category maintenance), linked to the
-- issue. A second needs the first reversed. Retries with the same key return the same expense.
create function public.pay_repair(p_household uuid, p_issue uuid, p_payload jsonb, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.repair_issues;
  existing uuid;
  x_id uuid;
begin
  perform public.assert_member(p_household);
  select e.id into existing from public.expenses e join public.ledger_journals j on j.id = e.journal_id
    where j.household_id = p_household and j.idempotency_key = p_idempotency_key;
  if found then return existing; end if;
  select * into r from public.repair_issues where id = p_issue and household_id = p_household for update;
  if not found then raise exception 'issue not found' using errcode = 'P0002'; end if;
  if r.expense_id is not null and exists (select 1 from public.expenses e where e.id = r.expense_id and e.status = 'posted') then
    raise exception 'this repair already has an expense' using errcode = '23505';
  end if;
  x_id := public.post_expense(p_household, p_payload || jsonb_build_object('category', 'maintenance'), p_idempotency_key);
  update public.repair_issues set expense_id = x_id, updated_at = now() where id = r.id;
  return x_id;
end;
$$;

-- ── Notification wording and links for repair events ─────────────────────────
create or replace function public.notification_meta(p_type text, p_entity uuid, p_payload jsonb)
returns table (category text, priority public.notification_priority, title text, push_title text, push_body text,
               deep_link text, tag text)
language sql immutable set search_path = '' as $$
  select
    case split_part(p_type, '.', 1) when 'guest' then 'guests' when 'proposal' then 'decisions'
      when 'settlement' then 'finance' when 'service' then 'staff' when 'repair' then 'repairs' else 'system' end,
    case when p_type = 'repair.urgent' then 'urgent' else 'normal' end::public.notification_priority,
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
      when 'repair.urgent' then 'Urgent repair reported'
      when 'repair.created' then 'Repair reported'
      when 'repair.resolved' then 'Repair marked fixed'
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
      when 'repair.urgent' then 'An urgent household repair was reported.'
      when 'repair.created' then 'A household repair was reported.'
      when 'repair.resolved' then 'A household repair was marked fixed.'
      else 'Something changed in OOO.' end,
    case
      when p_type like 'guest.%' then '/household/guests/' || p_entity::text
      when p_type like 'proposal.%' then '/household/decisions/' || p_entity::text
      when p_type like 'settlement.%' then '/finance/settlements'
      when p_type like 'repair.%' then '/household/issues/' || p_entity::text
      when p_type like 'service.%' and p_payload->>'provider_id' is not null then '/household/staff/' || (p_payload->>'provider_id')
      else '/inbox' end,
    split_part(p_type, '.', 1) || '-' || coalesce(p_entity::text, 'none');
$$;

-- ── RLS: every resident reads; all writes go through the functions above ─────
alter table public.household_contacts enable row level security;
alter table public.repair_issues enable row level security;
create policy household_contacts_select on public.household_contacts for select to authenticated using (public.is_member(household_id));
create policy repair_issues_select on public.repair_issues for select to authenticated using (public.is_member(household_id));

-- ── Grants (D-009, D-021) ────────────────────────────────────────────────────
revoke all on public.household_contacts, public.repair_issues from public, anon, authenticated;
grant select on public.household_contacts, public.repair_issues to authenticated;

revoke execute on function
  public.save_contact(uuid, uuid, text, public.contact_kind, text, text),
  public.archive_contact(uuid),
  public.report_issue(uuid, text, public.issue_category, public.issue_severity, text, uuid),
  public.volunteer_for_issue(uuid, boolean),
  public.set_issue_status(uuid, public.issue_status, text),
  public.pay_repair(uuid, uuid, jsonb, text),
  public.notification_meta(text, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function
  public.save_contact(uuid, uuid, text, public.contact_kind, text, text),
  public.archive_contact(uuid),
  public.report_issue(uuid, text, public.issue_category, public.issue_severity, text, uuid),
  public.volunteer_for_issue(uuid, boolean),
  public.set_issue_status(uuid, public.issue_status, text),
  public.pay_repair(uuid, uuid, jsonb, text)
  to authenticated;
