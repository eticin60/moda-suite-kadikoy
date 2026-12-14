-- 028: Güvenlik sıkılaştırma (14.12.2026)
-- 1) Web rezervasyonuna sınır: geçerli telefon zorunlu; aynı numara 24 saatte en fazla 3, site geneli saatte en fazla 12 web rezervasyonu.
--    (Sahte rezervasyonlarla odaların kilitlenmesini önler.)
-- 2) Dijital hesap bilgileri (TV platform hesapları): tahmin edilebilir WEB- kodlarında yalnızca resepsiyon "giriş yaptı" işaretledikten sonra gösterilir.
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
  if p_check_in < (now() at time zone 'Europe/Istanbul')::date - 1 then
    return jsonb_build_object('ok', false, 'error', 'Geçmiş tarihe rezervasyon yapılamaz.');
  end if;
  if p_check_out - p_check_in > 60 then
    return jsonb_build_object('ok', false, 'error', 'En fazla 60 gecelik rezervasyon yapılabilir.');
  end if;

  select id into v_room_id from public.rooms where room_number = p_room_number::text and active = true limit 1;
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
    payment_status, payment_collector, status, notes, raw_excel_text
  ) values (
    v_code, v_room_id, p_check_in, p_check_out, 'direct',
    greatest(1, least(8, coalesce(p_guest_count, 2))), v_total, 'TRY', 0,
    'unpaid', 'hotel_cash', 'confirmed',
    concat('Direkt Web Rezervasyonu • Tel: ', coalesce(p_guest_phone, '—'), ' • ', left(coalesce(p_notes, ''), 300)),
    upper(left(coalesce(p_guest_name, 'Web Misafiri'), 80)) || E'\nWEB'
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

  return jsonb_build_object('ok', true, 'reservation_code', v_code, 'id', v_res_id, 'total', v_total);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_guest_digital_amenities(p_reservation_code text)
 RETURNS TABLE(service_name text, account_email text, account_secret text, notes text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.reservations
     WHERE UPPER(reservation_code) = UPPER(TRIM(COALESCE(p_reservation_code, '')))
       AND (status = 'checked_in' OR (status = 'confirmed' AND reservation_code NOT ILIKE 'WEB-%'))
       AND check_in <= CURRENT_DATE
       AND check_out >= CURRENT_DATE
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT h.service_name, h.account_email, h.account_secret, h.notes
    FROM public.hotel_digital_accounts h
   WHERE h.share_with_checked_in = TRUE
   ORDER BY h.service_name;
END;
$function$;
