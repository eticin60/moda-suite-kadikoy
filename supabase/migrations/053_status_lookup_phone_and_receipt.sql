-- 053: Rezervasyon sorgu ekranı: telefon yazım farkı ve dekont durumu
-- Sorun: 0532..., 532... ve +90 532... aynı numara olduğu halde birebir karşılaştırma "bulunamadı" diyordu.
-- Çözüm: son 10 hane karşılaştırılır (kod + telefon ikisi de hâlâ zorunlu). Yüklenen son dekontun ve WhatsApp onayının durumu da döner.
-- Tekrar çalıştırılabilir. Tablo değiştirmez.
create or replace function public.lookup_reservation_status(p_code text, p_phone text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_phone text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  v_attempts int;
  v_receipt text;
  rec record;
begin
  if length(v_code) < 5 or length(v_phone) < 10 then
    return jsonb_build_object('ok', false, 'error', 'Rezervasyon kodu ve telefon numarası gerekli.');
  end if;
  -- Kaba kuvvet denemesine karşı: aynı kod için saatte 20 deneme
  select count(*) into v_attempts from public.automation_logs
   where job_name = 'reservation_lookup' and details->>'code' = v_code and created_at > now() - interval '1 hour';
  if v_attempts >= 20 then
    return jsonb_build_object('ok', false, 'error', 'Çok fazla deneme yapıldı, bir süre sonra tekrar deneyin.');
  end if;
  insert into public.automation_logs (job_name, status, details)
    values ('reservation_lookup', 'attempt', jsonb_build_object('code', v_code));

  select r.id, r.reservation_code, r.status, r.check_in, r.check_out, r.guest_count,
         r.guest_paid_total, r.paid_amount, r.payment_status, r.deposit_status, r.deposit_due_at,
         r.wa_confirm_status, r.wa_confirm_deadline,
         rm.name as room_name
    into rec
    from public.reservations r
    left join public.rooms rm on rm.id = r.room_id
    join public.reservation_guests g on g.reservation_id = r.id and g.is_primary_guest
   where upper(r.reservation_code) = v_code
     and right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 10) = v_phone
   limit 1;

  if rec.reservation_code is null then
    return jsonb_build_object('ok', false, 'error', 'Rezervasyon bulunamadı. Kod ve telefon numarasını kontrol edin.');
  end if;

  select n.status into v_receipt from public.payment_notices n
   where n.reservation_id = rec.id or upper(coalesce(n.reservation_code, '')) = v_code
   order by n.created_at desc limit 1;

  return jsonb_build_object(
    'ok', true,
    'kod', rec.reservation_code, 'durum', rec.status,
    'oda', rec.room_name, 'giris', rec.check_in, 'cikis', rec.check_out, 'kisi', rec.guest_count,
    'toplam_tutar', rec.guest_paid_total, 'odenen', rec.paid_amount, 'odeme_durumu', rec.payment_status,
    'kapora_durumu', rec.deposit_status, 'kapora_son_tarih', rec.deposit_due_at,
    'wa_onay', rec.wa_confirm_status, 'wa_son_tarih', rec.wa_confirm_deadline,
    'dekont', v_receipt
  );
end $$;
revoke all on function public.lookup_reservation_status(text, text) from public;
grant execute on function public.lookup_reservation_status(text, text) to anon, authenticated;

-- Dekont yükleyen misafirin ön rezervasyonu, WhatsApp onayı gelmedi diye otomatik iptal edilmesin.
-- Kontrol bekleyen ya da onaylanmış dekont varsa iptal atlanır; reddedilen dekont korumaz.
create or replace function public.wa_expire_web_reservations()
returns jsonb language plpgsql security definer set search_path to 'public' as $$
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
       and not exists (
         select 1 from public.payment_notices n
          where n.reservation_id = r.id and n.status in ('pending', 'approved'))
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
$$;
