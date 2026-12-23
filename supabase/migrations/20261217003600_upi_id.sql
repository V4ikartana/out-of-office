-- "Pay with UPI" (D-058). A resident may add their own UPI ID so housemates can open their UPI app with
-- the amount filled in. Optional, owner-set, visible to their households (as their name is). The app
-- never moves money: the payer still records the payment and the payee confirms it (BR-FIN-04).

alter table public.profiles
  add column upi_id text check (upi_id ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,48}$');

grant select (upi_id) on public.profiles to authenticated;

create function public.set_my_upi_id(p_upi text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  update public.profiles set upi_id = nullif(lower(btrim(p_upi)), ''), updated_at = now() where id = auth.uid();
end;
$$;
revoke execute on function public.set_my_upi_id(text) from public, anon, authenticated, service_role;
grant execute on function public.set_my_upi_id(text) to authenticated;
