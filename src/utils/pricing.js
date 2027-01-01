// Ortak fiyat kuralları: site (App.jsx) ve panel (YonetimApp.jsx) aynı kuralı kullanır.
// Sunucudaki karşılığı: supabase/migrations/025 → public.is_holiday_night / public.calc_stay_price.
// Bir kuralı değiştirirsen ikisini birlikte değiştir.

// Yılbaşı dönemi: 28 Aralık – 3 Ocak arasındaki her gece (3 Ocak gecesi dahil) baz fiyat +%35.
export const HOLIDAY_RATE = 1.35;
export const HOLIDAY_LABEL = 'Yılbaşı dönemi tarifesi (28 Ara – 3 Oca)';
export const holidayLabel = (lang) =>
  lang === 'tr' ? HOLIDAY_LABEL : 'New Year period rate (28 Dec – 3 Jan)';

const toDate = (dateStr, offsetDays = 0) => {
  const d = dateStr ? new Date(`${dateStr}T12:00:00`) : new Date();
  d.setDate(d.getDate() + offsetDays);
  return d;
};

export const isHolidayDate = (d) =>
  (d.getMonth() === 11 && d.getDate() >= 28) || (d.getMonth() === 0 && d.getDate() <= 3);

export const isHolidayNight = (dateStr, offsetDays = 0) => isHolidayDate(toDate(dateStr, offsetDays));

// Cuma, Cumartesi & Pazar geceleri hafta sonu. 31 Aralık (yılbaşı gecesi) hangi güne denk gelirse
// gelsin hafta sonu fiyatından hesaplanır (üstüne yılbaşı dönemi zammı eklenir).
export const isWeekendDate = (d) => {
  const day = d.getDay();
  return day === 5 || day === 6 || day === 0 || (d.getMonth() === 11 && d.getDate() === 31);
};

export const isWeekendNight = (dateStr, offsetDays = 0) => isWeekendDate(toDate(dateStr, offsetDays));

export const nightlyPrice = (weekday, weekend, d) => {
  const wk = Number(weekday || 0);
  const we = Number(weekend || wk);
  const base = isWeekendDate(d) ? we : wk;
  return isHolidayDate(d) ? Math.round(base * HOLIDAY_RATE) : base;
};
