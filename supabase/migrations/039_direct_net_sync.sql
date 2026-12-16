-- 039: Direkt (OTA dışı) rezervasyonlarda "net bize geçen" tutarı satış fiyatına bağlı kalsın.
-- Sorun: panelde oda fiyatı elle değiştirildiğinde guest_paid_total güncelleniyor ama
-- net_payout_to_hotel eski değerde kalıyordu (ör. 4750 kaldı, fiyat 2500'e indirildi).
-- OTA kanallarında (airbnb/expedia/booking/hotels_com) net ayrı tutulur (ödeme dökümünden), dokunulmaz.

create or replace function public.trg_reservation_direct_net()
returns trigger
language plpgsql
as $$
begin
  if coalesce(lower(new.channel), 'direct') not in ('airbnb', 'expedia', 'booking', 'hotels_com') then
    new.net_payout_to_hotel := greatest(0, coalesce(new.guest_paid_total, 0) - coalesce(new.platform_commission, 0));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_reservations_direct_net on public.reservations;
create trigger trg_reservations_direct_net
  before insert or update of guest_paid_total, platform_commission, channel, net_payout_to_hotel
  on public.reservations
  for each row execute function public.trg_reservation_direct_net();

-- Mevcut tutarsız direkt kayıtları düzelt (devir sonrası, 1 Ara 2026+)
update public.reservations
   set net_payout_to_hotel = greatest(0, coalesce(guest_paid_total, 0) - coalesce(platform_commission, 0))
 where coalesce(lower(channel), 'direct') not in ('airbnb', 'expedia', 'booking', 'hotels_com')
   and check_in >= '2026-12-01'
   and net_payout_to_hotel is distinct from greatest(0, coalesce(guest_paid_total, 0) - coalesce(platform_commission, 0));
