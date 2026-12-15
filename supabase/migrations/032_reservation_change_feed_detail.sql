-- 032: 031'deki değişiklik akışını ayrıntılandır.
-- * Tetik artık işlem sonunda (DEFERRABLE) çalışır: personel portalı aynı işlemde kendi log satırını
--   yazdığı için değişikliği yapan personelin adı bulunur; belirsiz "Detay güncellendi" satırı
--   ayrıntılı satırla değiştirilir (silinir).
-- * Tarih ve oda dışında fiyat, kanal, kişi sayısı, giriş/çıkış saati değişiklikleri de tek satırda yazılır.

drop trigger if exists reservation_change_feed_trg on public.reservations;

create or replace function public.trg_reservation_change_feed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  who text := coalesce(nullif(auth.role(), ''), current_user);
  cur public.reservations;
  actor text;
  actor_code text := 'SYSTEM';
  actor_role text := 'system';
  staff_row record;
  old_rm text;
  new_rm text;
  guest text;
  head text;
  parts text[] := '{}';
  act text;
  money_fmt text := 'FM999,999,990';
begin
  -- İşlem sonunda satırın son hâlini oku (aynı işlemde birden fazla UPDATE olabilir).
  select * into cur from reservations where id = new.id;
  if not found then
    return null;
  end if;

  -- Aynı işlemde personel portalının yazdığı log satırı → değişikliği yapan kişi.
  select id, staff_code, staff_name, staff_role, action_type, details into staff_row
  from staff_action_logs
  where created_at = now() and target_ref = cur.reservation_code and staff_code <> 'SYSTEM'
  order by created_at desc limit 1;

  if staff_row.id is not null then
    actor := staff_row.staff_name;
    actor_code := staff_row.staff_code;
    actor_role := staff_row.staff_role;
  else
    actor := case
      when who = 'service_role' then 'Otomatik (OTA / Sistem)'
      when who = 'authenticated' then 'Yönetim Paneli'
      else 'Personel Portalı'
    end;
  end if;

  select room_number::text into old_rm from rooms where id = old.room_id;
  select room_number::text into new_rm from rooms where id = cur.room_id;
  select full_name into guest from reservation_guests where reservation_id = cur.id order by created_at nulls last limit 1;
  head := concat_ws(' • ', nullif(guest, ''), nullif(cur.channel, ''));

  if cur.check_in is distinct from old.check_in or cur.check_out is distinct from old.check_out then
    parts := parts || format('Tarih: %s → %s  ⇒  %s → %s',
      to_char(old.check_in, 'DD.MM.YYYY'), to_char(old.check_out, 'DD.MM.YYYY'),
      to_char(cur.check_in, 'DD.MM.YYYY'), to_char(cur.check_out, 'DD.MM.YYYY'));
  end if;
  if cur.room_id is distinct from old.room_id then
    parts := parts || format('Oda %s → Oda %s', coalesce(old_rm, '?'), coalesce(new_rm, '?'));
  end if;
  if cur.guest_paid_total is distinct from old.guest_paid_total then
    parts := parts || format('Fiyat: %s → %s %s',
      coalesce(replace(btrim(to_char(old.guest_paid_total, money_fmt)), ',', '.'), '-'),
      coalesce(replace(btrim(to_char(cur.guest_paid_total, money_fmt)), ',', '.'), '-'), coalesce(cur.currency, ''));
  end if;
  if cur.channel is distinct from old.channel then
    parts := parts || format('Kanal: %s → %s', coalesce(old.channel, '-'), coalesce(cur.channel, '-'));
  end if;
  if cur.guest_count is distinct from old.guest_count then
    parts := parts || format('Kişi: %s → %s', coalesce(old.guest_count::text, '-'), coalesce(cur.guest_count::text, '-'));
  end if;
  if cur.check_in_time is distinct from old.check_in_time or cur.check_out_time is distinct from old.check_out_time then
    parts := parts || format('Saat: %s/%s → %s/%s',
      coalesce(old.check_in_time::text, '-'), coalesce(old.check_out_time::text, '-'),
      coalesce(cur.check_in_time::text, '-'), coalesce(cur.check_out_time::text, '-'));
  end if;

  if cardinality(parts) > 0 then
    act := case
      when cur.check_in is distinct from old.check_in or cur.check_out is distinct from old.check_out then 'REZ_TARIH_DEGISTI'
      when cur.room_id is distinct from old.room_id then 'REZ_ODA_DEGISTI'
      else 'REZ_GUNCELLENDI'
    end;
    insert into staff_action_logs (staff_code, staff_name, staff_role, action_type, target_ref, details)
    values (actor_code, actor, actor_role, act, cur.reservation_code,
      format('Oda %s: %s%s', coalesce(new_rm, '?'), array_to_string(parts, ' • '),
        case when head <> '' then ' (' || head || ')' else '' end));
    -- Portalın belirsiz satırı artık gereksiz.
    if staff_row.id is not null and staff_row.action_type = 'REZERVASYON_GUNCELLE' and staff_row.details = 'Detay güncellendi' then
      delete from staff_action_logs where id = staff_row.id;
    end if;
  end if;

  if cur.status = 'cancelled' and old.status is distinct from 'cancelled' and who = 'service_role' then
    insert into staff_action_logs (staff_code, staff_name, staff_role, action_type, target_ref, details)
    values ('SYSTEM', actor, 'system', 'REZ_OTA_IPTAL', cur.reservation_code,
      format('Oda %s: %s → %s iptal edildi%s', coalesce(new_rm, '?'),
        to_char(cur.check_in, 'DD.MM.YYYY'), to_char(cur.check_out, 'DD.MM.YYYY'),
        case when head <> '' then ' (' || head || ')' else '' end));
  end if;

  return null;
exception when others then
  -- Log yazılamazsa rezervasyon güncellemesi asla bozulmasın.
  return null;
end;
$$;

create constraint trigger reservation_change_feed_trg
after update on public.reservations
deferrable initially deferred
for each row execute function public.trg_reservation_change_feed();
