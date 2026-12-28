// Ekibe WhatsApp hatırlatmaları: yaklaşan giriş, gelmeyen misafir, geciken çıkış, tahsil edilmemiş borç, bekleyen dekont.
//
// Salt okunur karar: burada hiçbir kayıt değişmez, yalnız "kime ne hatırlatılacak" hesaplanır (whatsapp-bot.mjs gönderir).
// Her hatırlatma bir kez gider (automation_logs: wa_ops_reminder, status = key). Saatler İstanbul saatidir.

const QUIET_FROM = 22 * 60 + 30; // bu saatten sonra ve 09:00'dan önce hatırlatma yok
const QUIET_TO = 9 * 60;

export function istanbulClock(at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(at).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
const nextDay = (day) => new Date(Date.parse(`${day}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
const toMin = (s, def) => { const m = /^(\d{1,2})[:.](\d{2})/.exec(String(s || '').trim()); return m && Number(m[1]) < 24 ? Number(m[1]) * 60 + Number(m[2]) : def; };
const hhmm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const SYM = { TRY: '₺', EUR: '€', USD: '$' };
const money = (n, cur) => `${SYM[cur || 'TRY'] || `${cur} `}${Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}`;

function facts(r) {
  const names = (r.reservation_guests || []).map((g) => g.full_name).filter(Boolean);
  return {
    room: r.rooms?.room_number || r.room_id,
    who: names[0] ? `${names[0]}${names.length > 1 ? ` +${names.length - 1}` : ''}` : r.reservation_code,
    due: Number(r.remaining_balance || 0),
    dirty: Boolean(r.rooms?.housekeeping_status) && r.rooms.housekeeping_status !== 'clean',
    noId: names.length > 0 && !(r.reservation_guests || []).some((g) => g.id_number),
  };
}

/**
 * reservations: confirmed + checked_in kayıtlar (rooms, reservation_guests gömülü); notices: bekleyen dekontlar.
 * Dönen: [{ key, level: 'duty' | 'owner', text }]  — 'owner' olanlar nöbetçiye ek olarak Onurcan'a da gider.
 */
export function dueReminders({ reservations = [], notices = [], at = new Date(), sent = new Set() }) {
  const { day, min } = istanbulClock(at);
  if (min < QUIET_TO || min >= QUIET_FROM) return [];
  const tomorrow = nextDay(day);
  const out = [];
  const add = (key, level, text) => { if (!sent.has(key)) out.push({ key, level, text }); };

  for (const r of reservations) {
    const f = facts(r);
    const head = `*Oda ${f.room}* — ${f.who}`;
    if (r.status === 'confirmed' && r.check_in === day) {
      const t = toMin(r.check_in_time, 12 * 60);
      const extra = [f.dirty ? '🧹 *Oda henüz TEMİZ DEĞİL*' : null, f.due > 0 ? `💰 Girişte alınacak: ${money(f.due, r.currency)}` : null, f.noId ? '🪪 Kimlik alınacak' : null].filter(Boolean);
      const tail = extra.length ? `\n   ${extra.join('\n   ')}` : '';
      // Oda kirliyse 2,5 saat önceden, temizse 1 saat önceden
      if (min >= t - (f.dirty ? 150 : 60) && min < t + 90) add(`giris:${r.id}:${day}`, 'duty', `🛎️ ${hhmm(t)} giriş: ${head}${tail}`);
      if (f.dirty && min >= t - 30 && min < t + 90) add(`kirli:${r.id}:${day}`, 'owner', `🚨 ${hhmm(t)} misafiri kapıda olabilir, oda hâlâ kirli: ${head}`);
      if (min >= t + 90) add(`gelmedi:${r.id}:${day}`, 'duty', `❓ ${hhmm(t)} bekleniyordu, panelde girişi yok: ${head}. Geldiyse "Giriş ver" yapın.${tail}`);
    }
    // İçerideki kayıt ya da dün başlayıp hiç "giriş" yapılmamış uzatma kaydı
    const inside = r.status === 'checked_in' || (r.status === 'confirmed' && r.check_in < day);
    if (inside && r.check_out <= day) {
      const t = Math.max(toMin(r.late_checkout_at, 0), toMin(r.check_out_time, 11 * 60));
      if (r.check_out < day || min >= t + 30) add(`cikis:${r.id}:${day}`, 'duty', `🚪 Çıkış saati geçti (${r.check_out < day ? r.check_out.split('-').reverse().slice(0, 2).join('.') : hhmm(t)}): ${head}. Çıktıysa panelde "Çıktı" yapın.${f.due > 0 ? `\n   💰 Kalan: ${money(f.due, r.currency)}` : ''}`);
      else if (f.due > 0) add(`borc0:${r.id}:${day}`, 'owner', `💰 Bugün çıkıyor, tahsil edilmedi: ${head} · ${money(f.due, r.currency)}`);
    }
    if (inside && r.check_out === tomorrow && f.due > 0 && min >= 17 * 60) add(`borc1:${r.id}:${day}`, 'owner', `💰 Yarın çıkıyor, tahsil edilmedi: ${head} · ${money(f.due, r.currency)}`);
  }
  for (const n of notices) {
    const waited = at.getTime() - Date.parse(n.created_at);
    if (waited >= 2 * 3600000) add(`dekont:${n.id}:${day}`, 'owner', `💳 Dekont onay bekliyor (${Math.floor(waited / 3600000)} saat): ${n.full_name || 'Misafir'} · ${money(n.amount || 0, 'TRY')}${n.reservation_code ? ` · ${n.reservation_code}` : ''}. Panel → Çizelge → 💳 Dekontlar`);
  }
  return out;
}

export const reminderMessage = (list) => ['⏰ *Hatırlatma* — Fikret', '', ...list.map((x) => x.text)].join('\n');
