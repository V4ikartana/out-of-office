-- Migration 0027 (D-045, FSD §6.7): photos on repair issues. Same shape as bill photos (0025): a side table
-- with an upload slot, a private bucket checked by SQL functions, and removed rows kept on record.
-- Photos only (JPEG or PNG, up to 10 MB), at most three live photos per issue.

create table public.issue_photos (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  issue_id uuid not null references public.repair_issues (id) on delete cascade,
  storage_path text not null unique,
  mime text not null check (mime in ('image/jpeg', 'image/png')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  status public.attachment_status not null default 'uploaded',
  uploaded_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  removed_by uuid references auth.users (id),
  removed_at timestamptz
);
create index issue_photos_issue on public.issue_photos (issue_id, created_at);

create function public.issue_photo_readable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.issue_photos a
                 where a.storage_path = p_name and a.status = 'available' and public.is_member(a.household_id));
$$;
create function public.issue_photo_writable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.issue_photos a
                 where a.storage_path = p_name and a.status = 'uploaded' and a.uploaded_by = auth.uid()
                   and a.created_at > now() - interval '1 hour' and public.is_member(a.household_id));
$$;

create function public.begin_issue_photo(p_issue uuid, p_mime text, p_size bigint)
returns table (photo_id uuid, storage_path text)
language plpgsql security definer set search_path = '' as $$
declare
  i public.repair_issues;
  v_id uuid := gen_random_uuid();
  path text;
begin
  select * into i from public.repair_issues where id = p_issue;
  if not found or not public.is_member(i.household_id) then raise exception 'issue not found' using errcode = 'P0002'; end if;
  perform public.assert_member(i.household_id);
  if p_mime is null or p_mime not in ('image/jpeg', 'image/png') then
    raise exception 'only a photo (JPEG or PNG)' using errcode = '22023';
  end if;
  if p_size is null or p_size <= 0 or p_size > 10485760 then raise exception 'photos can be up to 10 MB' using errcode = '22023'; end if;
  if (select count(*) from public.issue_photos where issue_id = i.id and status in ('uploaded', 'available')) >= 3 then
    raise exception 'an issue can have up to three photos' using errcode = '22023';
  end if;
  path := i.household_id::text || '/' || i.id::text || '/' || v_id::text;
  insert into public.issue_photos (id, household_id, issue_id, storage_path, mime, size_bytes, uploaded_by)
    values (v_id, i.household_id, i.id, path, p_mime, p_size, auth.uid());
  return query select v_id, path;
end;
$$;

create function public.finish_issue_photo(p_photo uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.issue_photos;
  stored boolean := true;
begin
  select * into a from public.issue_photos where id = p_photo for update;
  if not found or a.uploaded_by <> auth.uid() then raise exception 'upload not found' using errcode = 'P0002'; end if;
  if a.status <> 'uploaded' then raise exception 'this upload is already finished' using errcode = '22023'; end if;
  if p_ok and to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = ''issue-photos'' and name = $1)' into stored using a.storage_path;
  end if;
  if p_ok and not stored then raise exception 'the file didn''t arrive; try again' using errcode = '22023'; end if;
  update public.issue_photos set status = case when p_ok then 'available' else 'rejected' end::public.attachment_status
    where id = a.id;
  if p_ok then
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (a.household_id, auth.uid(), 'issue.photo_added', 'repair_issue', a.issue_id, 'Photo added to an issue');
  end if;
end;
$$;

-- Any resident can remove a photo; the server then deletes the file. Returns the path to delete. Idempotent.
create function public.remove_issue_photo(p_photo uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare a public.issue_photos;
begin
  select * into a from public.issue_photos where id = p_photo for update;
  if not found or not public.is_member(a.household_id) then raise exception 'photo not found' using errcode = 'P0002'; end if;
  perform public.assert_member(a.household_id);
  if a.status = 'removed' then return a.storage_path; end if;
  if a.status <> 'available' then raise exception 'photo not found' using errcode = 'P0002'; end if;
  update public.issue_photos set status = 'removed', removed_by = auth.uid(), removed_at = now() where id = a.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (a.household_id, auth.uid(), 'issue.photo_removed', 'repair_issue', a.issue_id, 'Photo removed from an issue');
  return a.storage_path;
end;
$$;

alter table public.issue_photos enable row level security;
create policy issue_photos_select on public.issue_photos for select to authenticated
  using (public.is_member(household_id) and (status = 'available' or (status = 'uploaded' and uploaded_by = auth.uid())));
revoke all on public.issue_photos from public, anon, authenticated;
grant select on public.issue_photos to authenticated;

revoke execute on function
  public.issue_photo_readable(text),
  public.issue_photo_writable(text),
  public.begin_issue_photo(uuid, text, bigint),
  public.finish_issue_photo(uuid, boolean),
  public.remove_issue_photo(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.issue_photo_readable(text),
  public.issue_photo_writable(text),
  public.begin_issue_photo(uuid, text, bigint),
  public.finish_issue_photo(uuid, boolean),
  public.remove_issue_photo(uuid)
  to authenticated;

-- ── Supabase Storage: private bucket. Files are deleted by the server after remove_issue_photo (see D-043). ──
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('issue-photos', 'issue-photos', false, 10485760, array['image/jpeg', 'image/png'])
      on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;
    execute 'create policy issue_photos_read on storage.objects for select to authenticated '
            'using (bucket_id = ''issue-photos'' and public.issue_photo_readable(name))';
    execute 'create policy issue_photos_insert on storage.objects for insert to authenticated '
            'with check (bucket_id = ''issue-photos'' and public.issue_photo_writable(name))';
  end if;
end;
$$;
