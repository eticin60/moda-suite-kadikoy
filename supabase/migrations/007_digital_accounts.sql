-- 007: Oda TV / Mi Stick / Netflix / Prime Dijital Hesap Kasasi

CREATE TABLE IF NOT EXISTS public.hotel_digital_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_name TEXT NOT NULL,
  account_email TEXT NOT NULL,
  account_secret TEXT NOT NULL,
  share_with_checked_in BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.hotel_digital_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS auth_all_digital_accounts ON public.hotel_digital_accounts;
CREATE POLICY auth_all_digital_accounts ON public.hotel_digital_accounts
FOR ALL TO authenticated
USING (true)
WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.get_guest_digital_amenities(p_reservation_code TEXT)
RETURNS TABLE (
  service_name TEXT,
  account_email TEXT,
  account_secret TEXT,
  notes TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.reservations
     WHERE UPPER(reservation_code) = UPPER(TRIM(COALESCE(p_reservation_code, '')))
       AND status NOT IN ('cancelled', 'no_show')
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT h.service_name, h.account_email, h.account_secret, h.notes
    FROM public.hotel_digital_accounts h
   WHERE h.share_with_checked_in = TRUE
   ORDER BY h.service_name;
END;
$$;

REVOKE ALL ON FUNCTION public.get_guest_digital_amenities(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_guest_digital_amenities(TEXT) TO anon, authenticated;
