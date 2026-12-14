-- 023: Panel canlı senkron (sayfa yenilemeden güncelleme)
--
-- Sorun: supabase_realtime yayınında yalnızca staff_messages vardı; telefondan "temizliğe at" /
-- check-out yapınca bilgisayardaki panel yenilenmeden görmüyordu. PIN ile giren personel (anon rol)
-- RLS yüzünden postgres_changes da alamaz.
--
-- Çözüm (kota dostu):
-- 1) "pms-signal" herkese açık broadcast kanalı: değişen tablonun yalnızca ADI gider (veri gitmez).
--    İfade (STATEMENT) düzeyinde tetikleyici: toplu işlemde bile tek sinyal. Panel sinyali alınca
--    700 ms gecikmeyle tek bir yenileme yapar. Realtime hatası asla yazma işlemini bozmaz.
-- 2) Patron oturumundaki anlık bildirimler (yeni rezervasyon, temizlik, sipariş) için ilgili tablolar
--    supabase_realtime yayınına eklenir (RLS: yalnızca authenticated alır).
-- ical_feeds ve automation_logs bilerek sinyal üretmez: senkron her 10 dakikada bunları yazar,
-- tüm panelleri boş yere yenilemesin.

create or replace function public.pms_signal_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'op', tg_op),
      'changed',
      'pms-signal',
      false
    );
  exception when others then
    null; -- canlı sinyal gönderilemese bile asıl kayıt işlemi etkilenmez
  end;
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'rooms', 'reservations', 'reservation_guests', 'finance_ledger', 'folio_orders',
    'folio_order_items', 'housekeeping_logs', 'cafe_menu_items', 'cafe_inventory', 'table_reservations'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists trg_pms_signal on public.%I', t);
      execute format(
        'create trigger trg_pms_signal after insert or update or delete on public.%I for each statement execute function public.pms_signal_change()',
        t
      );
    end if;
  end loop;

  foreach t in array array[
    'rooms', 'reservations', 'reservation_guests', 'housekeeping_logs', 'folio_orders',
    'table_reservations', 'staff_action_logs'
  ] loop
    if to_regclass('public.' || t) is not null and not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
