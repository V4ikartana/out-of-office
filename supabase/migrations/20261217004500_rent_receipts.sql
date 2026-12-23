-- Migration 0045 (D-069): proof of payment on rent payments.
-- Same private `receipts` bucket as bill photos, at <household>/rent/<payment>/<attachment>. Every resident can
-- see a rent payment's proof (rent is shared); only the resident who paid can attach or remove it. A removed
-- file goes; the row stays for the audit trail. Payments themselves stay immutable (side table).
create table public.rent_payment_attachments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  payment_id uuid not null references public.rent_payments (id) on delete cascade,
  storage_path text not null unique,
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  status public.attachment_status not null default 'uploaded',
  uploaded_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  removed_by uuid references auth.users (id),
  removed_at timestamptz
);
create index rent_payment_attachments_payment on public.rent_payment_attachments (payment_id, created_at);

-- Storage checks now cover both kinds of file.
create or replace function public.receipt_object_readable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.expense_attachments a
                 where a.storage_path = p_name and a.status = 'available' and public.is_member(a.household_id))
      or exists (select 1 from public.rent_payment_attachments a
                 where a.storage_path = p_name and a.status = 'available' and public.is_member(a.household_id));
$$;
create or replace function public.receipt_object_writable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.expense_attachments a
                 where a.storage_path = p_name and a.status = 'uploaded' and a.uploaded_by = auth.uid()
                   and a.created_at > now() - interval '1 hour' and public.is_member(a.household_id))
      or exists (select 1 from public.rent_payment_attachments a
                 where a.storage_path = p_name and a.status = 'uploaded' and a.uploaded_by = auth.uid()
                   and a.created_at > now() - interval '1 hour' and public.is_member(a.household_id));
$$;
create or replace function public.receipt_object_deletable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.expense_attachments a
                 where a.storage_path = p_name and a.status in ('removed', 'rejected') and public.is_member(a.household_id))
      or exists (select 1 from public.rent_payment_attachments a
                 where a.storage_path = p_name and a.status in ('removed', 'rejected') and public.is_member(a.household_id));
$$;

-- Opens an upload slot for proof on your own rent payment. At most three live files each.
create function public.begin_rent_receipt(p_payment uuid, p_mime text, p_size bigint)
returns table (attachment_id uuid, storage_path text)
language plpgsql security definer set search_path = '' as $$
declare
  p public.rent_payments;
  v_id uuid := gen_random_uuid();
  path text;
begin
  select * into p from public.rent_payments where id = p_payment;
  if not found or not public.is_member(p.household_id) then raise exception 'payment not found' using errcode = 'P0002'; end if;
  perform public.assert_member(p.household_id);
  if p.payer_id <> auth.uid() then raise exception 'only the person who paid can attach proof' using errcode = '42501'; end if;
  if p.reversed_at is not null then raise exception 'this payment was reversed' using errcode = '22023'; end if;
  if p_mime is null or p_mime not in ('application/pdf', 'image/jpeg', 'image/png') then
    raise exception 'only a photo (JPEG or PNG) or a PDF' using errcode = '22023';
  end if;
  if p_size is null or p_size <= 0 or p_size > 10485760 then raise exception 'files can be up to 10 MB' using errcode = '22023'; end if;
  if (select count(*) from public.rent_payment_attachments
      where payment_id = p.id and status in ('uploaded', 'available')) >= 3 then
    raise exception 'a payment can have up to three files' using errcode = '22023';
  end if;
  path := p.household_id::text || '/rent/' || p.id::text || '/' || v_id::text;
  insert into public.rent_payment_attachments (id, household_id, payment_id, storage_path, mime, size_bytes, uploaded_by)
    values (v_id, p.household_id, p.id, path, p_mime, p_size, auth.uid());
  return query select v_id, path;
end;
$$;

create function public.finish_rent_receipt(p_attachment uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.rent_payment_attachments;
  stored boolean := true;
begin
  select * into a from public.rent_payment_attachments where id = p_attachment for update;
  if not found or a.uploaded_by <> auth.uid() then raise exception 'upload not found' using errcode = 'P0002'; end if;
  if a.status <> 'uploaded' then raise exception 'this upload is already finished' using errcode = '22023'; end if;
  if p_ok and to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = ''receipts'' and name = $1)' into stored using a.storage_path;
  end if;
  if p_ok and not stored then raise exception 'the file didn''t arrive; try again' using errcode = '22023'; end if;
  update public.rent_payment_attachments set status = case when p_ok then 'available' else 'rejected' end::public.attachment_status
    where id = a.id;
  if p_ok then
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (a.household_id, auth.uid(), 'rent.receipt_attached', 'rent_payment', a.payment_id, 'Rent payment proof attached');
  end if;
end;
$$;

-- The payer removes a wrong file; the caller then deletes it. Returns the path to delete.
create function public.remove_rent_receipt(p_attachment uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare a public.rent_payment_attachments;
begin
  select * into a from public.rent_payment_attachments where id = p_attachment for update;
  if not found or not public.is_member(a.household_id) then raise exception 'file not found' using errcode = 'P0002'; end if;
  perform public.assert_member(a.household_id);
  if a.uploaded_by <> auth.uid() then raise exception 'only the person who paid can remove proof' using errcode = '42501'; end if;
  if a.status = 'removed' then return a.storage_path; end if; -- idempotent
  if a.status <> 'available' then raise exception 'file not found' using errcode = 'P0002'; end if;
  update public.rent_payment_attachments set status = 'removed', removed_by = auth.uid(), removed_at = now() where id = a.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (a.household_id, auth.uid(), 'rent.receipt_removed', 'rent_payment', a.payment_id, 'Rent payment proof removed');
  return a.storage_path;
end;
$$;

alter table public.rent_payment_attachments enable row level security;
create policy rent_payment_attachments_select on public.rent_payment_attachments for select to authenticated
  using (public.is_member(household_id) and (status = 'available' or (status = 'uploaded' and uploaded_by = auth.uid())));
revoke all on public.rent_payment_attachments from public, anon, authenticated, service_role;
grant select on public.rent_payment_attachments to authenticated;

revoke execute on function
  public.begin_rent_receipt(uuid, text, bigint),
  public.finish_rent_receipt(uuid, boolean),
  public.remove_rent_receipt(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.begin_rent_receipt(uuid, text, bigint),
  public.finish_rent_receipt(uuid, boolean),
  public.remove_rent_receipt(uuid)
  to authenticated;
