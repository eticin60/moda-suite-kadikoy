-- Kapora takibi (ileri tarihli satışlarda min %35 kapora, 7 gün içinde gelmezse otomatik iptal)
-- + misafirin kod+telefon ile rezervasyon durumunu kendi sorgulayabileceği güvenli RPC.
-- Anon hiçbir tabloya doğrudan erişmez; yalnızca aşağıdaki SECURITY DEFINER fonksiyonlarla.

alter table public.reservations
  add column if not exists deposit_status text check (deposit_status in ('pending', 'paid', 'waived')),
  add column if not exists deposit_due_at timestamptz;

comment on column public.reservations.deposit_status is 'İleri tarihli telefon/whatsapp satışlarında kapora takibi: pending=bekleniyor, paid=geldi, waived=gerek yok.';
comment on column public.reservations.deposit_due_at is 'Bu tarihe kadar kapora gelmezse wa_expire_unpaid_deposits() rezervasyonu otomatik iptal eder.';

-- Misafir, kendi rezervasyonunun durumunu kod + telefon ikilisiyle sorgular.
-- Her iki alan birden eşleşmezse hiçbir şey döndürülmez (başkasının kodunu tahmin edip bilgi çekemez).
create or replace function public.lookup_reservation_status(p_code text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_attempts int;
  rec record;
begin
  if length(v_code) < 5 or length(v_phone) < 10 then
    return jsonb_build_object('ok', false, 'error', 'Rezervasyon kodu ve telefon numarası gerekli.');
  end if;
  -- Kaba kuvvet denemesine karşı: aynı IP değil ama aynı kod için saatte 20 denemeyle sınırla
  select count(*) into v_attempts from public.automation_logs
   where job_name = 'reservation_lookup' and details->>'code' = v_code and created_at > now() - interval '1 hour';
  if v_attempts >= 20 then
    return jsonb_build_object('ok', false, 'error', 'Çok fazla deneme yapıldı, bir süre sonra tekrar deneyin.');
  end if;
  insert into public.automation_logs (job_name, status, details)
    values ('reservation_lookup', 'attempt', jsonb_build_object('code', v_code));

  select r.reservation_code, r.status, r.check_in, r.check_out, r.guest_count,
         r.guest_paid_total, r.paid_amount, r.payment_status, r.deposit_status, r.deposit_due_at,
         rm.name as room_name
    into rec
    from public.reservations r
    left join public.rooms rm on rm.id = r.room_id
    join public.reservation_guests g on g.reservation_id = r.id and g.is_primary_guest
   where upper(r.reservation_code) = v_code
     and regexp_replace(coalesce(g.phone, ''), '\D', '', 'g') = v_phone
   limit 1;

  if rec.reservation_code is null then
    return jsonb_build_object('ok', false, 'error', 'Rezervasyon bulunamadı. Kod ve telefon numarasını kontrol edin.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'kod', rec.reservation_code, 'durum', rec.status,
    'oda', rec.room_name, 'giris', rec.check_in, 'cikis', rec.check_out, 'kisi', rec.guest_count,
    'toplam_tutar', rec.guest_paid_total, 'odenen', rec.paid_amount, 'odeme_durumu', rec.payment_status,
    'kapora_durumu', rec.deposit_status,
    'kapora_son_tarih', rec.deposit_due_at
  );
end;
$$;
revoke all on function public.lookup_reservation_status(text, text) from public, authenticated;
grant execute on function public.lookup_reservation_status(text, text) to anon;

-- Kapora 7 gün içinde gelmezse rezervasyonu iptal eder, oda serbest kalır; misafire ve Nurcan Abla'ya haber verir.
create or replace function public.wa_expire_unpaid_deposits()
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_n int := 0;
  rec record;
begin
  for rec in
    select r.id, r.reservation_code, r.room_id, r.check_in,
           (select regexp_replace(coalesce(g.phone, ''), '\D', '', 'g') from public.reservation_guests g
             where g.reservation_id = r.id and g.is_primary_guest limit 1) as phone
      from public.reservations r
     where r.deposit_status = 'pending'
       and r.deposit_due_at <= now()
       and r.status = 'confirmed'
     for update skip locked
  loop
    update public.reservations
       set status = 'cancelled', deposit_status = 'waived',
           notes = concat(coalesce(notes, ''), ' • [OTO-İPTAL] Kapora 7 gün içinde gelmedi, rezervasyon otomatik iptal edildi')
     where id = rec.id;
    if length(coalesce(rec.phone, '')) >= 10 then
      insert into public.automation_logs (job_name, status, details)
      values ('wa_outbox', 'pending', jsonb_build_object(
        'phone', rec.phone, 'source', 'deposit_expired', 'reservation_code', rec.reservation_code,
        'message', concat('Merhaba, ', rec.reservation_code, ' kodlu rezervasyonunuz için kapora süresi doldu, rezervasyonunuz iptal edildi ve oda serbest bırakıldı. Hâlâ konaklamak isterseniz bize tekrar yazabilirsiniz 🌿 — Moda Suite Hotel')
      ));
    end if;
    insert into public.automation_logs (job_name, status, details)
    values ('wa_staff_alert', rec.reservation_code, jsonb_build_object(
      'kind', 'deposit_expired', 'room_id', rec.room_id, 'check_in', rec.check_in
    ));
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'expired', v_n);
end;
$fn$;
revoke all on function public.wa_expire_unpaid_deposits() from public, anon, authenticated;
grant execute on function public.wa_expire_unpaid_deposits() to service_role;
