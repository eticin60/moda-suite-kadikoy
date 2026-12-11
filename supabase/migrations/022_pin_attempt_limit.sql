-- 022: Personel PIN deneme sınırı (11.12.2026). Tekrar çalıştırılabilir, veri silmez.
-- Aynı personel koduna 15 dakikada 8 hatalı PIN → 15 dk kilit. Doğru PIN kullanan personel fark görmez.
-- Hatalı denemeler "sequence" üzerinde tutulur: hata sonrası işlem geri alınsa bile sayaç kalıcıdır.
-- PIN kontrol eden 7 fonksiyonun canlı tanımları alınıp başlarına tek satır eklendi (gövdeler değişmedi).

CREATE OR REPLACE FUNCTION public.pin_guard_seq_name(p_staff_id UUID)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$ SELECT 'pin_guard_' || REPLACE(p_staff_id::TEXT, '-', '_') $$;

-- Mevcut personel için sayaçlar
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM public.staff_members LOOP
    EXECUTE format('CREATE SEQUENCE IF NOT EXISTS public.%I MINVALUE 0 START 0', public.pin_guard_seq_name(r.id));
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM PUBLIC, anon, authenticated', public.pin_guard_seq_name(r.id));
  END LOOP;
END $$;

-- Yeni eklenen personel için otomatik sayaç
CREATE OR REPLACE FUNCTION public.pin_guard_on_staff_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  EXECUTE format('CREATE SEQUENCE IF NOT EXISTS public.%I MINVALUE 0 START 0', public.pin_guard_seq_name(NEW.id));
  EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM PUBLIC, anon, authenticated', public.pin_guard_seq_name(NEW.id));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_pin_guard_on_staff_insert ON public.staff_members;
CREATE TRIGGER trg_pin_guard_on_staff_insert AFTER INSERT ON public.staff_members
  FOR EACH ROW EXECUTE FUNCTION public.pin_guard_on_staff_insert();

CREATE OR REPLACE FUNCTION public.pin_guard(p_staff_code TEXT, p_pin_code TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff RECORD;
  v_seq TEXT;
  v_reg BIGINT;
  v_bucket BIGINT := FLOOR(EXTRACT(EPOCH FROM clock_timestamp()) / 900);
  v_cnt BIGINT := 0;
BEGIN
  SELECT id, pin_code INTO v_staff
    FROM public.staff_members
   WHERE UPPER(staff_code) = UPPER(TRIM(COALESCE(p_staff_code, '')))
     AND active = TRUE
   LIMIT 1;

  IF v_staff.id IS NULL THEN
    PERFORM pg_sleep(0.5);
    RAISE EXCEPTION 'Geçersiz Çalışan Kodu veya PIN.';
  END IF;

  v_seq := public.pin_guard_seq_name(v_staff.id);
  IF to_regclass('public.' || v_seq) IS NULL THEN
    RETURN; -- sayaç yoksa eski davranış (fonksiyonun kendi kontrolü devam eder)
  END IF;

  EXECUTE format('SELECT last_value FROM public.%I', v_seq) INTO v_reg;
  IF v_reg / 1000 = v_bucket THEN v_cnt := v_reg % 1000; END IF;

  IF v_cnt >= 8 THEN
    RAISE EXCEPTION 'Çok fazla hatalı PIN denemesi. Güvenlik için 15 dakika bekleyin.';
  END IF;

  IF v_staff.pin_code IS DISTINCT FROM TRIM(COALESCE(p_pin_code, '')) THEN
    PERFORM setval('public.' || v_seq, v_bucket * 1000 + v_cnt + 1, true); -- geri alınmaz
    PERFORM pg_sleep(0.5);
    RAISE EXCEPTION 'Geçersiz Çalışan Kodu veya PIN.';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.pin_guard(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Patron için: kilidi elle açma (SQL Editor): SELECT public.pin_guard_reset('KOD');
CREATE OR REPLACE FUNCTION public.pin_guard_reset(p_staff_code TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  SELECT id INTO v_id FROM public.staff_members WHERE UPPER(staff_code) = UPPER(TRIM(p_staff_code)) LIMIT 1;
  IF v_id IS NULL THEN RETURN 'bulunamadı'; END IF;
  PERFORM setval('public.' || public.pin_guard_seq_name(v_id), 0, true);
  RETURN 'kilit açıldı';
END $$;
REVOKE ALL ON FUNCTION public.pin_guard_reset(TEXT) FROM PUBLIC, anon, authenticated;

-- ===== PIN kontrol eden fonksiyonlar (canlı tanım + deneme sınırı) =====
-- staff_pin_login(p_staff_code text, p_pin_code text, p_expected_role text)
CREATE OR REPLACE FUNCTION public.staff_pin_login(p_staff_code text, p_pin_code text, p_expected_role text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_staff RECORD;
BEGIN
  PERFORM public.pin_guard(p_staff_code, p_pin_code); -- 022: deneme sınırı
  SELECT * INTO v_staff
    FROM public.staff_members
   WHERE UPPER(staff_code) = UPPER(TRIM(COALESCE(p_staff_code, '')))
     AND pin_code = TRIM(COALESCE(p_pin_code, ''))
     AND active = TRUE
   LIMIT 1;

  IF v_staff.id IS NULL THEN
    RAISE EXCEPTION 'Geçersiz Çalışan Kodu veya PIN.';
  END IF;

  IF p_expected_role IS NOT NULL AND v_staff.role <> p_expected_role AND v_staff.role <> 'patron' THEN
    RAISE EXCEPTION 'Bu departman ekranına giriş yetkiniz yok.';
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'id', v_staff.id,
    'staff_code', v_staff.staff_code,
    'full_name', v_staff.full_name,
    'role', v_staff.role
  );
END;
$function$;

-- list_staff_directory(p_staff_code text, p_pin_code text)
CREATE OR REPLACE FUNCTION public.list_staff_directory(p_staff_code text, p_pin_code text)
 RETURNS TABLE(id uuid, staff_code text, full_name text, role text, active boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.pin_guard(p_staff_code, p_pin_code); -- 022: deneme sınırı
  IF NOT EXISTS (
    SELECT 1 FROM public.staff_members sm
    WHERE UPPER(sm.staff_code) = UPPER(TRIM(p_staff_code))
      AND sm.pin_code = TRIM(p_pin_code)
      AND sm.active = TRUE
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT sm.id, sm.staff_code, sm.full_name, sm.role, sm.active
  FROM public.staff_members sm
  WHERE sm.active = TRUE
  ORDER BY sm.staff_code;
END;
$function$;

-- portal_get_workspace_data(p_staff_code text, p_pin_code text)
CREATE OR REPLACE FUNCTION public.portal_get_workspace_data(p_staff_code text, p_pin_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_staff public.staff_members%ROWTYPE;
BEGIN
  PERFORM public.pin_guard(p_staff_code, p_pin_code); -- 022: deneme sınırı
  SELECT * INTO v_staff
  FROM public.staff_members
  WHERE UPPER(staff_code) = UPPER(TRIM(p_staff_code))
    AND pin_code = TRIM(p_pin_code)
    AND active = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Yetkisiz personel');
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'rooms', COALESCE((SELECT jsonb_agg(r ORDER BY r.id) FROM public.rooms r), '[]'::jsonb),
    'reservations', COALESCE((
      SELECT jsonb_agg(
        to_jsonb(res) || jsonb_build_object(
          'rooms', jsonb_build_object('room_number', rm.room_number, 'name', rm.name),
          'reservation_guests', COALESCE((
            SELECT jsonb_agg(to_jsonb(rg)) FROM public.reservation_guests rg WHERE rg.reservation_id = res.id
          ), '[]'::jsonb)
        )
        ORDER BY res.check_in DESC
      )
      FROM public.reservations res
      LEFT JOIN public.rooms rm ON rm.id = res.room_id
      WHERE res.check_in >= '2026-12-01'
    ), '[]'::jsonb),
    'guests', COALESCE((
      SELECT jsonb_agg(
        to_jsonb(g) || jsonb_build_object(
          'reservations', (
            SELECT jsonb_build_object(
              'reservation_code', res.reservation_code,
              'check_in', res.check_in,
              'check_out', res.check_out,
              'room_id', res.room_id,
              'rooms', jsonb_build_object('room_number', rm.room_number)
            )
            FROM public.reservations res
            LEFT JOIN public.rooms rm ON rm.id = res.room_id
            WHERE res.id = g.reservation_id
          )
        )
        ORDER BY g.created_at DESC
      )
      FROM (SELECT * FROM public.reservation_guests ORDER BY created_at DESC LIMIT 500) g
    ), '[]'::jsonb),
    'orders', COALESCE((
      SELECT jsonb_agg(
        to_jsonb(o) || jsonb_build_object(
          'folio_order_items', COALESCE((
            SELECT jsonb_agg(to_jsonb(oi)) FROM public.folio_order_items oi WHERE oi.order_id = o.id
          ), '[]'::jsonb)
        )
        ORDER BY o.created_at DESC
      )
      FROM (SELECT * FROM public.folio_orders ORDER BY created_at DESC LIMIT 60) o
    ), '[]'::jsonb),
    'hk_logs', COALESCE((SELECT jsonb_agg(h ORDER BY h.created_at DESC) FROM (SELECT * FROM public.housekeeping_logs ORDER BY created_at DESC LIMIT 25) h), '[]'::jsonb),
    'menu_items', COALESCE((SELECT jsonb_agg(m ORDER BY m.category) FROM public.cafe_menu_items m), '[]'::jsonb)
  );
END;
$function$;

-- portal_perform_action(p_staff_code text, p_pin_code text, p_action text, p_payload jsonb)
CREATE OR REPLACE FUNCTION public.portal_perform_action(p_staff_code text, p_pin_code text, p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_staff public.staff_members%ROWTYPE;
  v_res_id UUID;
  v_room_id INTEGER;
  v_guest_id UUID;
  v_order_id UUID;
  v_ledger_id UUID;
  v_amount NUMERIC;
  v_new_paid NUMERIC;
  v_total NUMERIC;
  v_guest JSONB;
  v_new_res_id UUID;
  v_res_code TEXT;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  PERFORM public.pin_guard(p_staff_code, p_pin_code); -- 022: deneme sınırı
  SELECT * INTO v_staff
  FROM public.staff_members
  WHERE UPPER(staff_code) = UPPER(TRIM(p_staff_code))
    AND pin_code = TRIM(p_pin_code)
    AND active = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Geçersiz personel ID veya PIN');
  END IF;

  -- A) Temizlik / Oda durumu
  IF p_action = 'hk_status' THEN
    IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception', 'housekeeping', 'kitchen') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Bu işlem için yetkiniz yok');
    END IF;
    v_room_id := (p_payload->>'room_id')::INTEGER;
    UPDATE public.rooms
    SET housekeeping_status = p_payload->>'status',
        last_cleaned_at = CASE WHEN (p_payload->>'status') = 'clean' THEN v_now ELSE last_cleaned_at END
    WHERE id = v_room_id;

    INSERT INTO public.housekeeping_logs (room_id, status, staff_name, note) VALUES (v_room_id, p_payload->>'status', COALESCE(v_staff.full_name, 'Personel'), NULLIF(TRIM(COALESCE(p_payload->>'note', '')), ''));
    INSERT INTO public.staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)
    VALUES (v_staff.id, v_staff.staff_code, v_staff.full_name, v_staff.role, 'HOUSEKEEPING', 'Oda ' || v_room_id, 'Durum: ' || COALESCE(p_payload->>'status', ''));
    RETURN jsonb_build_object('ok', true);
  END IF;

  -- B) Mutfak KDS siparis durumu
  IF p_action = 'order_status' THEN
    IF v_staff.role NOT IN ('patron', 'developer', 'reception', 'kitchen') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Bu işlem için yetkiniz yok');
    END IF;
    v_order_id := (p_payload->>'order_id')::UUID;
    UPDATE public.folio_orders SET status = p_payload->>'status' WHERE id = v_order_id;
    INSERT INTO public.staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)
    VALUES (v_staff.id, v_staff.staff_code, v_staff.full_name, v_staff.role, 'MUTFAK_KDS', v_order_id::TEXT, 'Sipariş: ' || COALESCE(p_payload->>'status', ''));
    RETURN jsonb_build_object('ok', true);
  END IF;

  -- C) Rezervasyon durum degisikligi (Check-in / Check-out / Musait / Iptal)
  IF p_action = 'res_status' THEN
    IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Bu işlem için yetkiniz yok');
    END IF;
    v_res_id := (p_payload->>'reservation_id')::UUID;
    UPDATE public.reservations
    SET status = p_payload->>'status',
        check_out = COALESCE(NULLIF(p_payload->>'check_out', '')::DATE, check_out),
        check_out_time = COALESCE(NULLIF(p_payload->>'check_out_time', ''), check_out_time)
    WHERE id = v_res_id
    RETURNING room_id, reservation_code INTO v_room_id, v_res_code;

    IF (p_payload->>'status') = 'checked_out' AND v_room_id IS NOT NULL THEN
      UPDATE public.rooms
      SET housekeeping_status = CASE WHEN COALESCE((p_payload->>'mark_clean')::BOOLEAN, false) THEN 'clean' ELSE 'dirty' END,
          last_cleaned_at = CASE WHEN COALESCE((p_payload->>'mark_clean')::BOOLEAN, false) THEN v_now ELSE last_cleaned_at END
      WHERE id = v_room_id;
    END IF;

    INSERT INTO public.staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)
    VALUES (v_staff.id, v_staff.staff_code, v_staff.full_name, v_staff.role, 'REZERVASYON_DURUM', v_res_code, 'Yeni durum: ' || COALESCE(p_payload->>'status', ''));
    RETURN jsonb_build_object('ok', true);
  END IF;

  -- D) Kalan bakiye tahsilat / odeme alma
  IF p_action IN ('collect_balance', 'collect_payment') THEN
    IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Bu işlem için yetkiniz yok');
    END IF;
    v_res_id := (p_payload->>'reservation_id')::UUID;
    v_amount := COALESCE((p_payload->>'amount')::NUMERIC, 0);
    SELECT paid_amount, remaining_balance, reservation_code, room_id INTO v_new_paid, v_total, v_res_code, v_room_id
    FROM public.reservations WHERE id = v_res_id FOR UPDATE;
    IF v_res_code IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Rezervasyon bulunamadı');
    END IF;
    IF v_amount <= 0 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Tahsilat tutarı 0''dan büyük olmalı');
    END IF;
    IF v_amount > COALESCE(v_total, 0) + 0.5 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Tutar kalan borçtan fazla (kalan: ' || COALESCE(v_total, 0) || '). Kapora/ön ödeme zaten düşülmüş olabilir; fiyat eksikse önce fiyatı girin.');
    END IF;

    v_new_paid := COALESCE(v_new_paid, 0) + v_amount;
    UPDATE public.reservations
    SET paid_amount = v_new_paid,
        payment_status = CASE WHEN v_new_paid >= COALESCE(v_total, 0) AND COALESCE(v_total, 0) > 0 THEN 'paid' WHEN v_new_paid > 0 THEN 'partial' ELSE 'unpaid' END
    WHERE id = v_res_id;

    IF v_amount > 0 THEN
      INSERT INTO public.finance_ledger (entry_date, entry_type, category, payment_method, amount, description)
      VALUES (
        (NOW() AT TIME ZONE 'Europe/Istanbul')::date,
        'gelir',
        COALESCE(NULLIF(p_payload->>'category', ''), 'konaklama'),
        COALESCE(NULLIF(p_payload->>'payment_method', ''), 'Nakit [TRY]'),
        v_amount,
        COALESCE(NULLIF(p_payload->>'description', ''), 'Oda ' || COALESCE(v_room_id::TEXT, '') || ' Tahsilat (' || COALESCE(v_res_code, '') || ')')
      );
    END IF;

    INSERT INTO public.staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)
    VALUES (v_staff.id, v_staff.staff_code, v_staff.full_name, v_staff.role, 'TAHSILAT', v_res_code, 'Tutar: ' || v_amount);
    RETURN jsonb_build_object('ok', true);
  END IF;

  -- E) KBS bildirildi isaretleme
  IF p_action = 'kbs_mark' THEN
    IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Bu işlem için yetkiniz yok');
    END IF;
    v_guest_id := (p_payload->>'guest_id')::UUID;
    UPDATE public.reservation_guests
    SET kbs_reported = COALESCE((p_payload->>'kbs_reported')::BOOLEAN, true),
        kbs_reported_at = CASE WHEN COALESCE((p_payload->>'kbs_reported')::BOOLEAN, true) THEN v_now ELSE NULL END
    WHERE id = v_guest_id;

    INSERT INTO public.staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)
    VALUES (v_staff.id, v_staff.staff_code, v_staff.full_name, v_staff.role, 'KBS_BILDIRIM', 'Misafir #' || v_guest_id::TEXT, 'KBS: ' || COALESCE(p_payload->>'kbs_reported', 'true'));
    RETURN jsonb_build_object('ok', true);
  END IF;

  -- F) Yeni rezervasyon olusturma
  IF p_action = 'create_reservation' THEN
    IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Rezervasyon oluşturma yetkiniz yok');
    END IF;

    v_res_code := COALESCE(NULLIF(p_payload->>'reservation_code', ''), 'MS-' || to_char((NOW() AT TIME ZONE 'Europe/Istanbul')::date, 'YYYYMMDD') || '-R' || COALESCE(p_payload->>'room_id', '1') || '-' || floor(100 + random()*899)::INT);
    v_total := COALESCE((p_payload->>'guest_paid_total')::NUMERIC, 0);
    v_amount := COALESCE((p_payload->>'paid_amount')::NUMERIC, 0);

    INSERT INTO public.reservations (
      reservation_code, room_id, check_in, check_out, channel,
      guest_count, guest_paid_total, currency, platform_commission, net_payout_to_hotel,
      paid_amount, payment_status, payment_collector, payment_breakdown, status, notes
    )
    VALUES (
      v_res_code,
      (p_payload->>'room_id')::INTEGER,
      (p_payload->>'check_in')::DATE,
      (p_payload->>'check_out')::DATE,
      COALESCE(NULLIF(p_payload->>'channel', ''), 'direct'),
      GREATEST(1, COALESCE((p_payload->>'guest_count')::INT, 1)),
      v_total,
      COALESCE(NULLIF(p_payload->>'currency', ''), 'TRY'),
      COALESCE((p_payload->>'platform_commission')::NUMERIC, 0),
      GREATEST(0, v_total - COALESCE((p_payload->>'platform_commission')::NUMERIC, 0)),
      v_amount,
      CASE WHEN v_amount >= v_total AND v_total > 0 THEN 'paid' WHEN v_amount > 0 THEN 'partial' ELSE 'unpaid' END,
      COALESCE(NULLIF(p_payload->>'payment_collector', ''), 'hotel_cash'),
      COALESCE(p_payload->'payment_breakdown', '{}'::jsonb),
      COALESCE(NULLIF(p_payload->>'status', ''), 'confirmed'),
      NULLIF(p_payload->>'notes', '')
    )
    RETURNING id INTO v_new_res_id;

    IF jsonb_typeof(p_payload->'guests') = 'array' THEN
      FOR v_guest IN SELECT * FROM jsonb_array_elements(p_payload->'guests')
      LOOP
        INSERT INTO public.reservation_guests (
          reservation_id, is_primary_guest, first_name, last_name, full_name,
          id_type, id_number, nationality, birth_date, phone, gender, id_document_path
        )
        VALUES (
          v_new_res_id,
          COALESCE((v_guest->>'is_primary_guest')::BOOLEAN, false),
          COALESCE(NULLIF(v_guest->>'first_name', ''), 'Misafir'),
          NULLIF(v_guest->>'last_name', ''),
          COALESCE(NULLIF(v_guest->>'full_name', ''), 'Misafir'),
          COALESCE(NULLIF(v_guest->>'id_type', ''), 'TC_KIMLIK'),
          NULLIF(v_guest->>'id_number', ''),
          COALESCE(NULLIF(v_guest->>'nationality', ''), 'TÜRKİYE'),
          NULLIF(v_guest->>'birth_date', '')::DATE,
          NULLIF(v_guest->>'phone', ''),
          COALESCE(NULLIF(v_guest->>'gender', ''), 'belirtilmedi'),
          NULLIF(v_guest->>'id_document_path', '')
        );
      END LOOP;
    END IF;

    IF v_amount > 0 THEN
      INSERT INTO public.finance_ledger (entry_date, entry_type, category, payment_method, amount, description)
      VALUES (
        COALESCE(NULLIF(p_payload->>'payment_date', '')::DATE, (NOW() AT TIME ZONE 'Europe/Istanbul')::date),
        'gelir',
        'konaklama',
        COALESCE(NULLIF(p_payload->>'payment_method', ''), 'Nakit [TRY]'),
        v_amount,
        'Oda ' || COALESCE(p_payload->>'room_id', '') || ' Rezervasyon Peşinatı (' || v_res_code || ')'
      );
    END IF;

    INSERT INTO public.staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)
    VALUES (v_staff.id, v_staff.staff_code, v_staff.full_name, v_staff.role, 'REZERVASYON_OLUSTUR', v_res_code, 'Oda ' || COALESCE(p_payload->>'room_id', ''));

    RETURN jsonb_build_object('ok', true, 'reservation_id', v_new_res_id, 'reservation_code', v_res_code);
  END IF;

  -- G) Odaya ekstra ekleme
  IF p_action = 'add_extra' THEN
    IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Bu işlem için yetkiniz yok');
    END IF;
    v_res_id := (p_payload->>'reservation_id')::UUID;
    v_amount := COALESCE((p_payload->>'amount')::NUMERIC, 0);
    UPDATE public.reservations
    SET folio_extras_total = COALESCE(folio_extras_total, 0) + v_amount,
        notes = TRIM(BOTH ' | ' FROM COALESCE(notes, '') || ' | +₺' || v_amount || ' ' || COALESCE(NULLIF(p_payload->>'label', ''), 'Ekstra'))
    WHERE id = v_res_id
    RETURNING reservation_code INTO v_res_code;

    INSERT INTO public.staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)
    VALUES (v_staff.id, v_staff.staff_code, v_staff.full_name, v_staff.role, 'ODA_EKSTRA', v_res_code, '+₺' || v_amount || ' ' || COALESCE(p_payload->>'label', ''));
    RETURN jsonb_build_object('ok', true);
  END IF;

  -- H) Rezervasyon detay guncelleme
  IF p_action = 'update_res_details' THEN
    IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Bu işlem için yetkiniz yok');
    END IF;
    v_res_id := (p_payload->>'reservation_id')::UUID;
    UPDATE public.reservations
    SET guest_paid_total = COALESCE((p_payload->>'guest_paid_total')::NUMERIC, guest_paid_total),
        folio_extras_total = COALESCE((p_payload->>'folio_extras_total')::NUMERIC, folio_extras_total),
        late_checkout_fee = COALESCE((p_payload->>'late_checkout_fee')::NUMERIC, late_checkout_fee),
        guest_count = COALESCE((p_payload->>'guest_count')::INTEGER, guest_count),
        paid_amount = COALESCE((p_payload->>'paid_amount')::NUMERIC, paid_amount),
        currency = COALESCE(NULLIF(p_payload->>'currency', ''), currency),
        channel = COALESCE(NULLIF(p_payload->>'channel', ''), channel),
        payment_collector = COALESCE(NULLIF(p_payload->>'payment_collector', ''), payment_collector),
        notes = CASE WHEN p_payload ? 'notes' THEN NULLIF(p_payload->>'notes', '') ELSE notes END,
        room_id = COALESCE((p_payload->>'room_id')::INTEGER, room_id),
        check_in = COALESCE(NULLIF(p_payload->>'check_in', '')::DATE, check_in),
        check_out = COALESCE(NULLIF(p_payload->>'check_out', '')::DATE, check_out),
        check_in_time = COALESCE(NULLIF(p_payload->>'check_in_time', ''), check_in_time),
        check_out_time = COALESCE(NULLIF(p_payload->>'check_out_time', ''), check_out_time),
        payment_breakdown = CASE WHEN p_payload ? 'payment_breakdown' THEN p_payload->'payment_breakdown' ELSE payment_breakdown END
    WHERE id = v_res_id
    RETURNING reservation_code INTO v_res_code;

    INSERT INTO public.staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)
    VALUES (v_staff.id, v_staff.staff_code, v_staff.full_name, v_staff.role, 'REZERVASYON_GUNCELLE', v_res_code, 'Detay güncellendi');
    RETURN jsonb_build_object('ok', true);
  END IF;

  -- I) Misafir ekleme / guncelleme / silme
  IF p_action = 'add_guest' THEN
    IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Bu işlem için yetkiniz yok');
    END IF;
    INSERT INTO public.reservation_guests (
      reservation_id, is_primary_guest, first_name, last_name, full_name,
      id_type, id_number, nationality, birth_date, phone, gender, id_document_path
    )
    VALUES (
      (p_payload->>'reservation_id')::UUID,
      COALESCE((p_payload->>'is_primary_guest')::BOOLEAN, false),
      COALESCE(NULLIF(p_payload->>'first_name', ''), 'Misafir'),
      NULLIF(p_payload->>'last_name', ''),
      COALESCE(NULLIF(p_payload->>'full_name', ''), 'Misafir'),
      COALESCE(NULLIF(p_payload->>'id_type', ''), 'TC_KIMLIK'),
      NULLIF(p_payload->>'id_number', ''),
      COALESCE(NULLIF(p_payload->>'nationality', ''), 'TÜRKİYE'),
      NULLIF(p_payload->>'birth_date', '')::DATE,
      NULLIF(p_payload->>'phone', ''),
      COALESCE(NULLIF(p_payload->>'gender', ''), 'belirtilmedi'),
      NULLIF(p_payload->>'id_document_path', '')
    );
    RETURN jsonb_build_object('ok', true);
  END IF;

  IF p_action = 'update_guest' THEN
    IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Bu işlem için yetkiniz yok');
    END IF;
    v_guest_id := (p_payload->>'guest_id')::UUID;
    UPDATE public.reservation_guests
    SET first_name = COALESCE(NULLIF(p_payload->>'first_name', ''), first_name),
        last_name = CASE WHEN p_payload ? 'last_name' THEN NULLIF(p_payload->>'last_name', '') ELSE last_name END,
        full_name = COALESCE(NULLIF(p_payload->>'full_name', ''), full_name),
        id_type = COALESCE(NULLIF(p_payload->>'id_type', ''), id_type),
        id_number = CASE WHEN p_payload ? 'id_number' THEN NULLIF(p_payload->>'id_number', '') ELSE id_number END,
        nationality = COALESCE(NULLIF(p_payload->>'nationality', ''), nationality),
        vehicle_plate = CASE WHEN p_payload ? 'vehicle_plate' THEN NULLIF(p_payload->>'vehicle_plate', '') ELSE vehicle_plate END,
        phone = CASE WHEN p_payload ? 'phone' THEN NULLIF(p_payload->>'phone', '') ELSE phone END,
        gender = COALESCE(NULLIF(p_payload->>'gender', ''), gender),
        birth_date = CASE WHEN p_payload ? 'birth_date' THEN NULLIF(p_payload->>'birth_date', '')::DATE ELSE birth_date END,
        id_document_path = COALESCE(NULLIF(p_payload->>'id_document_path', ''), id_document_path)
    WHERE id = v_guest_id;
    RETURN jsonb_build_object('ok', true);
  END IF;

  IF p_action = 'delete_guest' THEN
    IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Bu işlem için yetkiniz yok');
    END IF;
    DELETE FROM public.reservation_guests WHERE id = (p_payload->>'guest_id')::UUID;
    RETURN jsonb_build_object('ok', true);
  END IF;

  -- J) Kasa islemleri (Yalnizca Patron / Developer)
  IF p_action IN ('ledger_add', 'ledger_update', 'ledger_delete') THEN
    IF p_action = 'ledger_add' THEN
      IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception') THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Kasa gelir kaydı yetkiniz yok');
      END IF;
    ELSIF v_staff.role NOT IN ('patron', 'developer') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Kasa düzenleme/silme yalnızca Patron yetkisiyle yapılabilir');
    END IF;
    IF p_action = 'ledger_add' THEN
      INSERT INTO public.finance_ledger (entry_date, entry_type, category, payment_method, amount, description)
      VALUES (
        COALESCE(NULLIF(p_payload->>'entry_date', '')::DATE, (NOW() AT TIME ZONE 'Europe/Istanbul')::date),
        p_payload->>'entry_type',
        COALESCE(NULLIF(p_payload->>'category', ''), 'genel'),
        COALESCE(NULLIF(p_payload->>'payment_method', ''), 'Nakit'),
        (p_payload->>'amount')::NUMERIC,
        p_payload->>'description'
      );
    ELSIF p_action = 'ledger_update' THEN
      v_ledger_id := (p_payload->>'id')::UUID;
      UPDATE public.finance_ledger
      SET entry_date = COALESCE(NULLIF(p_payload->>'entry_date', '')::DATE, entry_date),
          category = COALESCE(NULLIF(p_payload->>'category', ''), category),
          amount = COALESCE((p_payload->>'amount')::NUMERIC, amount),
          payment_method = COALESCE(NULLIF(p_payload->>'payment_method', ''), payment_method),
          description = COALESCE(p_payload->>'description', description)
      WHERE id = v_ledger_id;
    ELSIF p_action = 'ledger_delete' THEN
      DELETE FROM public.finance_ledger WHERE id = (p_payload->>'id')::UUID;
    END IF;
    RETURN jsonb_build_object('ok', true);
  END IF;

  RETURN jsonb_build_object('ok', false, 'error', 'Bilinmeyen işlem: ' || COALESCE(p_action, ''));
END;
$function$;

-- send_staff_message(p_staff_code text, p_pin_code text, p_target_type text, p_target_dept text, p_target_staff_code text, p_message text)
CREATE OR REPLACE FUNCTION public.send_staff_message(p_staff_code text, p_pin_code text, p_target_type text, p_target_dept text DEFAULT NULL::text, p_target_staff_code text DEFAULT NULL::text, p_message text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_staff public.staff_members%ROWTYPE;
  v_msg_id UUID;
BEGIN
  PERFORM public.pin_guard(p_staff_code, p_pin_code); -- 022: deneme sınırı
  IF TRIM(COALESCE(p_message, '')) = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Mesaj boş olamaz');
  END IF;

  SELECT * INTO v_staff
  FROM public.staff_members
  WHERE UPPER(staff_code) = UPPER(TRIM(p_staff_code))
    AND pin_code = TRIM(p_pin_code)
    AND active = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Geçersiz personel ID veya PIN');
  END IF;

  INSERT INTO public.staff_messages (
    sender_code, sender_name, sender_role, target_type, target_dept, target_staff_code, message
  )
  VALUES (
    v_staff.staff_code,
    v_staff.full_name,
    v_staff.role,
    CASE WHEN p_target_type = 'direct' THEN 'direct' ELSE 'department' END,
    NULLIF(TRIM(COALESCE(p_target_dept, '')), ''),
    NULLIF(UPPER(TRIM(COALESCE(p_target_staff_code, ''))), ''),
    TRIM(p_message)
  )
  RETURNING id INTO v_msg_id;

  RETURN jsonb_build_object('ok', true, 'id', v_msg_id);
END;
$function$;

-- list_staff_messages(p_staff_code text, p_pin_code text)
CREATE OR REPLACE FUNCTION public.list_staff_messages(p_staff_code text, p_pin_code text)
 RETURNS SETOF staff_messages
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_staff public.staff_members%ROWTYPE;
BEGIN
  PERFORM public.pin_guard(p_staff_code, p_pin_code); -- 022: deneme sınırı
  SELECT * INTO v_staff
  FROM public.staff_members
  WHERE UPPER(staff_code) = UPPER(TRIM(p_staff_code))
    AND pin_code = TRIM(p_pin_code)
    AND active = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT * FROM public.staff_messages sm
  WHERE v_staff.role IN ('patron', 'admin')
     OR sm.target_type = 'department'
     OR (
       sm.target_type = 'direct'
       AND (
         UPPER(COALESCE(sm.sender_code, '')) = UPPER(v_staff.staff_code)
         OR UPPER(COALESCE(sm.target_staff_code, '')) = UPPER(v_staff.staff_code)
       )
     )
  ORDER BY sm.created_at DESC
  LIMIT 80;
END;
$function$;

-- delete_staff_message(p_staff_code text, p_pin_code text, p_message_id uuid)
CREATE OR REPLACE FUNCTION public.delete_staff_message(p_staff_code text, p_pin_code text, p_message_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_staff public.staff_members%ROWTYPE;
BEGIN
  PERFORM public.pin_guard(p_staff_code, p_pin_code); -- 022: deneme sınırı
  SELECT * INTO v_staff
  FROM public.staff_members
  WHERE UPPER(staff_code) = UPPER(TRIM(p_staff_code))
    AND pin_code = TRIM(p_pin_code)
    AND active = TRUE
  LIMIT 1;

  IF NOT FOUND OR v_staff.role NOT IN ('patron', 'admin') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Yalnızca Patron / Admin mesaj silebilir');
  END IF;

  DELETE FROM public.staff_messages WHERE id = p_message_id;
  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- Kontrol: 7 satır dönmeli
SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.prosrc LIKE '%pin_guard(p_staff_code, p_pin_code)%';
