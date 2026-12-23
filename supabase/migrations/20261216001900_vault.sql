-- OOO migration 0019: household vault (BR-VAULT-01, FSD §6.9), slice 11 part 4.
-- Files live in a private Storage bucket `vault` at <household>/<document>/<version>. Storage policies
-- let a resident read an object only if they can see its document (AC1) and write only the upload slot
-- the app opened for them. The app checks a file's type from its bytes before opening a slot (AC2);
-- the bucket also limits size and types. New versions never replace old ones (AC3). The Intern never
-- reads documents (AC4). The bucket and storage policies are created only where Supabase Storage exists.

create type public.doc_folder as enum ('lease', 'deposit', 'bills', 'receipts', 'warranties', 'contacts', 'society_rules', 'other');
create type public.doc_scope as enum ('household', 'members', 'owner_private');
create type public.doc_version_status as enum ('uploaded', 'available', 'rejected');

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120 and not public.has_id_number(title)),
  folder public.doc_folder not null,
  scope public.doc_scope not null,
  member_ids uuid[],
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  contains_identity boolean not null default false,
  current_version int not null default 0,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references auth.users (id),
  check ((scope = 'members') = (member_ids is not null)),
  check (member_ids is null or (cardinality(member_ids) between 1 and 10 and created_by = any (member_ids)))
);
create index documents_household on public.documents (household_id, folder);

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
  version int not null check (version >= 1),
  storage_path text not null unique,
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  status public.doc_version_status not null default 'uploaded',
  uploaded_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (document_id, version)
);

-- Who may see a document: everyone, a listed few, or only the uploader. Always current residents only.
create function public.can_read_document(p_document uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.documents d
    where d.id = p_document and public.is_member(d.household_id)
      and (d.scope = 'household'
           or (d.scope = 'owner_private' and d.created_by = auth.uid())
           or (d.scope = 'members' and auth.uid() = any (d.member_ids))));
$$;

-- Storage policy helpers (FSD-VAULT-01-AC1): read only finished versions you can see; write only your open slot.
create function public.vault_object_readable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.document_versions v
                 where v.storage_path = p_name and v.status = 'available' and public.can_read_document(v.document_id));
$$;
create function public.vault_object_writable(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.document_versions v
                 where v.storage_path = p_name and v.status = 'uploaded' and v.uploaded_by = auth.uid()
                   and v.created_at > now() - interval '1 hour' and public.can_read_document(v.document_id));
$$;

-- Opens an upload slot: a new document (p_document null) or a new version of one you can see.
-- p_doc: {title, folder, scope, member_ids, tags, identity, identity_confirmed}
create function public.begin_document_upload(p_household uuid, p_document uuid, p_doc jsonb, p_mime text, p_size bigint)
returns table (document_id uuid, version_id uuid, storage_path text)
language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  members uuid[] := public.active_member_ids(p_household);
  sc public.doc_scope;
  picked uuid[];
  v_id uuid := gen_random_uuid();
  path text;
  n int;
begin
  perform public.assert_member(p_household);
  if (select count(*) from public.document_versions where uploaded_by = auth.uid() and status = 'uploaded'
        and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'too many unfinished uploads; try again later' using errcode = '22023';
  end if;
  if p_document is null then
    sc := (p_doc->>'scope')::public.doc_scope;
    if coalesce((p_doc->>'identity')::boolean, false) and sc <> 'owner_private'
       and not coalesce((p_doc->>'identity_confirmed')::boolean, false) then
      raise exception 'identity documents stay with you unless you confirm sharing them' using errcode = '22023';
    end if;
    if sc = 'members' then
      picked := array(select distinct x::uuid from jsonb_array_elements_text(coalesce(p_doc->'member_ids', '[]')) x);
      if not (auth.uid() = any (picked)) then picked := picked || auth.uid(); end if;
      if not (picked <@ members) then raise exception 'choose people who live here' using errcode = '22023'; end if;
      if cardinality(picked) < 2 then raise exception 'choose who else can see it' using errcode = '22023'; end if;
    end if;
    insert into public.documents (household_id, title, folder, scope, member_ids, tags, contains_identity, created_by)
      values (p_household, btrim(p_doc->>'title'), (p_doc->>'folder')::public.doc_folder, sc, picked,
              array(select distinct lower(btrim(t)) from jsonb_array_elements_text(coalesce(p_doc->'tags', '[]')) t
                    where btrim(t) <> '' and char_length(btrim(t)) <= 30 and not public.has_id_number(t)),
              coalesce((p_doc->>'identity')::boolean, false), auth.uid())
      returning * into d;
  else
    select * into d from public.documents where id = p_document and household_id = p_household for update;
    if not found or not public.can_read_document(d.id) then raise exception 'document not found' using errcode = 'P0002'; end if;
    if d.archived_at is not null then raise exception 'restore it before adding a version' using errcode = '22023'; end if;
  end if;
  select coalesce(max(version), 0) + 1 into n from public.document_versions where public.document_versions.document_id = d.id;
  path := p_household::text || '/' || d.id::text || '/' || v_id::text;
  insert into public.document_versions (id, document_id, household_id, version, storage_path, mime, size_bytes, uploaded_by)
    values (v_id, d.id, p_household, n, path, p_mime, p_size, auth.uid());
  return query select d.id, v_id, path;
end;
$$;

-- Ends the quarantine: available once the file is in storage, or rejected.
create function public.finish_document_upload(p_version uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.document_versions;
  stored boolean := true;
begin
  select * into v from public.document_versions where id = p_version for update;
  if not found or v.uploaded_by <> auth.uid() then raise exception 'upload not found' using errcode = 'P0002'; end if;
  if v.status <> 'uploaded' then raise exception 'this upload is already finished' using errcode = '22023'; end if;
  if p_ok and to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = ''vault'' and name = $1)' into stored using v.storage_path;
  end if;
  if p_ok and not stored then raise exception 'the file didn''t arrive; try again' using errcode = '22023'; end if;
  update public.document_versions set status = case when p_ok then 'available' else 'rejected' end::public.doc_version_status
    where id = v.id;
  if p_ok then
    update public.documents set current_version = greatest(current_version, v.version), updated_at = now() where id = v.document_id;
    insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
      values (v.household_id, auth.uid(), 'document.version_added', 'document', v.document_id, 'Version ' || v.version || ' added');
  end if;
end;
$$;

-- Archive and restore: anyone who can see it. Restoring works for 30 days; purging needs the scheduler.
create function public.set_document_archived(p_id uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_id for update;
  if not found or not public.can_read_document(d.id) then raise exception 'document not found' using errcode = 'P0002'; end if;
  if p_archived then
    if d.archived_at is not null then raise exception 'already archived' using errcode = '22023'; end if;
    update public.documents set archived_at = now(), archived_by = auth.uid(), updated_at = now() where id = d.id;
  else
    if d.archived_at is null then raise exception 'not archived' using errcode = '22023'; end if;
    if d.archived_at < now() - interval '30 days' then raise exception 'too late to restore' using errcode = '22023'; end if;
    update public.documents set archived_at = null, archived_by = null, updated_at = now() where id = d.id;
  end if;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (d.household_id, auth.uid(), case when p_archived then 'document.archived' else 'document.restored' end,
            'document', d.id, case when p_archived then 'Document archived' else 'Document restored' end);
end;
$$;

-- ── RLS ─────────────────────────────────────────────────────────────────────
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
create policy documents_select on public.documents for select to authenticated using (public.can_read_document(id));
create policy document_versions_select on public.document_versions for select to authenticated
  using (public.can_read_document(document_id) and (status = 'available' or uploaded_by = auth.uid()));

-- ── Grants (D-009, D-021) ────────────────────────────────────────────────────
revoke all on public.documents, public.document_versions from public, anon, authenticated;
grant select on public.documents, public.document_versions to authenticated;

revoke execute on function
  public.can_read_document(uuid),
  public.vault_object_readable(text),
  public.vault_object_writable(text),
  public.begin_document_upload(uuid, uuid, jsonb, text, bigint),
  public.finish_document_upload(uuid, boolean),
  public.set_document_archived(uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function
  public.can_read_document(uuid),
  public.vault_object_readable(text),
  public.vault_object_writable(text),
  public.begin_document_upload(uuid, uuid, jsonb, text, bigint),
  public.finish_document_upload(uuid, boolean),
  public.set_document_archived(uuid, boolean)
  to authenticated;

-- ── Supabase Storage: private bucket and its policies (skipped where Storage isn't installed) ──
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('vault', 'vault', false, 10485760,
              array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
      on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists vault_read on storage.objects';
    execute 'drop policy if exists vault_insert on storage.objects';
    execute 'create policy vault_read on storage.objects for select to authenticated '
            'using (bucket_id = ''vault'' and public.vault_object_readable(name))';
    execute 'create policy vault_insert on storage.objects for insert to authenticated '
            'with check (bucket_id = ''vault'' and public.vault_object_writable(name))';
  end if;
end;
$$;
