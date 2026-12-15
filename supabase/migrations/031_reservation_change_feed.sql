-- 031: Rezervasyon değişikliklerini bildirim akışına düşür.
-- Tarih (giriş/çıkış) veya oda değişince — panelden, ModaAI'dan, OTA iCal senkronundan, nereden gelirse gelsin —
-- staff_action_logs'a "REZ_TARIH_DEGISTI" / "REZ_ODA_DEGISTI" satırı yazılır. OTA/sistem kaynaklı iptaller de
-- "REZ_OTA_IPTAL" olarak yazılır (panel iptalleri zaten REZERVASYON_DURUM ile loglanıyor).
-- staff_action_logs realtime yayınında olduğu için panelde anında görünür.

create or replace function public.trg_reservation_change_feed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  who text := coalesce(nullif(auth.role(), ''), current_user);
  actor text;
  old_rm text;
  new_rm text;
  guest text;
  head text;
begin
  actor := case
    when who = 'service_role' then 'Otomatik (OTA / Sistem)'
    when who = 'authenticated' then 'Yönetim Paneli'
    else 'Personel Portalı'
  end;
  select room_number::text into old_rm from rooms where id = old.room_id;
  select room_number::text into new_rm from rooms where id = new.room_id;
  select full_name into guest from reservation_guests where reservation_id = new.id order by created_at nulls last limit 1;
  head := concat_ws(' • ', nullif(guest, ''), nullif(new.channel, ''));

  if new.check_in is distinct from old.check_in or new.check_out is distinct from old.check_out then
    insert into staff_action_logs (staff_code, staff_name, staff_role, action_type, target_ref, details)
    values ('SYSTEM', actor, 'system', 'REZ_TARIH_DEGISTI', new.reservation_code,
      format('Oda %s: %s → %s  ⇒  %s → %s%s',
        coalesce(new_rm, '?'),
        to_char(old.check_in, 'DD.MM.YYYY'), to_char(old.check_out, 'DD.MM.YYYY'),
        to_char(new.check_in, 'DD.MM.YYYY'), to_char(new.check_out, 'DD.MM.YYYY'),
        case when head <> '' then ' (' || head || ')' else '' end));
  end if;

  if new.room_id is distinct from old.room_id then
    insert into staff_action_logs (staff_code, staff_name, staff_role, action_type, target_ref, details)
    values ('SYSTEM', actor, 'system', 'REZ_ODA_DEGISTI', new.reservation_code,
      format('Oda %s → Oda %s%s', coalesce(old_rm, '?'), coalesce(new_rm, '?'),
        case when head <> '' then ' (' || head || ')' else '' end));
  end if;

  if new.status = 'cancelled' and old.status is distinct from 'cancelled' and who = 'service_role' then
    insert into staff_action_logs (staff_code, staff_name, staff_role, action_type, target_ref, details)
    values ('SYSTEM', actor, 'system', 'REZ_OTA_IPTAL', new.reservation_code,
      format('Oda %s: %s → %s iptal edildi%s', coalesce(new_rm, '?'),
        to_char(new.check_in, 'DD.MM.YYYY'), to_char(new.check_out, 'DD.MM.YYYY'),
        case when head <> '' then ' (' || head || ')' else '' end));
  end if;

  return new;
exception when others then
  -- Log yazılamazsa rezervasyon güncellemesi asla bozulmasın.
  return new;
end;
$$;

drop trigger if exists reservation_change_feed_trg on public.reservations;
create trigger reservation_change_feed_trg
after update of check_in, check_out, room_id, status on public.reservations
for each row execute function public.trg_reservation_change_feed();
