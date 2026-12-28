// Nurcan Abla gece otelde mi? Fikret 23:00'te sorar, cevaba göre davranır.
//
// Oteldeyse bildirimler normal gider. Çıktıysa sabah 08:00'e kadar otomatik bildirim gitmez (misafir isteği, devir,
// yeni rezervasyon, dekont, satış haberi…). Aynı bildirimler Onurcan'a gitmeye devam eder; sabah tek mesajda özet verilir.
// Hiç cevap vermezse gece yarısından sonra sessize alınır. Bir insanın "Nurcan Abla'ya yaz" dediği mesajlar durmaz.
// Durum automation_logs'ta durur: job 'nurcan_presence', status = akşamın tarihi, details { state: 'asked' | 'here' | 'away' }.

const ASK_FROM = 23 * 60;
const ASK_TO = 23 * 60 + 50;
const EVENING = 18 * 60; // bu saatten önceki "çıkıyorum" gece durumunu değiştirmez
const QUIET_END = 8 * 60;
const REFRESH_MS = 2 * 60000;

export function nightClock(at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(at).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  const min = Number(p.hour) * 60 + Number(p.minute);
  // Gece yarısından sonrası hâlâ önceki akşama aittir
  const night = min < QUIET_END ? new Date(Date.parse(`${day}T12:00:00Z`) - 86400000).toISOString().slice(0, 10) : day;
  return { day, min, night, isNight: min >= EVENING || min < QUIET_END };
}

const HERE = /(^|\s)(otelde ?yim|oteldeyiz|bura(da|)yım|burdayım|buradayım|çıkmadım|çıkmıyorum|kalıyorum|kalacağım|otele (geldim|döndüm)|geri geldim)(\s|$)/;
const AWAY = /(^|\s)(çıktım|çıktık|çıkıyorum|çıkıyoruz|çıkmıştım|evdeyim|eve (geldim|geçtim|geçiyorum|gidiyorum|gittim)|yoldayım|ayrıldım|otelde değilim|orada değilim|yokum)(\s|$)/;

/** Mesajdan otelde/çıktı bilgisi. asked: soru yeni soruldu (yalnız o zaman kısa "evet"/"hayır" da cevaptır). */
export function parsePresence(text, asked = false) {
  const t = String(text || '').toLocaleLowerCase('tr-TR').replace(/[.,!?…:;"“”'’()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.split(' ').length > (asked ? 12 : 7)) return null; // uzun mesaj başka bir iş anlatıyordur
  if (/değilim|yokum/.test(t) && AWAY.test(t)) return 'away';
  if (HERE.test(t)) return 'here';
  if (AWAY.test(t)) return 'away';
  if (asked && /^(evet|he|hı hı|aynen|evet abi|evet fikret|otelde)$/.test(t)) return 'here';
  if (asked && /^(hayır|yok|hayır çıktım|değilim|evet çıktım)$/.test(t)) return 'away';
  return null;
}

export const QUESTION = 'Nurcan Ablam, hâlâ otelde misin? 🌙\nOteldeysen *oteldeyim*, çıktıysan *çıktım* yaz.\nÇıktıysan sabaha kadar seni rahatsız etmem, gelen işler Onurcan\'a gider.';
const REPLY = {
  away: 'Tamam ablacım, iyi geceler 🌙 Sabah 8\'e kadar sana bildirim atmam, misafir işlerine Onurcan bakar. Otele dönersen *oteldeyim* yazman yeterli.',
  here: 'Tamam ablacım, kolay gelsin 🙏 Bir şey olursa yazarım. Çıkarken *çıktım* yazarsan sabaha kadar rahatsız etmem.',
};

export function createNightPresence({ sbGet, logAutomation, now = () => new Date() }) {
  let cur = { night: '', state: null, at: 0 };
  let readAt = 0;
  let lastWrote = 0; // Nurcan Abla'nın son yazışı: konuşurken cevaplar kesilmesin

  async function refresh(force = false) {
    const { night } = nightClock(now());
    if (!force && cur.night === night && Date.now() - readAt < REFRESH_MS) return;
    try {
      const rows = await sbGet(`automation_logs?job_name=eq.nurcan_presence&status=eq.${night}&order=created_at.desc&limit=1&select=details,created_at`);
      if (!Array.isArray(rows)) return;
      readAt = Date.now();
      cur = { night, state: rows[0]?.details?.state || null, at: rows[0] ? Date.parse(rows[0].created_at) : 0 };
    } catch (e) { console.error('⚠️ Gece durumu okunamadı:', e?.message || e); }
  }
  const set = async (state, by) => {
    const { night } = nightClock(now());
    cur = { night, state, at: now().getTime() }; readAt = Date.now();
    await logAutomation('nurcan_presence', night, { state, by });
  };
  const stateNow = () => (cur.night === nightClock(now()).night ? cur.state : null);

  /** Şu an Nurcan Abla'ya otomatik bildirim gönderilmesin mi? */
  function quiet() {
    const { min, isNight } = nightClock(now());
    if (!isNight) return false;
    const st = stateNow();
    if (st === 'away') return true;
    return min < QUIET_END && st !== 'here'; // cevap yoksa gece yarısından sonra sessiz
  }

  return {
    refresh, quiet, state: stateNow,
    /** Nurcan Abla'dan gelen mesaj. Yalnız durum bildiriyorsa cevap metni, değilse null döner. */
    async onMessage(text, { pendingApproval = false } = {}) {
      lastWrote = now().getTime();
      const { isNight } = nightClock(now());
      if (!isNight) return null;
      await refresh();
      const asked = stateNow() === 'asked' && !pendingApproval;
      const st = parsePresence(text, asked);
      if (!st) return null;
      await set(st, 'nurcan');
      return REPLY[st];
    },
    /** Otomatik bildirim tutulsun mu? Son 15 dakikada kendisi yazdıysa konuşma sürüyordur, tutma. */
    shouldHold: () => quiet() && now().getTime() - lastWrote > 15 * 60000,
    hold: (text) => logAutomation('nurcan_held', nightClock(now()).night, { text: String(text || '').slice(0, 300) }).catch(() => {}),
    /** 23:00–23:50 arasında bir kez sorulacaksa true (ve soruldu diye işaretler). */
    async askDue() {
      const { min } = nightClock(now());
      if (min < ASK_FROM || min > ASK_TO) return false;
      await refresh(true);
      if (cur.night !== nightClock(now()).night || stateNow()) return false; // okunamadı ya da zaten belli
      await set('asked', 'fikret');
      return true;
    },
    /** Sabah 08:00–10:00: gece tutulan bildirimlerin tek mesajlık özeti (yoksa null). */
    async digest() {
      const { min, day } = nightClock(now());
      if (min < QUIET_END || min > 10 * 60) return null;
      const night = new Date(Date.parse(`${day}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
      const done = await sbGet(`automation_logs?job_name=eq.nurcan_digest&status=eq.${night}&limit=1&select=id`);
      if (!Array.isArray(done) || done.length) return null;
      const rows = await sbGet(`automation_logs?job_name=eq.nurcan_held&status=eq.${night}&order=created_at.asc&limit=100&select=details,created_at`);
      if (!Array.isArray(rows)) return null;
      await logAutomation('nurcan_digest', night, { n: rows.length });
      if (!rows.length) return null;
      const line = (r) => {
        const hm = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' }).format(new Date(r.created_at));
        return `• ${hm} ${String(r.details?.text || '').replace(/\*/g, '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 3).join(' · ').slice(0, 170)}`;
      };
      const shown = rows.slice(0, 15).map(line);
      return [`Günaydın ablacım ☀️ Gece ${rows.length} bildirim vardı, seni uyandırmadım. Hepsi Onurcan'a gitti:`, '', ...shown, ...(rows.length > 15 ? [`… ve ${rows.length - 15} tane daha`] : [])].join('\n');
    },
    describe: () => {
      const { isNight } = nightClock(now());
      if (!isNight) return '';
      const st = stateNow();
      if (st === 'here') return ' Nurcan Abla bu gece otelde.';
      if (quiet()) return ' Nurcan Abla otelden çıktı ya da uyuyor: sabah 08:00\'e kadar ona otomatik bildirim gitmiyor, gece işlerine Onurcan bakıyor.';
      return '';
    },
  };
}
