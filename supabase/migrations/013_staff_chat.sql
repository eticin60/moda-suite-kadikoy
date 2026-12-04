-- 013: Departmanlar Arasi ve ID Bazli Canli Ekip Sohbeti + Bildirimler
CREATE TABLE IF NOT EXISTS public.staff_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_code TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_role TEXT NOT NULL DEFAULT 'staff',
  target_type TEXT NOT NULL CHECK (target_type IN ('department', 'direct')),
  target_dept TEXT,
  target_staff_code TEXT,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.staff_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS auth_all_staff_messages ON public.staff_messages;
CREATE POLICY auth_all_staff_messages ON public.staff_messages FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.send_staff_message(
  p_staff_code TEXT,
  p_pin_code TEXT,
  p_target_type TEXT,
  p_target_dept TEXT DEFAULT NULL,
  p_target_staff_code TEXT DEFAULT NULL,
  p_message TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff public.staff_members%ROWTYPE;
  v_msg_id UUID;
BEGIN
  IF TRIM(COALESCE(p_message, '')) = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Mesaj boş olamaz');
  END IF;

  SELECT * INTO v_staff
  FROM public.staff_members
  WHERE UPPER(staff_code) = UPPER(TRIM(p_staff_code))
    AND pin_code = TRIM(p_pin_code)
    AND active = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Geçersiz personel ID veya PIN');
  END IF;

  INSERT INTO public.staff_messages (
    sender_code, sender_name, sender_role, target_type, target_dept, target_staff_code, message
  )
  VALUES (
    v_staff.staff_code,
    v_staff.full_name,
    v_staff.role,
    CASE WHEN p_target_type = 'direct' THEN 'direct' ELSE 'department' END,
    NULLIF(TRIM(COALESCE(p_target_dept, '')), ''),
    NULLIF(UPPER(TRIM(COALESCE(p_target_staff_code, ''))), ''),
    TRIM(p_message)
  )
  RETURNING id INTO v_msg_id;

  RETURN jsonb_build_object('ok', true, 'id', v_msg_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.list_staff_messages(
  p_staff_code TEXT,
  p_pin_code TEXT
)
RETURNS SETOF public.staff_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff public.staff_members%ROWTYPE;
BEGIN
  SELECT * INTO v_staff
  FROM public.staff_members
  WHERE UPPER(staff_code) = UPPER(TRIM(p_staff_code))
    AND pin_code = TRIM(p_pin_code)
    AND active = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT * FROM public.staff_messages sm
  WHERE v_staff.role IN ('patron', 'admin')
     OR sm.target_type = 'department'
     OR (
       sm.target_type = 'direct'
       AND (
         UPPER(COALESCE(sm.sender_code, '')) = UPPER(v_staff.staff_code)
         OR UPPER(COALESCE(sm.target_staff_code, '')) = UPPER(v_staff.staff_code)
       )
     )
  ORDER BY sm.created_at DESC
  LIMIT 80;
END;
$$;

REVOKE ALL ON FUNCTION public.send_staff_message(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_staff_message(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.list_staff_messages(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_staff_messages(TEXT, TEXT) TO anon, authenticated;

-- Personel oturumunda (anon + PIN) ekip sohbeti kisi listesi icin guvenli RPC (PIN donmez)
CREATE OR REPLACE FUNCTION public.list_staff_directory(
  p_staff_code TEXT,
  p_pin_code TEXT
)
RETURNS TABLE (
  id UUID,
  staff_code TEXT,
  full_name TEXT,
  role TEXT,
  active BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.staff_members sm
    WHERE UPPER(sm.staff_code) = UPPER(TRIM(p_staff_code))
      AND sm.pin_code = TRIM(p_pin_code)
      AND sm.active = TRUE
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT sm.id, sm.staff_code, sm.full_name, sm.role, sm.active
  FROM public.staff_members sm
  WHERE sm.active = TRUE
  ORDER BY sm.staff_code;
END;
$$;

REVOKE ALL ON FUNCTION public.list_staff_directory(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_staff_directory(TEXT, TEXT) TO anon, authenticated;

-- Patron / Admin mesaj silme RPC
CREATE OR REPLACE FUNCTION public.delete_staff_message(
  p_staff_code TEXT,
  p_pin_code TEXT,
  p_message_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff public.staff_members%ROWTYPE;
BEGIN
  SELECT * INTO v_staff
  FROM public.staff_members
  WHERE UPPER(staff_code) = UPPER(TRIM(p_staff_code))
    AND pin_code = TRIM(p_pin_code)
    AND active = TRUE
  LIMIT 1;

  IF NOT FOUND OR v_staff.role NOT IN ('patron', 'admin') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Yalnızca Patron / Admin mesaj silebilir');
  END IF;

  DELETE FROM public.staff_messages WHERE id = p_message_id;
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_staff_message(TEXT, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_staff_message(TEXT, TEXT, UUID) TO anon, authenticated;

-- Realtime yayinina ekle (varsa hata vermez)
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_messages;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
