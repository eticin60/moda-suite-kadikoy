-- 018: (A) payment_status'u (ödenmedi / kısmi / ödendi) her kayıt/güncellemede tutarlardan OTOMATİK hesapla.
-- Sorun (08.12.2026): etiket kodda 13 ayrı yerde elle yazılıyordu; bazı tahsilat yolları hiç güncellemiyor,
-- bazıları tutara bakmadan "ödendi" yazıyordu. Örn. Oda 4/9 ₺1.800 tamamen ödenmiş ama "ödenmedi" görünüyordu.
-- Kural:
--   * 'ota_collected' ve 'refunded' elle verilen özel durumlardır → DOKUNULMAZ.
--   * Borç = TRY: konaklama + ekstralar + geç çıkış | EUR/USD: konaklama (012 ile aynı mantık).
--   * Ödenen >= borç (50 kuruş tolerans) → 'paid'; ödenen > 0 → 'partial'; aksi → 'unpaid'.
--   * Fiyat girilmemiş (borç = 0) ama ödeme alınmışsa → 'partial' (fiyat eksik uyarısı gibi davranır).
-- Eski kayıtlara dokunmaz; yalnızca bundan sonra değişen satırlarda çalışır (aşağıdaki tek düzeltme hariç).
-- Tekrar çalıştırılabilir.

CREATE OR REPLACE FUNCTION public.compute_payment_status()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_due NUMERIC;
  v_paid NUMERIC := COALESCE(NEW.paid_amount, 0);
BEGIN
  IF NEW.payment_status IN ('ota_collected', 'refunded') THEN
    RETURN NEW;
  END IF;

  IF NEW.currency IN ('EUR', 'USD') THEN
    v_due := COALESCE(NEW.guest_paid_total, 0);
  ELSE
    v_due := COALESCE(NEW.guest_paid_total, 0) + COALESCE(NEW.folio_extras_total, 0) + COALESCE(NEW.late_checkout_fee, 0);
  END IF;

  IF v_due <= 0 THEN
    IF v_paid > 0 THEN
      NEW.payment_status := 'partial';
    END IF;
  ELSIF v_paid >= v_due - 0.5 THEN
    NEW.payment_status := 'paid';
  ELSIF v_paid > 0 THEN
    NEW.payment_status := 'partial';
  ELSE
    NEW.payment_status := 'unpaid';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservations_payment_status ON public.reservations;
CREATE TRIGGER trg_reservations_payment_status
  BEFORE INSERT OR UPDATE OF guest_paid_total, folio_extras_total, late_checkout_fee, paid_amount, currency, payment_status
  ON public.reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.compute_payment_status();

-- ─────────────────────────────────────────────────────────────────────────────
-- B) "Şirket IBAN" / "Şahıs IBAN" seçenekleri panelde var ama veritabanı kuralı bunları reddediyordu
--    (kayıt "check constraint" hatasıyla kaydedilmiyordu). İzin verilen değerlere ekle.
DO $$
DECLARE c TEXT;
BEGIN
  FOR c IN
    SELECT con.conname FROM pg_constraint con
    WHERE con.conrelid = 'public.reservations'::regclass AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%payment_collector%'
  LOOP
    EXECUTE format('ALTER TABLE public.reservations DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE public.reservations ADD CONSTRAINT reservations_payment_collector_check
  CHECK (payment_collector IN ('hotel_cash','hotel_pos','hotel_iban','hotel_iban_gulex','hotel_iban_nurcan',
                               'airbnb_payout','expedia_payout','booking_payout','mixed','unpaid'));

-- ─────────────────────────────────────────────────────────────────────────────
-- C) Personel (PIN) tahsilatı: kalan borçtan FAZLA tutar, 0/eksi tutar ve aynı anda iki tahsilat engellenir;
--    kasa tarihi İstanbul saatine göre (gece 00–03 arası tahsilat bir önceki güne yazılmasın).
--    (08.12 olayı: ₺8.250 çekildi, kasaya ₺11.000 yazıldı.) 014 ile aynı yöntem: fonksiyon metni yamalanır.
DO $$
DECLARE
  fn_def TEXT;
  v_old TEXT := 'SELECT paid_amount, guest_paid_total, reservation_code, room_id INTO v_new_paid, v_total, v_res_code, v_room_id
    FROM public.reservations WHERE id = v_res_id;';
  v_new TEXT := 'SELECT paid_amount, remaining_balance, reservation_code, room_id INTO v_new_paid, v_total, v_res_code, v_room_id
    FROM public.reservations WHERE id = v_res_id FOR UPDATE;
    IF v_res_code IS NULL THEN
      RETURN jsonb_build_object(''ok'', false, ''error'', ''Rezervasyon bulunamadı'');
    END IF;
    IF v_amount <= 0 THEN
      RETURN jsonb_build_object(''ok'', false, ''error'', ''Tahsilat tutarı 0''''dan büyük olmalı'');
    END IF;
    IF v_amount > COALESCE(v_total, 0) + 0.5 THEN
      RETURN jsonb_build_object(''ok'', false, ''error'', ''Tutar kalan borçtan fazla (kalan: '' || COALESCE(v_total, 0) || ''). Kapora/ön ödeme zaten düşülmüş olabilir; fiyat eksikse önce fiyatı girin.'');
    END IF;';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO fn_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'portal_perform_action' LIMIT 1;

  IF fn_def IS NULL THEN
    RAISE EXCEPTION 'portal_perform_action bulunamadı';
  END IF;

  IF position('FOR UPDATE;' IN fn_def) = 0 THEN
    IF position(v_old IN fn_def) = 0 THEN
      RAISE EXCEPTION 'Tahsilat bloğu beklenen metinle eşleşmedi; değişiklik yapılmadı';
    END IF;
    fn_def := replace(fn_def, v_old, v_new);
  END IF;
  fn_def := replace(fn_def, 'CURRENT_DATE', '(NOW() AT TIME ZONE ''Europe/Istanbul'')::date');
  EXECUTE fn_def;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- D) PIN ile "Borç Almadan Sıfırla" geç çıkış ücretini silemiyordu; kişi taşımada kişi sayısı kaydedilmiyordu.
--    update_res_details artık late_checkout_fee ve guest_count alanlarını da yazar.
DO $$
DECLARE fn_def TEXT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO fn_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'portal_perform_action' LIMIT 1;
  IF position('late_checkout_fee = COALESCE' IN fn_def) = 0 THEN
    IF position('folio_extras_total = COALESCE((p_payload->>''folio_extras_total'')::NUMERIC, folio_extras_total),' IN fn_def) = 0 THEN
      RAISE EXCEPTION 'update_res_details bloğu beklenen metinle eşleşmedi; değişiklik yapılmadı';
    END IF;
    fn_def := replace(fn_def,
      'folio_extras_total = COALESCE((p_payload->>''folio_extras_total'')::NUMERIC, folio_extras_total),',
      'folio_extras_total = COALESCE((p_payload->>''folio_extras_total'')::NUMERIC, folio_extras_total),
        late_checkout_fee = COALESCE((p_payload->>''late_checkout_fee'')::NUMERIC, late_checkout_fee),
        guest_count = COALESCE((p_payload->>''guest_count'')::INTEGER, guest_count),');
    EXECUTE fn_def;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- E) Misafirin oda QR'ı ile kendi kendine girişi hep hata veriyordu (room_number metin, parametre sayı).
--    Ayrıca blokaj ve çıkış yapmış kayıtlara giriş yapılamasın.
DO $$
DECLARE fn_def TEXT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO fn_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'submit_self_checkin' LIMIT 1;
  IF fn_def IS NOT NULL THEN
    fn_def := replace(fn_def, 'WHERE rm.room_number = p_room_number
', 'WHERE rm.room_number = p_room_number::text
');
    fn_def := replace(fn_def, 'AND r.status NOT IN (''cancelled'', ''no_show'')', 'AND r.status IN (''confirmed'', ''checked_in'')');
    fn_def := replace(fn_def, 'CURRENT_DATE', '(NOW() AT TIME ZONE ''Europe/Istanbul'')::date');
    EXECUTE fn_def;
  END IF;
END $$;

-- Bugünkü 2 yanlış etiketi düzelt (Oda 4 R4-881, Oda 9 R9-699: ₺1.800 ödenmiş, "ödenmedi" görünüyor).
UPDATE public.reservations
SET payment_status = payment_status
WHERE reservation_code IN ('MS-20261208-R4-881', 'MS-20261208-R9-699');

-- Kontrol: 1 satır kural + 2 satır 'paid' + 'tahsilat_korumasi = true' dönmeli
SELECT tgname AS kurulan_kural FROM pg_trigger WHERE tgname = 'trg_reservations_payment_status';
SELECT reservation_code, paid_amount, guest_paid_total, payment_status
FROM public.reservations
WHERE reservation_code IN ('MS-20261208-R4-881', 'MS-20261208-R9-699');
SELECT position('FOR UPDATE;' IN pg_get_functiondef(p.oid)) > 0 AS tahsilat_korumasi
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'portal_perform_action';
