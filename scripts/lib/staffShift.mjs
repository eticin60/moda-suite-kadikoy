// Kim bugün çalışıyor? Haftalık izin günleri + tek günlük değişiklikler ("Özlem bugün çalışacak").
// İzinli kişiye otomatik WhatsApp bildirimi gitmez; resepsiyon izinliyse nöbet Onurcan + Nurcan Abla'ya geçer.
// Tek günlük değişiklik automation_logs'ta durur: job_name 'staff_shift', status 'Özlem|2026-12-28', details { works: true }.

// 0 Pazar, 1 Pazartesi … 6 Cumartesi
export const WEEKLY_OFF = { 'Özlem': 1, Kirve: 3 };
const DAY_TR = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const REFRESH_MS = 2 * 60000;

export const istanbulDay = (at = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(at);
const istanbulHour = (at = new Date()) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', hourCycle: 'h23' }).format(at));
const weekday = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** overrides: Map('Özlem|2026-12-28' → true/false). Kayıt varsa haftalık izinden önce gelir. */
export function worksOn(name, day, overrides = new Map()) {
  const o = overrides.get(`${name}|${day}`);
  return typeof o === 'boolean' ? o : WEEKLY_OFF[name] !== weekday(day);
}

export function createStaffShift({ sbGet, logAutomation }) {
  let overrides = new Map();
  let readAt = 0;

  async function refresh(force = false) {
    if (!force && Date.now() - readAt < REFRESH_MS) return;
    readAt = Date.now();
    try {
      const since = new Date(Date.now() - 60 * 864e5).toISOString();
      const rows = await sbGet(`automation_logs?job_name=eq.staff_shift&created_at=gte.${since}&order=created_at.asc&limit=500&select=status,details`);
      if (Array.isArray(rows)) overrides = new Map(rows.map((r) => [r.status, r.details?.works !== false]));
    } catch (e) { console.error('⚠️ İzin günleri okunamadı:', e?.message || e); } // son bilinen liste geçerli kalır
  }

  return {
    refresh,
    works: (name, day = istanbulDay()) => worksOn(name, day, overrides),
    /** Resepsiyon şu an görevde mi? (09:00–18:00 ve izinli değil) */
    receptionOnDuty: (at = new Date()) => {
      const h = istanbulHour(at);
      return h >= 9 && h < 18 && worksOn('Özlem', istanbulDay(at), overrides);
    },
    offToday: () => Object.keys(WEEKLY_OFF).filter((n) => !worksOn(n, istanbulDay(), overrides)),
    /** Yapay zekâya verilecek kısa bilgi */
    describe: () => {
      const day = istanbulDay();
      const weekly = Object.entries(WEEKLY_OFF).map(([n, d]) => `${n} ${DAY_TR[d]}`).join(', ');
      const off = Object.keys(WEEKLY_OFF).filter((n) => !worksOn(n, day, overrides));
      const extra = Object.keys(WEEKLY_OFF).filter((n) => WEEKLY_OFF[n] === weekday(day) && worksOn(n, day, overrides));
      return `Haftalık izin: ${weekly}. Bugün ${DAY_TR[weekday(day)]}; izinli: ${off.join(', ') || 'yok'}.${extra.length ? ` ${extra.join(', ')} izin günü olduğu halde bugün ÇALIŞIYOR.` : ''}`;
    },
    async set(name, day, works, by) {
      await logAutomation('staff_shift', `${name}|${day}`, { works, by, at: new Date().toISOString() });
      await refresh(true);
      return overrides.get(`${name}|${day}`) === works;
    },
  };
}
