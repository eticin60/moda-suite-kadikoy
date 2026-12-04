-- 014: Fix hk_status (note, staff_name, kitchen role) AND allow reception/technical to record ledger_add (Arka Bahce / Ekstra collections)
-- Run once in Supabase SQL Editor.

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
    fn_def := replace(
      fn_def,
      'IF v_staff.role NOT IN (''patron'', ''developer'') THEN
      RETURN jsonb_build_object(''ok'', false, ''error'', ''Kasa işlemleri yalnızca Patron yetkisiyle yapılabilir'');
    END IF;',
      'IF p_action = ''ledger_add'' THEN
      IF v_staff.role NOT IN (''patron'', ''developer'', ''technical'', ''reception'') THEN
        RETURN jsonb_build_object(''ok'', false, ''error'', ''Kasa gelir kaydı yetkiniz yok'');
      END IF;
    ELSIF v_staff.role NOT IN (''patron'', ''developer'') THEN
      RETURN jsonb_build_object(''ok'', false, ''error'', ''Kasa düzenleme/silme yalnızca Patron yetkisiyle yapılabilir'');
    END IF;'
    );
    EXECUTE fn_def;
  END IF;
END $$;
