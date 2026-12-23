-- Migration 0025 (D-043): bill photos on expenses; meter readings removed.
-- The household reads the bill and splits it, attaching the photo; nobody types meter readings. Part of 0024 is
-- therefore undone here (the table was empty on dev when this was written). "My month" from 0024 stays.

drop function if exists public.record_meter_reading(uuid, uuid, text, text, numeric, date, boolean, text);
drop function if exists public.void_meter_reading(uuid, text);
drop table if exists public.meter_readings;

-- ── Bill photos ──────────────────────────────────────────────────────────────
-- Files live in a private Storage bucket `receipts` at <household>/<expense>/<attachment>. Any resident can
-- see a shared expense, so any resident can see its bill. A wrong photo is removed: the row is kept for the
-- audit trail and the file itself is deleted. Expenses themselves stay immutable (attachments are a side table).
create type public.attachment_status as enum ('uploaded', 'available', 'rejected', 'removed');

create table public.expense_attachments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  expense_id uuid not null references public.expenses (id) on delete cascade,
  storage_path text not null unique,
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  status public.attachment_status not null default 'uploaded',
  uploaded_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  removed_by uuid references auth.users (id),
  removed_at timestamptz
);
create index expense_attachments_expense on public.expense_attachments (expense_id, created_at);

create function public.receipt_object_readable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.expense_attachments a
                 where a.storage_path = p_name and a.status = 'available' and public.is_member(a.household_id));
$$;
create function public.receipt_object_writable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.expense_attachments a
                 where a.storage_path = p_name and a.status = 'uploaded' and a.uploaded_by = auth.uid()
                   and a.created_at > now() - interval '1 hour' and public.is_member(a.household_id));
$$;
-- The file of a removed (or never finished) attachment may be deleted by a resident.
create function public.receipt_object_deletable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.expense_attachments a
                 where a.storage_path = p_name and a.status in ('removed', 'rejected') and public.is_member(a.household_id));
$$;

-- Opens an upload slot for a bill photo on an expense in your household. At most five live photos each.
create function public.begin_expense_attachment(p_expense uuid, p_mime text, p_size bigint)
returns table (attachment_id uuid, storage_path text)
language plpgsql security definer set search_path = '' as $$
declare
  e public.expenses;
  v_id uuid := gen_random_uuid();
  path text;
begin
  select * into e from public.expenses where id = p_expense;
  if not found or not public.is_member(e.household_id) then raise exception 'expense not found' using errcode = 'P0002'; end if;
  perform public.assert_member(e.household_id);
  if p_mime is null or p_mime not in ('application/pdf', 'image/jpeg', 'image/png') then
    raise exception 'only a photo (JPEG or PNG) or a PDF' using errcode = '22023';
  end if;
  if p_size is null or p_size <= 0 or p_size > 10485760 then raise exception 'bill photos can be up to 10 MB' using errcode = '22023'; end if;
  if (select count(*) from public.expense_attachments
      where expense_id = e.id and status in ('uploaded', 'available')) >= 5 then
    raise exception 'an expense can have up to five bill photos' using errcode = '22023';
  end if;
  path := e.household_id::text || '/' || e.id::text || '/' || v_id::text;
  insert into public.expense_attachments (id, household_id, expense_id, storage_path, mime, size_bytes, uploaded_by)
    values (v_id, e.household_id, e.id, path, p_mime, p_size, auth.uid());
  return query select v_id, path;
end;
$$;

-- Ends the upload: available once the file is in storage, or rejected.
create function public.finish_expense_attachment(p_attachment uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.expense_attachments;
  stored boolean := true;
begin
  select * into a from public.expense_attachments where id = p_attachment for update;
  if not found or a.uploaded_by <> auth.uid() then raise exception 'upload not found' using errcode = 'P0002'; end if;
  if a.status <> 'uploaded' then raise exception 'this upload is already finished' using errcode = '22023'; end if;
  if p_ok and to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = ''receipts'' and name = $1)' into stored using a.storage_path;
  end if;
  if p_ok and not stored then raise exception 'the file didn''t arrive; try again' using errcode = '22023'; end if;
  update public.expense_attachments set status = case when p_ok then 'available' else 'rejected' end::public.attachment_status
    where id = a.id;
  if p_ok then
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (a.household_id, auth.uid(), 'expense.bill_attached', 'expense', a.expense_id, 'Bill photo attached');
  end if;
end;
$$;

-- Any resident can remove a wrong photo; the caller then deletes the file. Returns the path to delete.
create function public.remove_expense_attachment(p_attachment uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare a public.expense_attachments;
begin
  select * into a from public.expense_attachments where id = p_attachment for update;
  if not found or not public.is_member(a.household_id) then raise exception 'photo not found' using errcode = 'P0002'; end if;
  perform public.assert_member(a.household_id);
  if a.status = 'removed' then return a.storage_path; end if; -- idempotent
  if a.status <> 'available' then raise exception 'photo not found' using errcode = 'P0002'; end if;
  update public.expense_attachments set status = 'removed', removed_by = auth.uid(), removed_at = now() where id = a.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (a.household_id, auth.uid(), 'expense.bill_removed', 'expense', a.expense_id, 'Bill photo removed');
  return a.storage_path;
end;
$$;

alter table public.expense_attachments enable row level security;
create policy expense_attachments_select on public.expense_attachments for select to authenticated
  using (public.is_member(household_id) and (status = 'available' or (status = 'uploaded' and uploaded_by = auth.uid())));
revoke all on public.expense_attachments from public, anon, authenticated;
grant select on public.expense_attachments to authenticated;

revoke execute on function
  public.receipt_object_readable(text),
  public.receipt_object_writable(text),
  public.receipt_object_deletable(text),
  public.begin_expense_attachment(uuid, text, bigint),
  public.finish_expense_attachment(uuid, boolean),
  public.remove_expense_attachment(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.receipt_object_readable(text),
  public.receipt_object_writable(text),
  public.receipt_object_deletable(text),
  public.begin_expense_attachment(uuid, text, bigint),
  public.finish_expense_attachment(uuid, boolean),
  public.remove_expense_attachment(uuid)
  to authenticated;

-- ── Supabase Storage: private bucket and its policies (skipped where Storage isn't installed) ──
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('receipts', 'receipts', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png'])
      on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists receipts_read on storage.objects';
    execute 'drop policy if exists receipts_insert on storage.objects';
    execute 'drop policy if exists receipts_delete on storage.objects';
    execute 'create policy receipts_read on storage.objects for select to authenticated '
            'using (bucket_id = ''receipts'' and public.receipt_object_readable(name))';
    execute 'create policy receipts_insert on storage.objects for insert to authenticated '
            'with check (bucket_id = ''receipts'' and public.receipt_object_writable(name))';
    execute 'create policy receipts_delete on storage.objects for delete to authenticated '
            'using (bucket_id = ''receipts'' and public.receipt_object_deletable(name))';
  end if;
end;
$$;
