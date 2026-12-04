-- ============================================================================
-- TEK SEFERDE SUPABASE SQL EDITOR'DE CALISTIRILACAK TAM YETKI & PMS PAKETI
-- (009 + 010 + 011 Birlesik: Patron PIN nurcan01, Resepsiyon, Mutfak, Temizlik)
-- Tum ID tipleri gercek semaya (rooms.id=INTEGER, digerleri=UUID) birebir uyumludur.
-- ============================================================================

-- 1) 009: Emniyet KBS kolonlari
ALTER TABLE public.reservation_guests
  ADD COLUMN IF NOT EXISTS vehicle_plate TEXT,
  ADD COLUMN IF NOT EXISTS arrival_at TIMESTAMPTZ DEFAULT NOW();

-- 2) 010: staff_action_logs.staff_role NOT NULL hatasi cozumu
ALTER TABLE public.staff_action_logs
  ALTER COLUMN staff_role SET DEFAULT 'staff';

UPDATE public.staff_action_logs
SET staff_role = 'staff'
WHERE staff_role IS NULL;

-- 3) Personel rolleri genisletme
ALTER TABLE public.staff_members
  DROP CONSTRAINT IF EXISTS staff_members_role_check;

ALTER TABLE public.staff_members
  ADD CONSTRAINT staff_members_role_check
  CHECK (role IN ('patron', 'developer', 'technical', 'reception', 'kitchen', 'housekeeping'));

-- 4) Tum PIN'li personel (nurcan01 Patron, Resepsiyon, Mutfak, Temizlik) icin tam yetkili RPC
CREATE OR REPLACE FUNCTION public.portal_perform_action(
  p_staff_code TEXT,
  p_pin_code TEXT,
  p_action TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
    IF v_staff.role NOT IN ('patron', 'developer', 'technical', 'reception', 'housekeeping') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Bu işlem için yetkiniz yok');
    END IF;
    v_room_id := (p_payload->>'room_id')::INTEGER;
    UPDATE public.rooms
    SET housekeeping_status = p_payload->>'status',
        last_cleaned_at = CASE WHEN (p_payload->>'status') = 'clean' THEN v_now ELSE last_cleaned_at END
    WHERE id = v_room_id;

    INSERT INTO public.housekeeping_logs (room_id, status) VALUES (v_room_id, p_payload->>'status');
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
    SELECT paid_amount, guest_paid_total, reservation_code, room_id INTO v_new_paid, v_total, v_res_code, v_room_id
    FROM public.reservations WHERE id = v_res_id;

    v_new_paid := COALESCE(v_new_paid, 0) + v_amount;
    UPDATE public.reservations
    SET paid_amount = v_new_paid,
        payment_status = CASE WHEN v_new_paid >= COALESCE(v_total, 0) AND COALESCE(v_total, 0) > 0 THEN 'paid' WHEN v_new_paid > 0 THEN 'partial' ELSE 'unpaid' END
    WHERE id = v_res_id;

    IF v_amount > 0 THEN
      INSERT INTO public.finance_ledger (entry_date, entry_type, category, payment_method, amount, description)
      VALUES (
        CURRENT_DATE,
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

    v_res_code := COALESCE(NULLIF(p_payload->>'reservation_code', ''), 'MS-' || to_char(CURRENT_DATE, 'YYYYMMDD') || '-R' || COALESCE(p_payload->>'room_id', '1') || '-' || floor(100 + random()*899)::INT);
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
        COALESCE(NULLIF(p_payload->>'payment_date', '')::DATE, CURRENT_DATE),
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
    IF v_staff.role NOT IN ('patron', 'developer') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Kasa işlemleri yalnızca Patron yetkisiyle yapılabilir');
    END IF;
    IF p_action = 'ledger_add' THEN
      INSERT INTO public.finance_ledger (entry_date, entry_type, category, payment_method, amount, description)
      VALUES (
        COALESCE(NULLIF(p_payload->>'entry_date', '')::DATE, CURRENT_DATE),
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
$$;

REVOKE ALL ON FUNCTION public.portal_perform_action(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_perform_action(TEXT, TEXT, TEXT, JSONB) TO anon, authenticated;
