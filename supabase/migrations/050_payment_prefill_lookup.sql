-- 050: Ödeme sayfası ön doldurma fonksiyonu kaldırıldı (misafir bilgisini kendisi girer).
drop function if exists public.lookup_reservation_prefill(text);
