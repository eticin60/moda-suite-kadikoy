// Sabah raporu (WhatsApp, her gün 08:00): oda oda durum panosu + "bugün yapılacaklar" listesi.
// collectMorningBrief → yapılandırılmış veri; formatMorningBriefText → açıklayıcı metin;
// buildMorningBriefHtml → bot'un JPEG'e çevirdiği görsel pano. Yalnız okur, hiçbir kaydı değiştirmez.

import { reconcileOta } from './otaReconcile.mjs';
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

// Folio hesabı (paneldeki formülle aynı): Konaklama + Ekstra + Geç çıkış − Alınan = Kalan.
// Döviz (EUR/USD) rezervasyonlarda ekstralar TL tutulduğu için kalan yalnız konaklama tutarı üzerinden hesaplanır.
export function folioOf(r) {
  if (!r) return null;
  const foreign = r.currency === 'EUR' || r.currency === 'USD';
  const stay = Number(r.guest_paid_total || 0);
  const extras = Number(r.folio_extras_total || 0);
  const late = Number(r.late_checkout_fee || 0);
  const paid = Number(r.paid_amount || 0);
  const total = foreign ? stay : stay + extras + late;
  const nights = Number(r.nights || 0) || nightsBetween(r.check_in, r.check_out) || 1;
  return { stay, extras, late, paid, total, due: Math.round((total - paid) * 100) / 100, nights, perNight: stay / nights, currency: r.currency || 'TRY', foreign, ota: OTA_PAYOUT.test(r.payment_collector || '') };
}
export const folioLine = (f) => {
  if (!f) return '';
  const parts = [`Konaklama ${money(f.stay, f.currency)}${f.nights > 1 ? ` (${f.nights} gece × ${money(f.perNight, f.currency)})` : ''}`];
  if (!f.foreign && f.extras) parts.push(`Ekstra ${money(f.extras)}`);
  if (!f.foreign && f.late) parts.push(`Geç çıkış ${money(f.late)}`);
  const sum = parts.length > 1 ? `${parts.join(' + ')} = ${money(f.total, f.currency)}` : parts[0];
  if (f.ota) return `${sum} • OTA tahsil eder (otelde alınmaz)`;
  return `${sum} • Alınan ${money(f.paid, f.currency)} • ${f.due > 0.5 ? `KALAN ${money(f.due, f.currency)}` : f.due < -0.5 ? `Fazla alınmış ${money(-f.due, f.currency)}` : 'Borç yok ✓'}`;
};

export async function collectMorningBrief({ sbGet, now = new Date() }) {
  const today = ymd(now);
  const tomorrow = addDays(today, 1);
  const since24 = new Date(now.getTime() - 24 * 3600000).toISOString();
  const [rooms, resRows, conflicts, gmailLogs, ledgerRows, airPending, expRows] = await Promise.all([
    sbGet('rooms?active=eq.true&select=id,room_number,name,is_public,housekeeping_status&order=room_number'),
    sbGet(`reservations?status=not.in.(cancelled,no_show)&check_out=gte.${addDays(today, -14)}&check_in=lte.${addDays(today, 14)}&select=id,reservation_code,room_id,check_in,check_out,status,channel,currency,guest_count,nights,external_reservation_id,notes,guest_paid_total,paid_amount,folio_extras_total,late_checkout_fee,remaining_balance,payment_collector,rooms(room_number),reservation_guests(full_name,phone,kbs_reported,id_number)`),
    sbGet(`staff_action_logs?action_type=eq.REZ_CAKISMA&created_at=gte.${since24}&select=details,created_at&order=created_at`),
    sbGet(`automation_logs?job_name=eq.gmail-import&created_at=gte.${since24}&status=in.(logged_only,create_failed)&select=status,details&order=created_at`),
    sbGet(`finance_ledger?entry_date=gte.${addDays(today, -60)}&select=amount,description,payment_method,entry_date,entry_type,category`),
    sbGet('ota_payouts?channel=eq.airbnb&line_type=neq.payout&select=confirmation_code'),
    sbGet(`reservations?channel=eq.expedia&payment_collector=eq.expedia_payout&check_in=gte.2026-12-01&check_in=lte.${today}&status=not.in.(cancelled,no_show,blocked)&select=reservation_code,net_payout_to_hotel,guest_paid_total,currency,payment_breakdown,room_id`),
  ]);
  const LEDGER_ALL = Array.isArray(ledgerRows) ? ledgerRows : [];
  const LEDGER = LEDGER_ALL.filter((l) => l.entry_type === 'gelir');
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
    const folio = folioOf(cur);
    const bal = folio && !folio.ota ? Math.max(0, folio.due) : 0;
    if (bal > 0.5) issues.push(`Tahsil edilecek ${money(bal, cur.currency)} (${money(folio.total, cur.currency)} − alınan ${money(folio.paid, cur.currency)})`);
    // Kasa defteri kontrolü: rezervasyona "alındı" yazılan para kasaya da işlenmiş mi?
    if (folio && !folio.ota && !folio.foreign && folio.paid > 0.5 && cur.reservation_code) {
      const inLedger = LEDGER.filter((l) => String(l.description || '').includes(cur.reservation_code)).reduce((s2, l) => s2 + Number(l.amount || 0), 0);
      if (Math.abs(inLedger - folio.paid) > 1) issues.push(`Kasa uyuşmuyor: rezervasyonda alınan ${money(folio.paid)}, kasa defterinde ${money(inLedger)}`);
    }
    if (m.housekeeping_status && m.housekeeping_status !== 'clean' && (state === 'arrival' || state === 'turnover' || state === 'empty')) issues.push(`Oda ${HK[m.housekeeping_status] || m.housekeeping_status}: temizlenmeli`);
    return {
      room: m.room_number, roomName: m.name || '', hk: HK[m.housekeeping_status] || m.housekeeping_status || '-', state,
      guest: cur ? names(cur) : '', channel: cur ? chName(cur.channel) : '', guests: cur?.guest_count || gs.length || 0,
      checkIn: cur?.check_in || '', checkOut: cur?.check_out || '', nights: cur ? nightsBetween(cur.check_in, cur.check_out) : 0,
      night: cur ? nightsBetween(cur.check_in, today) + 1 : 0,
      leavingGuest: leaving ? names(leaving) : '', leavingDue: leaving && !folioOf(leaving).ota ? Math.max(0, folioOf(leaving).due) : 0, leavingCur: leaving?.currency || 'TRY',
      next: next ? `${fmtDay(next.check_in, false)} ${names(next)} (${chName(next.channel)})` : '',
      balance: bal, currency: cur?.currency || 'TRY', folio, folioText: folioLine(folio), issues,
    };
  });

  const openOut = R.filter((r) => r.status === 'checked_out' && !OTA_PAYOUT.test(r.payment_collector || '') && (folioOf(r)?.due || 0) > 0.5)
    .map((r) => ({ room: r.rooms?.room_number || r.room_id, guest: names(r), amount: folioOf(r).due, currency: r.currency, out: r.check_out, code: r.reservation_code, folioText: folioLine(folioOf(r)) }));
  const dueToday = {};
  board.forEach((b) => { if (b.balance > 0.5) dueToday[b.currency] = (dueToday[b.currency] || 0) + b.balance; });
  openOut.forEach((o) => { dueToday[o.currency || 'TRY'] = (dueToday[o.currency || 'TRY'] || 0) + o.amount; });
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

  // Dünün kasası (yalnız gerçekten giren/çıkan para)
  const yesterday = addDays(today, -1);
  const curOf = (l) => (/\[EUR\]/.test(l.payment_method || '') ? 'EUR' : /\[USD\]/.test(l.payment_method || '') ? 'USD' : 'TRY');
  const methodOf = (m) => { const t = String(m || '').toLowerCase(); if (/nakit|cash/.test(t)) return 'Nakit'; if (/pos|kart/.test(t)) return 'POS/Kart'; if (/iban|havale|eft/.test(t)) return 'IBAN'; if (/airbnb/.test(t)) return 'Airbnb'; if (/expedia/.test(t)) return 'Expedia'; return 'Diğer'; };
  const yRows = LEDGER_ALL.filter((l) => l.entry_date === yesterday);
  const yIn = {}; const yOut = {};
  yRows.forEach((l) => { const k = `${methodOf(l.payment_method)}|${curOf(l)}`; const tgt = l.entry_type === 'gelir' ? yIn : yOut; tgt[k] = (tgt[k] || 0) + Number(l.amount || 0); });
  const fmtBag = (bag) => Object.entries(bag).map(([k, v]) => { const [m, c] = k.split('|'); return `${m} ${money(v, c)}`; }).join(', ');
  const sumTry = (bag) => Object.entries(bag).filter(([k]) => k.endsWith('|TRY')).reduce((t, [, v]) => t + v, 0);
  const yArr = R.filter((r) => live(r) && r.check_in === yesterday && r.status !== 'confirmed').length;
  const yDep = R.filter((r) => live(r) && r.check_out === yesterday && r.status === 'checked_out').length;
  const yesterdayInfo = { label: fmtDay(yesterday), inText: fmtBag(yIn) || 'kayıt yok', outText: fmtBag(yOut) || 'gider girilmemiş', inTry: sumTry(yIn), outTry: sumTry(yOut), arrivals: yArr, departures: yDep, count: yRows.length };
  // Airbnb: konaklaması başlamış ama ödeme dosyasında henüz olmayan rezervasyonlar (Airbnb girişten ~1 gün sonra öder)
  const paidCodes = new Set((Array.isArray(airPending) ? airPending : []).map((p) => String(p.confirmation_code || '').toUpperCase()).filter(Boolean));
  const abCode = (r) => { const d = String(r.external_reservation_id || '').toUpperCase(); if (/^HM[A-Z0-9]{6,12}$/.test(d)) return d; const m = `${r.reservation_code || ''} ${r.notes || ''}`.toUpperCase().match(/HM[A-Z0-9]{8}/); return m ? m[0] : ''; };
  const airPend = R.filter((r) => r.channel === 'airbnb' && r.check_in >= '2026-12-01' && r.check_in <= today && Number(r.guest_paid_total || 0) > 0 && !paidCodes.has(abCode(r)));
  const airbnbPending = { sum: airPend.reduce((t, r) => t + Number(r.guest_paid_total || 0), 0), dates: [], rooms: airPend.map((r) => `Oda ${r.rooms?.room_number || r.room_id}`) };
  const expPend = (Array.isArray(expRows) ? expRows : []).filter((r) => Number(r.guest_paid_total || 0) > 0 && !r.payment_breakdown?.ota_payout_received);
  // Expedia faturadan 38 gün sonra öder; fatura kesilmeden süre başlamaz
  const expAmt = (r) => money(Number(r.net_payout_to_hotel || r.guest_paid_total || 0), r.currency);
  const expRoom = (r) => RM.find((m) => m.id === r.room_id)?.room_number || r.room_id;
  // Sanal kart çekilemeyip EFT istenenler ayrı: "kartı çek" diye tekrar tekrar uyarılmaz (Expedia vaka cevabı beklenir).
  const expEft = expPend.filter((r) => !r.payment_breakdown?.expedia_invoice_date && r.payment_breakdown?.expedia_eft_requested);
  const expNoInv = expPend.filter((r) => !r.payment_breakdown?.expedia_invoice_date && !r.payment_breakdown?.expedia_eft_requested).map((r) => `Oda ${expRoom(r)} ${expAmt(r)}`);
  const expWait = expPend.filter((r) => r.payment_breakdown?.expedia_invoice_date).map((r) => { const due = addDays(r.payment_breakdown.expedia_invoice_date, 38); return { text: `Oda ${expRoom(r)} ${expAmt(r)} → ${fmtDay(due, false)}${due < today ? ' (GECİKTİ)' : ''}`, due }; }).sort((a, b) => a.due.localeCompare(b.due));
  const expediaPending = { noInvoice: expNoInv, eft: expEft.map((r) => `Oda ${expRoom(r)} ${expAmt(r)}`), eftCase: expEft[0]?.payment_breakdown?.expedia_eft_case || '', waiting: expWait.map((x) => x.text), count: expPend.length, eur: expPend.filter((r) => r.currency === 'EUR').reduce((t, r) => t + Number(r.net_payout_to_hotel || r.guest_paid_total || 0), 0), tl: expPend.filter((r) => r.currency !== 'EUR').reduce((t, r) => t + Number(r.net_payout_to_hotel || r.guest_paid_total || 0), 0) };
  const week = [];
  for (let i = 0; i < 7; i += 1) {
    const night = addDays(today, i);
    const occR = R.filter((r) => live(r) && publicIds.has(r.room_id) && r.check_in <= night && r.check_out > night && r.status !== 'checked_out');
    const occ = new Set(occR.map((r) => r.room_id)).size;
    week.push({ night, label: fmtDay(night, false), occ, total: publicIds.size, free: RM.filter((m) => m.is_public && !occR.some((r) => r.room_id === m.id)).map((m) => m.room_number) });
  }

  // Yapılacaklar: sırayla, fiil ile, kime ait olduğu belli
  const todo = [];
  for (const b of board) {
    if (b.state === 'departure' || b.state === 'turnover') todo.push(`Oda ${b.room}: ${b.leavingGuest} çıkış yapacak (saat 12:00). Oda kontrolü${b.leavingDue > 0.5 ? ` + ${money(b.leavingDue, b.leavingCur)} tahsil et` : ' (borç yok)'}.`);
  }
  for (const b of board) {
    if (b.state === 'arrival' || b.state === 'turnover') todo.push(`Oda ${b.room}: ${b.guest} gelecek (${b.channel}, ${b.nights} gece, ${b.guests || '?'} kişi). Gelmeden oda temiz olmalı; gelince kimlik al, KBS'ye bildir.`);
  }
  for (const b of board) {
    if (b.issues.length && b.state !== 'arrival') todo.push(`Oda ${b.room}: ${b.issues.join(' • ')}`);
  }
  for (const o of openOut) todo.push(`Oda ${o.room} (çıkmış, ${fmtDay(o.out, false)}): ${o.guest} — ${money(o.amount, o.currency)} ödeme alınmamış görünüyor. Alındıysa panele işleyin.`);
  for (const c of conflictsList) todo.push(`ÇİFT SATIŞ: ${c}`);
  if (expNoInv.length) todo.push(`Expedia: ${expNoInv.length} rezervasyonun ödemesi alınmadı (${expNoInv.join(', ')}). Expedia sanal kartından çekip Kasa → Beklenen bölümünde işaretleyin.`);
  try {
    const rec = await reconcileOta({ sbGet, today });
    // Expedia panel iCal'ini içe alıyor (oda tipleri iCal bağlı); Expedia export'u bu blokları göstermediği için expediaToClose uyarısı verilmez.
    for (const c of rec.cancelSuspect) todo.push(`OTA'da iptal olmuş olabilir (takvimden kalktı): ${c} — kontrol edip panelde iptal edin.`);
    for (const m of rec.missingInPanel) todo.push(`OTA rezervasyonu panelde yok: ${m}`);
    for (const e of rec.feedErrors) todo.push(`Takvim bağlantısı hatalı: ${e}`);
  } catch (e) { todo.push(`Takvim mutabakatı çalışmadı: ${e.message}`); }
  if (unmatched.length) todo.push(`${unmatched.length} OTA onay maili panelde eşleşmedi; rezervasyonun panelde olduğunu kontrol edin.`);

  return {
    today, dateLabel: fmtDay(today), board, todo, openOut, dueToday, yesterdayInfo, airbnbPending, expediaPending, week, dueText: Object.entries(dueToday).map(([c, v]) => money(v, c)).join(' + ') || '—', tomorrowArrivals, conflictsList, unmatched, busy,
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
  L.push(`Bu gece ${d.counts.occTonight}/${d.counts.publicRooms} oda dolu • Bugün ${d.counts.arrivals} giriş, ${d.counts.departures} çıkış • Tahsil edilecek: ${d.dueText}`);
  L.push('');
  const y = d.yesterdayInfo;
  L.push(`📊 *DÜN (${y.label})*`);
  L.push(`Kasaya giren: ${y.inText}${y.inTry ? ` → toplam ₺${Math.round(y.inTry).toLocaleString('tr-TR')}` : ''}`);
  L.push(`Kasadan çıkan: ${y.outText}`);
  L.push(`${y.arrivals} giriş, ${y.departures} çıkış yapıldı.`);
  L.push('');
  L.push('💰 *PARA DURUMU*');
  const owe = d.board.filter((b) => b.balance > 0.5).map((b) => `Oda ${b.room} ${money(b.balance, b.currency)}`).concat(d.openOut.map((o) => `Oda ${o.room} (çıkmış) ${money(o.amount, o.currency)}`));
  L.push(`Misafirlerden alınacak: ${owe.length ? `${owe.join(', ')} → toplam ${d.dueText}` : 'yok ✓'}`);
  L.push(`Airbnb'nin ödemesi beklenen: ${d.airbnbPending.sum ? `${money(d.airbnbPending.sum)} (${d.airbnbPending.rooms.join(', ')}; Airbnb girişten ~1 gün sonra gönderir, bankaya 5–7 günde geçer)` : 'yok'}`);
  L.push(`Expedia'nın otele borcu: ${d.expediaPending.count ? `${d.expediaPending.count} rezervasyon, ${[d.expediaPending.eur ? money(d.expediaPending.eur, 'EUR') : '', d.expediaPending.tl ? money(d.expediaPending.tl) : ''].filter(Boolean).join(' + ')}` : 'yok'}`);
  if (d.expediaPending.noInvoice.length) L.push(`   🧾 Sanal kart çekilmedi: ${d.expediaPending.noInvoice.join(', ')} → Expedia sanal kartından tahsil edip panelde işaretleyin.`);
  if (d.expediaPending.eft?.length) L.push(`   🏦 Kart çekilmedi, EFT bekleniyor${d.expediaPending.eftCase ? ` (Expedia vaka ${d.expediaPending.eftCase})` : ''}: ${d.expediaPending.eft.join(', ')}`);
  if (d.expediaPending.waiting.length) L.push(`   ⏳ Ödeme tarihi: ${d.expediaPending.waiting.join(', ')}`);
  L.push('_Not: Yolda/alacak olan para kâra yazılmaz; hesaba geçince kasaya girer._');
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
    if (b.folioText) line += `\n   💰 ${b.folioText}`;
    if (b.issues.length) line += `\n   ⚠️ ${b.issues.join(' • ')}`;
    L.push(line);
  }
  if (d.tomorrowArrivals.length) {
    L.push('', `📅 *YARIN GELECEKLER (${d.tomorrowArrivals.length})*`);
    d.tomorrowArrivals.forEach((a) => L.push(`• Oda ${a.room}: ${a.guest} (${a.channel}, ${a.nights} gece)`));
  }
  L.push('', '📅 *ÖNÜMÜZDEKİ 7 GECE*');
  d.week.forEach((w) => L.push(`• ${w.label}: ${w.occ}/${w.total} dolu${w.free.length ? ` — boş: ${w.free.join(', ')}` : ' — TAM DOLU'}`));
  if (d.busy.length) L.push('', `📈 *Doluluk yüksek günler (fiyat artırılabilir):* ${d.busy.join(', ')}`);
  L.push('', '_Moda Suite otomatik sabah raporu_');
  return L.join('\n');
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STATE_STYLE = {
  empty: ['Boş', '#f3f4f6', '#374151'], stay: ['Konaklıyor', '#dbeafe', '#1e3a8a'], arrival: ['Bugün giriş', '#d1fae5', '#065f46'],
  departure: ['Bugün çıkış', '#ffedd5', '#9a3412'], turnover: ['Çıkış + giriş', '#fef3c7', '#78350f'], blocked: ['Satışa kapalı', '#fee2e2', '#991b1b'],
};

// Oda detayındaki "Folio / Fatura Dökümü" ile aynı görünüm (src/lib/exportUtils.js printHtmlReport), WhatsApp için büyütülmüş.
export function buildMorningBriefHtml(d, logoSrc = '') {
  const nowStr = new Date().toLocaleString('tr-TR');
  const roomRows = d.board.map((b) => {
    const [label, bg, fg] = STATE_STYLE[b.state];
    const guest = b.state === 'turnover'
      ? `<div>Çıkan: <strong>${esc(b.leavingGuest)}</strong></div><div>Gelen: <strong>${esc(b.guest)}</strong></div>`
      : b.guest ? `<strong>${esc(b.guest)}</strong>` : (b.next ? `<span class="muted">Sıradaki: ${esc(b.next)}</span>` : '<span class="muted">—</span>');
    const dates = b.guest ? `${fmtDay(b.checkIn, false)} → ${fmtDay(b.checkOut, false)}<br><span class="muted">${b.state === 'stay' || b.state === 'departure' ? `${b.night}/${b.nights}. gece` : `${b.nights} gece`}${b.guests ? ` • ${b.guests} kişi` : ''}</span>` : '—';
    const warn = b.issues.length ? b.issues.map((i) => `<div class="warn">⚠ ${esc(i)}</div>`).join('') : '<span class="ok">✓</span>';
    const f = b.folio;
    const moneyCell = !f ? '—' : f.ota ? `<span class="muted">${money(f.total, f.currency)}<br>OTA tahsil eder</span>` : `<div class="muted">Toplam ${money(f.total, f.currency)}${!f.foreign && f.extras ? `<br>(${money(f.stay)} + ekstra ${money(f.extras)})` : ''}</div><div>Alınan ${money(f.paid, f.currency)}</div><div class="${f.due > 0.5 ? 'warn' : 'ok'}">${f.due > 0.5 ? `Kalan ${money(f.due, f.currency)}` : f.due < -0.5 ? `Fazla ${money(-f.due, f.currency)}` : 'Borç yok ✓'}</div>`;
    return `<tr><td class="no">${esc(b.room)}</td><td><span class="pill" style="background:${bg};color:${fg}">${label}</span></td><td>${guest}</td><td>${b.guest ? esc(b.channel) : '—'}</td><td>${dates}</td><td>${moneyCell}</td><td>${esc(b.hk)}</td><td>${warn}</td></tr>`;
  }).join('');
  const todoRows = d.todo.length
    ? d.todo.map((t, i) => `<tr><td class="no">${i + 1}</td><td>${esc(t)}</td><td class="chk"></td></tr>`).join('')
    : '<tr><td colspan="3">Bekleyen iş yok.</td></tr>';
  const tmrRows = d.tomorrowArrivals.length
    ? d.tomorrowArrivals.map((a) => `<tr><td class="no">${esc(a.room)}</td><td><strong>${esc(a.guest)}</strong></td><td>${esc(a.channel)}</td><td>${a.nights} gece</td></tr>`).join('')
    : '<tr><td colspan="4">Yarın giriş yok.</td></tr>';
  const openRows = d.openOut.map((o) => `<tr><td class="no">${esc(o.room)}</td><td>${esc(o.guest)}<br><span class="muted">${esc(o.code)} • çıkış ${fmtDay(o.out, false)}<br>${esc(o.folioText)}</span></td><td style="color:#dc2626"><strong>${money(o.amount, o.currency)}</strong></td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  body { margin: 0; width: 1080px; background: #fff; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111; font-size: 21px; }
  .sheet { padding: 30px 32px; border: 1px solid #e5e7eb; }
  .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #065f46; padding-bottom: 18px; margin-bottom: 22px; gap: 20px; }
  .brand { display: flex; align-items: center; gap: 18px; }
  .brand img { width: 86px; height: 86px; border-radius: 16px; object-fit: cover; border: 3px solid #059669; }
  .brand h1 { margin: 0; font-size: 28px; color: #065f46; letter-spacing: .3px; }
  .brand .sub { color: #6b7280; font-size: 16px; margin-top: 3px; }
  .brand .doc { margin-top: 6px; font-size: 22px; font-weight: 700; }
  .meta { text-align: right; font-size: 16px; color: #4b5563; }
  .grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; margin-bottom: 10px; }
  .stat { border: 1px solid #d1d5db; border-radius: 10px; padding: 12px 14px; background: #fafafa; }
  .stat span { display: block; font-size: 16px; color: #666; }
  .stat strong { font-size: 32px; }
  h3 { margin: 26px 0 0; font-size: 23px; color: #065f46; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; }
  th, td { border: 1px solid #d1d5db; padding: 10px 12px; text-align: left; vertical-align: top; }
  th { background: #ecfdf5; color: #065f46; font-weight: 700; font-size: 18px; }
  td.no { width: 58px; text-align: center; font-weight: 800; font-size: 24px; }
  td.chk { width: 60px; }
  .pill { display: inline-block; padding: 4px 12px; border-radius: 999px; font-weight: 700; font-size: 17px; white-space: nowrap; }
  .muted { color: #6b7280; font-size: 17px; }
  .warn { color: #b91c1c; font-weight: 700; font-size: 18px; }
  .ok { color: #059669; font-weight: 800; }
  .box { border: 1px solid #d1d5db; border-radius: 10px; padding: 14px 16px; margin-top: 18px; background: #f0fdf4; color: #065f46; }
  .foot { margin-top: 22px; padding-top: 12px; border-top: 1px dashed #9ca3af; font-size: 15px; color: #6b7280; text-align: center; }
  </style></head><body><div class="sheet">
  <div class="hdr">
    <div class="brand">${logoSrc ? `<img src="${logoSrc}">` : ''}<div>
      <h1>MODA SUITE KADIKÖY &amp; ARKA BAHÇE</h1>
      <div class="sub">Caferağa Mah. Kadıköy / İstanbul • www.modasuitehotel.com</div>
      <div class="doc">Sabah Raporu — ${esc(d.dateLabel)}</div>
    </div></div>
    <div class="meta"><div><strong>Oluşturma:</strong> ${esc(nowStr)}</div><div>Günlük Operasyon Belgesi</div></div>
  </div>
  <div class="grid">
    <div class="stat"><span>Bu gece dolu oda</span><strong>${d.counts.occTonight}/${d.counts.publicRooms}</strong></div>
    <div class="stat"><span>Bugün giriş</span><strong style="color:#065f46">${d.counts.arrivals}</strong></div>
    <div class="stat"><span>Bugün çıkış</span><strong style="color:#9a3412">${d.counts.departures}</strong></div>
    <div class="stat"><span>Tahsil edilecek</span><strong style="color:#b91c1c;font-size:24px">${esc(d.dueText)}</strong></div>
    <div class="stat"><span>Yapılacak iş</span><strong style="color:${d.todo.length ? '#dc2626' : '#059669'}">${d.todo.length}</strong></div>
  </div>
  ${(() => {
    const y = d.yesterdayInfo;
    const owe = d.board.filter((b) => b.balance > 0.5).map((b) => `<tr><td class="no">${esc(b.room)}</td><td>${esc(b.guest)}<br><span class="muted">${esc(b.folioText)}</span></td><td class="warn">${money(b.balance, b.currency)}</td></tr>`).join('') + d.openOut.map((o) => `<tr><td class="no">${esc(o.room)}</td><td>${esc(o.guest)} <span class="muted">(çıkmış)</span><br><span class="muted">${esc(o.folioText)}</span></td><td class="warn">${money(o.amount, o.currency)}</td></tr>`).join('');
    return `<h3>Dünün Kasası — ${esc(y.label)}</h3>
  <table><tbody><tr><th style="width:30%">Kasaya giren</th><td>${esc(y.inText)}${y.inTry ? ` <strong>→ ₺${Math.round(y.inTry).toLocaleString('tr-TR')}</strong>` : ''}</td></tr><tr><th>Kasadan çıkan</th><td>${esc(y.outText)}</td></tr><tr><th>Hareket</th><td>${y.arrivals} giriş, ${y.departures} çıkış</td></tr></tbody></table>
  <h3>Para Durumu</h3>
  <table><thead><tr><th>Oda</th><th>Misafirden alınacak (hesap dökümü)</th><th>Tutar</th></tr></thead><tbody>${owe || '<tr><td colspan="3" class="ok">Açık bakiye yok ✓</td></tr>'}</tbody></table>
  <table><tbody><tr><th style="width:30%">Airbnb ödemesi beklenen</th><td>${d.airbnbPending.sum ? `${money(d.airbnbPending.sum)} — ${esc(d.airbnbPending.rooms.join(', '))} (Airbnb girişten ~1 gün sonra gönderir, bankaya 5–7 günde geçer)` : 'Yok'}</td></tr><tr><th>Expedia'nın borcu</th><td>${d.expediaPending.count ? `${d.expediaPending.count} rezervasyon: ${[d.expediaPending.eur ? money(d.expediaPending.eur, 'EUR') : '', d.expediaPending.tl ? money(d.expediaPending.tl) : ''].filter(Boolean).join(' + ')}` : 'Yok'}${d.expediaPending.noInvoice.length ? `<div class="warn">🧾 Fatura kesilmedi (38 gün başlamadı): ${esc(d.expediaPending.noInvoice.join(', '))}</div>` : ''}${d.expediaPending.waiting.length ? `<div class="muted">⏳ Ödeme tarihi: ${esc(d.expediaPending.waiting.join(', '))}</div>` : ''}</td></tr></tbody></table>
  <div class="muted" style="margin-top:6px">Yolda / alacak olan para kâra yazılmaz; hesaba geçince kasaya girer.</div>`;
  })()}
  <h3>Bugün Yapılacaklar</h3>
  <table><thead><tr><th>#</th><th>Yapılacak İş</th><th>✓</th></tr></thead><tbody>${todoRows}</tbody></table>
  <h3>Oda Oda Durum</h3>
  <table><thead><tr><th>Oda</th><th>Durum</th><th>Misafir</th><th>Kanal</th><th>Tarih / Gece</th><th>Hesap</th><th>Temizlik</th><th>Dikkat</th></tr></thead><tbody>${roomRows}</tbody></table>
  ${openRows ? `<h3>Çıkmış Ama Ödemesi Açık Görünen</h3><table><thead><tr><th>Oda</th><th>Misafir / Kod</th><th>Tutar</th></tr></thead><tbody>${openRows}</tbody></table>` : ''}
  <h3>Yarın Gelecekler</h3>
  <table><thead><tr><th>Oda</th><th>Misafir</th><th>Kanal</th><th>Süre</th></tr></thead><tbody>${tmrRows}</tbody></table>
  <h3>Önümüzdeki 7 Gece</h3>
  <table><thead><tr><th>Gece</th><th>Doluluk</th><th>Boş odalar</th></tr></thead><tbody>${d.week.map((w) => `<tr><td>${esc(w.label)}</td><td><strong>${w.occ}/${w.total}</strong></td><td>${w.free.length ? esc(w.free.join(', ')) : '<span class="warn">TAM DOLU</span>'}</td></tr>`).join('')}</tbody></table>
  ${d.busy.length ? `<div class="box">📈 <strong>Doluluk yüksek, fiyat artırılabilir:</strong> ${esc(d.busy.join(', '))}</div>` : ''}
  <div class="foot">Moda Suite Kadıköy • otomatik sabah raporu • panel: modasuitehotel.com/yonetim</div>
  </div></body></html>`;
}

// Geriye uyumluluk: düz metin
export async function buildMorningBrief({ sbGet, now = new Date() }) {
  return formatMorningBriefText(await collectMorningBrief({ sbGet, now }));
}
