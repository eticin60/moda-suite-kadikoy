-- 044: Web rezervasyon WhatsApp onayı (26.12.2026).
-- Site rezervasyonu önce "onay bekliyor" (wa_confirm_status='pending', 2 saat) olur; misafire WhatsApp'tan "EVET yazın" mesajı gider.
-- EVET gelirse 'confirmed', 2 saatte gelmezse rezervasyon 'cancelled' olur ve oda serbest kalır (sahte numarayla oda kilitleme biter).
-- Supabase SQL Editor'de manuel çalıştırılır. Panel etkilenmez: status alanı değişmez, yalnızca iptalde 'cancelled' olur.
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS wa_confirm_status text;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS wa_confirm_deadline timestamptz;
CREATE INDEX IF NOT EXISTS idx_reservations_wa_confirm_pending ON public.reservations (wa_confirm_deadline) WHERE wa_confirm_status = 'pending';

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
  if p_check_in < (now() at time zone 'Europe/Istanbul')::date then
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
      'Merhaba ', split_part(v_name, ' ', 1), ', Moda Suite Hotel rezervasyon talebinizi aldık 🌿', E'\n\n',
      'Rezervasyon kodu: ', v_code, E'\n',
      'Giriş: ', to_char(p_check_in, 'DD.MM.YYYY'), ' • Çıkış: ', to_char(p_check_out, 'DD.MM.YYYY'), E'\n\n',
      'Rezervasyonunuzu onaylamak için bu mesaja *EVET* yazmanız yeterli ✅', E'\n',
      '2 saat içinde onay gelmezse oda otomatik olarak serbest bırakılır.'
    )
  ));

  return jsonb_build_object('ok', true, 'reservation_code', v_code, 'id', v_res_id, 'total', v_total);
end;
$function$;

-- Bot (service role) EVET geldiğinde çağırır: numaraya ait bekleyen web rezervasyonlarını onaylar.
CREATE OR REPLACE FUNCTION public.wa_confirm_web_reservations(p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
declare
  v_digits text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  v_codes text[];
begin
  if length(v_digits) < 10 then
    return jsonb_build_object('ok', false, 'count', 0);
  end if;
  with upd as (
    update public.reservations r
       set wa_confirm_status = 'confirmed'
     where r.wa_confirm_status = 'pending'
       and r.status = 'confirmed'
       and r.wa_confirm_deadline > now()
       and exists (
         select 1 from public.reservation_guests g
          where g.reservation_id = r.id
            and right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 10) = v_digits)
    returning r.reservation_code
  )
  select array_agg(reservation_code) into v_codes from upd;
  return jsonb_build_object('ok', true, 'count', coalesce(array_length(v_codes, 1), 0), 'codes', coalesce(to_jsonb(v_codes), '[]'::jsonb));
end;
$fn$;
REVOKE ALL ON FUNCTION public.wa_confirm_web_reservations(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_confirm_web_reservations(text) TO service_role;

-- Bot dakikada bir çağırır: süresi dolan onaysız web rezervasyonlarını iptal eder (oda serbest kalır) ve misafire bildirir.
CREATE OR REPLACE FUNCTION public.wa_expire_web_reservations()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
declare
  v_n int := 0;
  rec record;
begin
  for rec in
    select r.id, r.reservation_code, r.check_in,
           (select regexp_replace(coalesce(g.phone, ''), '\D', '', 'g') from public.reservation_guests g
             where g.reservation_id = r.id and g.is_primary_guest limit 1) as phone
      from public.reservations r
     where r.wa_confirm_status = 'pending'
       and r.wa_confirm_deadline <= now()
       and r.status = 'confirmed'
     for update skip locked
  loop
    update public.reservations
       set status = 'cancelled', wa_confirm_status = 'expired',
           notes = concat(coalesce(notes, ''), ' • WhatsApp onayı gelmedi, otomatik iptal')
     where id = rec.id;
    if length(coalesce(rec.phone, '')) >= 10 then
      insert into public.automation_logs (job_name, status, details)
      values ('wa_outbox', 'pending', jsonb_build_object(
        'phone', rec.phone, 'source', 'web_confirm_expired', 'reservation_code', rec.reservation_code,
        'message', concat('Rezervasyon talebiniz (', rec.reservation_code, ') onay gelmediği için iptal edildi ve oda serbest bırakıldı. Hâlâ konaklamak isterseniz modasuitehotel.com üzerinden veya buradan yazarak yeniden talep oluşturabilirsiniz 🌿')
      ));
    end if;
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'expired', v_n);
end;
$fn$;
REVOKE ALL ON FUNCTION public.wa_expire_web_reservations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_expire_web_reservations() TO service_role;
