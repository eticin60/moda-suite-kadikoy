-- 019: Misafir portalı / WhatsApp oda müsaitliği (get_room_availability) çıkış yapmış konaklamayı hâlâ "dolu" sayıyordu.
-- Aynı gün çıkış yapılan oda portalda "Dolu" görünüyordu. Ana site (get_public_occupied_dates, 012) zaten doğru.
-- Fonksiyon metni yamalanır (014/018 ile aynı yöntem). Tekrar çalıştırılabilir.

DO $$
DECLARE fn_def TEXT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO fn_def
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'get_room_availability' LIMIT 1;

  IF fn_def IS NULL THEN
    RAISE EXCEPTION 'get_room_availability bulunamadı';
  END IF;

  IF position('''checked_out''' IN fn_def) = 0 THEN
    IF position('res.status NOT IN (''cancelled'', ''no_show'')' IN fn_def) = 0 THEN
      RAISE EXCEPTION 'Beklenen metin bulunamadı; değişiklik yapılmadı';
    END IF;
    fn_def := replace(fn_def, 'res.status NOT IN (''cancelled'', ''no_show'')', 'res.status NOT IN (''cancelled'', ''no_show'', ''checked_out'')');
    EXECUTE fn_def;
  END IF;
END $$;

-- Kontrol: true dönmeli
SELECT position('checked_out' IN pg_get_functiondef(p.oid)) > 0 AS cikis_yapan_bos_sayiliyor
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'get_room_availability';
