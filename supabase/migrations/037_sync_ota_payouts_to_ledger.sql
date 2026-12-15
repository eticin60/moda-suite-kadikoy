-- 037: Airbnb ödemesi, CSV'deki "Tarih" (ödeme günü, line_date) itibarıyla kasa defterine otomatik GELİR yazılır.
-- Sahibi 16.12 teyit etti: para ödeme günü Gulex IBAN'a geçiyor. Tekrar çalıştırmak güvenli (external_uid tekil).
create or replace function public.sync_ota_payouts_to_ledger()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  insert into finance_ledger (entry_date, entry_type, category, amount, description, payment_method, external_uid)
  select
    p.line_date,
    'gelir',
    'konaklama',
    coalesce(p.paid_out, p.amount),
    'Airbnb ödemesi hesaba geçti • ' || coalesce(p.payout_ref, '-') || coalesce(' • ' || (
      select string_agg(distinct coalesce(c.guest_name, c.confirmation_code), ', ')
      from ota_payouts c
      where c.channel = p.channel and c.payout_ref = p.payout_ref and c.line_type <> 'payout'
    ), ''),
    'Airbnb [' || coalesce(nullif(p.currency, ''), 'TRY') || ']',
    'airbnb-payout:' || coalesce(p.payout_ref, p.line_key)
  from ota_payouts p
  where p.channel = 'airbnb'
    and p.line_type = 'payout'
    and p.line_date is not null
    and p.line_date <= (now() at time zone 'Europe/Istanbul')::date
    and coalesce(p.paid_out, p.amount, 0) > 0
  on conflict (external_uid) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.sync_ota_payouts_to_ledger() from public, anon;
grant execute on function public.sync_ota_payouts_to_ledger() to authenticated, service_role;
