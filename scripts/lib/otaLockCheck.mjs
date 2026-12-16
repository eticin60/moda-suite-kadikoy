// OTA "kilit döngüsü" kontrolü.
// Airbnb ve Expedia birbirinin iCal takvimini içe aldığında, bir rezervasyon iptal olsa bile
// kapalı gün iki platform arasında gidip gelip "takılı" kalabilir (Expedia: "Unavailable on Expedia",
// Airbnb: "Airbnb (Not available)"). Bu modül her OTA feed'indeki kapalı geceleri paneldeki
// iptal edilmemiş rezervasyonlarla karşılaştırır; karşılığı olmayan geceleri "şüpheli kilit" olarak döndürür.

function unfoldIcs(t = '') {
  return String(t).replace(/\r?\n[ \t]/g, '');
}

function icsDate(v = '') {
  const m = String(v).match(/(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

function parseBlocks(icsText) {
  return unfoldIcs(icsText)
    .split(/BEGIN:VEVENT/i)
    .slice(1)
    .map((b) => {
      const chunk = b.split(/END:VEVENT/i)[0] || '';
      const get = (n) => (chunk.match(new RegExp(`^${n}(?:;[^:]*)?:(.*)$`, 'im')) || [])[1]?.trim() || '';
      return { start: icsDate(get('DTSTART')), end: icsDate(get('DTEND')), summary: get('SUMMARY') };
    })
    .filter((e) => e.start && e.end && e.end > e.start);
}

function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * @returns {Promise<{orphans: Array<{room:string, channel:string, night:string, summary:string}>, feedErrors: string[]}>}
 */
export async function findOrphanOtaLocks({ sbGet, today, horizonDays = 90, fetchImpl = fetch }) {
  const horizon = addDays(today, horizonDays);
  const [feeds, reservations] = await Promise.all([
    sbGet('ical_feeds?active=eq.true&select=room_id,channel,feed_url'),
    sbGet(`reservations?status=neq.cancelled&check_out=gt.${today}&check_in=lt.${horizon}&select=room_id,check_in,check_out`),
  ]);
  if (!Array.isArray(feeds) || !Array.isArray(reservations)) {
    throw new Error('ical_feeds / reservations okunamadı');
  }
  const booked = new Set();
  for (const r of reservations) {
    for (let d = r.check_in; d < r.check_out && d < horizon; d = addDays(d, 1)) booked.add(`${r.room_id}|${d}`);
  }

  const orphans = [];
  const feedErrors = [];
  for (const f of feeds) {
    // Kendi panel takvimimiz kaynak; yalnızca OTA feed'lerini kontrol et
    if (/moda-suite|modasuite/i.test(f.feed_url || '')) continue;
    let text = '';
    try {
      const res = await fetchImpl(f.feed_url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      text = await res.text();
    } catch (e) {
      feedErrors.push(`Oda ${f.room_id} ${f.channel}: ${e?.message || e}`);
      continue;
    }
    for (const ev of parseBlocks(text)) {
      for (let d = ev.start < today ? today : ev.start; d < ev.end && d < horizon; d = addDays(d, 1)) {
        if (!booked.has(`${f.room_id}|${d}`)) {
          orphans.push({ room: String(f.room_id), channel: String(f.channel || ''), night: d, summary: ev.summary });
        }
      }
    }
  }
  return { orphans, feedErrors };
}

/** Ardışık geceleri "Oda 7 Expedia: 31 Ara–2 Oca" gibi aralıklara toplar. */
export function summarizeOrphans(orphans) {
  const byKey = new Map();
  for (const o of orphans) {
    const k = `${o.room}|${o.channel}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(o.night);
  }
  const fmt = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const lines = [];
  for (const [k, nights] of [...byKey.entries()].sort()) {
    const [room, channel] = k.split('|');
    const sorted = [...new Set(nights)].sort();
    const ranges = [];
    let s = sorted[0];
    let p = sorted[0];
    for (const d of sorted.slice(1)) {
      if (d === addDays(p, 1)) { p = d; continue; }
      ranges.push(s === p ? fmt(s) : `${fmt(s)}–${fmt(p)}`);
      s = d; p = d;
    }
    if (s) ranges.push(s === p ? fmt(s) : `${fmt(s)}–${fmt(p)}`);
    lines.push(`• Oda ${room} ${channel}: ${ranges.join(', ')}`);
  }
  return lines;
}
