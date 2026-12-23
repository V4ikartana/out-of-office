-- Migration 0032 (D-050): the sweep secret lives only in the database's Vault. The database sends it
-- when it pings /api/push/sweep, and the app asks the database whether a caller's header matches,
-- so the secret is never copied anywhere else. Hashes are compared, not the secret itself.
create function public.push_sweep_allowed(p_given text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  if p_given is null or length(p_given) < 32 or to_regclass('vault.decrypted_secrets') is null then return false; end if;
  execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'ooo_push_sweep_secret'$q$ into v;
  return v is not null and length(v) >= 32 and md5(v) = md5(p_given);
end;
$$;
revoke execute on function public.push_sweep_allowed(text) from public, anon, authenticated, service_role;
grant execute on function public.push_sweep_allowed(text) to service_role;
