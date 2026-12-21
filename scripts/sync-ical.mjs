// Otomatik iCal (.ics) -> Supabase Senkronizasyonu (Airbnb / Expedia / Booking)
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://fodikrynhxjxlwchgyvs.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY;

if (!SUPABASE_KEY) {
  console.error('HATA: SUPABASE_SERVICE_KEY secret tanımlı değil.');
  process.exit(1);
}

const headers = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  'Content-Type': 'application/json',
};

function unfoldIcs(raw) {
  return String(raw || '').replace(/\r?\n[ \t]/g, '');
}

function parseIcsDate(val) {
  const m = String(val || '').match(/(\d{4})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

function parseEvents(icsText) {
  const text = unfoldIcs(icsText);
  const blocks = text.split(/BEGIN:VEVENT/i).slice(1);
  return blocks
    .map((b) => {
      const chunk = b.split(/END:VEVENT/i)[0] || '';
      const getField = (name) => {
        const re = new RegExp(`^${name}(?:;[^:]*)?:(.*)$`, 'im');
        const m = chunk.match(re);
        return m ? m[1].replace(/\\n/g, '\n').replace(/\\,/g, ',').trim() : '';
      };
      const uid = getField('UID');
      const dtStart = parseIcsDate(getField('DTSTART'));
      const dtEnd = parseIcsDate(getField('DTEND'));
      const summary = getField('SUMMARY');
      const description = getField('DESCRIPTION');
      return { uid, dtStart, dtEnd, summary, description };
    })
    .filter((ev) => ev.dtStart && ev.dtEnd && ev.dtEnd > ev.dtStart);
}

async function sbFetch(path, opts = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: { ...headers, ...(opts.headers || {}) },
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${txt}`);
  return txt ? JSON.parse(txt) : null;
}

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  const feeds = await sbFetch('ical_feeds?active=eq.true&select=*');
  if (!Array.isArray(feeds) || feeds.length === 0) {
    console.log('Aktif iCal feed bulunamadı.');
    return;
  }

  const existing = await sbFetch(
    `reservations?status=neq.cancelled&check_out=gte.${today}&select=id,room_id,check_in,check_out,external_uid,external_reservation_id,channel,reservation_code`
  );

  let insertedCount = 0;
  let skippedCount = 0;
  let errorCount = 0;
  // İptal tespiti için: başarıyla okunan feed'ler ve içlerindeki gerçek rezervasyonlar (kanal bazında)
  const okFeeds = new Set(); // `${channel}|${room_id}`
  const seenByChannel = {}; // channel -> [{ room, start, end, extCode, uid }]
  const failedChannels = new Set(); // okunamayan feed'i olan kanal → o kanalda kod bazlı iptal tespiti yapılmaz

  for (const feed of feeds) {
    let statusMsg = 'ok';
    try {
      const resp = await fetch(feed.feed_url, {
        headers: { 'User-Agent': 'ModaSuite-iCal-Sync/1.0' },
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const icsText = await resp.text();
      const events = parseEvents(icsText);
      const fch = (feed.channel || 'airbnb').toLowerCase();
      if (/BEGIN:VCALENDAR/i.test(icsText) && !/moda-suite|modasuite/i.test(feed.feed_url || '')) {
        okFeeds.add(`${fch}|${feed.room_id}`);
        for (const ev of events) {
          const cm = ev.description.match(/details\/([A-Z0-9]+)/i) || ev.summary.match(/\b(HM[A-Z0-9]{6,12})\b/);
          (seenByChannel[fch] ||= []).push({
            room: feed.room_id, start: ev.dtStart, end: ev.dtEnd,
            extCode: cm ? cm[1].toUpperCase() : '', uid: `ical-${feed.room_id}-${ev.uid || `${ev.dtStart}-${ev.dtEnd}`}`,
          });
        }
      }

      let feedAdded = 0;
      for (const ev of events) {
        if (ev.dtEnd < today) continue;

        const codeMatch = ev.description.match(/details\/([A-Z0-9]+)/i) || ev.summary.match(/\b(HM[A-Z0-9]{6,12})\b/);
        const extCode = codeMatch ? codeMatch[1].toUpperCase() : '';
        const isRealReservation = /\breserved\b/i.test(ev.summary) || Boolean(extCode) || /reservation url/i.test(ev.description);
        // "Not available" / manuel kapalı günleri asla blokaj olarak ekleme — yalnızca onaylı rezervasyonları al
        if (!isRealReservation) {
          skippedCount += 1;
          continue;
        }
        const extUid = `ical-${feed.room_id}-${ev.uid || `${ev.dtStart}-${ev.dtEnd}`}`;

        const feedCh = (feed.channel || 'airbnb').toLowerCase();
        const duplicate = (existing || []).some(
          (r) =>
            r.external_uid === extUid ||
            (extCode && r.external_reservation_id === extCode)
        );
        // Aynı oda + aynı tarih ama BAŞKA kanaldan, OTA kodu olmayan kayıt (ör. site rezervasyonu):
        // aynı misafir iki yerden almış olabilir ya da çift satış — sessizce atlama, panele uyarı düş.
        const sameSlot = !duplicate && (existing || []).find(
          (r) => r.room_id === feed.room_id && r.check_in === ev.dtStart && r.check_out === ev.dtEnd
        );
        if (duplicate || sameSlot) {
          skippedCount += 1;
          if (sameSlot && extCode && String(sameSlot.channel || '').toLowerCase() !== feedCh) {
            const ref = `${feedCh.toUpperCase()}-${extCode}`;
            const prior = await sbFetch(`staff_action_logs?action_type=eq.REZ_CAKISMA&target_ref=eq.${encodeURIComponent(ref)}&select=id&limit=1`).catch(() => []);
            if (!prior?.length) {
              await sbFetch('staff_action_logs', {
                method: 'POST',
                body: JSON.stringify({
                  staff_code: 'SYSTEM',
                  staff_name: 'Otomatik (OTA / Sistem)',
                  staff_role: 'system',
                  action_type: 'REZ_CAKISMA',
                  target_ref: ref,
                  details: `⚠️ ÇAKIŞMA: Oda ${feed.room_id} ${ev.dtStart} → ${ev.dtEnd} ${feedCh.toUpperCase()} rezervasyonu (${extCode}) panele alınmadı; aynı tarihte ${sameSlot.reservation_code || 'başka kayıt'} (${sameSlot.channel || '?'}) var. Aynı misafir mi, çift satış mı? Kontrol edin; aynı misafirse kaydı ${feedCh}'e çevirin, misafirden tekrar ödeme almayın.`,
                }),
              }).catch(() => {});
            }
          }
          continue;
        }

        const phoneLast4 = (ev.description.match(/Phone Number[^:]*:\s*(\d{4})/i) || [])[1] || '';
        const ch = (feed.channel || 'airbnb').toLowerCase();
        const isAirbnbPending = ch === 'airbnb' && Boolean(extCode) && !phoneLast4;
        const resCode = extCode
          ? `${ch.toUpperCase()}-${extCode}`
          : `ICAL-R${feed.room_id}-${ev.dtStart.replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

        const payload = {
          reservation_code: resCode,
          room_id: feed.room_id,
          check_in: ev.dtStart,
          check_out: ev.dtEnd,
          channel: ch,
          external_reservation_id: extCode || null,
          external_uid: extUid,
          status: 'confirmed',
          guest_count: 1,
          guest_paid_total: 0,
          paid_amount: 0,
          currency: 'TRY',
          payment_status: isAirbnbPending ? 'unpaid' : 'ota_collected',
          payment_collector: ch === 'airbnb' ? 'airbnb_payout' : ch === 'expedia' ? 'expedia_payout' : 'hotel_cash',
          notes: isAirbnbPending
            ? `⏳ AIRBNB ONAY / ÖDEME BEKLİYOR (iCal'de telefon son 4 hane yok — kesinleşmiş olmayabilir) • Kod: ${extCode}`
            : `${ch.toUpperCase()} iCal${extCode ? ` • Kod: ${extCode}` : ''}${phoneLast4 ? ` • Tel Son 4: ${phoneLast4}` : ''}`,
          raw_excel_text: `${ev.summary}${extCode ? ` (${extCode})` : ''}`.trim(),
        };

        try {
          await sbFetch('reservations', {
            method: 'POST',
            headers: { Prefer: 'resolution=ignore-duplicates' },
            body: JSON.stringify(payload),
          });
        } catch (insErr) {
          // Oda o tarihte başka kanaldan dolu (çift satış). Bu etkinliği atla, feed'in geri kalanı yine alınsın;
          // panele tek seferlik ÇAKIŞMA uyarısı düş.
          if (!/no_overlap|23P01|exclusion/i.test(insErr.message)) throw insErr;
          skippedCount += 1;
          const ref = extCode ? `${ch.toUpperCase()}-${extCode}` : extUid;
          const prior = await sbFetch(`staff_action_logs?action_type=eq.REZ_CAKISMA&target_ref=eq.${encodeURIComponent(ref)}&select=id&limit=1`).catch(() => []);
          if (!prior?.length) {
            await sbFetch('staff_action_logs', {
              method: 'POST',
              body: JSON.stringify({
                staff_code: 'SYSTEM',
                staff_name: 'Otomatik (OTA / Sistem)',
                staff_role: 'system',
                action_type: 'REZ_CAKISMA',
                target_ref: ref,
                details: `⚠️ ÇAKIŞMA: Oda ${feed.room_id} ${ev.dtStart} → ${ev.dtEnd} ${ch.toUpperCase()} rezervasyonu alınamadı, oda o tarihte dolu.${extCode ? ` Kod: ${extCode}` : ''} Misafiri başka odaya taşıyın.`,
              }),
            }).catch(() => {});
          }
          continue;
        }
        existing.push({
          room_id: feed.room_id,
          check_in: ev.dtStart,
          check_out: ev.dtEnd,
          external_uid: extUid,
          external_reservation_id: extCode || null,
        });
        feedAdded += 1;
        insertedCount += 1;
      }
      statusMsg = `ok (${events.length} etkinlik, +${feedAdded} yeni)`;
    } catch (err) {
      errorCount += 1;
      failedChannels.add((feed.channel || 'airbnb').toLowerCase());
      statusMsg = `hata: ${err.message}`;
      console.error(`Feed ${feed.id} (Oda ${feed.room_id}) hatası:`, err.message);
    }

    await sbFetch(`ical_feeds?id=eq.${feed.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ last_synced_at: new Date().toISOString(), last_status: statusMsg }),
    }).catch(() => {});
  }

  const cancelCount = await detectVanishedOtaBookings({ today, okFeeds, seenByChannel, failedChannels }).catch((e) => {
    console.error('İptal tespiti hatası:', e.message);
    return 0;
  });

  // 3 dk'da bir çalışır: log tablosu şişmesin diye yalnız yeni kayıt/hata olunca ya da saatte bir yaz
  if (insertedCount > 0 || errorCount > 0 || new Date().getMinutes() < 3) await sbFetch('automation_logs', {
    method: 'POST',
    body: JSON.stringify({
      job_name: 'ical_sync',
      status: errorCount > 0 ? 'partial' : 'success',
      details: { feeds: feeds.length, inserted: insertedCount, skipped: skippedCount, errors: errorCount },
    }),
  }).catch(() => {});

  console.log(`iCal Sync tamamlandı -> Feeds: ${feeds.length}, Yeni: ${insertedCount}, Atlanan: ${skippedCount}, Hata: ${errorCount}, İptal şüphesi: ${cancelCount}`);
}

function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ── OTA iptal tespiti ──
// Airbnb/Expedia rezervasyonu iptal olunca o OTA'nın iCal takviminden kalkar. Burada:
//  • Airbnb: HM kodu artık HİÇBİR Airbnb ilan takviminde yoksa (misafir başka odaya alınmış olabilir, kod ile aranır)
//  • Expedia: takvimden gelmiş (external_uid "ical-…") kayıt, o odanın Expedia takviminde ve tarihlerde artık yoksa
// kayıt ASLA otomatik iptal edilmez: ota_review = 'missing_from_ical' işaretlenir, personel günlüğüne düşer,
// WhatsApp botu sahiplere bildirir (wa_ota_cancel_alert). Takvime geri dönerse işaret kaldırılır.
// Yanlış alarm önlemleri: yalnızca başarıyla okunan feed'ler, giriş yarından sonra, Airbnb'nin ~12 ay feed sınırı içinde.
async function detectVanishedOtaBookings({ today, okFeeds, seenByChannel, failedChannels }) {
  const horizon = addDays(today, 330);
  const rows = await sbFetch(
    `reservations?channel=in.(airbnb,expedia)&status=eq.confirmed&check_in=gt.${today}&check_in=lt.${horizon}` +
      `&select=id,reservation_code,room_id,check_in,check_out,channel,external_uid,external_reservation_id,notes,payment_breakdown`
  );
  let flagged = 0;
  for (const r of rows || []) {
    const ch = String(r.channel || '').toLowerCase();
    const seen = seenByChannel[ch] || [];
    const pb = r.payment_breakdown || {};
    const code = String(r.external_reservation_id || '').toUpperCase();
    let checkable = false;
    let present = false;
    if (ch === 'airbnb' && /^HM[A-Z0-9]{6,12}$/.test(code)) {
      // Tüm Airbnb feed'leri okunabildiyse kod ile ara
      const airbnbFeeds = [...okFeeds].filter((k) => k.startsWith('airbnb|'));
      checkable = airbnbFeeds.length > 0 && !failedChannels.has('airbnb');
      present = seen.some((e) => e.extCode === code);
    } else if (ch === 'expedia' && String(r.external_uid || '').startsWith('ical-') && okFeeds.has(`expedia|${r.room_id}`)) {
      checkable = true;
      present = seen.some(
        (e) => e.uid === r.external_uid || (e.room === r.room_id && e.start < r.check_out && e.end > r.check_in)
      );
    }
    if (!checkable) continue;

    if (present && pb.ota_review === 'missing_from_ical') {
      // Takvime geri döndü → yanlış alarm, işareti kaldır
      const { ota_review, ota_missing_from_ical_at, ...rest } = pb;
      await sbFetch(`reservations?id=eq.${r.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ payment_breakdown: rest, notes: `${r.notes || ''} • ✅ ${today}: ${ch.toUpperCase()} takviminde tekrar görünüyor (iptal değil)`.slice(0, 2000) }),
      }).catch(() => {});
      continue;
    }
    if (present || pb.ota_review === 'missing_from_ical') continue;

    await sbFetch(`reservations?id=eq.${r.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        payment_breakdown: { ...pb, ota_missing_from_ical_at: new Date().toISOString(), ota_review: 'missing_from_ical' },
        notes: `${String(r.notes || '').trim()}${r.notes ? ' • ' : ''}⚠️ ${today}: ${ch.toUpperCase()} takviminden kalktı — İPTAL OLABİLİR, ${ch === 'airbnb' ? 'Airbnb' : 'Partner Central'}'dan kontrol edin`.slice(0, 2000),
      }),
    }).catch(() => {});
    await sbFetch('staff_action_logs', {
      method: 'POST',
      body: JSON.stringify({
        staff_code: 'SYSTEM',
        staff_name: 'Otomatik (OTA / Sistem)',
        staff_role: 'system',
        action_type: 'OTA_IPTAL_SUPHESI',
        target_ref: r.reservation_code,
        details: `⚠️ ${ch.toUpperCase()} rezervasyonu takvimden kalktı (iptal olabilir): Oda ${r.room_id} ${r.check_in} → ${r.check_out}${code ? ` • Kod: ${code}` : ''}`,
      }),
    }).catch(() => {});
    flagged += 1;
  }
  return flagged;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
