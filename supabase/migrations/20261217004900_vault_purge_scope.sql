-- Migration 0049 (D-074): the vault's 30-day purge, and changing who can see a document.
-- Purge: a document archived more than 30 days ago is deleted for good, with every version's file. The
-- database can't delete Storage files itself, so the app's sweep (already called by the timer with the
-- secret in Vault, D-050) asks for due documents, removes their files with the service role, then asks the
-- database to delete the rows. The timer now also wakes the sweep when a purge is due.
-- Scope: only the uploader changes who can see a document; identity documents need the same confirmation
-- as at upload; a document no longer visible to everyone stops being an asset's warranty card.

create function public.vault_purge_due() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.documents where archived_at < now() - interval '30 days');
$$;

-- Service role only: up to p_limit due documents and the files to remove for each.
create function public.claim_vault_purge(p_limit int default 20)
returns table (document_id uuid, paths text[])
language sql stable security definer set search_path = '' as $$
  select d.id, coalesce(array_agg(v.storage_path) filter (where v.id is not null), '{}')
  from public.documents d left join public.document_versions v on v.document_id = d.id
  where d.archived_at < now() - interval '30 days'
  group by d.id, d.archived_at order by d.archived_at limit greatest(1, least(p_limit, 100));
$$;

-- Service role only: delete the rows once the files are gone. Checks the 30 days again.
create function public.finish_vault_purge(p_document uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_document for update;
  if not found or d.archived_at is null or d.archived_at >= now() - interval '30 days' then return false; end if;
  update public.assets set warranty_doc_id = null where warranty_doc_id = d.id;
  delete from public.documents where id = d.id; -- versions go with it (on delete cascade)
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (d.household_id, null, 'document.purged', 'document', d.id, 'Archived document deleted after 30 days');
  return true;
end;
$$;

create or replace function public.push_work_due() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.delivery_attempts a where a.status in ('pending', 'failed')
                   and (a.next_attempt_at is null or a.next_attempt_at <= now())
                   and (a.claimed_until is null or a.claimed_until < now()))
      or (extract(hour from now() at time zone 'Asia/Kolkata') >= 20
          and exists (select 1 from public.push_subscriptions s
                       where not exists (select 1 from public.push_digests d where d.user_id = s.user_id
                                           and d.ist_date = (now() at time zone 'Asia/Kolkata')::date)))
      or public.vault_purge_due();
$$;

create function public.set_document_scope(p_id uuid, p_scope public.doc_scope, p_member_ids uuid[], p_identity_confirmed boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.documents;
  picked uuid[];
begin
  select * into d from public.documents where id = p_id for update;
  if not found or not public.can_read_document(d.id) then raise exception 'document not found' using errcode = 'P0002'; end if;
  perform public.assert_member(d.household_id);
  if d.created_by <> auth.uid() then
    raise exception 'only the person who uploaded it can change who sees it' using errcode = '42501';
  end if;
  if d.archived_at is not null then raise exception 'restore it first' using errcode = '22023'; end if;
  if d.contains_identity and p_scope <> 'owner_private' and not coalesce(p_identity_confirmed, false) then
    raise exception 'identity documents stay with you unless you confirm sharing them' using errcode = '22023';
  end if;
  if p_scope = 'members' then
    picked := array(select distinct x from unnest(coalesce(p_member_ids, '{}')) x);
    if not (auth.uid() = any (picked)) then picked := picked || auth.uid(); end if;
    if not (picked <@ public.active_member_ids(d.household_id)) then
      raise exception 'choose people who live here' using errcode = '22023';
    end if;
    if cardinality(picked) < 2 then raise exception 'choose who else can see it' using errcode = '22023'; end if;
  end if;
  if p_scope = d.scope and (p_scope <> 'members' or (picked <@ d.member_ids and d.member_ids <@ picked)) then return; end if;
  update public.documents set scope = p_scope, member_ids = picked, updated_at = now() where id = d.id;
  if p_scope <> 'household' then
    update public.assets set warranty_doc_id = null where warranty_doc_id = d.id;
  end if;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (d.household_id, auth.uid(), 'document.scope', 'document', d.id,
            case p_scope when 'household' then 'Now visible to everyone in the house'
                         when 'members' then 'Now visible to some residents' else 'Now visible only to the uploader' end);
end;
$$;

revoke execute on function public.vault_purge_due(), public.claim_vault_purge(int), public.finish_vault_purge(uuid),
  public.set_document_scope(uuid, public.doc_scope, uuid[], boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.claim_vault_purge(int), public.finish_vault_purge(uuid) to service_role;
grant execute on function public.set_document_scope(uuid, public.doc_scope, uuid[], boolean) to authenticated;
