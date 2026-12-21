-- 040: Sabit aylık ödemeler (kira, stopaj, Ferhat Gül işletme bedeli) takibi — Kasa sekmesi (yalnız patron/yazılımcı).
-- Ödemeler yine finance_ledger'a "gider" olarak yazılır; hangi aya/yükümlülüğe ait olduğu period + obligation_key ile bağlanır.
-- Supabase'e 21.12.2026'da MCP apply_migration ile uygulandı (aynı içerik).

alter table public.finance_ledger add column if not exists period text check (period is null or period ~ '^\d{4}-\d{2}$');
alter table public.finance_ledger add column if not exists obligation_key text;
create index if not exists finance_ledger_obligation_idx on public.finance_ledger(obligation_key, period);

create table if not exists public.kasa_yukumluluk (
  key text primary key,
  label text not null,
  counterparty text,
  monthly_amount numeric(14,2) not null check (monthly_amount >= 0),
  due_day int check (due_day between 1 and 31),
  start_period text not null check (start_period ~ '^\d{4}-\d{2}$'),
  end_period text check (end_period is null or end_period ~ '^\d{4}-\d{2}$'),
  active boolean not null default true,
  sort int not null default 0,
  note text,
  created_at timestamptz not null default now()
);
alter table public.kasa_yukumluluk enable row level security;
drop policy if exists kasa_yukumluluk_auth_all on public.kasa_yukumluluk;
create policy kasa_yukumluluk_auth_all on public.kasa_yukumluluk for all to authenticated using (true) with check (true);

-- Sahibinin 21.12.2026 bildirdiği sabit ödemeler.
-- Kira aylık ₺335.000 = ev sahibine net ₺270.000 + stopaj ₺65.000 (vergi). Ferhat Gül'e ayrıca aylık ₺370.000.
insert into public.kasa_yukumluluk (key, label, counterparty, monthly_amount, due_day, start_period, sort, note) values
  ('kira_net', 'Kira (ev sahibine net)', 'Ev sahibi', 270000, 15, '2026-12', 1, 'Aylık brüt kira ₺335.000 = net ₺270.000 + stopaj ₺65.000'),
  ('kira_stopaj', 'Kira stopajı', 'Vergi dairesi', 65000, 15, '2026-12', 2, 'Kiranın stopaj kısmı'),
  ('ferhat_gul', 'Ferhat Gül aylık ödeme', 'Ferhat Gül', 370000, null, '2026-12', 3, 'İşletme sahibine aylık ödeme')
on conflict (key) do nothing;
