// OTA takvim mutabakatı: panel ↔ Airbnb/Expedia iCal.
// - Expedia panel iCal'ini ~2,5 saatte bir içe alır (oda 3,5,6,7,8,10); yine de panelde dolu olup Expedia feed'inde
//   açık görünen geceler "Expedia'da kapat" olarak raporlanır (gecikme / senkronsuz oda tipi için güvenlik ağı).
// - iCal'den gelmiş OTA rezervasyonu feed'den kaybolduysa (OTA'da iptal olmuş olabilir) "iptal şüphesi" raporlanır.
// - Feed'de olup panelde olmayan gerçek rezervasyonlar raporlanır.
// Hiçbir kaydı değiştirmez; yalnız okur.

const unfold = (t) => t.replace(/\r?\n[ \t]/g, '');
const ymd = (s) => (s ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : '');
const addDays = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dm = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;

function parseEvents(text) {
  return unfold(text).split('BEGIN:VEVENT').slice(1).map((b) => {
    const g = (k) => { const m = b.match(new RegExp(`^${k}[^:\\n]*:(.*)$`, 'm')); return m ? m[1].trim() : ''; };
    return { start: ymd(g('DTSTART')), end: ymd(g('DTEND')), summary: g('SUMMARY'), desc: g('DESCRIPTION').replace(/\\n/g, ' '), uid: g('UID') };
  });
}

export async function reconcileOta({ sbGet, today, horizonDays = 120, fetchImpl = fetch }) {
  const until = addDays(today, horizonDays);
  const [rooms, feeds, resv] = await Promise.all([
    sbGet('rooms?select=id,room_number'),
    sbGet('ical_feeds?active=eq.true&select=id,room_id,channel,feed_url'),
    sbGet(`reservations?check_out=gt.${today}&check_in=lt.${until}&select=reservation_code,room_id,check_in,check_out,channel,status,external_reservation_id,external_uid`),
  ]);
  const roomNo = Object.fromEntries((rooms || []).map((r) => [r.id, r.room_number]));
  const live = (resv || []).filter((r) => !/cancel|iptal/i.test(r.status || ''));
  const out = { expediaToClose: [], cancelSuspect: [], missingInPanel: [], feedErrors: [] };
  const seen = new Set();
  const expediaNights = {}; // room_id -> Set(nights covered on Expedia: reserved or unavailable)

  for (const f of feeds || []) {
    const ch = String(f.channel || '').toLowerCase();
    let events;
    try {
      const resp = await fetchImpl(f.feed_url, { headers: { 'User-Agent': 'ModaSuite-iCal-Sync/1.0' } });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      events = parseEvents(await resp.text());
    } catch (e) {
      out.feedErrors.push(`Oda ${roomNo[f.room_id]} ${ch}: ${e.message}`);
      continue;
    }
    if (ch === 'expedia') expediaNights[f.room_id] ||= new Set();
    for (const ev of events) {
      if (!ev.start || ev.end <= today || ev.start >= until) continue;
      if (ch === 'expedia') {
        const set = (expediaNights[f.room_id] ||= new Set());
        for (let d = ev.start; d < ev.end; d = addDays(d, 1)) set.add(d);
      }
      const code = ((ev.desc.match(/details\/([A-Z0-9]+)/i) || ev.summary.match(/\b(HM[A-Z0-9]{6,12})\b/) || [])[1] || '').toUpperCase();
      const real = /\breserved\b/i.test(ev.summary) || Boolean(code) || /reservation url/i.test(ev.desc);
      const uid = `ical-${f.room_id}-${ev.uid || `${ev.start}-${ev.end}`}`;
      seen.add(uid);
      if (code) seen.add(code);
      if (!real) continue;
      const match = live.find((r) => r.external_uid === uid || (code && r.external_reservation_id === code) || (r.room_id === f.room_id && r.check_in === ev.start && r.check_out === ev.end));
      if (!match) out.missingInPanel.push(`Oda ${roomNo[f.room_id]} ${ch.toUpperCase()} ${dm(ev.start)}→${dm(ev.end)}${code ? ` (${code})` : ''}`);
    }
  }

  const feedOk = new Set((feeds || []).map((f) => `${f.room_id}|${String(f.channel).toLowerCase()}`));
  for (const r of live) {
    const ch = String(r.channel || '').toLowerCase();
    if (!['airbnb', 'expedia'].includes(ch) || !String(r.external_uid || '').startsWith('ical-')) continue;
    if (!feedOk.has(`${r.room_id}|${ch}`) || out.feedErrors.some((e) => e.startsWith(`Oda ${roomNo[r.room_id]} ${ch}`))) continue;
    if (!seen.has(r.external_uid) && !(r.external_reservation_id && seen.has(String(r.external_reservation_id).toUpperCase()))) {
      out.cancelSuspect.push(`${r.reservation_code} • Oda ${roomNo[r.room_id]} ${dm(r.check_in)}→${dm(r.check_out)}`);
    }
  }

  // Expedia'da açık kalan dolu geceler (yalnız Expedia feed'i olan odalar)
  for (const [roomId, set] of Object.entries(expediaNights)) {
    const busy = live.filter((r) => String(r.room_id) === String(roomId) && String(r.channel || '').toLowerCase() !== 'expedia');
    const open = new Set();
    for (const r of busy) for (let d = r.check_in < today ? today : r.check_in; d < r.check_out && d < until; d = addDays(d, 1)) if (!set.has(d)) open.add(d);
    const days = [...open].sort();
    let i = 0;
    while (i < days.length) {
      let j = i;
      while (j + 1 < days.length && days[j + 1] === addDays(days[j], 1)) j += 1;
      out.expediaToClose.push(`Oda ${roomNo[roomId]} ${dm(days[i])}→${dm(addDays(days[j], 1))}`);
      i = j + 1;
    }
  }
  return out;
}
