-- 015: Arka Bahce Kafe ayri Giris Yap (cafe_customer_login) ve Kayit Ol (cafe_customer_register) RPC'leri
-- Supabase SQL Editor'de 1 kez calistirin.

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
    RAISE EXCEPTION 'Kayıt bulunamadı. Lütfen "Kayıt Ol" sekmesinden ücretsiz Arka Bahçe üyesi olun.';
  END IF;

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

CREATE OR REPLACE FUNCTION public.cafe_customer_register(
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
  v_cust RECORD;
BEGIN
  IF LENGTH(v_clean_phone) < 10 OR TRIM(COALESCE(p_full_name, '')) = '' OR v_clean_email = '' THEN
    RAISE EXCEPTION 'Ad Soyad, geçerli telefon (en az 10 hane) ve e-posta zorunludur.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.cafe_customers WHERE phone = v_clean_phone) THEN
    RAISE EXCEPTION 'Bu telefon numarası zaten kayıtlı. Lütfen "Giriş Yap" sekmesinden giriş yapın.';
  END IF;

  INSERT INTO public.cafe_customers (full_name, phone, email)
  VALUES (TRIM(p_full_name), v_clean_phone, v_clean_email)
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

REVOKE ALL ON FUNCTION public.cafe_customer_login(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cafe_customer_login(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.cafe_customer_register(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cafe_customer_register(TEXT, TEXT, TEXT) TO anon, authenticated;
