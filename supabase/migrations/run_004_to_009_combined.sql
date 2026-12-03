-- === 004_checkin_and_ical_rls.sql ===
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


-- === 005_folio_and_inventory_triggers.sql ===
-- 005: Oda Folyosuna Otomatik Borc Ekleme & Kafe Stok Dusumu Triggerlari

CREATE OR REPLACE FUNCTION public.trg_post_order_to_folio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res_id UUID;
BEGIN
  IF NEW.posted_to_folio = TRUE AND NEW.room_id IS NOT NULL AND NEW.reservation_id IS NULL THEN
    SELECT id INTO v_res_id
      FROM public.reservations
     WHERE room_id = NEW.room_id
       AND check_in <= CURRENT_DATE
       AND check_out >= CURRENT_DATE
       AND status NOT IN ('cancelled', 'no_show')
     ORDER BY check_in DESC
     LIMIT 1;

    IF v_res_id IS NOT NULL THEN
      UPDATE public.reservations
         SET folio_extras_total = folio_extras_total + COALESCE(NEW.total_amount, 0),
             updated_at = NOW()
       WHERE id = v_res_id;

      UPDATE public.folio_orders
         SET reservation_id = v_res_id
       WHERE id = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS after_folio_order_insert ON public.folio_orders;
CREATE TRIGGER after_folio_order_insert
AFTER INSERT ON public.folio_orders
FOR EACH ROW EXECUTE FUNCTION public.trg_post_order_to_folio();

CREATE OR REPLACE FUNCTION public.trg_deduct_cafe_inventory()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv_id UUID;
BEGIN
  IF NEW.menu_item_id IS NOT NULL THEN
    SELECT inventory_id INTO v_inv_id
      FROM public.cafe_menu_items
     WHERE id = NEW.menu_item_id;

    IF v_inv_id IS NOT NULL THEN
      UPDATE public.cafe_inventory
         SET quantity = GREATEST(0, quantity - COALESCE(NEW.quantity, 1)),
             updated_at = NOW()
       WHERE id = v_inv_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS after_folio_order_item_insert ON public.folio_order_items;
CREATE TRIGGER after_folio_order_item_insert
AFTER INSERT ON public.folio_order_items
FOR EACH ROW EXECUTE FUNCTION public.trg_deduct_cafe_inventory();


-- === 006_kvkk_storage_and_checkout.sql ===
-- 006: KVKK Sifreli Kimlik Storage (id_documents) + Otomatik Temizlik + Online Odeme Kolonlari

INSERT INTO storage.buckets (id, name, public)
VALUES ('id_documents', 'id_documents', FALSE)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS auth_read_id_docs ON storage.objects;
CREATE POLICY auth_read_id_docs ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'id_documents');

DROP POLICY IF EXISTS anon_insert_id_docs ON storage.objects;
CREATE POLICY anon_insert_id_docs ON storage.objects
FOR INSERT TO anon, authenticated
WITH CHECK (bucket_id = 'id_documents');

ALTER TABLE public.reservation_guests
  ADD COLUMN IF NOT EXISTS id_document_path TEXT,
  ADD COLUMN IF NOT EXISTS kvkk_delete_after DATE DEFAULT (CURRENT_DATE + INTERVAL '30 days')::DATE;

CREATE OR REPLACE FUNCTION public.cleanup_expired_kvkk_ids()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.reservation_guests
     SET id_document_path = NULL
   WHERE kvkk_delete_after <= CURRENT_DATE
     AND id_document_path IS NOT NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;


-- === 007_digital_accounts.sql ===
-- 007: Oda TV / Mi Stick / Netflix / Prime Dijital Hesap Kasasi

CREATE TABLE IF NOT EXISTS public.hotel_digital_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_name TEXT NOT NULL,
  account_email TEXT NOT NULL,
  account_secret TEXT NOT NULL,
  share_with_checked_in BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.hotel_digital_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS auth_all_digital_accounts ON public.hotel_digital_accounts;
CREATE POLICY auth_all_digital_accounts ON public.hotel_digital_accounts
FOR ALL TO authenticated
USING (true)
WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.get_guest_digital_amenities(p_reservation_code TEXT)
RETURNS TABLE (
  service_name TEXT,
  account_email TEXT,
  account_secret TEXT,
  notes TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.reservations
     WHERE UPPER(reservation_code) = UPPER(TRIM(COALESCE(p_reservation_code, '')))
       AND status NOT IN ('cancelled', 'no_show')
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT h.service_name, h.account_email, h.account_secret, h.notes
    FROM public.hotel_digital_accounts h
   WHERE h.share_with_checked_in = TRUE
   ORDER BY h.service_name;
END;
$$;

REVOKE ALL ON FUNCTION public.get_guest_digital_amenities(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_guest_digital_amenities(TEXT) TO anon, authenticated;


-- === 008_auth_roles_and_staff_audit.sql ===
-- 008: Otel & Kafe Musteri Girisleri + Calisan ID/PIN + Islem Denetim Loglari

-- 1. Kafe Musterileri (Telefon + Ad Soyad + E-posta ile kayit/giris)
CREATE TABLE IF NOT EXISTS public.cafe_customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  loyalty_points INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Calisanlar (Resepsiyon, Mutfak, Hizmetli, Patron)
CREATE TABLE IF NOT EXISTS public.staff_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('patron', 'reception', 'kitchen', 'housekeeping')),
  pin_code TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Calisan Islem Loglari (Hangi calisan ne yapti?)
CREATE TABLE IF NOT EXISTS public.staff_action_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id UUID REFERENCES public.staff_members(id) ON DELETE SET NULL,
  staff_code TEXT NOT NULL,
  staff_name TEXT NOT NULL,
  staff_role TEXT NOT NULL,
  action_type TEXT NOT NULL,
  target_ref TEXT,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.cafe_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_action_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS auth_all_cafe_customers ON public.cafe_customers;
CREATE POLICY auth_all_cafe_customers ON public.cafe_customers FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS auth_all_staff_members ON public.staff_members;
CREATE POLICY auth_all_staff_members ON public.staff_members FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS auth_all_staff_action_logs ON public.staff_action_logs;
CREATE POLICY auth_all_staff_action_logs ON public.staff_action_logs FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 4. Otel Musterisi Giris RPC (TC / Pasaport + Standart Sifre: 'modasuite', cikis yapilinca otomatik iptal)
CREATE OR REPLACE FUNCTION public.hotel_guest_login(
  p_id_number TEXT,
  p_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec RECORD;
BEGIN
  IF TRIM(COALESCE(p_password, '')) <> 'modasuite' THEN
    RAISE EXCEPTION 'HatalÄ± ÅŸifre. Otel misafiri standart ÅŸifresi: modasuite';
  END IF;

  SELECT g.id AS guest_id, g.full_name, g.id_type, g.id_number, g.nationality,
         r.id AS reservation_id, r.reservation_code, r.check_in, r.check_out, r.status,
         rm.room_number, rm.name AS room_name
    INTO v_rec
    FROM public.reservation_guests g
    JOIN public.reservations r ON r.id = g.reservation_id
    JOIN public.rooms rm ON rm.id = r.room_id
   WHERE UPPER(TRIM(COALESCE(g.id_number, ''))) = UPPER(TRIM(COALESCE(p_id_number, '')))
     AND r.status NOT IN ('checked_out', 'cancelled', 'no_show')
     AND r.check_out >= CURRENT_DATE
   ORDER BY r.check_in DESC
   LIMIT 1;

  IF v_rec.guest_id IS NULL THEN
    RAISE EXCEPTION 'Aktif konaklama bulunamadÄ±. Ã‡Ä±kÄ±ÅŸ yaptÄ±ysanÄ±z eriÅŸiminiz otomatik olarak kapatÄ±lmÄ±ÅŸtÄ±r.';
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'guest_type', 'hotel',
    'guest_id', v_rec.guest_id,
    'full_name', v_rec.full_name,
    'id_type', v_rec.id_type,
    'nationality', v_rec.nationality,
    'reservation_code', v_rec.reservation_code,
    'room_number', v_rec.room_number,
    'room_name', v_rec.room_name,
    'check_in', v_rec.check_in,
    'check_out', v_rec.check_out
  );
END;
$$;

REVOKE ALL ON FUNCTION public.hotel_guest_login(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.hotel_guest_login(TEXT, TEXT) TO anon, authenticated;

-- 5. Kafe Musterisi Kayit / Giris RPC (Telefon + Ad Soyad + E-posta)
CREATE OR REPLACE FUNCTION public.cafe_customer_auth(
  p_full_name TEXT,
  p_phone TEXT,
  p_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_phone TEXT;
  v_cust RECORD;
BEGIN
  v_clean_phone := REGEXP_REPLACE(COALESCE(p_phone, ''), '\D', '', 'g');
  IF LENGTH(v_clean_phone) < 10 OR TRIM(COALESCE(p_full_name, '')) = '' OR TRIM(COALESCE(p_email, '')) = '' THEN
    RAISE EXCEPTION 'Ad Soyad, geÃ§erli telefon ve e-posta zorunludur.';
  END IF;

  INSERT INTO public.cafe_customers (full_name, phone, email)
  VALUES (TRIM(p_full_name), v_clean_phone, LOWER(TRIM(p_email)))
  ON CONFLICT (phone) DO UPDATE
    SET full_name = EXCLUDED.full_name,
        email = EXCLUDED.email
  RETURNING * INTO v_cust;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'guest_type', 'cafe',
    'customer_id', v_cust.id,
    'full_name', v_cust.full_name,
    'phone', v_cust.phone,
    'email', v_cust.email,
    'loyalty_points', v_cust.loyalty_points
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cafe_customer_auth(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cafe_customer_auth(TEXT, TEXT, TEXT) TO anon, authenticated;

-- 6. Calisan Departman Girisi & Islem Kaydi RPC (Resepsiyon / Mutfak / Hizmetli)
CREATE OR REPLACE FUNCTION public.staff_pin_login(
  p_staff_code TEXT,
  p_pin_code TEXT,
  p_expected_role TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff RECORD;
BEGIN
  SELECT * INTO v_staff
    FROM public.staff_members
   WHERE UPPER(staff_code) = UPPER(TRIM(COALESCE(p_staff_code, '')))
     AND pin_code = TRIM(COALESCE(p_pin_code, ''))
     AND active = TRUE
   LIMIT 1;

  IF v_staff.id IS NULL THEN
    RAISE EXCEPTION 'GeÃ§ersiz Ã‡alÄ±ÅŸan Kodu veya PIN.';
  END IF;

  IF p_expected_role IS NOT NULL AND v_staff.role <> p_expected_role AND v_staff.role <> 'patron' THEN
    RAISE EXCEPTION 'Bu departman ekranÄ±na giriÅŸ yetkiniz yok.';
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'id', v_staff.id,
    'staff_code', v_staff.staff_code,
    'full_name', v_staff.full_name,
    'role', v_staff.role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.staff_pin_login(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.staff_pin_login(TEXT, TEXT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.log_staff_action(
  p_staff_id UUID,
  p_staff_code TEXT,
  p_staff_name TEXT,
  p_staff_role TEXT,
  p_action_type TEXT,
  p_target_ref TEXT DEFAULT NULL,
  p_details TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)
  VALUES (p_staff_id, COALESCE(p_staff_code, 'ADMIN'), COALESCE(p_staff_name, 'YÃ¶netici'), COALESCE(p_staff_role, 'patron'), p_action_type, p_target_ref, p_details);
END;
$$;

REVOKE ALL ON FUNCTION public.log_staff_action(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_staff_action(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;


-- === 009_kbs_exact_columns.sql ===
-- 009: Emniyet KBS Birebir Kolonlari (Arac Plaka + Gelis Tarih/Saati)

ALTER TABLE public.reservation_guests
  ADD COLUMN IF NOT EXISTS vehicle_plate TEXT,
  ADD COLUMN IF NOT EXISTS arrival_at TIMESTAMPTZ DEFAULT NOW();

