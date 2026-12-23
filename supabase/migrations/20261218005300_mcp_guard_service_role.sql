-- Migration 0053: the agent write guard must also run for the server key.
-- PostgREST calls ooo_private.guard_agent_request() before every request, as that request's role.
-- 0052 let anon and authenticated run it but not service_role, so every request made with the secret key
-- (push sweep, vault purge, maintainer scripts) failed with "permission denied for schema ooo_private".
-- For service_role the guard returns at once: its token carries no agent client_id.
grant usage on schema ooo_private to service_role;
grant execute on function ooo_private.guard_agent_request() to service_role;
-- Schema usage must not open the key table: only the guard, which owns it, reads the hashes.
revoke all on ooo_private.agent_gateway_keys from service_role;
