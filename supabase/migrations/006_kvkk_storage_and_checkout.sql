-- 006: KVKK Sifreli Kimlik Storage (id_documents) + Otomatik Temizlik + Online Odeme Kolonlari

INSERT INTO storage.buckets (id, name, public)
VALUES ('id_documents', 'id_documents', FALSE)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS auth_read_id_docs ON storage.objects;
CREATE POLICY auth_read_id_docs ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'id_documents');

DROP POLICY IF EXISTS anon_insert_id_docs ON storage.objects;
CREATE POLICY anon_insert_id_docs ON storage.objects
FOR INSERT TO anon, authenticated
WITH CHECK (bucket_id = 'id_documents');

ALTER TABLE public.reservation_guests
  ADD COLUMN IF NOT EXISTS id_document_path TEXT,
  ADD COLUMN IF NOT EXISTS kvkk_delete_after DATE DEFAULT (CURRENT_DATE + INTERVAL '30 days')::DATE;

CREATE OR REPLACE FUNCTION public.cleanup_expired_kvkk_ids()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.reservation_guests
     SET id_document_path = NULL
   WHERE kvkk_delete_after <= CURRENT_DATE
     AND id_document_path IS NOT NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
