-- 046: Web rezervasyon WhatsApp onay mesaji daha sik bicimde (045 yerine/uzerine calistirilabilir; yalnizca mesaj metni).
-- Supabase SQL Editor'de manuel calistirin (044 sonrasi). Yalnizca mesaj metni degisir.

CREATE OR REPLACE FUNCTION public.create_public_web_reservation(p_room_number integer, p_check_in date, p_check_out date, p_guest_name text, p_guest_phone text DEFAULT ''::text, p_guest_count integer DEFAULT 2, p_total_amount numeric DEFAULT 0, p_notes text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_room_id int;
  v_code text;
  v_res_id uuid;
  v_server_total numeric;
  v_total numeric;
  v_name text;
  v_room_name text;
  v_phone text := regexp_replace(coalesce(p_guest_phone, ''), '\D', '', 'g');
begin
  -- Sahte/toplu rezervasyonla oda kilitlemeye karşı sınırlar
  if length(v_phone) < 10 then
    return jsonb_build_object('ok', false, 'error', 'Lütfen geçerli bir telefon numarası girin.');
  end if;
  if (select count(*) from public.reservations r
       join public.reservation_guests g on g.reservation_id = r.id and g.is_primary_guest
      where r.reservation_code like 'WEB-%' and r.status <> 'cancelled'
        and r.created_at > now() - interval '24 hours'
        and right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 10) = right(v_phone, 10)) >= 3 then
    return jsonb_build_object('ok', false, 'error', 'Bu numarayla son 24 saatte çok sayıda rezervasyon yapıldı. Lütfen WhatsApp''tan bize yazın.');
  end if;
  if (select count(*) from public.reservations r
      where r.reservation_code like 'WEB-%' and r.created_at > now() - interval '1 hour') >= 12 then
    return jsonb_build_object('ok', false, 'error', 'Şu an çok yoğun. Lütfen birkaç dakika sonra deneyin veya WhatsApp''tan yazın.');
  end if;

  if p_check_in is null or p_check_out is null or p_check_out <= p_check_in then
    return jsonb_build_object('ok', false, 'error', 'Geçersiz giriş/çıkış tarihi.');
  end if;
  if p_check_in < (now() at time zone 'Europe/Istanbul')::date then
    return jsonb_build_object('ok', false, 'error', 'Geçmiş tarihe rezervasyon yapılamaz.');
  end if;
  if p_check_out - p_check_in > 60 then
    return jsonb_build_object('ok', false, 'error', 'En fazla 60 gecelik rezervasyon yapılabilir.');
  end if;

  select id, name into v_room_id, v_room_name from public.rooms where room_number = p_room_number::text and active = true limit 1;
  if v_room_id is null then
    return jsonb_build_object('ok', false, 'error', 'Geçersiz oda numarası.');
  end if;

  if exists (
    select 1 from public.reservations r
    where r.room_id = v_room_id
      and r.status not in ('cancelled', 'checked_out')
      and r.check_in < p_check_out
      and r.check_out > p_check_in
  ) then
    return jsonb_build_object('ok', false, 'error', 'Seçilen tarihlerde oda dolu.');
  end if;

  v_server_total := public.calc_stay_price(v_room_id, p_check_in, p_check_out);
  v_total := greatest(0, coalesce(p_total_amount, 0));
  if v_server_total > 0 and v_total < round(v_server_total * 0.95) then
    v_total := v_server_total;
  end if;

  v_code := 'WEB-' || to_char(p_check_in, 'YYYYMMDD') || '-R' || p_room_number || '-' || floor(100 + random() * 899)::int;

  insert into public.reservations (
    reservation_code, room_id, check_in, check_out, channel,
    guest_count, guest_paid_total, currency, paid_amount,
    payment_status, payment_collector, status, notes, raw_excel_text,
    wa_confirm_status, wa_confirm_deadline
  ) values (
    v_code, v_room_id, p_check_in, p_check_out, 'direct',
    greatest(1, least(8, coalesce(p_guest_count, 2))), v_total, 'TRY', 0,
    'unpaid', 'hotel_cash', 'confirmed',
    concat('Direkt Web Rezervasyonu • Tel: ', coalesce(p_guest_phone, '—'), ' • ', left(coalesce(p_notes, ''), 300)),
    upper(left(coalesce(p_guest_name, 'Web Misafiri'), 80)) || E'\nWEB',
    'pending', now() + interval '2 hours'
  ) returning id into v_res_id;

  v_name := coalesce(nullif(trim(left(p_guest_name, 80)), ''), 'Web Misafiri');
  insert into public.reservation_guests (reservation_id, is_primary_guest, first_name, last_name, full_name, phone)
  values (
    v_res_id, true,
    split_part(v_name, ' ', 1),
    nullif(regexp_replace(v_name, '^\S+\s*', ''), ''),
    v_name,
    nullif(trim(left(p_guest_phone, 30)), '')
  );

  -- WhatsApp onay mesajı (bot automation_logs 'wa_outbox' kuyruğunu gönderir)
  insert into public.automation_logs (job_name, status, details)
  values ('wa_outbox', 'pending', jsonb_build_object(
    'phone', v_phone,
    'source', 'web_confirm',
    'reservation_code', v_code,
    'message', concat(
      '🌿 *MODA SUITE HOTEL*', E'\n',
      '_Kadıköy · Moda_', E'\n\n',
      'Merhaba ', split_part(v_name, ' ', 1), ',', E'\n',
      'talebinizi aldık, odanızı sizin için ayırdık ✨', E'\n\n',
      '┈┈┈┈┈┈┈┈┈┈┈┈┈┈', E'\n',
      '🛏️ *', coalesce(v_room_name, 'Oda ' || p_room_number), '*', E'\n',
      '📅 ', to_char(p_check_in, 'DD.MM.YYYY'), '  →  ', to_char(p_check_out, 'DD.MM.YYYY'), ' · ', (p_check_out - p_check_in), ' gece', E'\n',
      '💳 Toplam: *', trim(to_char(v_total, 'FM999G999G990')), ' ₺*  _(KDV ve konaklama vergisi dahil)_', E'\n',
      '🔖 ', v_code, E'\n',
      '┈┈┈┈┈┈┈┈┈┈┈┈┈┈', E'\n\n',
      '✅ Onaylamak için bu mesaja *EVET* yazmanız yeterli.', E'\n',
      '⏳ _2 saat içinde onay gelmezse oda otomatik olarak serbest kalır._', E'\n\n',
      'Sizi ağırlamak için sabırsızlanıyoruz 🤍', E'\n',
      '_Moda Suite Hotel_'
    )
  ));

  return jsonb_build_object('ok', true, 'reservation_code', v_code, 'id', v_res_id, 'total', v_total);
end;
$function$;
