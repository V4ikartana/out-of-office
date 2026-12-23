-- Migration 0024 (D-042, BR-FIN-05): utility meter readings typed in by hand, and a private "my month" summary.
-- Meter readings belong to the household, never to a person, and are only ever entered manually.
-- A wrong reading is voided with a reason, never edited or deleted.

create table public.meter_readings (
  id uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  meter_kind text not null check (meter_kind in ('electricity', 'water', 'gas', 'other')),
  meter_label text not null check (char_length(meter_label) between 1 and 40),
  reading numeric(14, 3) not null check (reading >= 0 and reading < 100000000),
  read_on date not null,
  is_reset boolean not null default false,
  note text check (char_length(note) <= 280),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references auth.users (id),
  void_reason text check (char_length(void_reason) <= 280)
);
create index meter_readings_meter on public.meter_readings (household_id, meter_kind, meter_label, read_on);

-- p_id is the client's idempotency key: a retried save returns the same reading.
create function public.record_meter_reading(p_household uuid, p_id uuid, p_kind text, p_label text, p_reading numeric,
  p_read_on date, p_is_reset boolean, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_label text := btrim(coalesce(p_label, ''));
  prev numeric;
begin
  perform public.assert_member(p_household);
  if p_id is null then raise exception 'missing request id' using errcode = '22023'; end if;
  if exists (select 1 from public.meter_readings where id = p_id) then
    if exists (select 1 from public.meter_readings where id = p_id and household_id = p_household) then return p_id; end if;
    raise exception 'missing request id' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('electricity', 'water', 'gas', 'other') then
    raise exception 'choose which meter' using errcode = '22023';
  end if;
  if char_length(v_label) not between 1 and 40 then raise exception 'name the meter' using errcode = '22023'; end if;
  if p_reading is null or p_reading < 0 or p_reading >= 100000000 or p_reading <> round(p_reading, 3) then
    raise exception 'enter the number on the meter, up to three decimals' using errcode = '22023';
  end if;
  if p_read_on is null or p_read_on > public.ist_today() then raise exception 'enter a date up to today' using errcode = '22023'; end if;
  if p_note is not null and (char_length(p_note) > 280 or public.has_id_number(p_note)) then
    raise exception 'keep the note short, with no ID numbers' using errcode = '22023';
  end if;
  if not coalesce(p_is_reset, false) then
    select reading into prev from public.meter_readings
      where household_id = p_household and meter_kind = p_kind and meter_label = v_label and voided_at is null and read_on <= p_read_on
      order by read_on desc, created_at desc limit 1;
    if prev is not null and p_reading < prev then
      raise exception 'that is lower than the last reading; mark it as a new or reset meter if it was replaced' using errcode = '22023';
    end if;
  end if;
  insert into public.meter_readings (id, household_id, meter_kind, meter_label, reading, read_on, is_reset, note, created_by)
    values (p_id, p_household, p_kind, v_label, p_reading, p_read_on, coalesce(p_is_reset, false), nullif(btrim(p_note), ''), auth.uid());
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (p_household, auth.uid(), 'meter.recorded', 'meter_reading', p_id, 'Meter reading recorded');
  return p_id;
end;
$$;

create function public.void_meter_reading(p_reading uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.meter_readings;
begin
  select * into r from public.meter_readings where id = p_reading for update;
  if not found or not public.is_member(r.household_id) then raise exception 'reading not found' using errcode = 'P0002'; end if;
  perform public.assert_member(r.household_id);
  if r.voided_at is not null then raise exception 'that reading is already crossed out' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 1 and 280 then raise exception 'say why' using errcode = '22023'; end if;
  update public.meter_readings set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason) where id = r.id;
  insert into public.audit_events (household_id, actor_id, action, entity_type, entity_id, summary)
    values (r.household_id, auth.uid(), 'meter.voided', 'meter_reading', r.id, 'Meter reading crossed out');
end;
$$;

-- Only the caller's own figures for one IST month. Nothing about anyone else is returned.
create function public.my_month_summary(p_household uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  m date := date_trunc('month', p_month)::date;
begin
  perform public.assert_member(p_household);
  if p_month <> m then raise exception 'use the first of the month' using errcode = '22023'; end if;
  return jsonb_build_object(
    'month', m,
    'share_paise', coalesce((select sum(s.share_paise) from public.expense_splits s join public.expenses e on e.id = s.expense_id
                             where e.household_id = p_household and e.status = 'posted' and s.user_id = me
                               and date_trunc('month', e.expense_date)::date = m), 0),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', c, 'paise', t) order by t desc)
                             from (select e.category c, sum(s.share_paise) t from public.expense_splits s
                                   join public.expenses e on e.id = s.expense_id
                                   where e.household_id = p_household and e.status = 'posted' and s.user_id = me
                                     and date_trunc('month', e.expense_date)::date = m
                                   group by e.category having sum(s.share_paise) > 0) x), '[]'),
    'paid_paise', coalesce((select sum(p.amount_paise) from public.expense_payers p join public.expenses e on e.id = p.expense_id
                            where e.household_id = p_household and e.status = 'posted' and p.user_id = me
                              and date_trunc('month', e.expense_date)::date = m), 0),
    'cashback_paise', coalesce((select sum(c.credited_paise) from public.cashback_rewards c join public.expenses e on e.id = c.expense_id
                                where e.household_id = p_household and e.status = 'posted' and c.recipient_id = me
                                  and date_trunc('month', e.expense_date)::date = m), 0),
    'settled_out_paise', coalesce((select sum(amount_paise) from public.settlements where household_id = p_household and status = 'confirmed'
                                   and from_user = me
                                   and date_trunc('month', confirmed_at at time zone 'Asia/Kolkata')::date = m), 0),
    'settled_in_paise', coalesce((select sum(amount_paise) from public.settlements where household_id = p_household and status = 'confirmed'
                                  and to_user = me
                                  and date_trunc('month', confirmed_at at time zone 'Asia/Kolkata')::date = m), 0)
  );
end;
$$;

alter table public.meter_readings enable row level security;
create policy meter_readings_select on public.meter_readings for select to authenticated using (public.is_member(household_id));
revoke all on public.meter_readings from public, anon, authenticated;
grant select on public.meter_readings to authenticated;

revoke execute on function
  public.record_meter_reading(uuid, uuid, text, text, numeric, date, boolean, text),
  public.void_meter_reading(uuid, text),
  public.my_month_summary(uuid, date)
  from public, anon, authenticated, service_role;
grant execute on function
  public.record_meter_reading(uuid, uuid, text, text, numeric, date, boolean, text),
  public.void_meter_reading(uuid, text),
  public.my_month_summary(uuid, date)
  to authenticated;
