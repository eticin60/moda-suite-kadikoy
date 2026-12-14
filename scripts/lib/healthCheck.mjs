// Kadıköy Moda Suite — Haftalık Sistem Sağlık Kontrolü
// Panel + WhatsApp botu + site/API'nin "sessizce bozulan" kısımlarını veriden kontrol eder.
// Hem bot (Pazartesi 10:50) hem de elle (`node --env-file=.env.local scripts/health-check.mjs`) çalışır.
// Yalnızca OKUR; hiçbir kaydı değiştirmez.

const DAY = 86400000;

const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function phoneDigits(raw = '') {
  let d = String(raw || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 10 && d.startsWith('5')) return `90${d}`;
  if (d.length === 11 && d.startsWith('05')) return `90${d.slice(1)}`;
  return d.length >= 10 && d.length <= 15 ? d : '';
}

function phonesOf(r) {
  const set = new Set();
  for (const g of r.reservation_guests || []) {
    const d = phoneDigits(g.phone);
    if (d) set.add(d);
  }
  if (set.size === 0) {
    const m = `${r.notes || ''} ${r.raw_excel_text || ''}`.match(/(?:\+?90|0)?\s*5\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}/);
    const d = m ? phoneDigits(m[0]) : '';
    if (d) set.add(d);
  }
  return set;
}

const fmt = (n) => `₺${Math.round(Number(n || 0)).toLocaleString('tr-TR')}`;

/**
 * @param {{ sbGet: (q: string) => Promise<any>, siteUrl?: string, apiUrl?: string }} deps
 * @returns {Promise<{ ok: string[], warn: string[], fail: string[], generatedAt: string }>}
 */
export async function runHealthCheck({ sbGet, siteUrl = 'https://www.modasuitehotel.com', apiUrl = 'https://moda-suite-kadikoy.vercel.app/api/coupon' }) {
  const ok = [];
  const warn = [];
  const fail = [];
  const now = new Date();
  const nowMs = now.getTime();
  const today = localDate(now);
  const weekAgo = localDate(new Date(nowMs - 7 * DAY));

  const safe = async (label, fn) => {
    try {
      await fn();
    } catch (e) {
      warn.push(`⚠️ ${label}: kontrol edilemedi (${String(e?.message || e).slice(0, 80)})`);
    }
  };

  // Botun ilk çalıştığı gün: öncesindeki eksikler "hata" sayılmaz (bot 06-07.12.2026'da kuruldu)
  let botStart = weekAgo;
  await safe('Bot başlangıcı', async () => {
    const first = await sbGet('automation_logs?job_name=in.(wa_welcome_sent,wa_zreport_sent,wa_outbox)&select=created_at&order=created_at.asc&limit=1');
    if (Array.isArray(first) && first[0]?.created_at) {
      const d = localDate(new Date(first[0].created_at));
      if (d > botStart) botStart = d;
    }
  });
  const zStart = localDate(new Date(new Date(`${botStart}T12:00:00`).getTime() + DAY)); // ilk tam gece ertesi gün

  // 1) Gece Z-Raporları (son 7 gece)
  await safe('Z-Raporu', async () => {
    const logs = await sbGet(`automation_logs?job_name=eq.wa_zreport_sent&created_at=gte.${weekAgo}T00:00:00&select=status`);
    if (!Array.isArray(logs)) throw new Error('log okunamadı');
    const sentDates = new Set(logs.map((l) => String(l.status)));
    const missing = [];
    for (let i = 1; i <= 7; i++) {
      const d = localDate(new Date(nowMs - i * DAY));
      if (d < zStart) continue;
      if (!sentDates.has(d)) missing.push(d.slice(5).split('-').reverse().join('.'));
    }
    if (missing.length === 0) ok.push('🧾 Z-Raporu: son 7 gecenin hepsi gönderildi');
    else fail.push(`🧾 Z-Raporu gitmeyen geceler: ${missing.join(', ')} (bot o saatte kapalı olabilir)`);
  });

  // Bu haftanın rezervasyonları (mesaj kontrolleri için)
  let weekRes = [];
  await safe('Rezervasyonlar', async () => {
    const rows = await sbGet(
      `reservations?status=in.(confirmed,checked_in,checked_out)&check_out=gte.${localDate(new Date(nowMs - 10 * DAY))}&check_in=lte.${today}` +
        `&select=id,reservation_code,room_id,status,check_in,check_out,check_out_time,channel,guest_paid_total,paid_amount,remaining_balance,payment_status,notes,raw_excel_text,reservation_guests(full_name,phone,id_number,kbs_reported)`
    );
    if (!Array.isArray(rows)) throw new Error('okunamadı');
    weekRes = rows;
  });

  // Aynı misafirin ardışık kayıtları (oda değişikliği) — mesaj eksiği sayılmaz
  const linked = (r, dir) =>
    weekRes.some((o) => {
      if (o.id === r.id) return false;
      const shared = [...phonesOf(r)].some((p) => phonesOf(o).has(p));
      if (!shared) return false;
      return dir === 'prev' ? o.check_in < r.check_in && o.check_out >= r.check_in : o.check_out > r.check_out && o.check_in <= r.check_out;
    });

  // 2) Hoş geldin mesajları (son 7 gün girişleri, telefonu olanlar)
  await safe('Hoş geldin mesajı', async () => {
    const logs = await sbGet(`automation_logs?job_name=eq.wa_welcome_sent&created_at=gte.${localDate(new Date(nowMs - 10 * DAY))}T00:00:00&select=status`);
    const sentIds = new Set((Array.isArray(logs) ? logs : []).map((l) => String(l.status).split(':')[0]));
    const due = weekRes.filter((r) => ['checked_in', 'checked_out'].includes(r.status) && r.check_in >= botStart && r.check_in <= today && phonesOf(r).size > 0 && !linked(r, 'prev'));
    const missed = due.filter((r) => !sentIds.has(r.id));
    if (due.length === 0) ok.push('✨ Hoş geldin: bu hafta telefonlu giriş yok');
    else if (missed.length === 0) ok.push(`✨ Hoş geldin: ${due.length}/${due.length} misafire gitti`);
    else warn.push(`✨ Hoş geldin: ${due.length - missed.length}/${due.length} gitti — gitmeyen: ${missed.slice(0, 5).map((r) => `Oda ${r.room_id}`).join(', ')}`);
  });

  // 3) Çıkış sonrası teşekkür + hediye kartı (çıkıştan 7+ saat geçmiş, son 7 gün)
  await safe('Hediye kartı mesajı', async () => {
    const logs = await sbGet(`automation_logs?job_name=eq.wa_checkout_reward_sent&created_at=gte.${localDate(new Date(nowMs - 10 * DAY))}T00:00:00&select=status`);
    const sentIds = new Set((Array.isArray(logs) ? logs : []).map((l) => String(l.status).split(':')[0]));
    const due = weekRes.filter((r) => {
      if (r.status !== 'checked_out' || r.check_out < botStart || phonesOf(r).size === 0 || linked(r, 'next')) return false;
      const t = /^\d{1,2}:\d{2}$/.test(String(r.check_out_time || '')) ? String(r.check_out_time).padStart(5, '0') : '11:00';
      const hr = Number(t.slice(0, 2));
      if (hr >= 20 || hr < 7) return false; // gece çıkışı: sessiz saatler nedeniyle beklenmez
      return nowMs - new Date(`${r.check_out}T${t}:00`).getTime() > 7 * 3600000;
    });
    const missed = due.filter((r) => !sentIds.has(r.id));
    if (due.length === 0) ok.push('🎁 Hediye kartı: bu hafta beklenen gönderim yok');
    else if (missed.length === 0) ok.push(`🎁 Hediye kartı: ${due.length}/${due.length} misafire gitti`);
    else warn.push(`🎁 Hediye kartı: ${due.length - missed.length}/${due.length} gitti — gitmeyen: ${missed.slice(0, 5).map((r) => r.reservation_code).join(', ')}`);
  });

  // 4) Panel verisi: unutulan giriş / çıkış, ödeme tutarsızlıkları
  await safe('Panel kayıtları', async () => {
    const forgotOut = weekRes.filter((r) => r.status === 'checked_in' && r.check_out < today);
    const forgotIn = weekRes.filter((r) => r.status === 'confirmed' && r.check_in < today && r.check_out >= today);
    const zeroPrice = weekRes.filter((r) => ['confirmed', 'checked_in'].includes(r.status) && Number(r.guest_paid_total || 0) === 0 && !/airbnb|booking|expedia|hotels/i.test(r.channel || '') && !/ÖNCEKİ İŞLETME/i.test(r.notes || ''));
    // İşletme 1 Aralık 2026'da devralındı: öncesinde başlayan (Excel'den aktarılan) konaklamaların bakiyesi takip edilmez
    const TAKEOVER = '2026-12-01';
    const ours = weekRes.filter((r) => r.check_in >= TAKEOVER);
    const paidButOpen = ours.filter((r) => r.payment_status === 'paid' && Number(r.remaining_balance || 0) > 0.5);
    const outWithDebt = ours.filter((r) => r.status === 'checked_out' && Number(r.remaining_balance || 0) > 0.5);
    const lines = [];
    if (forgotOut.length) lines.push(`🚪 Çıkışı verilmemiş (tarihi geçmiş): ${forgotOut.map((r) => `Oda ${r.room_id}`).join(', ')}`);
    if (forgotIn.length) lines.push(`🛎️ Girişi verilmemiş (tarihi geçmiş): ${forgotIn.map((r) => `Oda ${r.room_id}`).join(', ')}`);
    if (zeroPrice.length) lines.push(`💸 Fiyatı ₺0 aktif kayıt: ${zeroPrice.map((r) => `Oda ${r.room_id}`).join(', ')}`);
    if (paidButOpen.length) lines.push(`⚖️ "Ödendi" ama bakiye açık: ${paidButOpen.map((r) => r.reservation_code).join(', ')}`);
    if (outWithDebt.length) lines.push(`💳 Çıkış yapmış, bakiye açık (${fmt(outWithDebt.reduce((a, r) => a + Number(r.remaining_balance || 0), 0))}): ${outWithDebt.slice(0, 6).map((r) => r.reservation_code).join(', ')}`);
    if (lines.length === 0) ok.push('🏨 Panel: giriş/çıkış ve ödeme kayıtları tutarlı');
    else warn.push(...lines);
  });

  // 5) KBS: odada kalan misafirlerde kimlik no eksik / bildirim yapılmamış
  await safe('KBS', async () => {
    const inHouse = weekRes.filter((r) => r.status === 'checked_in');
    const noId = inHouse.filter((r) => (r.reservation_guests || []).some((g) => !String(g.id_number || '').trim()));
    const notReported = inHouse.filter((r) => (r.reservation_guests || []).some((g) => !g.kbs_reported));
    if (noId.length === 0 && notReported.length === 0) ok.push('🪪 KBS: odadaki tüm misafirlerin kimliği tam ve bildirilmiş');
    else {
      if (noId.length) warn.push(`🪪 Kimlik no eksik misafir olan oda: ${noId.map((r) => `Oda ${r.room_id}`).join(', ')}`);
      if (notReported.length) warn.push(`🚔 KBS bildirimi yapılmamış oda: ${notReported.map((r) => `Oda ${r.room_id}`).join(', ')}`);
    }
  });

  // 6) Temizlik: 6 saatten uzun "kirli" duran oda
  await safe('Temizlik', async () => {
    const rooms = await sbGet('rooms?select=id,room_number,housekeeping_status,updated_at');
    if (!Array.isArray(rooms)) throw new Error('okunamadı');
    const stuck = rooms.filter((rm) => rm.housekeeping_status === 'dirty' && nowMs - new Date(rm.updated_at || 0).getTime() > 6 * 3600000);
    if (stuck.length === 0) ok.push('🧹 Temizlik: 6 saatten uzun bekleyen oda yok');
    else warn.push(`🧹 6+ saattir "temizlik bekliyor": ${stuck.map((r) => `Oda ${r.room_number}`).join(', ')} (temizlendiyse "Temiz ✓" basılmamış olabilir)`);
  });

  // 7) Bekleyen / takılan WhatsApp gönderimleri
  await safe('WhatsApp kuyruğu', async () => {
    const pending = await sbGet(`automation_logs?job_name=eq.wa_outbox&status=eq.pending&created_at=lt.${new Date(nowMs - 30 * 60000).toISOString()}&select=id`);
    const failed = await sbGet(`automation_logs?job_name=eq.wa_outbox&status=eq.failed&created_at=gte.${weekAgo}T00:00:00&select=id`);
    const p = Array.isArray(pending) ? pending.length : 0;
    const f = Array.isArray(failed) ? failed.length : 0;
    if (p === 0 && f === 0) ok.push('📤 Panelden gönderimler: takılan veya başarısız yok');
    else {
      if (p) fail.push(`📤 30 dk'dan uzun bekleyen ${p} gönderim var (bot çalışmıyor olabilir)`);
      if (f) warn.push(`📤 Bu hafta ${f} gönderim başarısız oldu (numara/medya hatalı)`);
    }
  });

  // 8) OTA takvim senkronu (Airbnb/Booking iCal)
  await safe('Takvim senkronu', async () => {
    const feeds = await sbGet('ical_feeds?select=room_id,last_synced_at,last_status');
    if (!Array.isArray(feeds) || feeds.length === 0) { ok.push('📅 Takvim senkronu: tanımlı feed yok'); return; }
    const stale = feeds.filter((f) => !f.last_synced_at || nowMs - new Date(f.last_synced_at).getTime() > 3 * 3600000);
    const errs = feeds.filter((f) => /hata|error|fail/i.test(String(f.last_status || '')));
    if (stale.length === 0 && errs.length === 0) ok.push(`📅 Takvim senkronu: ${feeds.length} oda takvimi güncel`);
    else {
      if (stale.length) fail.push(`📅 3+ saattir senkron olmayan takvim: ${stale.map((f) => `Oda ${f.room_id}`).join(', ')} (çift rezervasyon riski)`);
      if (errs.length) warn.push(`📅 Hata veren takvim: ${errs.map((f) => `Oda ${f.room_id}`).join(', ')}`);
    }
  });

  // 9) Web sitesi ve kupon servisi ayakta mı
  await safe('Site', async () => {
    const r = await fetch(siteUrl, { method: 'GET' });
    if (r.ok) ok.push('🌐 Web sitesi açılıyor');
    else fail.push(`🌐 Web sitesi hata veriyor (HTTP ${r.status})`);
  });
  await safe('Kupon servisi', async () => {
    const r = await fetch(apiUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'claim', guestName: '' }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 400 && j && j.ok === false) ok.push('🎟️ Hediye kartı servisi çalışıyor');
    else fail.push(`🎟️ Hediye kartı servisi beklenmedik yanıt (HTTP ${r.status})`);
  });

  // 10) WhatsApp kütüphanesi: yeni sürüm çıktı mı? (WhatsApp kullanıcı adına mesaj desteği beklendiği için izleniyor)
  await safe('WhatsApp kütüphanesi', async () => {
    const { readFile } = await import('node:fs/promises');
    const pkgUrl = new URL('../../node_modules/whatsapp-web.js/package.json', import.meta.url);
    const installed = JSON.parse(await readFile(pkgUrl, 'utf8')).version;
    const r = await fetch('https://registry.npmjs.org/whatsapp-web.js/latest');
    if (!r.ok) throw new Error(`npm HTTP ${r.status}`);
    const latest = (await r.json()).version;
    if (latest === installed) ok.push(`📦 WhatsApp kütüphanesi güncel (${installed}) — kullanıcı adına mesaj desteği henüz yok`);
    else warn.push(`📦 WhatsApp kütüphanesinin yeni sürümü çıktı: ${installed} → ${latest}. sistem sorumlusuna (Onurcan) bot güncellemesi için haber verin`);
  });

  return { ok, warn, fail, generatedAt: now.toISOString() };
}

export function formatHealthMessage({ ok, warn, fail }, { recipientName = '' } = {}) {
  const head = fail.length ? '🔴 *Dikkat gereken sorun var*' : warn.length ? '🟡 *Birkaç küçük konu var*' : '🟢 *Her şey yolunda*';
  return [
    `🩺 *Kadıköy Moda Suite — Haftalık Sistem Sağlık Kontrolü*`,
    recipientName ? `Sayın ${recipientName},` : '',
    `Panel, WhatsApp asistanı ve web sitesi bu hafta otomatik kontrol edildi. ${head}`,
    ...(fail.length ? ['', '*🔴 Acil:*', ...fail.map((l) => `• ${l}`)] : []),
    ...(warn.length ? ['', '*🟡 Kontrol edilmeli:*', ...warn.map((l) => `• ${l}`)] : []),
    ...(ok.length ? ['', '*🟢 Sorunsuz:*', ...ok.map((l) => `• ${l}`)] : []),
    '',
    `_Bu rapor her Pazartesi otomatik gelir. Bir maddeyi düzeltmek için sistem sorumlusuna haber vermeniz yeterli._ 💛`,
  ].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
}
