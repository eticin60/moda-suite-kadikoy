-- 051: Misafir sayfası (Arka Bahçe QR) işlemleri + Fikret personel kaydı.
-- Tekrar çalıştırılabilir. Supabase SQL Editor'da bir kez çalıştırın (site yayınından önce ya da sonra olabilir).
begin;

drop function if exists public.lookup_reservation_prefill(text);

-- Ortak yardımcılar ---------------------------------------------------------------------------------------
create index if not exists automation_logs_job_created_idx on public.automation_logs (job_name, created_at desc);

create or replace function public.guest_rate_ok(p_job text, p_key text, p_max_key int, p_max_all int, p_window interval default interval '1 hour')
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare n_key int; n_all int;
begin
  select count(*) filter (where details->>'key' = p_key), count(*) into n_key, n_all
    from public.automation_logs where job_name = p_job and created_at > now() - p_window;
  if n_key >= p_max_key or n_all >= p_max_all then return false; end if;
  insert into public.automation_logs (job_name, status, details) values (p_job, 'attempt', jsonb_build_object('key', p_key));
  return true;
end $$;
revoke all on function public.guest_rate_ok(text, text, int, int, interval) from public, anon, authenticated;

-- Odada şu an kalan misafirin rezervasyonu (kod + oda birlikte tutmalı)
create or replace function public.guest_active_stay(p_code text, p_room text)
returns table (id uuid, reservation_code text, room_id int, room_number text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select r.id, r.reservation_code, r.room_id, rm.room_number
    from public.reservations r join public.rooms rm on rm.id = r.room_id
   where length(trim(coalesce(p_code, ''))) >= 5
     and upper(r.reservation_code) = upper(trim(p_code))
     and rm.room_number = trim(coalesce(p_room, ''))
     and r.status = 'checked_in'
     and r.check_out >= (now() at time zone 'Europe/Istanbul')::date
   limit 1
$$;
revoke all on function public.guest_active_stay(text, text) from public, anon, authenticated;

-- 1) QR sipariş: fiyat, indirim ve toplam sunucuda hesaplanır ----------------------------------------------
create or replace function public.guest_submit_order(
  p_unit_type text, p_unit text, p_items jsonb, p_tip_percent int default 0,
  p_payment_method text default 'nakit', p_reservation_code text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_type text := lower(trim(coalesce(p_unit_type, '')));
  v_unit text := trim(coalesce(p_unit, ''));
  v_pay text := lower(trim(coalesce(p_payment_method, 'nakit')));
  v_tip_pct int := least(30, greatest(0, coalesce(p_tip_percent, 0)));
  v_room_id int; v_table text; v_stay record; v_sub numeric := 0; v_disc numeric; v_tip numeric; v_total numeric;
  v_code text; v_order uuid; v_n int; v_posted boolean; v_sum text;
begin
  if v_type = 'oda' then
    select id into v_room_id from public.rooms where room_number = v_unit and active limit 1;
    if v_room_id is null then raise exception 'Oda bulunamadı. Lütfen QR kodu yeniden okutun.'; end if;
  elsif v_type = 'masa' then
    select table_number into v_table from public.garden_tables where active and ltrim(table_number, '0') = ltrim(v_unit, '0') limit 1;
    if v_table is null then raise exception 'Masa bulunamadı. Lütfen QR kodu yeniden okutun.'; end if;
  else
    raise exception 'Lütfen masanızdaki veya odanızdaki QR kodu okutun.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'Sepetiniz boş veya geçersiz.';
  end if;
  if not public.guest_rate_ok('guest_order_try', v_type || ':' || v_unit, 12, 120) then
    raise exception 'Çok fazla deneme yapıldı. Lütfen personelimize haber verin.';
  end if;

  select null::uuid as id, null::text as reservation_code, null::int as room_id, null::text as room_number into v_stay;
  if trim(coalesce(p_reservation_code, '')) <> '' then
    if v_type = 'oda' then
      select * into v_stay from public.guest_active_stay(p_reservation_code, v_unit);
    else -- bahçede oturan otel misafiri: kodu geçerliyse indirim ve oda hesabı kendi odasına
      select s.* into v_stay from public.rooms rm cross join lateral public.guest_active_stay(p_reservation_code, rm.room_number) s limit 1;
    end if;
  end if;
  if v_pay = 'oda_folyo' and v_stay.id is null then
    return jsonb_build_object('ok', false, 'error', 'Oda hesabına yazmak için otelde konaklıyor olmanız ve misafir girişi yapmanız gerekir.'); -- deneme sayacı korunsun
  end if;

  create temp table if not exists _cart (menu_id uuid, name text, price numeric, qty int) on commit drop;
  delete from _cart;
  insert into _cart
  select m.id, m.name, m.price, least(20, sum(greatest(1, coalesce(nullif(x->>'qty', '')::int, 1))))::int
    from jsonb_array_elements(p_items) x join public.cafe_menu_items m on m.id = (x->>'menu_item_id')::uuid and m.active
   group by m.id, m.name, m.price;
  select count(*), coalesce(sum(price * qty), 0), string_agg(qty || '× ' || name, ', ') into v_n, v_sub, v_sum from _cart;
  if v_n = 0 then raise exception 'Seçtiğiniz ürünler şu an menüde yok. Lütfen menüyü yenileyin.'; end if;
  if v_sub > 30000 then raise exception 'Bu tutar için lütfen personelimize sipariş verin.'; end if;

  v_disc := case when v_stay.id is not null then round(v_sub * 0.10) else 0 end;
  v_tip := round((v_sub - v_disc) * v_tip_pct / 100.0);
  v_total := v_sub - v_disc + v_tip;
  v_posted := v_pay = 'oda_folyo';
  v_code := 'AB-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.folio_orders (order_code, source_type, table_number, room_id, reservation_id, status, subtotal,
                                   discount_rate, tip_amount, total_amount, payment_method, posted_to_folio)
  values (v_code, v_type, v_table, case when v_type = 'oda' then v_room_id else v_stay.room_id end, v_stay.id, 'preparing', v_sub,
          case when v_stay.id is not null then 10 else 0 end, v_tip, v_total,
          case when v_pay in ('oda_folyo', 'nakit', 'pos_kart', 'iban') then v_pay else 'nakit' end, v_posted)
  returning id into v_order;
  insert into public.folio_order_items (order_id, menu_item_id, item_name, quantity, unit_price, line_total)
  select v_order, menu_id, name, qty, price, price * qty from _cart;

  -- Oda hesabı: tek kaynak reservation_extras (tetikleyici toplamı günceller, oda detayında kalem olarak görünür)
  if v_posted then
    insert into public.reservation_extras (reservation_id, category, item_name, description, quantity, unit_price, currency, created_by)
    values (v_stay.id, 'bahce', 'Arka Bahçe siparişi ' || v_code, left(v_sum, 400), 1, v_total, 'TRY', 'QR sipariş');
  end if;
  if trim(coalesce(p_note, '')) <> '' then
    insert into public.automation_logs (job_name, status, details)
    values ('guest_order_note', 'new', jsonb_build_object('order_code', v_code, 'note', left(trim(p_note), 300)));
  end if;
  return jsonb_build_object('ok', true, 'order_code', v_code, 'subtotal', v_sub, 'discount', v_disc, 'tip', v_tip,
                            'total', v_total, 'posted_to_folio', v_posted);
end $$;

-- Konaklayan misafirin kendi odasına yazılan / odasından verdiği siparişler (yalnız kendi konaklaması)
create or replace function public.guest_my_orders(p_room text, p_reservation_code text)
returns table (id uuid, order_code text, total_amount numeric, status text, payment_method text, created_at timestamptz)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select o.id, o.order_code, o.total_amount, o.status, o.payment_method, o.created_at
    from public.guest_active_stay(p_reservation_code, p_room) s
    join public.folio_orders o on o.reservation_id = s.id
   order by o.created_at desc limit 8
$$;

-- 2) Oda talebi -------------------------------------------------------------------------------------------
create or replace function public.guest_room_request(p_room text, p_reservation_code text, p_kind text, p_note text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_stay record; v_kind text := case when p_kind = 'dirty' then 'dirty' else 'inspecting' end;
begin
  if not public.guest_rate_ok('guest_request_try', trim(coalesce(p_room, '')), 15, 150) then
    raise exception 'Çok fazla istek gönderildi. Lütfen resepsiyonu arayın.';
  end if;
  select * into v_stay from public.guest_active_stay(p_reservation_code, p_room);
  if v_stay.id is null then return jsonb_build_object('ok', false, 'error', 'Bu oda için aktif konaklama bulunamadı. Lütfen misafir girişi yapın.'); end if;
  insert into public.housekeeping_logs (room_id, status, note, staff_name)
  values (v_stay.room_id, v_kind, 'Misafir Talebi (Oda ' || v_stay.room_number || '): ' || left(trim(coalesce(p_note, '')), 300),
          'Oda ' || v_stay.room_number || ' Misafiri');
  update public.rooms set housekeeping_status = v_kind where id = v_stay.room_id;
  return jsonb_build_object('ok', true);
end $$;

-- 3) Geri bildirim ----------------------------------------------------------------------------------------
create or replace function public.guest_submit_feedback(p_unit text, p_note text, p_reservation_code text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if length(trim(coalesce(p_note, ''))) < 2 then raise exception 'Lütfen mesajınızı yazın.'; end if;
  if not public.guest_rate_ok('guest_feedback_try', left(coalesce(p_unit, '-'), 40), 6, 60) then
    raise exception 'Çok fazla mesaj gönderildi. Lütfen resepsiyona iletin.';
  end if;
  insert into public.automation_logs (job_name, status, details)
  values ('guest_feedback', 'mesaj', jsonb_build_object('unit', left(coalesce(p_unit, ''), 60), 'guest', 'Misafir',
          'note', left(trim(p_note), 1000), 'reservation_code', nullif(left(trim(coalesce(p_reservation_code, '')), 40), ''), 'created_at', now()));
  return jsonb_build_object('ok', true);
end $$;

-- 4) Arka Bahçe masa rezervasyonu -------------------------------------------------------------------------
create or replace function public.guest_book_table(p_guest_name text, p_phone text, p_guest_count int, p_date date,
  p_time text, p_zone text default null, p_notes text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_id uuid; v_code text := 'AB-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));
begin
  if length(trim(coalesce(p_guest_name, ''))) < 3 then raise exception 'Lütfen ad soyad yazın.'; end if;
  if length(v_phone) not between 10 and 15 then raise exception 'Lütfen geçerli bir telefon numarası yazın.'; end if;
  if p_guest_count is null or p_guest_count not between 1 and 40 then raise exception 'Kişi sayısı 1 ile 40 arasında olmalı.'; end if;
  if p_date is null or p_date < v_today or p_date > v_today + 120 then raise exception 'Lütfen bugünden sonraki bir tarih seçin.'; end if;
  if coalesce(p_time, '') !~ '^[0-2][0-9]:[0-5][0-9]$' then raise exception 'Lütfen saat seçin.'; end if;
  if p_date = v_today and p_time < to_char(now() at time zone 'Europe/Istanbul', 'HH24:MI') then raise exception 'Seçtiğiniz saat geçti.'; end if;
  if not public.guest_rate_ok('guest_table_try', v_phone, 4, 40) then raise exception 'Çok fazla deneme yapıldı. Lütfen bizi arayın.'; end if;
  insert into public.table_reservations (booking_code, guest_name, phone, guest_count, reserved_date, reserved_time, zone_preference, status, notes)
  values (v_code, left(trim(p_guest_name), 80), v_phone, p_guest_count, p_date, p_time, left(coalesce(nullif(trim(p_zone), ''), 'Avlu Sedir'), 60),
          'pending', left(nullif(trim(coalesce(p_notes, '')), ''), 300))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'booking_code', v_code);
end $$;
drop policy if exists "Public insert table reservations" on public.table_reservations;

-- 5) Dijital hesaplar: deneme sınırı -----------------------------------------------------------------------
create or replace function public.get_guest_digital_amenities(p_reservation_code text)
returns table (service_name text, account_email text, account_secret text, notes text)
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_code text := upper(trim(coalesce(p_reservation_code, '')));
begin
  if length(v_code) < 5 or not public.guest_rate_ok('guest_amenities_try', v_code, 30, 200) then return; end if;
  if not exists (
    select 1 from public.reservations r where upper(r.reservation_code) = v_code
       and (r.status = 'checked_in' or (r.status = 'confirmed' and r.reservation_code not ilike 'WEB-%'))
       and r.check_in <= (now() at time zone 'Europe/Istanbul')::date
       and r.check_out >= (now() at time zone 'Europe/Istanbul')::date) then return; end if;
  return query select h.service_name, h.account_email, h.account_secret, h.notes
    from public.hotel_digital_accounts h where h.share_with_checked_in = true order by h.service_name;
end $$;

-- 6) Online giriş: oda numarasıyla girişte rezervasyon kodu dönmez, kişi sayısı ve deneme sınırlı -------------
create or replace function public.submit_self_checkin(
  p_reservation_code text default null, p_room_number integer default null, p_full_name text default '',
  p_id_type text default 'TC_KIMLIK', p_id_number text default '', p_nationality text default 'TR',
  p_phone text default null, p_birth_date date default null, p_gender text default 'belirtilmedi')
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_code text := upper(trim(coalesce(p_reservation_code, '')));
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_res record; v_first text; v_last text; v_guest uuid; v_dup uuid; v_id text := upper(trim(coalesce(p_id_number, '')));
begin
  if length(trim(coalesce(p_full_name, ''))) < 3 or length(v_id) < 5 then
    raise exception 'Ad Soyad ve Kimlik/Pasaport numarası zorunludur.';
  end if;
  if not public.guest_rate_ok('guest_checkin_try', coalesce(nullif(v_code, ''), 'oda:' || coalesce(p_room_number::text, '-')), 10, 100) then
    raise exception 'Çok fazla deneme yapıldı. Lütfen resepsiyona başvurun.';
  end if;
  select null::uuid as id into v_res;
  if v_code <> '' then
    select r.id, r.reservation_code, r.check_in, r.check_out, r.guest_count, rm.room_number into v_res
      from public.reservations r join public.rooms rm on rm.id = r.room_id
     where upper(r.reservation_code) = v_code and r.status in ('confirmed', 'checked_in') limit 1;
  elsif p_room_number is not null then
    select r.id, r.reservation_code, r.check_in, r.check_out, r.guest_count, rm.room_number into v_res
      from public.reservations r join public.rooms rm on rm.id = r.room_id
     where rm.room_number = p_room_number::text and r.check_in <= v_today and r.check_out >= v_today
       and r.status in ('confirmed', 'checked_in') order by r.check_in desc limit 1;
  end if;
  if v_res.id is null then perform pg_sleep(1); raise exception 'Eşleşen aktif rezervasyon bulunamadı. Lütfen rezervasyon kodunuzu kontrol edin.'; end if;

  select id into v_dup from public.reservation_guests where reservation_id = v_res.id and upper(trim(coalesce(id_number, ''))) = v_id limit 1;
  -- Rezervasyonda kimliği boş duran aynı isimli kişi varsa yeni kişi açılmaz, onun kaydı tamamlanır
  if v_dup is null then
    update public.reservation_guests g set
        id_type = case when p_id_type in ('TC_KIMLIK', 'PASAPORT', 'EHLIYET') then p_id_type else 'TC_KIMLIK' end,
        id_number = left(v_id, 30), nationality = upper(left(coalesce(nullif(trim(p_nationality), ''), 'TR'), 40)),
        phone = coalesce(nullif(trim(g.phone), ''), nullif(left(trim(coalesce(p_phone, '')), 25), '')),
        birth_date = coalesce(g.birth_date, p_birth_date)
     where g.id = (select x.id from public.reservation_guests x
                    where x.reservation_id = v_res.id and coalesce(trim(x.id_number), '') = ''
                      and lower(translate(regexp_replace(trim(x.full_name), '\s+', ' ', 'g'), 'İIıŞşĞğÜüÖöÇç', 'iiissgguuoocc'))
                        = lower(translate(regexp_replace(trim(p_full_name), '\s+', ' ', 'g'), 'İIıŞşĞğÜüÖöÇç', 'iiissgguuoocc'))
                    order by x.is_primary_guest desc limit 1)
    returning g.id into v_dup;
  end if;
  if v_dup is null then
    if (select count(*) from public.reservation_guests where reservation_id = v_res.id) >= greatest(coalesce(v_res.guest_count, 1), 1) + 4 then
      raise exception 'Bu rezervasyon için kişi sınırına ulaşıldı. Lütfen resepsiyona başvurun.';
    end if;
    v_first := split_part(trim(p_full_name), ' ', 1);
    v_last := nullif(trim(substring(trim(p_full_name) from length(v_first) + 2)), '');
    insert into public.reservation_guests (reservation_id, is_primary_guest, first_name, last_name, full_name, gender, birth_date,
                                           nationality, id_type, id_number, phone, kbs_reported)
    values (v_res.id, false, left(v_first, 60), left(v_last, 80), left(trim(p_full_name), 120),
            case when p_gender in ('erkek', 'kadin', 'diger') then p_gender else 'belirtilmedi' end, p_birth_date,
            upper(left(coalesce(nullif(trim(p_nationality), ''), 'TR'), 40)),
            case when p_id_type in ('TC_KIMLIK', 'PASAPORT', 'EHLIYET') then p_id_type else 'TC_KIMLIK' end,
            left(v_id, 30), nullif(left(trim(coalesce(p_phone, '')), 25), ''), false)
    returning id into v_guest;
  else
    v_guest := v_dup;
  end if;
  return jsonb_build_object('ok', true, 'guest_id', v_guest, 'reservation_code', case when v_code <> '' then v_res.reservation_code end,
    'room_number', v_res.room_number, 'check_in', v_res.check_in, 'check_out', v_res.check_out);
end $$;

-- 7) İzinler ----------------------------------------------------------------------------------------------
revoke all on function public.guest_submit_order(text, text, jsonb, int, text, text, text) from public;
revoke all on function public.guest_room_request(text, text, text, text) from public;
revoke all on function public.guest_my_orders(text, text) from public;
grant execute on function public.guest_my_orders(text, text) to anon, authenticated;
revoke all on function public.guest_submit_feedback(text, text, text) from public;
revoke all on function public.guest_book_table(text, text, int, date, text, text, text) from public;
grant execute on function public.guest_submit_order(text, text, jsonb, int, text, text, text) to anon, authenticated;
grant execute on function public.guest_room_request(text, text, text, text) to anon, authenticated;
grant execute on function public.guest_submit_feedback(text, text, text) to anon, authenticated;
grant execute on function public.guest_book_table(text, text, int, date, text, text, text) to anon, authenticated;
revoke execute on function public.staff_pin_hash_trigger() from public, anon, authenticated;
drop policy if exists anon_insert_id_docs on storage.objects; -- misafir sayfası artık kimlik fotoğrafı yüklemez
update storage.buckets set file_size_limit = 10485760 where id = 'id_documents' and file_size_limit is null;

-- 8) Fikret: panelde kendi personel kaydı. PIN'i yoktur: kilitli değer hiçbir PIN ile eşleşmez (bot PIN kullanmaz). --
insert into public.staff_members (staff_code, full_name, role, pin_code, active)
values ('FIKRET01', 'Fikret (AI)', 'developer', 'h1$kilitli-' || replace(gen_random_uuid()::text, '-', ''), true)
on conflict (staff_code) do nothing;

commit;
