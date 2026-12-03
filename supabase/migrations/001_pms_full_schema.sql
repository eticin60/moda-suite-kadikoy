-- ============================================================================
-- MODA SUITE HOTEL & ARKA BAHÇE — SUPABASE POSTGRESQL TAM PMS ŞEMASI
-- Özellikler: Oda 1–10 + btree_gist Çift Rezervasyon Kilidi + Detaylı Gelir/Kâr +
--             Çoklu Misafir/Kimlik (KBS) + Arka Bahçe POS/Stok + Kasa Defteri
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- 1. ODALAR TABLOSU (ODA 1–10)
CREATE TABLE IF NOT EXISTS public.rooms (
  id SERIAL PRIMARY KEY,
  room_number TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'standard',
  area_m2 INTEGER,
  capacity INTEGER NOT NULL DEFAULT 2,
  weekday_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  weekend_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  ical_token TEXT UNIQUE DEFAULT encode(gen_random_bytes(12), 'hex'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Oda 1 (özel / isimsiz) + Oda 2–10 gerçek fiyat & bilgilerle eklenir
INSERT INTO public.rooms (room_number, slug, name, category, area_m2, capacity, weekday_price, weekend_price, is_public)
VALUES
  ('1',  'oda-1',  'Oda 1',                                 'private', 30, 2, 0,    0,    FALSE),
  ('2',  'oda-2',  'Oda 2 — Bahçe & Dış Oturmalı Süit',     'garden',  42, 3, 4750, 6000, TRUE),
  ('3',  'oda-3',  'Oda 3 — Moda Butik Süit',               'garden',  30, 2, 4000, 5000, TRUE),
  ('4',  'oda-4',  'Oda 4 — Manzaralı Butik Süit',          'garden',  32, 2, 4000, 5000, TRUE),
  ('5',  'oda-5',  'Oda 5 — 1+1 Deluxe Mutfaklı Süit',      '1plus1',  44, 4, 6000, 6900, TRUE),
  ('6',  'oda-6',  'Oda 6 — 2+1 Çift Yataklı Süit',         '1plus1',  58, 5, 7500, 8625, TRUE),
  ('7',  'oda-7',  'Oda 7 — Manzaralı 1+1 Mutfaklı Süit',   '1plus1',  45, 4, 6000, 6900, TRUE),
  ('8',  'oda-8',  'Oda 8 — 1+1 Corner Deluxe Süit',        '1plus1',  45, 4, 5500, 6500, TRUE),
  ('9',  'oda-9',  'Oda 9 — Moda Üst Kat Deluxe Süit',      'terrace', 36, 3, 5000, 5750, TRUE),
  ('10', 'oda-10', 'Oda 10 — Jakuzili & Teraslı 2+1 Süit',  'terrace', 68, 5, 7500, 8625, TRUE)
ON CONFLICT (room_number) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  area_m2 = EXCLUDED.area_m2,
  capacity = EXCLUDED.capacity,
  weekday_price = EXCLUDED.weekday_price,
  weekend_price = EXCLUDED.weekend_price,
  is_public = EXCLUDED.is_public,
  updated_at = NOW();

-- 2. REZERVASYONLAR TABLOSU (KANAL + ÖDEME + KÂR + ÇAKIŞMA KİLİDİ)
CREATE TABLE IF NOT EXISTS public.reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_code TEXT NOT NULL UNIQUE,
  room_id INTEGER NOT NULL REFERENCES public.rooms(id) ON DELETE RESTRICT,
  check_in DATE NOT NULL,
  check_out DATE NOT NULL,
  nights INTEGER GENERATED ALWAYS AS (check_out - check_in) STORED,
  check_in_time TEXT NOT NULL DEFAULT '12:00',
  check_out_time TEXT NOT NULL DEFAULT '11:00',
  late_checkout_at TEXT,
  late_checkout_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  channel TEXT NOT NULL DEFAULT 'direct'
    CHECK (channel IN ('direct','airbnb','expedia','booking','hotels_com','whatsapp','phone','walk_in','corporate','excel_import')),
  external_reservation_id TEXT,
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('pending','confirmed','checked_in','checked_out','cancelled','no_show','blocked')),
  guest_count INTEGER NOT NULL DEFAULT 1,

  -- Detaylı Finansal Takip: Müşteri ne ödedi, Platform komisyonu ne, Otele kalan net kâr kaç?
  guest_paid_total NUMERIC(10,2) NOT NULL DEFAULT 0,
  platform_commission NUMERIC(10,2) NOT NULL DEFAULT 0,
  net_payout_to_hotel NUMERIC(10,2) NOT NULL DEFAULT 0,
  folio_extras_total NUMERIC(10,2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  remaining_balance NUMERIC(10,2) GENERATED ALWAYS AS (
    GREATEST(0, (guest_paid_total + folio_extras_total + late_checkout_fee) - paid_amount)
  ) STORED,

  payment_status TEXT NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid','partial','paid','ota_collected','refunded')),
  payment_collector TEXT NOT NULL DEFAULT 'hotel_cash'
    CHECK (payment_collector IN ('hotel_cash','hotel_pos','hotel_iban','airbnb_payout','expedia_payout','booking_payout','mixed','unpaid')),
  payment_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  currency TEXT NOT NULL DEFAULT 'TRY',

  notes TEXT,
  raw_excel_text TEXT,
  excel_color TEXT,
  external_uid TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT chk_valid_dates CHECK (check_out > check_in)
);

-- ÇİFT REZERVASYON VERİTABANI KİLİDİ (Aynı odada tarih çakışmasını fiziksel olarak engeller)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'reservations_no_overlap'
  ) THEN
    ALTER TABLE public.reservations
      ADD CONSTRAINT reservations_no_overlap
      EXCLUDE USING gist (
        room_id WITH =,
        daterange(check_in, check_out, '[)') WITH &&
      )
      WHERE (status NOT IN ('cancelled', 'no_show'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_res_room_dates ON public.reservations (room_id, check_in, check_out);
CREATE INDEX IF NOT EXISTS idx_res_channel_status ON public.reservations (channel, status);

-- 3. ODADA KALAN TÜM MİSAFİRLER & KİMLİK / KBS KAYITLARI
CREATE TABLE IF NOT EXISTS public.reservation_guests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL REFERENCES public.reservations(id) ON DELETE CASCADE,
  is_primary_guest BOOLEAN NOT NULL DEFAULT FALSE,
  first_name TEXT NOT NULL,
  last_name TEXT,
  full_name TEXT NOT NULL,
  gender TEXT NOT NULL DEFAULT 'belirtilmedi'
    CHECK (gender IN ('erkek','kadin','diger','belirtilmedi')),
  age INTEGER,
  birth_date DATE,
  nationality TEXT NOT NULL DEFAULT 'TR',
  id_type TEXT NOT NULL DEFAULT 'TC_KIMLIK'
    CHECK (id_type IN ('TC_KIMLIK','PASAPORT','EHLIYET')),
  id_number TEXT,
  phone TEXT,
  email TEXT,
  kbs_reported BOOLEAN NOT NULL DEFAULT FALSE,
  kbs_reported_at TIMESTAMPTZ,
  id_document_path TEXT,
  kvkk_delete_after DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_guests_res ON public.reservation_guests (reservation_id);

-- 4. PARÇALI ÖDEME / TAHSİLAT HAREKETLERİ (Nakit, İBAN, POS, Airbnb, Expedia)
CREATE TABLE IF NOT EXISTS public.reservation_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL REFERENCES public.reservations(id) ON DELETE CASCADE,
  amount NUMERIC(10,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'TRY',
  payment_method TEXT NOT NULL
    CHECK (payment_method IN ('nakit','pos_kart','iban_havale','airbnb_tahsilat','expedia_tahsilat','booking_tahsilat','diger')),
  collected_by TEXT NOT NULL DEFAULT 'otel',
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reference_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pay_res ON public.reservation_payments (reservation_id);

-- 5. ARKA BAHÇE KAFE STOK, MENÜ & ODA FOLYOSU / ADİSYON
CREATE TABLE IF NOT EXISTS public.cafe_inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'adet',
  quantity NUMERIC(10,2) NOT NULL DEFAULT 0,
  min_alert NUMERIC(10,2) NOT NULL DEFAULT 5,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cafe_menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  price NUMERIC(10,2) NOT NULL,
  tag TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  inventory_id UUID REFERENCES public.cafe_inventory(id),
  stock_deduction NUMERIC(10,2) NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.cafe_menu_items (code, category, name, description, price, tag)
VALUES
  ('m1', 'Serpme & Kahvaltı', 'Arka Bahçe Ege Serpme Kahvaltı (2 Kişilik)', 'Ezine peyniri, Kars eski kaşar, ev yapımı reçeller, kaymak-bal, sahanda sucuklu yumurta, sıcak pişi ve sınırsız çay.', 820, 'İmza Seçim'),
  ('m2', 'Serpme & Kahvaltı', 'Avokado & Poşe Yumurta Ekşi Maya', 'Ekşi maya köy ekmeği üzerinde avokado ezmesi, iki organik poşe yumurta, çörek otlu labne ve kiraz domates.', 340, 'Vejetaryen'),
  ('m3', 'Ana Yemek & Taş Fırın', 'Taş Fırın Dört Peynirli & Trüflü Pide', 'İnce açılmış ekşi maya hamur, Kars gravyeri, tulum peyniri, trüf mantarı kreması ve taze roka.', 390, 'Taş Fırın'),
  ('m4', 'Ana Yemek & Taş Fırın', 'Avlu Usulü Izgara Dana Bonfile', '220 gr dinlendirilmiş bonfile, biberiyeli bebek patates ve ızgara kuşkonmaz.', 690, 'Şefin Önerisi'),
  ('m5', '3. Nesil Kahve & İçecek', 'Közde Bakır Cezve Türk Kahvesi', 'Özel kavrum Arabica çekirdekleri, gül lokumu ve soğuk su ikramıyla.', 115, 'Klasik'),
  ('m6', '3. Nesil Kahve & İçecek', 'Iced Spanish Latte', 'Çift shot Etiyopya espresso, soğuk süt ve karamelize süt reçeli dokunuşu.', 175, 'Barista'),
  ('m7', 'Tatlı & Lounge', 'Yanık San Sebastian Cheesecake', 'Akışkan dokulu cheesecake, sıcak Belçika çikolatası ve Antep fıstığı kırıkları.', 275, 'Çok Satan'),
  ('m8', 'Tatlı & Lounge', 'Moda Botanik Spritz (Mocktail)', 'Taze misket limonu, bahçe nanesi, yeşil elma özü ve mürver çiçeği.', 210, 'İmza İçecek')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.folio_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code TEXT NOT NULL UNIQUE,
  source_type TEXT NOT NULL CHECK (source_type IN ('masa','oda')),
  table_number TEXT,
  room_id INTEGER REFERENCES public.rooms(id),
  reservation_id UUID REFERENCES public.reservations(id),
  status TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing','ready','delivered','paid','cancelled')),
  subtotal NUMERIC(10,2) NOT NULL DEFAULT 0,
  discount_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
  tip_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'oda_folyo',
  posted_to_folio BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.folio_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.folio_orders(id) ON DELETE CASCADE,
  menu_item_id UUID REFERENCES public.cafe_menu_items(id),
  item_name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price NUMERIC(10,2) NOT NULL,
  line_total NUMERIC(10,2) NOT NULL
);

-- 6. KASA GELİR / GİDER / AVANS-MAAŞ DEFTERİ
CREATE TABLE IF NOT EXISTS public.finance_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_date DATE NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('gelir','gider','avans_maas')),
  category TEXT NOT NULL,
  amount NUMERIC(10,2) NOT NULL,
  payment_method TEXT,
  description TEXT,
  external_uid TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_date ON public.finance_ledger (entry_date, entry_type);

-- 7. ICAL & OTOMASYON LOGLARI
CREATE TABLE IF NOT EXISTS public.ical_feeds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id INTEGER NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  feed_url TEXT NOT NULL,
  last_synced_at TIMESTAMPTZ,
  last_status TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (room_id, channel)
);

CREATE TABLE IF NOT EXISTS public.automation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name TEXT NOT NULL,
  status TEXT NOT NULL,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. ROW LEVEL SECURITY (RLS) POLİTİKALARI
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservation_guests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservation_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cafe_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cafe_menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.folio_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.folio_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ical_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_logs ENABLE ROW LEVEL SECURITY;

-- Public okuma yalnızca aktif vitrin odaları ve kafe menüsü için açık; kimlik/finans verileri sadece authenticated/service_role'e açık
DROP POLICY IF EXISTS "Public read public rooms" ON public.rooms;
CREATE POLICY "Public read public rooms" ON public.rooms
  FOR SELECT USING (is_public = TRUE AND active = TRUE);

DROP POLICY IF EXISTS "Public read cafe menu" ON public.cafe_menu_items;
CREATE POLICY "Public read cafe menu" ON public.cafe_menu_items
  FOR SELECT USING (active = TRUE);

-- Yalnızca oturum açmış yetkili yönetim kullanıcıları veya service_role tüm tablolara erişebilir
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'rooms','reservations','reservation_guests','reservation_payments',
    'cafe_inventory','cafe_menu_items','folio_orders','folio_order_items',
    'finance_ledger','ical_feeds','automation_logs'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Authenticated full access %s" ON public.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "Authenticated full access %s" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',
      tbl, tbl
    );
  END LOOP;
END $$;
