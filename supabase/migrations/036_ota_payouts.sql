-- 036: OTA (Airbnb) ödeme geçmişi. Airbnb "Kazançlar → Ödeme geçmişi" CSV'sinden aktarılır
-- (Kasa → Airbnb Ödemeleri veya scripts/import-airbnb-payouts.mjs). Supabase'e 15.12.2026'da uygulandı.
create table if not exists public.ota_payouts (
  id uuid primary key default gen_random_uuid(),
  channel text not null default 'airbnb' check (channel in ('airbnb','expedia','booking')),
  line_type text not null check (line_type in ('payout','reservation','adjustment')),
  line_key text not null,
  payout_ref text,
  line_date date,
  arrival_date date,
  confirmation_code text,
  reservation_id uuid references public.reservations(id) on delete set null,
  status_text text,
  booked_on date,
  check_in date,
  check_out date,
  nights int,
  guest_name text,
  listing text,
  currency text not null default 'TRY',
  amount numeric(12,2),
  paid_out numeric(12,2),
  host_fee numeric(12,2),
  cleaning_fee numeric(12,2),
  gross numeric(12,2),
  raw jsonb,
  imported_by text,
  created_at timestamptz not null default now(),
  unique (channel, line_key)
);
create index if not exists ota_payouts_code_idx on public.ota_payouts (confirmation_code);
create index if not exists ota_payouts_res_idx on public.ota_payouts (reservation_id);
alter table public.ota_payouts enable row level security;
drop policy if exists "ota_payouts authenticated all" on public.ota_payouts;
create policy "ota_payouts authenticated all" on public.ota_payouts for all to authenticated using (true) with check (true);
