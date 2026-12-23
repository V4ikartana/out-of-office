-- Security review 2026-12-17 (D-066). Two privileged functions answered for any household:
-- 1. active_member_ids(hh) listed another household's member ids to any signed-in caller who knew its id.
--    Now: the system (no signed-in user: scheduler, service jobs) and anyone with a membership in that
--    household get the list; everyone else gets an empty one. Same signature, so every caller is unchanged.
-- 2. refresh_rent(p_household) could be triggered for another household. Now members only.
create or replace function public.active_member_ids(hh uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.user_id order by m.user_id), '{}')
  from public.memberships m
  where m.household_id = hh and m.status in ('active', 'departing')
    and (auth.uid() is null
         or exists (select 1 from public.memberships me where me.household_id = hh and me.user_id = auth.uid()));
$$;

create or replace function public.refresh_rent(p_household uuid)
returns int language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_member(p_household);
  perform public.expire_due_proposals(p_household);
  return public.generate_rent_charges(p_household);
end;
$$;
