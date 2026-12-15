-- 034: Oda / Arka Bahçe ekstraları kalem kalem (ürün adı, adet, birim fiyat, açıklama, kategori).
-- Supabase'e 15.12.2026'da MCP apply_migration ile uygulandı (aynı içerik).
-- reservations.folio_extras_total = tahsil edilmemiş ekstra; kalem ekle/düzenle/sil farkı tetikle buraya yansır.
-- PIN portalı: portal_perform_action içindeki add_extra bloğu extra_list / add_extra / extra_update / extra_delete ile değiştirildi
-- (artık rezervasyon notuna "+₺X" yazılmaz). Fonksiyon gövdesi canlı DB'de; burada tablo + tetik tanımı tutulur.

create table if not exists public.reservation_extras (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  category text not null default 'oda_ekstra' check (category in ('oda_ekstra', 'bahce', 'minibar', 'hizmet', 'diger')),
  item_name text not null check (length(btrim(item_name)) > 0),
  description text,
  quantity numeric(10,2) not null default 1 check (quantity > 0),
  unit_price numeric(12,2) not null default 0 check (unit_price >= 0),
  line_total numeric(12,2) generated always as (round(quantity * unit_price, 2)) stored,
  currency text not null default 'TRY',
  created_by text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists reservation_extras_res_idx on public.reservation_extras(reservation_id, created_at);

alter table public.reservation_extras enable row level security;
drop policy if exists reservation_extras_auth_all on public.reservation_extras;
create policy reservation_extras_auth_all on public.reservation_extras
  for all to authenticated using (true) with check (true);

create or replace function public.trg_reservation_extras_sync()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  delta numeric := 0;
  rid uuid;
begin
  if tg_op = 'INSERT' then
    delta := new.line_total; rid := new.reservation_id;
  elsif tg_op = 'UPDATE' then
    new.updated_at := now();
    delta := round(new.quantity * new.unit_price, 2) - old.line_total; rid := new.reservation_id;
  else
    delta := -old.line_total; rid := old.reservation_id;
  end if;
  if delta <> 0 then
    update reservations set folio_extras_total = greatest(0, coalesce(folio_extras_total, 0) + delta) where id = rid;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists reservation_extras_sync_ins on public.reservation_extras;
drop trigger if exists reservation_extras_sync_upd on public.reservation_extras;
drop trigger if exists reservation_extras_sync_del on public.reservation_extras;
create trigger reservation_extras_sync_ins after insert on public.reservation_extras for each row execute function public.trg_reservation_extras_sync();
create trigger reservation_extras_sync_upd before update on public.reservation_extras for each row execute function public.trg_reservation_extras_sync();
create trigger reservation_extras_sync_del after delete on public.reservation_extras for each row execute function public.trg_reservation_extras_sync();
