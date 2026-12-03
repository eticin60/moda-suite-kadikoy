-- ============================================================================
-- MODA SUITE HOTEL & ARKA BAHÇE — FAZ 3 KAMERALAR & CANLI VİTRİN SENKRONİZASYONU
-- 1) Ağdaki IP Kameralar (192.168.1.31)
-- 2) Ana vitrin sitesi için Pİİ gizli yaklaşan doluluk tarihleri RPC
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.cameras (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  location TEXT NOT NULL,
  ip_address TEXT NOT NULL DEFAULT '192.168.1.31',
  channel_num INTEGER NOT NULL DEFAULT 1,
  rtsp_url TEXT,
  stream_url TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.cameras (name, location, ip_address, channel_num, rtsp_url, stream_url)
VALUES
  ('Kamera 1 — Ana Giriş & Sokak',    'Dış Cephe / Rıza Paşa Sok.', '192.168.1.31', 1, 'rtsp://192.168.1.31:554/cam/realmonitor?channel=1&subtype=1', 'http://127.0.0.1:1984/stream.html?src=cam1'),
  ('Kamera 2 — Resepsiyon & Lobi',    'Resepsiyon Masası',          '192.168.1.31', 2, 'rtsp://192.168.1.31:554/cam/realmonitor?channel=2&subtype=1', 'http://127.0.0.1:1984/stream.html?src=cam2'),
  ('Kamera 3 — Arka Bahçe Avlu',      'Arka Bahçe Kafe & Avlu',     '192.168.1.31', 3, 'rtsp://192.168.1.31:554/cam/realmonitor?channel=3&subtype=1', 'http://127.0.0.1:1984/stream.html?src=cam3'),
  ('Kamera 4 — Koridor & Merdiven',   'Kat Holü',                   '192.168.1.31', 4, 'rtsp://192.168.1.31:554/cam/realmonitor?channel=4&subtype=1', 'http://127.0.0.1:1984/stream.html?src=cam4')
ON CONFLICT DO NOTHING;

ALTER TABLE public.cameras ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated full access cameras" ON public.cameras;
CREATE POLICY "Authenticated full access cameras" ON public.cameras
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Ana Vitrin Sitesi için Pİİ gizli (isim/telefon olmadan) yaklaşan dolu tarih aralığı RPC
CREATE OR REPLACE FUNCTION public.get_public_occupied_dates()
RETURNS TABLE (
  room TEXT,
  "checkIn" DATE,
  "checkOut" DATE
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    r.room_number AS room,
    res.check_in AS "checkIn",
    res.check_out AS "checkOut"
  FROM public.reservations res
  JOIN public.rooms r ON r.id = res.room_id
  WHERE res.status NOT IN ('cancelled', 'no_show')
    AND res.check_out >= CURRENT_DATE
  ORDER BY res.check_in;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_occupied_dates() TO anon, authenticated;
