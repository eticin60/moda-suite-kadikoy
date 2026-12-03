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
    RAISE EXCEPTION 'Hatalı şifre. Otel misafiri standart şifresi: modasuite';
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
    RAISE EXCEPTION 'Aktif konaklama bulunamadı. Çıkış yaptıysanız erişiminiz otomatik olarak kapatılmıştır.';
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
    RAISE EXCEPTION 'Ad Soyad, geçerli telefon ve e-posta zorunludur.';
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
  VALUES (p_staff_id, COALESCE(p_staff_code, 'ADMIN'), COALESCE(p_staff_name, 'Yönetici'), COALESCE(p_staff_role, 'patron'), p_action_type, p_target_ref, p_details);
END;
$$;

REVOKE ALL ON FUNCTION public.log_staff_action(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_staff_action(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
