-- Supabase projects created since mid-2026 no longer give the server key any access to new public tables.
-- The app itself never needs it: residents use their own session, and server jobs call granted functions.
-- The two setup scripts do (scripts/bootstrap-household.mts, scripts/add-demo-residents.mts), so grant
-- exactly what they touch. On older projects these grants already exist, and running this changes nothing.
grant usage on schema public to service_role;
grant select, insert on public.households to service_role;
grant select, insert, update on public.invitations to service_role;
grant select, insert, update on public.memberships, public.profiles to service_role;
grant insert on public.audit_events to service_role;
grant usage on sequence public.audit_events_id_seq to service_role;
