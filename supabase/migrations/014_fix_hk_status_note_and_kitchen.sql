-- 014: Fix hk_status in portal_perform_action to save note & staff_name and allow kitchen role
-- Run this in Supabase SQL Editor if portal_perform_action drops notes from Reception/Kitchen dispatches.

DO $$
DECLARE
  fn_def TEXT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO fn_def
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'portal_perform_action'
  LIMIT 1;

  IF fn_def IS NOT NULL THEN
    fn_def := replace(
      fn_def,
      'IF v_staff.role NOT IN (''patron'', ''developer'', ''technical'', ''reception'', ''housekeeping'') THEN',
      'IF v_staff.role NOT IN (''patron'', ''developer'', ''technical'', ''reception'', ''housekeeping'', ''kitchen'') THEN'
    );
    fn_def := replace(
      fn_def,
      'INSERT INTO public.housekeeping_logs (room_id, status) VALUES (v_room_id, p_payload->>''status'');',
      'INSERT INTO public.housekeeping_logs (room_id, status, staff_name, note) VALUES (v_room_id, p_payload->>''status'', COALESCE(v_staff.full_name, ''Personel''), NULLIF(TRIM(COALESCE(p_payload->>''note'', '''')), ''''));'
    );
    EXECUTE fn_def;
  END IF;
END $$;
