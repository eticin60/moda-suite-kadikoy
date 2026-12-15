-- 035: log_staff_action herkese açıktı (anon anahtarla sahte personel kaydı / bildirim yazılabiliyordu).
-- * PIN'li sürüm: PIN portalı kaydı PIN doğrulanarak yazar; ad/rol staff_members'tan alınır (taklit edilemez).
-- * Eski 7 parametreli sürüm yalnız giriş yapmış yönetim paneline (authenticated) açık kalır.
-- * Tetik fonksiyonlarının REST'ten çağrılma izni kaldırılır.
-- Supabase'e 15.12.2026'da uygulandı.

create or replace function public.log_staff_action(
  p_staff_id uuid, p_staff_code text, p_staff_name text, p_staff_role text,
  p_action_type text, p_target_ref text, p_details text, p_pin_code text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_staff record;
begin
  if coalesce(auth.role(), '') = 'authenticated' then
    insert into staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)
    values (p_staff_id, coalesce(p_staff_code, 'ADMIN'), coalesce(p_staff_name, 'Yönetici'), coalesce(p_staff_role, 'patron'),
            p_action_type, p_target_ref, p_details);
    return;
  end if;
  perform public.pin_guard(p_staff_code, p_pin_code);
  select id, staff_code, full_name, role into v_staff
  from staff_members where upper(staff_code) = upper(trim(p_staff_code)) and active = true limit 1;
  insert into staff_action_logs (staff_id, staff_code, staff_name, staff_role, action_type, target_ref, details)
  values (v_staff.id, v_staff.staff_code, v_staff.full_name, v_staff.role,
          left(p_action_type, 60), left(p_target_ref, 120), left(p_details, 1000));
end $$;

revoke execute on function public.log_staff_action(uuid, text, text, text, text, text, text) from anon, public;
grant execute on function public.log_staff_action(uuid, text, text, text, text, text, text) to authenticated;
grant execute on function public.log_staff_action(uuid, text, text, text, text, text, text, text) to anon, authenticated;

revoke execute on function public.trg_reservation_change_feed() from anon, authenticated, public;
revoke execute on function public.trg_reservation_extras_sync() from anon, authenticated, public;
revoke execute on function public.trg_reservation_history() from anon, authenticated, public;
