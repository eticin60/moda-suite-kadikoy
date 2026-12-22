-- 042: Personel PIN'lerini şifreli sakla (22.12.2026).
-- PIN'ler artık düz metin değil: HMAC-SHA256(pin, gizli anahtar). Gizli anahtar private şemada,
-- anon/authenticated okuyamaz. Veritabanı tablosu sızsa bile PIN'ler okunamaz.
-- Panelden PIN yazma/değiştirme aynen çalışır: tetikleyici yeni PIN'i otomatik şifreler.
-- PIN kontrol eden fonksiyonların canlı tanımları alınıp yalnız karşılaştırma satırı değiştirilir.
-- Tekrar çalıştırılabilir. Veri silmez.

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.app_secrets (
  name TEXT PRIMARY KEY,
  value BYTEA NOT NULL
);
REVOKE ALL ON private.app_secrets FROM PUBLIC, anon, authenticated;
INSERT INTO private.app_secrets (name, value)
VALUES ('pin_pepper', extensions.gen_random_bytes(32))
ON CONFLICT (name) DO NOTHING;

-- Düz PIN -> saklanan biçim ("h1$" + hex)
CREATE OR REPLACE FUNCTION public.pin_hash(p_pin TEXT)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT 'h1$' || encode(extensions.hmac(convert_to(TRIM(COALESCE(p_pin, '')), 'UTF8'),
    (SELECT value FROM private.app_secrets WHERE name = 'pin_pepper'), 'sha256'), 'hex')
$$;
REVOKE ALL ON FUNCTION public.pin_hash(TEXT) FROM PUBLIC, anon, authenticated;

-- Saklanan değer girilen PIN ile eşleşiyor mu (geçiş sırasında eski düz değerleri de kabul eder)
CREATE OR REPLACE FUNCTION public.pin_matches(p_stored TEXT, p_input TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN p_stored IS NULL OR TRIM(COALESCE(p_input, '')) = '' THEN FALSE
    WHEN p_stored LIKE 'h1$%' THEN p_stored = public.pin_hash(p_input)
    ELSE p_stored = TRIM(p_input)
  END
$$;
REVOKE ALL ON FUNCTION public.pin_matches(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Yeni / değişen PIN'i yazarken otomatik şifrele
CREATE OR REPLACE FUNCTION public.staff_pin_hash_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.pin_code IS NOT NULL AND NEW.pin_code NOT LIKE 'h1$%' THEN
    IF TRIM(NEW.pin_code) !~ '^[0-9]{4,8}$' THEN
      RAISE EXCEPTION 'PIN 4-8 haneli rakam olmalı.';
    END IF;
    NEW.pin_code := public.pin_hash(NEW.pin_code);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_staff_pin_hash ON public.staff_members;
CREATE TRIGGER trg_staff_pin_hash BEFORE INSERT OR UPDATE OF pin_code ON public.staff_members
  FOR EACH ROW EXECUTE FUNCTION public.staff_pin_hash_trigger();

-- PIN karşılaştıran fonksiyonları güncelle
DO $$
DECLARE
  r RECORD;
  v_def TEXT;
  v_new TEXT;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prokind = 'f'
       AND p.proname IN ('pin_guard', 'staff_pin_login', 'list_staff_directory', 'delete_staff_message',
                         'portal_get_workspace_data', 'portal_perform_action', 'send_staff_message',
                         'list_staff_messages')
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_new := v_def;
    v_new := regexp_replace(v_new, '\m((?:sm\.)?)pin_code\s*=\s*TRIM\(\s*COALESCE\(\s*p_pin_code\s*,\s*''''\s*\)\s*\)',
                            'public.pin_matches(\1pin_code, p_pin_code)', 'gi');
    v_new := regexp_replace(v_new, '\m((?:sm\.)?)pin_code\s*=\s*TRIM\(\s*p_pin_code\s*\)',
                            'public.pin_matches(\1pin_code, p_pin_code)', 'gi');
    v_new := regexp_replace(v_new, 'v_staff\.pin_code\s+IS\s+DISTINCT\s+FROM\s+TRIM\(\s*COALESCE\(\s*p_pin_code\s*,\s*''''\s*\)\s*\)',
                            'NOT public.pin_matches(v_staff.pin_code, p_pin_code)', 'gi');
    IF v_new = v_def THEN
      RAISE EXCEPTION 'PIN karşılaştırması bulunamadı: %', r.proname;
    END IF;
    IF v_new ~* '[^_.a-z]pin_code\s*(=|IS DISTINCT)' THEN
      RAISE EXCEPTION 'Değiştirilmemiş PIN karşılaştırması kaldı: %', r.proname;
    END IF;
    EXECUTE v_new;
  END LOOP;
END $$;

-- Mevcut düz PIN'leri şifrele (tetikleyici yapar)
UPDATE public.staff_members SET pin_code = pin_code WHERE pin_code IS NOT NULL AND pin_code NOT LIKE 'h1$%';
