-- Migration 0030 (D-047): the timer. pg_cron calls run_scheduled_jobs() every 15 minutes inside the database.
-- Skipped where pg_cron isn't available (the PGlite tests). Re-running replaces the same named job.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('ooo-scheduler', '*/15 * * * *', 'select public.run_scheduled_jobs()');
  end if;
end;
$$;
