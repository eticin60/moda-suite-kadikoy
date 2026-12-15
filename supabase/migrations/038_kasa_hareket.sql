-- 038: Kasa hesap hareketleri (gelir/gider DIŞI): borç alındı/ödendi, hesaplar arası virman, kasa sayımı, açılış bakiyesi.
-- finance_ledger'a girmez → borç asla gelir sayılmaz. Hesap anahtarları: nakit_try, nakit_eur, pos, gulex, nurcan, belirsiz.
create table if not exists public.kasa_hareket (
  id uuid primary key default gen_random_uuid(),
  move_date date not null default ((now() at time zone 'Europe/Istanbul')::date),
  kind text not null check (kind in ('borc_alindi','borc_odeme','virman','sayim','acilis')),
  from_account text,
  to_account text,
  amount numeric not null check (amount >= 0),
  currency text not null default 'TRY',
  counterparty text,
  note text,
  created_by text,
  created_at timestamptz not null default now()
);
alter table public.kasa_hareket enable row level security;
drop policy if exists kasa_hareket_auth_all on public.kasa_hareket;
create policy kasa_hareket_auth_all on public.kasa_hareket for all to authenticated using (true) with check (true);
grant select, insert, update, delete on public.kasa_hareket to authenticated;
