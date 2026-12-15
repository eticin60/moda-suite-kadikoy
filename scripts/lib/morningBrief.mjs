// Sabah özeti (WhatsApp): bugünün giriş/çıkışları, açık bakiyeler, eksik KBS/kimlik, kirli odalar,
// son 24 saatteki çift satışlar, eşleşmeyen OTA mailleri ve yüksek doluluk günleri (fiyat önerisi).
// Yalnız okur; hiçbir kaydı değiştirmez. sbGet: (tableQuery) => JSON (service role ile).

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const d = new Date(`${s}T12:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
const fmtDay = (s) => { const d = new Date(`${s}T12:00:00`); return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', weekday: 'short' }); };
const tl = (n, cur = 'TRY') => `${cur === 'EUR' ? '€' : cur === 'USD' ? '$' : '₺'}${Math.round(Number(n || 0)).toLocaleString('tr-TR')}`;
const guestNames = (r) => (r.reservation_guests || []).map((g) => g.full_name).filter(Boolean).join(', ') || r.reservation_code;
const roomNo = (r) => r.rooms?.room_number || r.room_id;
const CONFIRM_RX = /onayland|confirmed|yeni rezervasyon|new (?:booking|reservation)|rezervasyon(?:unuz)? alındı/i;
const REPLY_RX = /^\s*(?:YNT|RE|FW|İLT|ILT|Fwd?)\s*:/i;

export async function buildMorningBrief({ sbGet, now = new Date() }) {
  const today = ymd(now);
  const in14 = addDays(today, 14);
  const since24 = new Date(now.getTime() - 24 * 3600000).toISOString();
  const [rooms, resRows, conflicts, gmailLogs] = await Promise.all([
    sbGet('rooms?active=eq.true&select=id,room_number,is_public,housekeeping_status&order=id'),
    sbGet(`reservations?status=not.in.(cancelled,no_show)&check_out=gte.${addDays(today, -14)}&check_in=lte.${in14}&select=id,reservation_code,room_id,check_in,check_out,status,channel,currency,remaining_balance,payment_collector,rooms(room_number),reservation_guests(full_name,kbs_reported,id_number)`),
    sbGet(`staff_action_logs?action_type=eq.REZ_CAKISMA&created_at=gte.${since24}&select=details,created_at&order=created_at`),
    sbGet(`automation_logs?job_name=eq.gmail-import&created_at=gte.${since24}&status=in.(logged_only,create_failed)&select=status,details&order=created_at`),
  ]);
  const R = Array.isArray(resRows) ? resRows : [];
  const RM = Array.isArray(rooms) ? rooms : [];
  const lines = [`☀️ *Moda Suite — Sabah Özeti* (${fmtDay(today)})`, ''];

  const arrivals = R.filter((r) => r.status === 'confirmed' && r.check_in === today);
  const departures = R.filter((r) => r.status === 'checked_in' && r.check_out <= today);
  const inHouse = R.filter((r) => r.status === 'checked_in');
  lines.push(`🛎️ *Bugün giriş (${arrivals.length}):* ${arrivals.length ? arrivals.map((r) => `Oda ${roomNo(r)} ${guestNames(r)} (${r.channel || '-'})`).join(' • ') : 'yok'}`);
  lines.push(`🚪 *Bugün çıkış (${departures.length}):* ${departures.length ? departures.map((r) => `Oda ${roomNo(r)} ${guestNames(r)}`).join(' • ') : 'yok'}`);
  lines.push(`🏨 Otelde şu an: ${inHouse.length} oda dolu`);

  // Açık bakiye: otelde kalan + son 14 günde çıkmış (otelin tahsil edeceği)
  const open = R.filter((r) => ['checked_in', 'checked_out'].includes(r.status) && Number(r.remaining_balance || 0) > 0.5
    && !/airbnb_payout|expedia_payout|booking_payout/.test(r.payment_collector || ''));
  if (open.length) {
    lines.push('', `💳 *Açık bakiye (${open.length}):*`);
    open.sort((a, b) => (a.status === b.status ? 0 : a.status === 'checked_out' ? -1 : 1)).forEach((r) => {
      lines.push(`• Oda ${roomNo(r)} ${guestNames(r)}: ${tl(r.remaining_balance, r.currency)}${r.status === 'checked_out' ? ` ⚠️ ÇIKMIŞ (${fmtDay(r.check_out)})` : ''}`);
    });
  }

  const kbsMissing = inHouse.filter((r) => !(r.reservation_guests || []).length || r.reservation_guests.some((g) => !g.kbs_reported || !g.id_number));
  if (kbsMissing.length) {
    lines.push('', `🚔 *KBS / kimlik eksik (${kbsMissing.length}):*`);
    kbsMissing.forEach((r) => {
      const gs = r.reservation_guests || [];
      const parts = [];
      if (!gs.length) parts.push('misafir kaydı yok');
      const noId = gs.filter((g) => !g.id_number).length; if (noId) parts.push(`${noId} kimlik eksik`);
      const noKbs = gs.filter((g) => !g.kbs_reported).length; if (noKbs) parts.push(`${noKbs} KBS yok`);
      lines.push(`• Oda ${roomNo(r)}: ${parts.join(', ')}`);
    });
  }

  const dirty = RM.filter((m) => m.housekeeping_status && m.housekeeping_status !== 'clean');
  if (dirty.length) lines.push('', `🧹 *Temizlik bekleyen:* ${dirty.map((m) => `Oda ${m.room_number}`).join(', ')}`);

  const C = Array.isArray(conflicts) ? conflicts : [];
  if (C.length) {
    lines.push('', `⚠️ *Çift satış (son 24 saat, ${C.length}):*`);
    C.forEach((c) => lines.push(`• ${String(c.details || '').replace(/^⚠️\s*ÇAKIŞMA:\s*/, '')}`));
  }

  const unmatched = (Array.isArray(gmailLogs) ? gmailLogs : []).filter((l) => {
    const subj = String(l.details?.subject || '');
    return !REPLY_RX.test(subj) && CONFIRM_RX.test(subj);
  });
  if (unmatched.length) {
    lines.push('', `📧 *Panelde eşleşmeyen OTA onay maili (${unmatched.length}):* kontrol edin`);
    unmatched.slice(0, 5).forEach((l) => lines.push(`• ${String(l.details?.subject || '').slice(0, 90)}`));
  }

  // Yüksek doluluk: önümüzdeki 14 gün, satışa açık odaların %80+ dolu olduğu geceler → fiyat artırma fırsatı
  const publicIds = new Set(RM.filter((m) => m.is_public).map((m) => m.id));
  const busy = [];
  for (let i = 0; i < 14; i += 1) {
    const night = addDays(today, i);
    const occ = new Set(R.filter((r) => publicIds.has(r.room_id) && r.check_in <= night && r.check_out > night).map((r) => r.room_id)).size;
    if (publicIds.size && occ / publicIds.size >= 0.8) busy.push(`${fmtDay(night)} (${occ}/${publicIds.size})`);
  }
  if (busy.length) lines.push('', `📈 *Doluluk yüksek, fiyat artırılabilir:* ${busy.join(', ')}`);

  if (!open.length && !kbsMissing.length && !dirty.length && !C.length && !unmatched.length) lines.push('', '✅ Bekleyen sorun yok.');
  return lines.join('\n');
}
