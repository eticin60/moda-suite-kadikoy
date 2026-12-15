// Sabah raporu (WhatsApp, her gün 08:00): oda oda durum panosu + "bugün yapılacaklar" listesi.
// collectMorningBrief → yapılandırılmış veri; formatMorningBriefText → açıklayıcı metin;
// buildMorningBriefHtml → bot'un JPEG'e çevirdiği görsel pano. Yalnız okur, hiçbir kaydı değiştirmez.

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const d = new Date(`${s}T12:00:00`); d.setDate(d.getDate() + n); return ymd(d); };
const nightsBetween = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
export const fmtDay = (s, withDay = true) => new Date(`${s}T12:00:00`).toLocaleDateString('tr-TR', withDay ? { day: 'numeric', month: 'long', weekday: 'long' } : { day: 'numeric', month: 'short' });
const money = (n, cur = 'TRY') => `${cur === 'EUR' ? '€' : cur === 'USD' ? '$' : '₺'}${Math.round(Number(n || 0)).toLocaleString('tr-TR')}`;
const CHANNEL = { airbnb: 'Airbnb', expedia: 'Expedia', booking: 'Booking', direct: 'Direkt / Otel', whatsapp: 'WhatsApp', walk_in: 'Kapıdan', website: 'Web sitesi' };
const chName = (c) => CHANNEL[String(c || '').toLowerCase()] || (c ? String(c) : 'Bilinmiyor');
const HK = { clean: 'Temiz', dirty: 'Kirli', inspecting: 'Kontrolde', maintenance: 'Bakımda', out_of_order: 'Arızalı' };
const OTA_PAYOUT = /airbnb_payout|expedia_payout|booking_payout/;
const CONFIRM_RX = /onayland|confirmed|yeni rezervasyon|new (?:booking|reservation)|rezervasyon(?:unuz)? alındı/i;
const REPLY_RX = /^\s*(?:YNT|RE|FW|İLT|ILT|Fwd?)\s*:/i;
const names = (r) => (r?.reservation_guests || []).map((g) => g.full_name).filter(Boolean).join(', ') || 'İsim girilmemiş';
const isBlock = (r) => /block|kapal|bloke/i.test(`${r.channel || ''} ${r.reservation_code || ''}`);

export async function collectMorningBrief({ sbGet, now = new Date() }) {
  const today = ymd(now);
  const tomorrow = addDays(today, 1);
  const since24 = new Date(now.getTime() - 24 * 3600000).toISOString();
  const [rooms, resRows, conflicts, gmailLogs] = await Promise.all([
    sbGet('rooms?active=eq.true&select=id,room_number,name,is_public,housekeeping_status&order=room_number'),
    sbGet(`reservations?status=not.in.(cancelled,no_show)&check_out=gte.${addDays(today, -14)}&check_in=lte.${addDays(today, 14)}&select=id,reservation_code,room_id,check_in,check_out,status,channel,currency,guest_count,guest_paid_total,remaining_balance,payment_collector,rooms(room_number),reservation_guests(full_name,phone,kbs_reported,id_number)`),
    sbGet(`staff_action_logs?action_type=eq.REZ_CAKISMA&created_at=gte.${since24}&select=details,created_at&order=created_at`),
    sbGet(`automation_logs?job_name=eq.gmail-import&created_at=gte.${since24}&status=in.(logged_only,create_failed)&select=status,details&order=created_at`),
  ]);
  const R = Array.isArray(resRows) ? resRows : [];
  const RM = (Array.isArray(rooms) ? rooms : []).sort((a, b) => Number(a.room_number) - Number(b.room_number));
  const live = (r) => !isBlock(r);

  const board = RM.map((m) => {
    const mine = R.filter((r) => r.room_id === m.id);
    const inHouse = mine.find((r) => r.status === 'checked_in');
    const leaving = inHouse && inHouse.check_out <= today ? inHouse : null;
    const arriving = mine.find((r) => r.status === 'confirmed' && r.check_in === today);
    const tonight = mine.find((r) => r.check_in <= today && r.check_out > today && r.status !== 'checked_out');
    const blocked = tonight && isBlock(tonight);
    const next = mine.filter((r) => r.status === 'confirmed' && r.check_in > today).sort((a, b) => a.check_in.localeCompare(b.check_in))[0];
    let state = 'empty';
    if (blocked) state = 'blocked';
    else if (leaving && arriving) state = 'turnover';
    else if (leaving) state = 'departure';
    else if (arriving) state = 'arrival';
    else if (inHouse) state = 'stay';
    const cur = arriving || inHouse || null;
    const gs = cur?.reservation_guests || [];
    const issues = [];
    if (cur && cur.status === 'checked_in') {
      if (!gs.length) issues.push('Misafir kaydı yok');
      const noId = gs.filter((g) => !g.id_number).length; if (noId) issues.push(`${noId} kişinin kimliği eksik`);
      const noKbs = gs.filter((g) => !g.kbs_reported).length; if (noKbs) issues.push(`${noKbs} kişi KBS'ye bildirilmedi`);
    }
    const bal = cur && !OTA_PAYOUT.test(cur.payment_collector || '') ? Number(cur.remaining_balance || 0) : 0;
    if (bal > 0.5) issues.push(`Tahsil edilecek ${money(bal, cur.currency)}`);
    if (m.housekeeping_status && m.housekeeping_status !== 'clean' && (state === 'arrival' || state === 'turnover' || state === 'empty')) issues.push(`Oda ${HK[m.housekeeping_status] || m.housekeeping_status}: temizlenmeli`);
    return {
      room: m.room_number, roomName: m.name || '', hk: HK[m.housekeeping_status] || m.housekeeping_status || '-', state,
      guest: cur ? names(cur) : '', channel: cur ? chName(cur.channel) : '', guests: cur?.guest_count || gs.length || 0,
      checkIn: cur?.check_in || '', checkOut: cur?.check_out || '', nights: cur ? nightsBetween(cur.check_in, cur.check_out) : 0,
      night: cur ? nightsBetween(cur.check_in, today) + 1 : 0,
      leavingGuest: leaving ? names(leaving) : '',
      next: next ? `${fmtDay(next.check_in, false)} ${names(next)} (${chName(next.channel)})` : '',
      balance: bal, currency: cur?.currency || 'TRY', issues,
    };
  });

  const openOut = R.filter((r) => r.status === 'checked_out' && Number(r.remaining_balance || 0) > 0.5 && !OTA_PAYOUT.test(r.payment_collector || ''))
    .map((r) => ({ room: r.rooms?.room_number || r.room_id, guest: names(r), amount: Number(r.remaining_balance), currency: r.currency, out: r.check_out, code: r.reservation_code }));
  const tomorrowArrivals = R.filter((r) => live(r) && r.status === 'confirmed' && r.check_in === tomorrow)
    .map((r) => ({ room: r.rooms?.room_number || r.room_id, guest: names(r), channel: chName(r.channel), nights: nightsBetween(r.check_in, r.check_out) }));
  const conflictsList = (Array.isArray(conflicts) ? conflicts : []).map((c) => String(c.details || '').replace(/^⚠️\s*ÇAKIŞMA:\s*/, ''));
  const unmatched = (Array.isArray(gmailLogs) ? gmailLogs : []).map((l) => String(l.details?.subject || ''))
    .filter((s) => !REPLY_RX.test(s) && CONFIRM_RX.test(s)).slice(0, 5);

  const publicRooms = RM.filter((m) => m.is_public);
  const publicIds = new Set(publicRooms.map((m) => m.id));
  const occTonight = new Set(R.filter((r) => live(r) && publicIds.has(r.room_id) && r.check_in <= today && r.check_out > today && r.status !== 'checked_out').map((r) => r.room_id)).size;
  const busy = [];
  for (let i = 1; i < 14; i += 1) {
    const night = addDays(today, i);
    const occ = new Set(R.filter((r) => publicIds.has(r.room_id) && r.check_in <= night && r.check_out > night).map((r) => r.room_id)).size;
    if (publicIds.size && occ / publicIds.size >= 0.8) busy.push(`${fmtDay(night, false)} (${occ}/${publicIds.size})`);
  }

  // Yapılacaklar: sırayla, fiil ile, kime ait olduğu belli
  const todo = [];
  for (const b of board) {
    if (b.state === 'departure' || b.state === 'turnover') todo.push(`Oda ${b.room}: ${b.leavingGuest} çıkış yapacak (saat 12:00). Çıkışta oda kontrolü + ödeme kontrolü.`);
  }
  for (const b of board) {
    if (b.state === 'arrival' || b.state === 'turnover') todo.push(`Oda ${b.room}: ${b.guest} gelecek (${b.channel}, ${b.nights} gece, ${b.guests || '?'} kişi). Gelmeden oda temiz olmalı; gelince kimlik al, KBS'ye bildir.`);
  }
  for (const b of board) {
    if (b.issues.length && b.state !== 'arrival') todo.push(`Oda ${b.room}: ${b.issues.join(' • ')}`);
  }
  for (const o of openOut) todo.push(`Oda ${o.room} (çıkmış, ${fmtDay(o.out, false)}): ${o.guest} — ${money(o.amount, o.currency)} ödeme alınmamış görünüyor. Alındıysa panele işleyin.`);
  for (const c of conflictsList) todo.push(`ÇİFT SATIŞ: ${c}`);
  if (unmatched.length) todo.push(`${unmatched.length} OTA onay maili panelde eşleşmedi; rezervasyonun panelde olduğunu kontrol edin.`);

  return {
    today, dateLabel: fmtDay(today), board, todo, openOut, tomorrowArrivals, conflictsList, unmatched, busy,
    counts: {
      arrivals: board.filter((b) => b.state === 'arrival' || b.state === 'turnover').length,
      departures: board.filter((b) => b.state === 'departure' || b.state === 'turnover').length,
      inHouse: board.filter((b) => b.state === 'stay' || b.state === 'departure' || b.state === 'turnover').length,
      empty: board.filter((b) => b.state === 'empty').length,
      occTonight, publicRooms: publicRooms.length,
    },
  };
}

const STATE_TEXT = {
  empty: '⬜ BOŞ', stay: '🟦 KONAKLIYOR', arrival: '🟩 BUGÜN GİRİŞ', departure: '🟧 BUGÜN ÇIKIŞ', turnover: '🔁 ÇIKIŞ + GİRİŞ', blocked: '⛔ SATIŞA KAPALI',
};

export function formatMorningBriefText(d) {
  const L = [];
  L.push(`☀️ *GÜNAYDIN — ${d.dateLabel}*`);
  L.push(`Bu gece ${d.counts.occTonight}/${d.counts.publicRooms} oda dolu • Bugün ${d.counts.arrivals} giriş, ${d.counts.departures} çıkış`);
  L.push('');
  L.push(`✅ *BUGÜN YAPILACAKLAR (${d.todo.length})*`);
  if (d.todo.length) d.todo.forEach((t, i) => L.push(`${i + 1}. ${t}`));
  else L.push('Bekleyen iş yok. 👍');
  L.push('');
  L.push('🏨 *ODA ODA DURUM*');
  for (const b of d.board) {
    let line = `*Oda ${b.room}* — ${STATE_TEXT[b.state]}`;
    if (b.state === 'turnover') line += `\n   Çıkan: ${b.leavingGuest}\n   Gelen: ${b.guest} (${b.channel}, ${b.nights} gece)`;
    else if (b.guest) line += `\n   ${b.guest} • ${b.channel} • ${fmtDay(b.checkIn, false)} → ${fmtDay(b.checkOut, false)} (${b.state === 'stay' || b.state === 'departure' ? `${b.night}/${b.nights}. gece` : `${b.nights} gece`})`;
    if (b.state === 'empty') line += `  • Temizlik: ${b.hk}${b.next ? `\n   Sıradaki: ${b.next}` : ''}`;
    if (b.issues.length) line += `\n   ⚠️ ${b.issues.join(' • ')}`;
    L.push(line);
  }
  if (d.tomorrowArrivals.length) {
    L.push('', `📅 *YARIN GELECEKLER (${d.tomorrowArrivals.length})*`);
    d.tomorrowArrivals.forEach((a) => L.push(`• Oda ${a.room}: ${a.guest} (${a.channel}, ${a.nights} gece)`));
  }
  if (d.busy.length) L.push('', `📈 *Doluluk yüksek günler (fiyat artırılabilir):* ${d.busy.join(', ')}`);
  L.push('', '_Moda Suite otomatik sabah raporu_');
  return L.join('\n');
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STATE_STYLE = {
  empty: ['BOŞ', '#e5e7eb', '#374151'], stay: ['KONAKLIYOR', '#dbeafe', '#1e3a8a'], arrival: ['BUGÜN GİRİŞ', '#dcfce7', '#14532d'],
  departure: ['BUGÜN ÇIKIŞ', '#ffedd5', '#7c2d12'], turnover: ['ÇIKIŞ + GİRİŞ', '#fef3c7', '#78350f'], blocked: ['SATIŞA KAPALI', '#fee2e2', '#7f1d1d'],
};

export function buildMorningBriefHtml(d, logoSrc = '') {
  const cards = d.board.map((b) => {
    const [label, bg, fg] = STATE_STYLE[b.state];
    const body = b.state === 'turnover'
      ? `<div class="g">↗ Çıkan: ${esc(b.leavingGuest)}</div><div class="g">↘ Gelen: ${esc(b.guest)}</div><div class="m">${esc(b.channel)} • ${b.nights} gece • ${b.guests || '?'} kişi</div>`
      : b.guest
        ? `<div class="g">${esc(b.guest)}</div><div class="m">${esc(b.channel)} • ${fmtDay(b.checkIn, false)} → ${fmtDay(b.checkOut, false)} • ${b.state === 'stay' || b.state === 'departure' ? `${b.night}/${b.nights}. gece` : `${b.nights} gece`}</div>`
        : `<div class="m">Temizlik: <b>${esc(b.hk)}</b></div>${b.next ? `<div class="m">Sıradaki: ${esc(b.next)}</div>` : '<div class="m">Yakında rezervasyon yok</div>'}`;
    const issues = b.issues.map((i) => `<div class="iss">⚠ ${esc(i)}</div>`).join('');
    return `<div class="card" style="border-color:${fg}33"><div class="top"><div class="no">Oda ${esc(b.room)}</div><div class="pill" style="background:${bg};color:${fg}">${label}</div></div>${body}${issues}</div>`;
  }).join('');
  const todo = d.todo.length ? d.todo.map((t, i) => `<li><span>${i + 1}</span>${esc(t)}</li>`).join('') : '<li><span>✓</span>Bekleyen iş yok.</li>';
  const tmr = d.tomorrowArrivals.length ? `<h2>Yarın gelecekler</h2><div class="list">${d.tomorrowArrivals.map((a) => `<div>Oda ${esc(a.room)} — ${esc(a.guest)} <em>(${esc(a.channel)}, ${a.nights} gece)</em></div>`).join('')}</div>` : '';
  const busy = d.busy.length ? `<div class="note">📈 Doluluk yüksek, fiyat artırılabilir: ${esc(d.busy.join(', '))}</div>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box} body{margin:0;width:1080px;font-family:'Segoe UI',Arial,sans-serif;background:#f6f4ef;color:#1f2937;padding:44px}
  header{display:flex;align-items:center;gap:22px;margin-bottom:26px} header img{height:74px} h1{font-size:44px;margin:0;color:#0f3b2e} .sub{font-size:24px;color:#4b5563;margin-top:4px}
  .stats{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:28px} .stat{background:#fff;border-radius:18px;padding:18px 20px;border:2px solid #e5e7eb}
  .stat b{display:block;font-size:44px;color:#0f3b2e} .stat span{font-size:20px;color:#4b5563}
  h2{font-size:30px;margin:30px 0 14px;color:#0f3b2e}
  ol{list-style:none;padding:0;margin:0} li{background:#fff;border-radius:14px;padding:16px 18px 16px 70px;position:relative;font-size:23px;line-height:1.4;margin-bottom:10px;border-left:6px solid #b45309}
  li span{position:absolute;left:18px;top:14px;width:38px;height:38px;border-radius:50%;background:#b45309;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:20px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:14px} .card{background:#fff;border-radius:18px;padding:18px 20px;border:3px solid}
  .top{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px} .no{font-size:30px;font-weight:800} .pill{font-size:18px;font-weight:800;padding:6px 14px;border-radius:999px}
  .g{font-size:23px;font-weight:700;margin-top:2px} .m{font-size:19px;color:#4b5563;margin-top:4px} .iss{margin-top:8px;font-size:19px;font-weight:700;color:#9a3412;background:#fff7ed;border-radius:10px;padding:6px 10px}
  .list div{background:#fff;border-radius:12px;padding:12px 16px;font-size:22px;margin-bottom:8px} em{color:#6b7280;font-style:normal}
  .note{margin-top:22px;background:#ecfdf5;border-radius:14px;padding:16px 18px;font-size:22px;color:#065f46} footer{margin-top:26px;font-size:17px;color:#9ca3af;text-align:center}
  </style></head><body>
  <header>${logoSrc ? `<img src="${logoSrc}">` : ''}<div><h1>Günaydın — Sabah Raporu</h1><div class="sub">${esc(d.dateLabel)}</div></div></header>
  <div class="stats">
    <div class="stat"><b>${d.counts.occTonight}/${d.counts.publicRooms}</b><span>bu gece dolu oda</span></div>
    <div class="stat"><b>${d.counts.arrivals}</b><span>bugün giriş</span></div>
    <div class="stat"><b>${d.counts.departures}</b><span>bugün çıkış</span></div>
    <div class="stat"><b>${d.todo.length}</b><span>yapılacak iş</span></div>
  </div>
  <h2>Bugün yapılacaklar</h2><ol>${todo}</ol>
  <h2>Oda oda durum</h2><div class="grid">${cards}</div>
  ${tmr}${busy}
  <footer>Moda Suite • otomatik sabah raporu • panel: modasuitehotel.com/yonetim</footer>
  </body></html>`;
}

// Geriye uyumluluk: düz metin
export async function buildMorningBrief({ sbGet, now = new Date() }) {
  return formatMorningBriefText(await collectMorningBrief({ sbGet, now }));
}
