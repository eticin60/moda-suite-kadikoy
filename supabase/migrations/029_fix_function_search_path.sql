-- 029: Supabase güvenlik uyarısı (function_search_path_mutable) — arama yolu sabitlenir. Davranış değişmez.
alter function public.compute_payment_status() set search_path = public, pg_temp;
alter function public.is_holiday_night(p_night date) set search_path = public, pg_temp;
alter function public.pin_guard_seq_name(p_staff_id uuid) set search_path = public, pg_temp;
alter function public.portal_get_workspace_data(p_staff_code text, p_pin_code text) set search_path = public, pg_temp;
alter function public.touch_updated_at() set search_path = public, pg_temp;
