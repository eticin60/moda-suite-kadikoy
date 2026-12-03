-- ============================================================================
-- MODA SUITE HOTEL & ARKA BAHÇE — FAZ 2 EK PORTAL & SENKRONİZASYON ŞEMASI
-- Eklenenler: Bahçe Masaları & Masa Rezervasyonları + Housekeeping + Kuponlar +
--             Kafe Başlangıç Stokları + Sosyal Medya Kuyruğu + Güvenli Müsaitlik RPC
-- ============================================================================

-- 1. ODALAR TABLOSUNA HOUSEKEEPİNG & KONTROL ALANLARI
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS housekeeping_status TEXT NOT NULL DEFAULT 'clean'
    CHECK (housekeeping_status IN ('clean', 'dirty', 'inspecting', 'maintenance')),
  ADD COLUMN IF NOT EXISTS housekeeping_note TEXT,
  ADD COLUMN IF NOT EXISTS last_cleaned_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.housekeeping_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id INTEGER NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  staff_name TEXT NOT NULL DEFAULT 'Temizlik Ekibi',
  status TEXT NOT NULL CHECK (status IN ('clean', 'dirty', 'inspecting', 'maintenance')),
  checklist JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. ARKA BAHÇE MASALARI & BAHÇE MASA REZERVASYONLARI
CREATE TABLE IF NOT EXISTS public.garden_tables (
  id SERIAL PRIMARY KEY,
  table_number TEXT NOT NULL UNIQUE,
  zone TEXT NOT NULL DEFAULT 'Avlu Sedir',
  capacity INTEGER NOT NULL DEFAULT 4,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO public.garden_tables (table_number, zone, capacity)
VALUES
  ('01', 'Avlu Sedir Köşesi', 4),
  ('02', 'Avlu Sedir Köşesi', 4),
  ('03', 'Çardak Altı', 4),
  ('04', 'Bahçe Orta Masa', 4),
  ('05', 'Bahçe Orta Masa', 4),
  ('06', 'Zeytin Ağacı Yanı', 2),
  ('07', 'Zeytin Ağacı Yanı', 2),
  ('08', 'Co-working & Prizli Masa', 4),
  ('09', 'Grup Sedir Köşesi', 6),
  ('10', 'Grup Sedir Köşesi', 6),
  ('11', 'Bar Önü Bistro', 2),
  ('12', 'Bahçe Giriş Masa', 4)
ON CONFLICT (table_number) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.table_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_code TEXT NOT NULL UNIQUE,
  table_id INTEGER REFERENCES public.garden_tables(id),
  guest_name TEXT NOT NULL,
  phone TEXT,
  guest_count INTEGER NOT NULL DEFAULT 2,
  reserved_date DATE NOT NULL,
  reserved_time TEXT NOT NULL,
  zone_preference TEXT DEFAULT 'Avlu Sedir',
  guest_type TEXT DEFAULT 'Dis Misafir',
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('pending', 'confirmed', 'seated', 'completed', 'cancelled')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_table_res_date ON public.table_reservations (reserved_date, status);

-- 3. KUPON & GOOGLE YORUM ÖDÜL SİSTEMİ
CREATE TABLE IF NOT EXISTS public.guest_coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL DEFAULT 'google_review'
    CHECK (source IN ('google_review', 'hotel_guest_vip', 'corporate', 'promo')),
  discount_percent INTEGER NOT NULL DEFAULT 10,
  guest_name TEXT,
  reservation_id UUID REFERENCES public.reservations(id) ON DELETE SET NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  used_at TIMESTAMPTZ,
  expires_at DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. ARKA BAHÇE KAFE BAŞLANGIÇ STOKLARI VE MENÜ BAĞLANTISI
INSERT INTO public.cafe_inventory (sku, name, unit, quantity, min_alert)
VALUES
  ('STK-KAHVALTI', 'Ege Serpme Kahvaltı Paketi', 'porsiyon', 40, 8),
  ('STK-AVOKADO',  'Avokado & Ekşi Maya Poşe',    'porsiyon', 30, 6),
  ('STK-PIDE',     'Taş Fırın Pide Hamuru',       'adet',     35, 8),
  ('STK-BONFILE',  'Dinlendirilmiş Dana Bonfile', 'porsiyon', 25, 5),
  ('STK-KAHVE-TK', 'Türk Kahvesi Çekirdeği',      'porsiyon', 120, 20),
  ('STK-ESPRESSO', 'Etiyopya Espresso Shot',      'porsiyon', 150, 25),
  ('STK-SANSEB',   'San Sebastian Cheesecake',    'dilim',    24, 5),
  ('STK-MOCKTAIL', 'Botanik Spritz Karışımı',     'porsiyon', 45, 10)
ON CONFLICT (sku) DO NOTHING;

UPDATE public.cafe_menu_items SET inventory_id = (SELECT id FROM public.cafe_inventory WHERE sku = 'STK-KAHVALTI') WHERE code = 'm1';
UPDATE public.cafe_menu_items SET inventory_id = (SELECT id FROM public.cafe_inventory WHERE sku = 'STK-AVOKADO')  WHERE code = 'm2';
UPDATE public.cafe_menu_items SET inventory_id = (SELECT id FROM public.cafe_inventory WHERE sku = 'STK-PIDE')     WHERE code = 'm3';
UPDATE public.cafe_menu_items SET inventory_id = (SELECT id FROM public.cafe_inventory WHERE sku = 'STK-BONFILE')  WHERE code = 'm4';
UPDATE public.cafe_menu_items SET inventory_id = (SELECT id FROM public.cafe_inventory WHERE sku = 'STK-KAHVE-TK') WHERE code = 'm5';
UPDATE public.cafe_menu_items SET inventory_id = (SELECT id FROM public.cafe_inventory WHERE sku = 'STK-ESPRESSO') WHERE code = 'm6';
UPDATE public.cafe_menu_items SET inventory_id = (SELECT id FROM public.cafe_inventory WHERE sku = 'STK-SANSEB')   WHERE code = 'm7';
UPDATE public.cafe_menu_items SET inventory_id = (SELECT id FROM public.cafe_inventory WHERE sku = 'STK-MOCKTAIL') WHERE code = 'm8';

-- 5. SOSYAL MEDYA & DİJİTAL PAZARLAMA KUYRUĞU
CREATE TABLE IF NOT EXISTS public.social_posts_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform TEXT NOT NULL CHECK (platform IN ('instagram', 'tiktok', 'both')),
  title TEXT,
  caption_tr TEXT,
  caption_en TEXT,
  hashtags TEXT,
  media_url TEXT,
  scheduled_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'published', 'failed')),
  external_post_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. GÜVENLİ CANLI MÜSAİTLİK SORGUSU (Müşteri / Vitrin Sitesi için Pİİ gizli RPC)
-- Hiçbir misafir adı, telefon veya fiyat detayı sızdırmadan yalnızca oda müsaitliğini döner
CREATE OR REPLACE FUNCTION public.get_room_availability(p_check_in DATE, p_check_out DATE)
RETURNS TABLE (
  room_id INTEGER,
  room_number TEXT,
  room_name TEXT,
  weekday_price NUMERIC,
  weekend_price NUMERIC,
  capacity INTEGER,
  is_available BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    r.id AS room_id,
    r.room_number,
    r.name AS room_name,
    r.weekday_price,
    r.weekend_price,
    r.capacity,
    NOT EXISTS (
      SELECT 1
      FROM public.reservations res
      WHERE res.room_id = r.id
        AND res.status NOT IN ('cancelled', 'no_show')
        AND daterange(res.check_in, res.check_out, '[)') && daterange(p_check_in, p_check_out, '[)')
    ) AS is_available
  FROM public.rooms r
  WHERE r.is_public = TRUE AND r.active = TRUE
  ORDER BY r.id;
$$;

GRANT EXECUTE ON FUNCTION public.get_room_availability(DATE, DATE) TO anon, authenticated;

-- 7. RLS POLİTİKALARI (YENİ TABLOLAR)
ALTER TABLE public.housekeeping_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.garden_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.table_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_posts_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read garden tables" ON public.garden_tables;
CREATE POLICY "Public read garden tables" ON public.garden_tables
  FOR SELECT USING (active = TRUE);

DROP POLICY IF EXISTS "Public insert table reservations" ON public.table_reservations;
CREATE POLICY "Public insert table reservations" ON public.table_reservations
  FOR INSERT WITH CHECK (TRUE);

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'housekeeping_logs','garden_tables','table_reservations','guest_coupons','social_posts_queue'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Authenticated full access %s" ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "Authenticated full access %s" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',
      tbl, tbl
    );
  END LOOP;
END $$;
