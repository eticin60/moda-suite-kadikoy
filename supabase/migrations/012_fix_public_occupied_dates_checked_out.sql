-- Çıkış yapmış (checked_out) odaları ana vitrin sitesinde hemen müsait göster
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
  WHERE res.status NOT IN ('cancelled', 'no_show', 'checked_out')
    AND res.check_out >= CURRENT_DATE
  ORDER BY res.check_in;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_occupied_dates() TO anon, authenticated;
