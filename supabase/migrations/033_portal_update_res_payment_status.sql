-- 033: Personel portalı 'update_res_details' ile tutar/ödeme değişince payment_status da güncellensin
-- (panelin doğrudan yolu bunu zaten yapıyordu; PIN portalında eski durumda kalıyordu).
-- Fonksiyonun tamamını yeniden yazmamak için mevcut tanımdaki RETURNING satırından sonra blok eklenir.
-- Supabase'e 15.12.2026'da uygulandı.
do $mig$
declare
  src text := pg_get_functiondef('public.portal_perform_action'::regproc);
  anchor text := E'    RETURNING reservation_code INTO v_res_code;\r\n\r\n    INSERT INTO public.staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)\r\n    VALUES (v_staff.id, v_staff.staff_code, v_staff.full_name, v_staff.role, ''REZERVASYON_GUNCELLE''';
  addition text := E'    RETURNING reservation_code INTO v_res_code;\r\n\r\n    IF p_payload ? ''paid_amount'' OR p_payload ? ''guest_paid_total'' OR p_payload ? ''folio_extras_total'' THEN\r\n      UPDATE public.reservations\r\n      SET payment_status = CASE\r\n            WHEN payment_status = ''ota_collected'' THEN payment_status\r\n            WHEN COALESCE(paid_amount, 0) >= COALESCE(guest_paid_total, 0) + COALESCE(folio_extras_total, 0)\r\n                 AND COALESCE(guest_paid_total, 0) + COALESCE(folio_extras_total, 0) > 0 THEN ''paid''\r\n            WHEN COALESCE(paid_amount, 0) > 0 THEN ''partial''\r\n            ELSE ''unpaid''\r\n          END\r\n      WHERE id = v_res_id;\r\n    END IF;\r\n\r\n    INSERT INTO public.staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)\r\n    VALUES (v_staff.id, v_staff.staff_code, v_staff.full_name, v_staff.role, ''REZERVASYON_GUNCELLE''';
begin
  if position('WHEN payment_status = ''ota_collected'' THEN payment_status' in src) > 0 then
    return; -- zaten uygulanmış
  end if;
  if position(anchor in src) = 0 then
    raise exception 'anchor not found';
  end if;
  execute replace(src, anchor, addition);
end
$mig$;
