-- Issued monthly statements (D-061, FSD §5.4.3, FSD-FIN-04-AC5). Any resident may issue a finished month.
-- The snapshot and its hash are stored once and never change; the month's ledger period is marked closed.
-- Later corrections are already booked in the current period, so a finished month's figures don't move.
-- "Settled" is worked out when the statement is viewed (confirmed settlements after the close).

create table public.statement_snapshots (
  household_id uuid not null references public.households (id) on delete cascade,
  period date not null check (extract(day from period) = 1),
  body jsonb not null,
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  issued_by uuid not null references auth.users (id),
  issued_at timestamptz not null default now(),
  primary key (household_id, period)
);
alter table public.statement_snapshots enable row level security;
create policy statement_snapshots_select on public.statement_snapshots for select to authenticated
  using (public.is_member(household_id));
revoke all on public.statement_snapshots from public, anon, authenticated;
grant select on public.statement_snapshots to authenticated;

create function public.issue_statement(p_household uuid, p_period date, p_body jsonb, p_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare existing text;
begin
  perform public.assert_member(p_household);
  if extract(day from p_period) <> 1 then raise exception 'choose a month' using errcode = '22023'; end if;
  if p_period >= public.current_ist_period() then
    raise exception 'a month can be issued once it is over' using errcode = '22023';
  end if;
  if jsonb_typeof(p_body) <> 'object' or p_body->>'month' <> to_char(p_period, 'YYYY-MM') then
    raise exception 'that statement is for a different month' using errcode = '22023';
  end if;
  select hash into existing from public.statement_snapshots where household_id = p_household and period = p_period;
  if found then return existing; end if; -- issued once; a second issue changes nothing
  insert into public.statement_snapshots (household_id, period, body, hash, issued_by)
    values (p_household, p_period, p_body, p_hash, auth.uid());
  insert into public.ledger_periods (household_id, period, closed_at, closed_by)
    values (p_household, p_period, now(), auth.uid())
    on conflict (household_id, period) do update set closed_at = coalesce(public.ledger_periods.closed_at, excluded.closed_at),
      closed_by = coalesce(public.ledger_periods.closed_by, excluded.closed_by);
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'statement.issued', 'statement', null, 'Statement issued for ' || to_char(p_period, 'Mon YYYY'));
  return p_hash;
end;
$$;
revoke execute on function public.issue_statement(uuid, date, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.issue_statement(uuid, date, jsonb, text) to authenticated;
