-- 024: Dışarıdan çağrılmaması gereken iç fonksiyonları herkese kapat
-- Supabase güvenlik taraması (14.12.2026): tetikleyici ve bakım fonksiyonları /rest/v1/rpc/... üzerinden
-- giriş yapmadan çağrılabiliyordu. Tetikleyiciler EXECUTE izni olmadan da çalışmaya devam eder;
-- gece yedeği (service_role) cleanup_expired_kvkk_ids'i çağırmaya devam eder.
-- Misafir/personel portalının kullandığı RPC'lere (staff_pin_login, portal_*, submit_self_checkin,
-- get_public_occupied_dates vb.) DOKUNULMAZ.

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.block_public_signups()',
    'public.cleanup_expired_kvkk_ids()',
    'public.mark_room_clean_on_checkin()',
    'public.pin_guard_on_staff_insert()',
    'public.pms_signal_change()',
    'public.rls_auto_enable()',
    'public.trg_deduct_cafe_inventory()',
    'public.trg_post_order_to_folio()',
    'public.touch_updated_at()'
  ] loop
    if to_regprocedure(fn) is not null then
      execute format('revoke execute on function %s from public, anon, authenticated', fn);
      execute format('grant execute on function %s to service_role', fn);
    end if;
  end loop;
end $$;
