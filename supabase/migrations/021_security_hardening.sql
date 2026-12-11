-- 021: Güvenlik sıkılaştırma (11.12.2026 denetimi). Tekrar çalıştırılabilir. Veri silmez.
-- 1) Dışarıdan üye olmayı kapatır (yalnız @modasuitehotel.com adresleri hesap açabilir).
--    Sebep: tüm tablolarda "authenticated = tam yetki" kuralı var; Supabase'de kayıt açıktı.
-- 2) Otel misafiri girişi: herkese aynı "modasuite" şifresi yerine ODA NUMARASI.
-- 3) Dijital hesap (Netflix vb.) şifreleri yalnız konaklaması bugün süren rezervasyona gösterilir.
-- 4) Kafe girişi başkasının e-posta/telefonunu döndürmez; cafe_customer_auth başkasının adını değiştiremez.
-- 5) Yalnız servis anahtarının okuyabildiği fonksiyon-tanımı yardımcı görünümü (PIN sıkılaştırması için).

-- 1) Kayıt kilidi ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.block_public_signups()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF LOWER(COALESCE(NEW.email, '')) NOT LIKE '%@modasuitehotel.com' THEN
    RAISE EXCEPTION 'Yeni hesap açılışı kapalıdır.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_public_signups ON auth.users;
CREATE TRIGGER trg_block_public_signups
  BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.block_public_signups();

-- 2) Otel misafiri girişi: kimlik no + oda numarası --------------------------------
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
  v_pw TEXT := UPPER(TRIM(COALESCE(p_password, '')));
BEGIN
  SELECT g.id AS guest_id, g.full_name, g.id_type, g.id_number, g.nationality,
         r.id AS reservation_id, r.reservation_code, r.check_in, r.check_out, r.status,
         rm.room_number, rm.name AS room_name
    INTO v_rec
    FROM public.reservation_guests g
    JOIN public.reservations r ON r.id = g.reservation_id
    JOIN public.rooms rm ON rm.id = r.room_id
   WHERE UPPER(TRIM(COALESCE(g.id_number, ''))) = UPPER(TRIM(COALESCE(p_id_number, '')))
     AND COALESCE(TRIM(p_id_number), '') <> ''
     AND r.status NOT IN ('checked_out', 'cancelled', 'no_show')
     AND r.check_out >= CURRENT_DATE
     AND (v_pw = UPPER(TRIM(rm.room_number::TEXT)) OR v_pw = UPPER(TRIM(r.reservation_code)))
   ORDER BY r.check_in DESC
   LIMIT 1;

  IF v_rec.guest_id IS NULL THEN
    PERFORM pg_sleep(1);
    RAISE EXCEPTION 'Kimlik numarası veya oda numarası hatalı ya da aktif konaklama bulunamadı.';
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

-- 3) Dijital hesap şifreleri: yalnız bugün konaklaması süren rezervasyon ------------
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
       AND status IN ('confirmed', 'checked_in')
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
$$;
REVOKE ALL ON FUNCTION public.get_guest_digital_amenities(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_guest_digital_amenities(TEXT) TO anon, authenticated;

-- 4a) Kafe girişi: telefon/e-posta geri döndürülmez, ad kısaltılır ------------------
CREATE OR REPLACE FUNCTION public.cafe_customer_login(
  p_identifier TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw TEXT := TRIM(COALESCE(p_identifier, ''));
  v_clean_phone TEXT := REGEXP_REPLACE(v_raw, '\D', '', 'g');
  v_cust RECORD;
  v_first TEXT;
  v_last TEXT;
BEGIN
  IF v_raw = '' THEN
    RAISE EXCEPTION 'Lütfen kayıtlı telefon numaranızı veya e-posta adresinizi girin.';
  END IF;

  SELECT * INTO v_cust
  FROM public.cafe_customers
  WHERE (LENGTH(v_clean_phone) >= 10 AND phone = v_clean_phone)
     OR LOWER(TRIM(COALESCE(email, ''))) = LOWER(v_raw)
  LIMIT 1;

  IF v_cust.id IS NULL THEN
    PERFORM pg_sleep(0.5);
    RAISE EXCEPTION 'Kayıt bulunamadı. Lütfen "Kayıt Ol" sekmesinden ücretsiz Arka Bahçe üyesi olun.';
  END IF;

  v_first := SPLIT_PART(TRIM(v_cust.full_name), ' ', 1);
  v_last := REGEXP_REPLACE(TRIM(v_cust.full_name), '^\S+\s*', '');

  RETURN jsonb_build_object(
    'ok', TRUE,
    'guest_type', 'cafe',
    'customer_id', v_cust.id,
    'full_name', TRIM(v_first || CASE WHEN v_last <> '' THEN ' ' || LEFT(v_last, 1) || '.' ELSE '' END),
    'loyalty_points', v_cust.loyalty_points
  );
END;
$$;
REVOKE ALL ON FUNCTION public.cafe_customer_login(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cafe_customer_login(TEXT) TO anon, authenticated;

-- 4b) cafe_customer_auth: kayıtlı telefonda ad/e-posta DEĞİŞTİRMEZ -------------------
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
  v_clean_phone TEXT := REGEXP_REPLACE(COALESCE(p_phone, ''), '\D', '', 'g');
  v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_exists BOOLEAN;
BEGIN
  IF LENGTH(v_clean_phone) < 10 THEN
    RAISE EXCEPTION 'Geçerli bir telefon numarası girin (en az 10 hane).';
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.cafe_customers WHERE phone = v_clean_phone) INTO v_exists;
  IF v_exists THEN
    RETURN public.cafe_customer_login(v_clean_phone);
  END IF;

  IF TRIM(COALESCE(p_full_name, '')) = '' THEN
    RAISE EXCEPTION 'Ad Soyad zorunludur.';
  END IF;

  INSERT INTO public.cafe_customers (full_name, phone, email)
  VALUES (TRIM(p_full_name), v_clean_phone, NULLIF(v_clean_email, ''));

  RETURN public.cafe_customer_login(v_clean_phone);
END;
$$;
REVOKE ALL ON FUNCTION public.cafe_customer_auth(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cafe_customer_auth(TEXT, TEXT, TEXT) TO anon, authenticated;

-- 5) Fonksiyon tanımları (yalnız servis anahtarı; PIN deneme sınırı çalışması için) ---
CREATE OR REPLACE FUNCTION public.admin_function_defs()
RETURNS TABLE (fn_name TEXT, fn_args TEXT, fn_def TEXT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.proname::TEXT, pg_get_function_identity_arguments(p.oid)::TEXT, pg_get_functiondef(p.oid)::TEXT
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prokind = 'f';
$$;
REVOKE ALL ON FUNCTION public.admin_function_defs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_function_defs() TO service_role;

-- Kontrol: 2 satır dönmeli
SELECT tgname FROM pg_trigger WHERE tgname = 'trg_block_public_signups'
UNION ALL
SELECT proname FROM pg_proc WHERE proname = 'admin_function_defs';
