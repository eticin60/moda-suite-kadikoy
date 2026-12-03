-- 004: Self Check-in RPC (KVKK uyumlu) + iCal / KBS / Kamera RLS Politikalari

CREATE OR REPLACE FUNCTION public.submit_self_checkin(
  p_reservation_code TEXT DEFAULT NULL,
  p_room_number INTEGER DEFAULT NULL,
  p_full_name TEXT DEFAULT '',
  p_id_type TEXT DEFAULT 'TC_KIMLIK',
  p_id_number TEXT DEFAULT '',
  p_nationality TEXT DEFAULT 'TR',
  p_phone TEXT DEFAULT NULL,
  p_birth_date DATE DEFAULT NULL,
  p_gender TEXT DEFAULT 'belirtilmedi'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res RECORD;
  v_first TEXT;
  v_last TEXT;
  v_gender TEXT;
  v_id_type TEXT;
  v_guest_id UUID;
BEGIN
  IF TRIM(COALESCE(p_full_name, '')) = '' OR TRIM(COALESCE(p_id_number, '')) = '' THEN
    RAISE EXCEPTION 'Ad Soyad ve Kimlik/Pasaport numarasi zorunludur.';
  END IF;

  IF TRIM(COALESCE(p_reservation_code, '')) <> '' THEN
    SELECT r.id, r.reservation_code, r.check_in, r.check_out, r.status, rm.room_number
      INTO v_res
      FROM public.reservations r
      JOIN public.rooms rm ON rm.id = r.room_id
     WHERE UPPER(r.reservation_code) = UPPER(TRIM(p_reservation_code))
       AND r.status NOT IN ('cancelled', 'no_show')
     LIMIT 1;
  ELSIF p_room_number IS NOT NULL THEN
    SELECT r.id, r.reservation_code, r.check_in, r.check_out, r.status, rm.room_number
      INTO v_res
      FROM public.reservations r
      JOIN public.rooms rm ON rm.id = r.room_id
     WHERE rm.room_number = p_room_number
       AND r.check_in <= CURRENT_DATE
       AND r.check_out >= CURRENT_DATE
       AND r.status NOT IN ('cancelled', 'no_show')
     ORDER BY r.check_in DESC
     LIMIT 1;
  END IF;

  IF v_res.id IS NULL THEN
    RAISE EXCEPTION 'Eslesen aktif rezervasyon bulunamadi. Lutfen rezervasyon kodunuzu kontrol edin.';
  END IF;

  v_first := SPLIT_PART(TRIM(p_full_name), ' ', 1);
  v_last := NULLIF(TRIM(SUBSTRING(TRIM(p_full_name) FROM LENGTH(v_first) + 2)), '');
  v_gender := CASE
    WHEN p_gender IN ('erkek', 'kadin', 'diger', 'belirtilmedi') THEN p_gender
    ELSE 'belirtilmedi'
  END;
  v_id_type := CASE
    WHEN p_id_type IN ('TC_KIMLIK', 'PASAPORT', 'EHLIYET') THEN p_id_type
    ELSE 'TC_KIMLIK'
  END;

  INSERT INTO public.reservation_guests (
    reservation_id, is_primary_guest, first_name, last_name, full_name,
    gender, birth_date, nationality, id_type, id_number, phone, kbs_reported
  ) VALUES (
    v_res.id, FALSE, v_first, v_last, TRIM(p_full_name),
    v_gender, p_birth_date, UPPER(COALESCE(NULLIF(TRIM(p_nationality), ''), 'TR')),
    v_id_type, TRIM(p_id_number), NULLIF(TRIM(COALESCE(p_phone, '')), ''), FALSE
  )
  RETURNING id INTO v_guest_id;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'guest_id', v_guest_id,
    'reservation_code', v_res.reservation_code,
    'room_number', v_res.room_number,
    'check_in', v_res.check_in,
    'check_out', v_res.check_out
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_self_checkin(TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_self_checkin(TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT) TO anon, authenticated;

-- Yonetim (authenticated) icin tam erisim politikalari
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'ical_feeds', 'cameras', 'reservation_guests', 'reservations',
    'rooms', 'social_posts_queue', 'finance_ledger', 'folio_orders',
    'housekeeping_logs', 'cafe_inventory', 'automation_logs'
  ] LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = tbl) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('DROP POLICY IF EXISTS auth_all_%I ON public.%I', tbl, tbl);
      EXECUTE format('CREATE POLICY auth_all_%I ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)', tbl, tbl);
    END IF;
  END LOOP;
END $$;
