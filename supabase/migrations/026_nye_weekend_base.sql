-- 026: 31 Aralık (yılbaşı gecesi) hangi güne denk gelirse gelsin hafta sonu fiyatından hesaplanır,
-- üstüne yılbaşı dönemi +%35 eklenir. Site/panel karşılığı: src/utils/pricing.js (isWeekendDate).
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
    v_base := case when extract(dow from d) in (5, 6, 0) or (extract(month from d) = 12 and extract(day from d) = 31)
                   then v_wkend else v_wkday end;
    v_total := v_total + case when public.is_holiday_night(d) then round(v_base * 1.35) else v_base end;
    d := d + 1;
  end loop;
  return v_total;
end;
$$;
revoke execute on function public.calc_stay_price(int, date, date) from public, anon;
grant execute on function public.calc_stay_price(int, date, date) to authenticated, service_role;
