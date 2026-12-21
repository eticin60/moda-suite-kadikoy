-- 041: Airbnb ödemesi kasaya, Airbnb'nin gönderdiği gün (line_date) değil, BANKAYA GEÇTİĞİ gün (arrival_date) yazılır.
-- Örn. 13.12 gönderilen ödeme 18.12'de hesaba geçer. Eski davranış parayı kasada 5-7 gün erken gösteriyordu.
-- Supabase'e 21.12.2026'da MCP apply_migration ile uygulandı.
create or replace function public.sync_ota_payouts_to_ledger()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
  m integer;
begin
  -- daha önce gönderim gününe yazılmış satırları banka gününe taşı
  update finance_ledger f
     set entry_date = p.arrival_date
    from ota_payouts p
   where p.channel = 'airbnb' and p.line_type = 'payout' and p.arrival_date is not null
     and f.external_uid = 'airbnb-payout:' || coalesce(p.payout_ref, p.line_key)
     and f.entry_date <> p.arrival_date
     and p.arrival_date <= (now() at time zone 'Europe/Istanbul')::date;
  get diagnostics m = row_count;

  insert into finance_ledger (entry_date, entry_type, category, amount, description, payment_method, external_uid)
  select
    coalesce(p.arrival_date, p.line_date),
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
    and coalesce(p.arrival_date, p.line_date) is not null
    and coalesce(p.arrival_date, p.line_date) <= (now() at time zone 'Europe/Istanbul')::date
    and coalesce(p.paid_out, p.amount, 0) > 0
  on conflict (external_uid) do nothing;
  get diagnostics n = row_count;
  return n + m;
end;
$$;

revoke all on function public.sync_ota_payouts_to_ledger() from public, anon;
grant execute on function public.sync_ota_payouts_to_ledger() to authenticated, service_role;
