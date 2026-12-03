// 5 dakikada bir Airbnb & Expedia iCal linklerini tarayıp Supabase'e ekler
function parseIcs(icsText, roomId, channel) {
  const events = [];
  for (const blk of icsText.split('BEGIN:VEVENT').slice(1)) {
    const dtStart = (blk.match(/DTSTART[^:]*:(\d{8})/) || [])[1];
    const dtEnd = (blk.match(/DTEND[^:]*:(\d{8})/) || [])[1];
    const uid = ((blk.match(/UID[^:]*:([^\r\n]+)/) || [])[1] || '').trim();
    const summary = ((blk.match(/SUMMARY[^:]*:([^\r\n]+)/) || [])[1] || `${channel} Rezervasyon`).trim();
    if (!dtStart || !dtEnd) continue;
    events.push({
      room_id: roomId,
      check_in: `${dtStart.slice(0, 4)}-${dtStart.slice(4, 6)}-${dtStart.slice(6, 8)}`,
      check_out: `${dtEnd.slice(0, 4)}-${dtEnd.slice(4, 6)}-${dtEnd.slice(6, 8)}`,
      channel,
      external_uid: uid || `ical-${channel}-${roomId}-${dtStart}-${dtEnd}`,
      reservation_code: `OTA-${roomId}-${dtStart}`,
      status: 'confirmed',
      payment_status: 'ota_collected',
      payment_collector: `${channel}_payout`,
      notes: `iCal Oto-Senkron: ${summary}`,
    });
  }
  return events;
}

export default async function handler(req, res) {
  const auth = req.headers.authorization || '';
  if (process.env.CRONJOB_SECRET && auth !== `Bearer ${process.env.CRONJOB_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  const headers = { apikey: secret, 'Content-Type': 'application/json' };

  const feedsResp = await fetch(`${baseUrl}/rest/v1/ical_feeds?active=eq.true&select=*`, { headers });
  const feeds = await feedsResp.json();
  let syncedCount = 0;

  for (const feed of feeds || []) {
    try {
      const ics = await fetch(feed.feed_url).then((r) => r.text());
      const events = parseIcs(ics, feed.room_id, feed.channel);
      for (const ev of events) {
        const up = await fetch(`${baseUrl}/rest/v1/reservations?on_conflict=external_uid`, {
          method: 'POST',
          headers: { ...headers, Prefer: 'resolution=ignore-duplicates' },
          body: JSON.stringify(ev),
        });
        if (up.ok) syncedCount++;
      }
      await fetch(`${baseUrl}/rest/v1/ical_feeds?id=eq.${feed.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ last_synced_at: new Date().toISOString(), last_status: 'ok' }),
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
  });

  return res.status(200).json({ ok: true, syncedCount });
}
