-- 052: Misafir oturumu (otel ve Arka Bahçe ayrı), Wi-Fi yalnız odaya girişi yapılmış misafire, oda tablosu herkese açık alanları.
-- ÖNCE 051'i, sonra YENİ SİTE YAYINLANDIKTAN SONRA bunu çalıştırın (eski site eski girişleri kullanıyordu).
-- Tekrar çalıştırılabilir.
begin;

-- 1) Oda tablosu: takvim anahtarı ve iç notlar herkese açık okumadan çıkar -----------------------------------
revoke select on public.rooms from anon;
grant select (id, room_number, slug, name, category, area_m2, capacity, weekday_price, weekend_price, is_public, active,
              created_at, updated_at, housekeeping_status) on public.rooms to anon;

-- 2) Oturumlar: tarayıcıya rastgele anahtar verilir, burada yalnız özeti durur --------------------------------
create table if not exists public.guest_sessions (
  token_hash text primary key,
  reservation_id uuid references public.reservations(id) on delete cascade,
  customer_id uuid references public.cafe_customers(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check ((reservation_id is null) <> (customer_id is null))
);
alter table public.guest_sessions enable row level security; -- politika yok: yalnız aşağıdaki işlevler okur
revoke all on public.guest_sessions from anon, authenticated;

create or replace function public.guest_session_new(p_reservation uuid, p_customer uuid, p_expires timestamptz)
returns text language plpgsql security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
declare v_token text := encode(gen_random_bytes(24), 'hex');
begin
  delete from public.guest_sessions where expires_at < now();
  insert into public.guest_sessions (token_hash, reservation_id, customer_id, expires_at)
  values (encode(digest(v_token, 'sha256'), 'hex'), p_reservation, p_customer, p_expires);
  return v_token;
end $$;
revoke all on function public.guest_session_new(uuid, uuid, timestamptz) from public, anon, authenticated;

create or replace function public.guest_session_end(p_token text)
returns void language sql security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
  delete from public.guest_sessions where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

-- 3) Otel misafiri girişi: T.C. / pasaport no + oda numarası, deneme sınırlı ----------------------------------
create or replace function public.hotel_guest_login(p_id_number text, p_password text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_id text := regexp_replace(upper(coalesce(p_id_number, '')), '\s', '', 'g');
  v_pw text := upper(trim(coalesce(p_password, '')));
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_rec record;
begin
  -- Kimlik numarası günlüğe yazılmaz: yalnız kısaltılmış özeti sayaç anahtarı olur
  if length(v_id) < 5 or v_pw = '' then
    return jsonb_build_object('ok', false, 'error', 'Kimlik numaranızı ve oda numaranızı yazın.');
  end if;
  if not public.guest_rate_ok('guest_login_try', left(md5(v_id), 8), 8, 400) then
    return jsonb_build_object('ok', false, 'error', 'Çok fazla deneme yapıldı. Lütfen resepsiyona başvurun.');
  end if;
  select r.id, r.reservation_code, r.check_in, r.check_out, r.status, g.full_name, g.nationality, rm.room_number, rm.name as room_name
    into v_rec
    from public.reservation_guests g
    join public.reservations r on r.id = g.reservation_id
    join public.rooms rm on rm.id = r.room_id
   where regexp_replace(upper(coalesce(g.id_number, '')), '\s', '', 'g') = v_id
     and r.status not in ('checked_out', 'cancelled', 'no_show')
     and r.check_out >= v_today
     and (v_pw = upper(trim(rm.room_number::text)) or v_pw = upper(trim(r.reservation_code)))
   order by (r.status = 'checked_in') desc, r.check_in
   limit 1;
  if v_rec.id is null then
    perform pg_sleep(1);
    return jsonb_build_object('ok', false, 'error', 'Kimlik numarası veya oda numarası hatalı ya da aktif konaklama bulunamadı.');
  end if;
  return jsonb_build_object('ok', true, 'full_name', v_rec.full_name, 'nationality', v_rec.nationality,
    'reservation_code', v_rec.reservation_code, 'room_number', v_rec.room_number, 'room_name', v_rec.room_name,
    'check_in', v_rec.check_in, 'check_out', v_rec.check_out, 'checked_in', v_rec.status = 'checked_in',
    'token', public.guest_session_new(v_rec.id, null, (v_rec.check_out + 1)::timestamp at time zone 'Europe/Istanbul'));
end $$;

-- Oturum hâlâ geçerli mi? Çıkış yapılınca / süre bitince ok=false döner ve sayfa kapanır.
-- Wi-Fi ve dijital hesaplar yalnız odaya girişi yapılmış (checked_in) konaklamada gelir.
create or replace function public.guest_session_info(p_token text)
returns jsonb language sql stable security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
  select coalesce((
    select jsonb_build_object('ok', true, 'reservation_code', r.reservation_code, 'room_number', rm.room_number, 'room_name', rm.name,
             'check_in', r.check_in, 'check_out', r.check_out, 'checked_in', r.status = 'checked_in',
             'accounts', case when r.status = 'checked_in' then coalesce((
                select jsonb_agg(jsonb_build_object('service_name', h.service_name, 'account_email', h.account_email,
                                                    'account_secret', h.account_secret, 'notes', h.notes) order by h.service_name)
                  from public.hotel_digital_accounts h where h.share_with_checked_in), '[]'::jsonb) else '[]'::jsonb end)
      from public.guest_sessions s
      join public.reservations r on r.id = s.reservation_id
      join public.rooms rm on rm.id = r.room_id
     where s.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and s.expires_at > now()
       and r.status not in ('checked_out', 'cancelled', 'no_show')
       and r.check_out >= (now() at time zone 'Europe/Istanbul')::date
  ), jsonb_build_object('ok', false))
$$;
-- Yalnız rezervasyon kodu bilen artık şifre göremez
revoke all on function public.get_guest_digital_amenities(text) from public, anon, authenticated;

-- 4) Arka Bahçe üyeliği: otelden tamamen ayrı, telefon + şifre -------------------------------------------------
alter table public.cafe_customers add column if not exists password_hash text;
alter table public.cafe_customers add column if not exists kvkk_accepted_at timestamptz;
create unique index if not exists cafe_customers_phone_uidx on public.cafe_customers (phone);
alter table public.folio_orders add column if not exists cafe_customer_id uuid references public.cafe_customers(id) on delete set null;
drop function if exists public.cafe_customer_login(text);
drop function if exists public.cafe_customer_register(text, text, text);
drop function if exists public.cafe_customer_auth(text, text, text);

create or replace function public.cafe_phone(p text) returns text language sql immutable set search_path to 'public', 'pg_temp' as $$
  select case when d ~ '^5\d{9}$' then '90' || d when d ~ '^05\d{9}$' then '9' || d when d ~ '^00' then substr(d, 3) else d end
    from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;

create or replace function public.cafe_member_register(p_full_name text, p_phone text, p_password text, p_email text default null, p_kvkk boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
declare v_phone text := public.cafe_phone(p_phone); v_name text := left(trim(coalesce(p_full_name, '')), 80); v_old record; v_id uuid;
begin
  if length(v_name) < 3 then return jsonb_build_object('ok', false, 'error', 'Lütfen ad soyad yazın.'); end if;
  if length(v_phone) not between 10 and 15 then return jsonb_build_object('ok', false, 'error', 'Lütfen geçerli bir telefon numarası yazın.'); end if;
  if length(coalesce(p_password, '')) not between 6 and 72 then return jsonb_build_object('ok', false, 'error', 'Şifre en az 6 karakter olmalı.'); end if;
  if not coalesce(p_kvkk, false) then return jsonb_build_object('ok', false, 'error', 'Üyelik için aydınlatma metnini okuduğunuzu işaretleyin.'); end if;
  if not public.guest_rate_ok('cafe_register_try', v_phone, 5, 60) then
    return jsonb_build_object('ok', false, 'error', 'Çok fazla deneme yapıldı. Lütfen daha sonra tekrar deneyin.');
  end if;
  select id, password_hash into v_old from public.cafe_customers where phone = v_phone;
  if v_old.password_hash is not null then
    return jsonb_build_object('ok', false, 'error', 'Bu telefon numarası kayıtlı. Lütfen giriş yapın.');
  end if;
  insert into public.cafe_customers (full_name, phone, email, password_hash, kvkk_accepted_at)
  values (v_name, v_phone, nullif(left(lower(trim(coalesce(p_email, ''))), 120), ''), crypt(p_password, gen_salt('bf', 8)), now())
  on conflict (phone) do update set full_name = excluded.full_name, email = excluded.email,
         password_hash = excluded.password_hash, kvkk_accepted_at = excluded.kvkk_accepted_at
  returning id into v_id;
  return jsonb_build_object('ok', true, 'full_name', v_name, 'phone', v_phone, 'token', public.guest_session_new(null, v_id, now() + interval '30 days'));
end $$;

create or replace function public.cafe_member_login(p_phone text, p_password text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
declare v_phone text := public.cafe_phone(p_phone); v_c record;
begin
  if not public.guest_rate_ok('cafe_login_try', left(v_phone, 20), 8, 300) then
    return jsonb_build_object('ok', false, 'error', 'Çok fazla deneme yapıldı. Lütfen bir saat sonra tekrar deneyin.');
  end if;
  select id, full_name, phone, password_hash into v_c from public.cafe_customers where phone = v_phone;
  if v_c.password_hash is null or crypt(coalesce(p_password, ''), v_c.password_hash) <> v_c.password_hash then
    perform pg_sleep(0.5);
    return jsonb_build_object('ok', false, 'error', 'Telefon veya şifre hatalı.');
  end if;
  return jsonb_build_object('ok', true, 'full_name', v_c.full_name, 'phone', v_c.phone,
                            'token', public.guest_session_new(null, v_c.id, now() + interval '30 days'));
end $$;

create or replace function public.cafe_member_info(p_token text)
returns jsonb language sql stable security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
  select coalesce((
    select jsonb_build_object('ok', true, 'full_name', c.full_name, 'phone', c.phone, 'orders', coalesce((
             select jsonb_agg(jsonb_build_object('order_code', o.order_code, 'total_amount', o.total_amount, 'status', o.status, 'created_at', o.created_at) order by o.created_at desc)
               from (select * from public.folio_orders where cafe_customer_id = c.id order by created_at desc limit 10) o), '[]'::jsonb))
      from public.guest_sessions s join public.cafe_customers c on c.id = s.customer_id
     where s.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and s.expires_at > now() and c.password_hash is not null
  ), jsonb_build_object('ok', false))
$$;

-- Üyenin az önce verdiği sipariş kendi geçmişine bağlanır
create or replace function public.cafe_member_link_order(p_token text, p_order_code text)
returns void language sql security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
  update public.folio_orders o set cafe_customer_id = s.customer_id
    from public.guest_sessions s
   where s.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and s.expires_at > now() and s.customer_id is not null
     and o.order_code = p_order_code and o.cafe_customer_id is null and o.reservation_id is null and o.created_at > now() - interval '10 minutes'
$$;

-- Şifre sıfırlama (panelden): tüm oturumları kapatır, üye aynı telefonla yeniden kayıt olur
create or replace function public.cafe_member_reset() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if old.password_hash is not null and new.password_hash is null then delete from public.guest_sessions where customer_id = new.id; end if;
  return new;
end $$;
drop trigger if exists cafe_member_reset_trg on public.cafe_customers;
create trigger cafe_member_reset_trg after update of password_hash on public.cafe_customers for each row execute function public.cafe_member_reset();

-- 5) İzinler --------------------------------------------------------------------------------------------------
revoke all on function public.cafe_member_reset() from public, anon, authenticated;
revoke all on function public.cafe_phone(text) from public, anon, authenticated;
revoke all on function public.guest_session_end(text) from public;
revoke all on function public.hotel_guest_login(text, text) from public;
revoke all on function public.guest_session_info(text) from public;
revoke all on function public.cafe_member_register(text, text, text, text, boolean) from public;
revoke all on function public.cafe_member_login(text, text) from public;
revoke all on function public.cafe_member_info(text) from public;
revoke all on function public.cafe_member_link_order(text, text) from public;
grant execute on function public.guest_session_end(text) to anon, authenticated;
grant execute on function public.hotel_guest_login(text, text) to anon, authenticated;
grant execute on function public.guest_session_info(text) to anon, authenticated;
grant execute on function public.cafe_member_register(text, text, text, text, boolean) to anon, authenticated;
grant execute on function public.cafe_member_login(text, text) to anon, authenticated;
grant execute on function public.cafe_member_info(text) to anon, authenticated;
grant execute on function public.cafe_member_link_order(text, text) to anon, authenticated;

commit;
