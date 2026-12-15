-- 030: Rezervasyon veri kaybı koruması
-- 1) reservation_history: reservations tablosundaki her UPDATE/DELETE öncesi satırın tam kopyası.
--    Hangi ekrandan / API'den / AI'dan gelirse gelsin hiçbir alan geri dönülemez şekilde kaybolmaz.
-- 2) Not koruması: notes alanı üzerine yazılırken eski nottaki ekstra/sipariş damgaları
--    ("[Ekstra: …]", "[İkram: …]", "| +₺100 Kahve …") yeni notta yoksa otomatik geri eklenir.

create table if not exists public.reservation_history (
  id bigserial primary key,
  reservation_id uuid not null,
  op text not null,
  changed_at timestamptz not null default now(),
  db_user text not null default current_user,
  changed_fields text[],
  old_row jsonb not null,
  new_row jsonb
);

create index if not exists reservation_history_res_idx on public.reservation_history (reservation_id, changed_at desc);

alter table public.reservation_history enable row level security;
-- Politika yok: yalnızca service role ve SECURITY DEFINER fonksiyonlar okur/yazar.

create or replace function public.trg_reservation_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  o jsonb := to_jsonb(old);
  n jsonb;
  diff text[];
begin
  if tg_op = 'UPDATE' then
    n := to_jsonb(new);
    select array_agg(k) into diff
    from jsonb_object_keys(o) k
    where k not in ('updated_at') and (o -> k) is distinct from (n -> k);
    if diff is null then
      return new;
    end if;
    insert into public.reservation_history (reservation_id, op, changed_fields, old_row, new_row)
    values (old.id, 'UPDATE', diff, o, n);
    return new;
  end if;
  insert into public.reservation_history (reservation_id, op, old_row)
  values (old.id, 'DELETE', o);
  return old;
end;
$$;

drop trigger if exists reservation_history_trg on public.reservations;
create trigger reservation_history_trg
after update or delete on public.reservations
for each row execute function public.trg_reservation_history();

create or replace function public.trg_reservation_note_guard()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  stamp text;
  kept text := coalesce(new.notes, '');
begin
  if old.notes is null or old.notes = '' or new.notes is not distinct from old.notes then
    return new;
  end if;
  for stamp in
    select m[1] from regexp_matches(old.notes, '(\[(?:Ekstra|İkram|Oda Servisi|Kahvaltı)[^\]]*\]|\|\s*\+₺[0-9.,]+[^|\[]*)', 'g') as m
  loop
    if position(btrim(stamp) in kept) = 0 then
      kept := btrim(kept || ' ' || btrim(stamp));
    end if;
  end loop;
  new.notes := nullif(kept, '');
  return new;
end;
$$;

drop trigger if exists reservation_note_guard_trg on public.reservations;
create trigger reservation_note_guard_trg
before update of notes on public.reservations
for each row execute function public.trg_reservation_note_guard();

-- Yönetici (patron) için son değişiklikleri okuma: istemci doğrudan tabloyu okuyamaz.
create or replace function public.get_reservation_history(p_reservation_id uuid)
returns table (changed_at timestamptz, op text, changed_fields text[], old_row jsonb, new_row jsonb)
language sql
security definer
set search_path = public
as $$
  select h.changed_at, h.op, h.changed_fields, h.old_row, h.new_row
  from public.reservation_history h
  where h.reservation_id = p_reservation_id
    and auth.role() = 'authenticated'
  order by h.changed_at desc
  limit 100;
$$;

revoke all on function public.get_reservation_history(uuid) from public, anon;
grant execute on function public.get_reservation_history(uuid) to authenticated;
