-- 020: Misafir girişi (check-in) yapılan oda OTOMATİK "temiz" olur.
-- Sorun (11.12.2026): Oda 6'ya Olga girişi yapıldı ama oda "Temizlik Bekliyor" görünmeye devam etti.
-- Sahibin kuralı: "Müşteri girdiyse, giriş yaptıysam temizdir."
-- Panel, portal RPC'si, WhatsApp botu veya doğrudan veritabanı — hangi yoldan giriş yapılırsa yapılsın
-- bu kural veritabanında çalışır. Tekrar çalıştırılabilir.

CREATE OR REPLACE FUNCTION public.mark_room_clean_on_checkin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'checked_in'
     AND NEW.room_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'checked_in' OR OLD.room_id IS DISTINCT FROM NEW.room_id) THEN
    UPDATE public.rooms
    SET housekeeping_status = 'clean',
        last_cleaned_at = now()
    WHERE id = NEW.room_id
      AND housekeeping_status IS DISTINCT FROM 'clean';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reservations_checkin_room_clean ON public.reservations;
CREATE TRIGGER trg_reservations_checkin_room_clean
  AFTER INSERT OR UPDATE OF status, room_id
  ON public.reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.mark_room_clean_on_checkin();

-- Tek seferlik düzeltme: şu an içinde girişli misafir olup "kirli" görünen odalar.
UPDATE public.rooms rm
SET housekeeping_status = 'clean', last_cleaned_at = now()
WHERE rm.housekeeping_status IS DISTINCT FROM 'clean'
  AND EXISTS (SELECT 1 FROM public.reservations r WHERE r.room_id = rm.id AND r.status = 'checked_in');

-- Kontrol: aşağıdaki sorgu 1 satır döndürmeli (tetikleyici kuruldu).
SELECT tgname FROM pg_trigger WHERE tgname = 'trg_reservations_checkin_room_clean';
