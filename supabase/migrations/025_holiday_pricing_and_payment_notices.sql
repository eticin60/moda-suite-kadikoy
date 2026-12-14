-- 025: Yılbaşı dönemi fiyatı (sunucu tarafı) + havale/EFT ödeme bildirimi (dekont yükleme)
--
-- 1) Yılbaşı dönemi: 28 Aralık – 3 Ocak arasındaki her gece (3 Ocak gecesi dahil) baz fiyat +%35.
--    Site (src/utils/pricing.js) ve panel aynı kuralı kullanır. Web rezervasyonu artık sunucuda da
--    hesaplanır: istemcinin gönderdiği tutar, sunucu tutarının %95'inden (VIP kupon payı) düşükse
--    sunucu tutarı yazılır. Böylece eski önbellekteki sayfa veya elle değiştirilen istek düşük fiyat yazamaz.
-- 2) payment_receipts: gizli bucket. Misafir (anon) yalnızca YÜKLER; yalnızca patron oturumu (authenticated) okur.
-- 3) payment_notices: misafirin ödeme bildirimi (ad soyad, telefon, T.C./pasaport, tutar, dekont yolu).
--    Anon tabloya doğrudan erişemez; yalnızca submit_payment_notice RPC'si ile kayıt ekler.

create or replace function public.is_holiday_night(p_night date)
returns boolean
language sql
immutable
as $$
  select (extract(month from p_night) = 12 and extract(day from p_night) >= 28)
      or (extract(month from p_night) = 1 and extract(day from p_night) <= 3);
$$;

create or replace function public.calc_stay_price(p_room_id int, p_check_in date, p_check_out date)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_wkday numeric;
  v_wkend numeric;
  v_total numeric := 0;
  v_base numeric;
  d date;
begin
  select coalesce(weekday_price, 0), coalesce(nullif(weekend_price, 0), weekday_price, 0)
    into v_wkday, v_wkend
    from public.rooms where id = p_room_id;
  if v_wkday is null or p_check_in is null or p_check_out is null or p_check_out <= p_check_in then
    return 0;
  end if;
  d := p_check_in;
  while d < p_check_out and d < p_check_in + 120 loop
    -- Cuma, Cumartesi, Pazar geceleri hafta sonu (sitedeki kural ile aynı)
    v_base := case when extract(dow from d) in (5, 6, 0) then v_wkend else v_wkday end;
    v_total := v_total + case when public.is_holiday_night(d) then round(v_base * 1.35) else v_base end;
    d := d + 1;
  end loop;
  return v_total;
end;
$$;

create or replace function public.create_public_web_reservation(
  p_room_number integer, p_check_in date, p_check_out date, p_guest_name text,
  p_guest_phone text default ''::text, p_guest_count integer default 2,
  p_total_amount numeric default 0, p_notes text default ''::text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_room_id int;
  v_code text;
  v_res_id uuid;
  v_server_total numeric;
  v_total numeric;
begin
  if p_check_in is null or p_check_out is null or p_check_out <= p_check_in then
    return jsonb_build_object('ok', false, 'error', 'Geçersiz giriş/çıkış tarihi.');
  end if;
  if p_check_in < (now() at time zone 'Europe/Istanbul')::date - 1 then
    return jsonb_build_object('ok', false, 'error', 'Geçmiş tarihe rezervasyon yapılamaz.');
  end if;

  select id into v_room_id from public.rooms where room_number = p_room_number::text and active = true limit 1;
  if v_room_id is null then
    return jsonb_build_object('ok', false, 'error', 'Geçersiz oda numarası.');
  end if;

  if exists (
    select 1 from public.reservations r
    where r.room_id = v_room_id
      and r.status not in ('cancelled', 'checked_out')
      and r.check_in < p_check_out
      and r.check_out > p_check_in
  ) then
    return jsonb_build_object('ok', false, 'error', 'Seçilen tarihlerde oda dolu.');
  end if;

  v_server_total := public.calc_stay_price(v_room_id, p_check_in, p_check_out);
  v_total := greatest(0, coalesce(p_total_amount, 0));
  if v_server_total > 0 and v_total < round(v_server_total * 0.95) then
    v_total := v_server_total;
  end if;

  v_code := 'WEB-' || to_char(p_check_in, 'YYYYMMDD') || '-R' || p_room_number || '-' || floor(100 + random() * 899)::int;

  insert into public.reservations (
    reservation_code, room_id, check_in, check_out, channel,
    guest_count, guest_paid_total, currency, paid_amount,
    payment_status, payment_collector, status, notes, raw_excel_text
  ) values (
    v_code, v_room_id, p_check_in, p_check_out, 'web',
    greatest(1, least(8, coalesce(p_guest_count, 2))), v_total, 'TRY', 0,
    'unpaid', 'hotel_cash', 'confirmed',
    concat('Direkt Web Rezervasyonu • Tel: ', coalesce(p_guest_phone, '—'), ' • ', left(coalesce(p_notes, ''), 300)),
    upper(left(coalesce(p_guest_name, 'Web Misafiri'), 80)) || E'\nWEB'
  ) returning id into v_res_id;

  insert into public.reservation_guests (reservation_id, full_name, phone)
  values (v_res_id, coalesce(nullif(trim(left(p_guest_name, 80)), ''), 'Web Misafiri'), nullif(trim(left(p_guest_phone, 30)), ''));

  return jsonb_build_object('ok', true, 'reservation_code', v_code, 'id', v_res_id, 'total', v_total);
end;
$function$;

-- Dekont deposu
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment_receipts', 'payment_receipts', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists anon_insert_payment_receipts on storage.objects;
create policy anon_insert_payment_receipts on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'payment_receipts' and (storage.foldername(name))[1] = 'receipts');

drop policy if exists auth_read_payment_receipts on storage.objects;
create policy auth_read_payment_receipts on storage.objects
  for select to authenticated
  using (bucket_id = 'payment_receipts');

-- Ödeme bildirimleri
create table if not exists public.payment_notices (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  reservation_code text,
  reservation_id uuid references public.reservations(id) on delete set null,
  full_name text not null,
  phone text not null,
  id_number text,
  amount numeric(12,2),
  method text not null default 'havale',
  receipt_path text not null,
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_at timestamptz
);

alter table public.payment_notices enable row level security;

drop policy if exists payment_notices_auth_all on public.payment_notices;
create policy payment_notices_auth_all on public.payment_notices
  for all to authenticated using (true) with check (true);

revoke all on public.payment_notices from anon;

create or replace function public.submit_payment_notice(
  p_reservation_code text, p_full_name text, p_phone text, p_id_number text,
  p_amount numeric, p_receipt_path text, p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_code text := upper(trim(coalesce(p_reservation_code, '')));
  v_res_id uuid;
  v_id uuid;
begin
  if length(trim(coalesce(p_full_name, ''))) < 3 then
    return jsonb_build_object('ok', false, 'error', 'Ad soyad eksik.');
  end if;
  if length(v_phone) < 10 then
    return jsonb_build_object('ok', false, 'error', 'Telefon numarası geçersiz.');
  end if;
  if length(regexp_replace(coalesce(p_id_number, ''), '\s', '', 'g')) < 5 then
    return jsonb_build_object('ok', false, 'error', 'T.C. kimlik veya pasaport numarası eksik.');
  end if;
  if coalesce(p_receipt_path, '') !~ '^receipts/[A-Za-z0-9._-]+$' then
    return jsonb_build_object('ok', false, 'error', 'Dekont dosyası bulunamadı.');
  end if;
  if (select count(*) from public.payment_notices
      where regexp_replace(phone, '\D', '', 'g') = v_phone and created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('ok', false, 'error', 'Çok fazla bildirim gönderildi. Lütfen WhatsApp üzerinden yazın.');
  end if;

  if v_code <> '' then
    select id into v_res_id from public.reservations where upper(reservation_code) = v_code limit 1;
  end if;

  insert into public.payment_notices (reservation_code, reservation_id, full_name, phone, id_number, amount, receipt_path, note)
  values (nullif(left(v_code, 40), ''), v_res_id, left(trim(p_full_name), 100), left(trim(p_phone), 30),
          left(trim(p_id_number), 30), nullif(greatest(0, coalesce(p_amount, 0)), 0), p_receipt_path, left(coalesce(p_note, ''), 500))
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id, 'matched_reservation', v_res_id is not null);
end;
$$;

revoke execute on function public.submit_payment_notice(text, text, text, text, numeric, text, text) from public;
grant execute on function public.submit_payment_notice(text, text, text, text, numeric, text, text) to anon, authenticated;
revoke execute on function public.calc_stay_price(int, date, date) from public, anon;
grant execute on function public.calc_stay_price(int, date, date) to authenticated, service_role;
