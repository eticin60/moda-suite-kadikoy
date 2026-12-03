-- 009: Emniyet KBS Birebir Kolonlari (Arac Plaka + Gelis Tarih/Saati)

ALTER TABLE public.reservation_guests
  ADD COLUMN IF NOT EXISTS vehicle_plate TEXT,
  ADD COLUMN IF NOT EXISTS arrival_at TIMESTAMPTZ DEFAULT NOW();
