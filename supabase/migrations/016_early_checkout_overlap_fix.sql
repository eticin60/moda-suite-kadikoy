-- 016: Allow re-selling a room or checking in/out after a previous guest has already checked_out
-- Run once in Supabase SQL Editor.

ALTER TABLE public.reservations
  DROP CONSTRAINT IF EXISTS reservations_no_overlap;

ALTER TABLE public.reservations
  ADD CONSTRAINT reservations_no_overlap
  EXCLUDE USING gist (
    room_id WITH =,
    daterange(check_in, check_out, '[)') WITH &&
  )
  WHERE (status NOT IN ('cancelled', 'no_show', 'checked_out'));
