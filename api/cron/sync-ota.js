import { verifyStaff } from '../_lib/auth.js';
// Airbnb & Expedia iCal linklerini tarayıp çakışma kontrolüyle Supabase'e ekler
function parseIcs(icsText, roomId, channel) {
  const events = [];
  for (const blk of icsText.split('BEGIN:VEVENT').slice(1)) {
    const dtStart = (blk.match(/DTSTART[^:]*:(\d{8})/) || [])[1];
    const dtEnd = (blk.match(/DTEND[^:]*:(\d{8})/) || [])[1];
    const uid = ((blk.match(/UID[^:]*:([^\r\n]+)/) || [])[1] || '').trim();
    const summary = ((blk.match(/SUMMARY[^:]*:([^\r\n]+)/) || [])[1] || `${channel} Rezervasyon`).trim();
    const descMatch = blk.match(/DESCRIPTION:([\s\S]*?)(?:\r?\n[A-Z-]+[:;]|$)/);
    const desc = (descMatch?.[1] || '').replace(/\r?\n\s+/g, '').trim();
    if (!dtStart || !dtEnd) continue;
    const ci = `${dtStart.slice(0, 4)}-${dtStart.slice(4, 6)}-${dtStart.slice(6, 8)}`;
    const co = `${dtEnd.slice(0, 4)}-${dtEnd.slice(4, 6)}-${dtEnd.slice(6, 8)}`;
    const hmCode = (desc.match(/details\/([A-Z0-9]{8,14})/i) || [])[1] || '';
    // Expedia'da elle kapatılan günler ("Unavailable on Expedia") panele blokaj olarak YAZILMAZ:
    // yazılırsa panel iCal'i üzerinden Airbnb ve sitede de kapanır. Expedia'yı kapatmak yalnız Expedia'yı kapatır.
    if (String(channel).toLowerCase() === 'expedia' && !/\breserved\b/i.test(summary) && !hmCode) continue;
    // Airbnb "Not available" günleri de alınmaz (scripts/sync-ical.mjs ile aynı kural): bunlar çoğu zaman panelin
    // kendi takviminden ya da diğer OTA'dan gelen kopyalardır; panele geri yazılırsa kanallar birbirini kilitler.
    if (String(channel).toLowerCase() === 'airbnb' && !hmCode && !/\breserved\b/i.test(summary)) continue;
    const isBlocked = /not\s*available|unavailable|kapalı|blocked/i.test(summary);
    const phoneLast4 = (desc.match(/Phone Number[^:]*:\s*(\d{4})/i) || [])[1] || '';
    const isAirbnbPending = channel === 'airbnb' && !isBlocked && Boolean(hmCode) && !phoneLast4;
    const resCode = hmCode ? `${channel.toUpperCase()}-${hmCode}` : `OTA-${roomId}-${dtStart}`;
    events.push({
      room_id: roomId,
      check_in: ci,
      check_out: co,
      channel: isBlocked ? 'walk_in' : channel,
      external_uid: uid || `ical-${channel}-${roomId}-${dtStart}-${dtEnd}`,
      reservation_code: resCode,
      status: isBlocked ? 'blocked' : 'confirmed',
      payment_status: isBlocked || isAirbnbPending ? 'unpaid' : 'ota_collected',
      payment_collector: isBlocked ? 'unpaid' : `${channel}_payout`,
      notes: isBlocked
        ? `${channel.toUpperCase()} Takvim Blokajı (iCal): ${summary}`
        : isAirbnbPending
        ? `⏳ AIRBNB ONAY / ÖDEME BEKLİYOR (iCal'de telefon son 4 hane yok — kesinleşmiş olmayabilir) • Kod: ${hmCode}`
        : `iCal Oto-Senkron (${channel}): ${summary}${hmCode ? ` • Kod: ${hmCode}` : ''}${phoneLast4 ? ` • Tel Son 4: ${phoneLast4}` : ''}`,
    });
  }
  return events;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();

  // Zamanlanmış görev gizli anahtarla gelir; panel butonu personel oturumu veya kod+PIN ile (22.12.2026).
  const auth = req.headers.authorization || '';
  // Vercel Cron yalnız CRON_SECRET'i gönderir; harici tetikleyiciler CRONJOB_SECRET kullanır.
  const cronOk = [process.env.CRON_SECRET, process.env.CRONJOB_SECRET].filter(Boolean).some((t) => auth === `Bearer ${t}`);
  if (!cronOk) {
    const gate = await verifyStaff(req, req.body || {});
    if (!gate.ok) return res.status(401).json({ error: 'Unauthorized' });
  }

  const baseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl || !secret) return res.status(500).json({ error: 'Supabase env missing' });
  const headers = { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' };

  const today = new Date().toISOString().slice(0, 10);
  const [feedsResp, existingResp] = await Promise.all([
    fetch(`${baseUrl}/rest/v1/ical_feeds?active=eq.true&select=*`, { headers }),
    fetch(`${baseUrl}/rest/v1/reservations?status=neq.cancelled&check_out=gte.${today}&select=id,room_id,check_in,check_out,external_uid,external_reservation_id,status,reservation_code,notes,channel,payment_breakdown`, { headers }),
  ]);
  const feeds = await feedsResp.json().catch(() => []);
  const existingRows = existingResp.ok ? await existingResp.json().catch(() => []) : [];
  let syncedCount = 0;

  for (const feed of Array.isArray(feeds) ? feeds : []) {
    try {
      const ics = await fetch(feed.feed_url).then((r) => r.text());
      if (!ics.includes('BEGIN:VCALENDAR')) throw new Error('Invalid ICS feed');
      const events = parseIcs(ics, feed.room_id, feed.channel).filter((ev) => ev.check_out >= today);
      let feedNew = 0;
      let feedRemoved = 0;
      const chPrefix = `${String(feed.channel || '').toUpperCase()} Takvim Blokajı (iCal):`;
      const staleBlocks = existingRows.filter(
        (r) =>
          Number(r.room_id) === Number(feed.room_id) &&
          r.status === 'blocked' &&
          String(r.reservation_code || '').startsWith(`OTA-${feed.room_id}-`) &&
          String(r.notes || '').startsWith(chPrefix) &&
          !events.some((ev) => ev.external_uid === r.external_uid || (ev.check_in === r.check_in && ev.check_out === r.check_out))
      );
      for (const sb of staleBlocks) {
        const del = await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${sb.id}`, { method: 'DELETE', headers });
        if (del.ok) {
          feedRemoved++;
          const idx = existingRows.findIndex((x) => x.id === sb.id);
          if (idx >= 0) existingRows.splice(idx, 1);
        }
      }
      // Takvimden kaybolan OTA rezervasyonu (muhtemel iptal) tespiti artık scripts/sync-ical.mjs içinde
      // (otel PC'de 3-10 dk'da bir, kod bazlı eşleştirme + WhatsApp bildirimi). Burada çift/yanlış işaret olmasın diye kapalı.
      if (false) {
        const vanished = existingRows.filter(
          (r) =>
            Number(r.room_id) === Number(feed.room_id) &&
            r.status === 'confirmed' &&
            String(r.channel || '').toLowerCase() === String(feed.channel || '').toLowerCase() &&
            r.check_in > today &&
            !r.payment_breakdown?.ota_missing_from_ical_at &&
            !events.some((ev) => (r.external_uid && ev.external_uid === r.external_uid) || ev.reservation_code === r.reservation_code || (ev.check_in === r.check_in && ev.check_out === r.check_out))
        );
        for (const vr of vanished) {
          await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${vr.id}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({
              payment_breakdown: { ...(vr.payment_breakdown || {}), ota_missing_from_ical_at: new Date().toISOString(), ota_review: 'missing_from_ical' },
              notes: `${String(vr.notes || '').trim()}${vr.notes ? ' • ' : ''}⚠️ ${String(feed.channel || '').toUpperCase()} takviminden kalktı (${today}) — iptal olabilir, kontrol edin`.slice(0, 2000),
            }),
          }).catch(() => {});
          await fetch(`${baseUrl}/rest/v1/staff_action_logs`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ action_type: 'OTA_TAKVIMDEN_KALKTI', target: vr.reservation_code, details: `Oda ${vr.room_id} ${vr.check_in}→${vr.check_out} ${feed.channel} takviminde artık yok`, staff_name: 'OTA Sync' }),
          }).catch(() => {});
        }
      }
      for (const ev of events) {
        const dup = existingRows.some(
          (r) =>
            (r.external_uid && r.external_uid === ev.external_uid) ||
            // Aynı OTA kodu başka odaya taşınmış olabilir (ör. HMNZ8QQT95 Oda 2 → 5): kodla eşle, oda fark etmez
            (ev.reservation_code && r.reservation_code === ev.reservation_code) ||
            (ev.reservation_code && r.external_reservation_id && ev.reservation_code.endsWith(`-${String(r.external_reservation_id).toUpperCase()}`))
        );
        if (dup) continue;
        // Oda o tarihte başka kayıtla dolu: sessizce atlama — aynı misafir iki kanaldan almış ya da çift satış olabilir.
        const clash = existingRows.find((r) => Number(r.room_id) === Number(ev.room_id) && r.check_in < ev.check_out && r.check_out > ev.check_in);
        if (clash) {
          if (ev.status === 'confirmed' && !String(ev.reservation_code || '').startsWith('OTA-') && String(clash.channel || '').toLowerCase() !== String(ev.channel || '').toLowerCase()) {
            const ref = ev.reservation_code || ev.external_uid;
            const prior = await fetch(`${baseUrl}/rest/v1/staff_action_logs?action_type=eq.REZ_CAKISMA&target_ref=eq.${encodeURIComponent(ref)}&select=id&limit=1`, { headers }).then((x) => (x.ok ? x.json() : [])).catch(() => []);
            if (!prior?.length) {
              await fetch(`${baseUrl}/rest/v1/staff_action_logs`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ staff_code: 'SYSTEM', staff_name: 'OTA Sync', staff_role: 'system', action_type: 'REZ_CAKISMA', target_ref: ref, details: `⚠️ ÇAKIŞMA: Oda ${ev.room_id} ${ev.check_in} → ${ev.check_out} ${String(ev.channel || '').toUpperCase()} rezervasyonu panele alınmadı; aynı tarihte ${clash.reservation_code} (${clash.channel || '?'}) var. Aynı misafir mi, çift satış mı? Kontrol edin.` }),
              }).catch(() => {});
            }
          }
          continue;
        }
        const up = await fetch(`${baseUrl}/rest/v1/reservations`, {
          method: 'POST',
          headers: { ...headers, Prefer: 'return=representation' },
          body: JSON.stringify(ev),
        });
        if (up.ok) {
          const inserted = await up.json().catch(() => []);
          if (Array.isArray(inserted) && inserted[0]) existingRows.push(inserted[0]);
          feedNew++;
          syncedCount++;
        }
      }
      await fetch(`${baseUrl}/rest/v1/ical_feeds?id=eq.${feed.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ last_synced_at: new Date().toISOString(), last_status: `ok (${events.length} etkinlik, +${feedNew} yeni, -${feedRemoved} açıldı)` }),
      });
    } catch (e) {
      await fetch(`${baseUrl}/rest/v1/ical_feeds?id=eq.${feed.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ last_synced_at: new Date().toISOString(), last_status: String(e) }),
      });
    }
  }

  await fetch(`${baseUrl}/rest/v1/automation_logs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ job_name: 'sync-ota', status: 'ok', details: { feeds: feeds?.length || 0, syncedCount } }),
  }).catch(() => {});

  return res.status(200).json({ ok: true, feeds: feeds?.length || 0, syncedCount });
}
