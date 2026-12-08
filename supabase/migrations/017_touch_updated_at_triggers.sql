-- 017: rooms ve reservations tablolarında updated_at'i her güncellemede otomatik yenile.
-- Sorun (08.12.2026): updated_at hiç değişmiyordu (oluşturma anında kalıyordu). Temizlik hatırlatıcısı
-- "7000 dk" gibi yanlış süreler gösteriyor, bot çıkış sonrası mesaj zamanlamasını kaçırıyordu.
-- Güvenli: yalnızca updated_at sütununu yazar; tekrar çalıştırılabilir (idempotent).

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rooms_touch_updated_at ON public.rooms;
CREATE TRIGGER trg_rooms_touch_updated_at
  BEFORE UPDATE ON public.rooms
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_reservations_touch_updated_at ON public.reservations;
CREATE TRIGGER trg_reservations_touch_updated_at
  BEFORE UPDATE ON public.reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

-- Kontrol: iki satır dönmeli (trg_rooms_touch_updated_at, trg_reservations_touch_updated_at)
SELECT tgname AS kurulan_kural, tgrelid::regclass AS tablo
FROM pg_trigger
WHERE tgname IN ('trg_rooms_touch_updated_at', 'trg_reservations_touch_updated_at');
