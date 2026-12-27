-- 052: Oda tablosunun herkese açık alanları (takvim anahtarı ve iç notlar hariç).
-- YENİ SİTE YAYINLANDIKTAN SONRA çalıştırın: eski panel PIN girişinde bu tabloyu doğrudan okuyordu.
begin;
revoke select on public.rooms from anon;
grant select (id, room_number, slug, name, category, area_m2, capacity, weekday_price, weekend_price, is_public, active,
              created_at, updated_at, housekeeping_status) on public.rooms to anon;
commit;
