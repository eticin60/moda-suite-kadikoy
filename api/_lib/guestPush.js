// Site ziyaretçisi bildirimleri (yılbaşı kutlaması + kampanya). push-notify.js içinden çağrılır (12 fonksiyon sınırı).
// Yalnız tarayıcıda açıkça izin verenler kaydedilir; kayıt: cihaz bildirim adresi, dil, izin tarihi. Ad/telefon tutulmaz.
import { verifyStaff } from './auth.js';

const SITE = 'https://www.modasuitehotel.com';
const LANGS = ['tr', 'en', 'ru', 'de'];
const PUSH_HOSTS = /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;

// Adres tarayıcı firmalarının bildirim sunucusu değilse reddedilir (sunucumuz başka adrese istek atmasın).
export function cleanSubscription(s) {
  let u;
  try { u = new URL(String(s?.endpoint || '')); } catch { return null; }
  if (u.protocol !== 'https:' || u.port || u.username || !PUSH_HOSTS.test(u.hostname) || u.href.length > 1000) return null;
  const { p256dh, auth } = s.keys || {};
  if (!/^[A-Za-z0-9_-]{60,120}=*$/.test(String(p256dh)) || !/^[A-Za-z0-9_-]{16,40}=*$/.test(String(auth))) return null;
  return { endpoint: u.href, keys: { p256dh, auth } };
}

// Bağlantı ve görsel yalnız kendi sitemizden
export function siteUrl(v, fallback = '/') {
  try { const u = new URL(String(v || fallback), SITE); return u.origin === SITE ? u.href : null; } catch { return null; }
}

const text = (v, n) => String(v || '').replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export function cleanCampaign(b = {}) {
  const title = text(b.title, 60);
  const body = text(b.body, 180);
  const url = siteUrl(b.url);
  const image = b.image ? siteUrl(b.image) : '';
  if (title.length < 3 || body.length < 3) return { error: 'Başlık ve metin yazın' };
  if (!url || image === null) return { error: 'Bağlantı ve görsel yalnız modasuitehotel.com adresinden olabilir' };
  return { title, body, url, image, lang: LANGS.includes(b.lang) ? b.lang : '' };
}

// Yılbaşı gecesi 00:00–00:30 (İstanbul) arası yeni yılı döndürür, dışında null
export function newYearNow(now = Date.now()) {
  const year = new Date(now + 3 * 3600000).getUTCFullYear();
  const start = Date.UTC(year, 0, 1) - 3 * 3600000;
  return now >= start && now < start + 30 * 60000 ? year : null;
}
export const newYearMessage = (lang, year) => ({
  tr: { title: `Mutlu Yıllar ${year}! 🎆`, body: 'Moda Suite Hotel ailesi olarak sağlıklı, huzurlu bir yıl dileriz. Kadıköy’de görüşmek üzere.' },
  en: { title: `Happy New Year ${year}! 🎆`, body: 'All of us at Moda Suite Hotel wish you a healthy, peaceful year. See you in Kadıköy.' },
  ru: { title: `С Новым ${year} годом! 🎆`, body: 'Команда Moda Suite Hotel желает вам здоровья и спокойного года. До встречи в Кадыкёе.' },
  de: { title: `Frohes neues Jahr ${year}! 🎆`, body: 'Das Team von Moda Suite Hotel wünscht Ihnen Gesundheit und ein ruhiges Jahr. Bis bald in Kadıköy.' },
}[lang] || newYearMessage('en', year));

export async function handleGuestPush(req, res, { baseUrl, headers, webpush }) {
  const b = req.body || {};
  const table = `${baseUrl}/rest/v1/automation_logs`;
  const get = async (q) => { const r = await fetch(`${table}?${q}`, { headers }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
  const count = async (q) => {
    const r = await fetch(`${table}?${q}&select=id&limit=1`, { headers: { ...headers, Prefer: 'count=exact' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return Number(String(r.headers.get('content-range') || '').split('/')[1] || 0);
  };
  const byEndpoint = (e) => `job_name=eq.push_guest&details->subscription->>endpoint=eq.${encodeURIComponent(e)}`;

  const sendAll = async (rows, message) => {
    let sent = 0;
    const gone = [];
    for (let i = 0; i < rows.length; i += 40) {
      await Promise.all(rows.slice(i, i + 40).map(async (r) => {
        const sub = cleanSubscription(r.details?.subscription);
        if (!sub) return;
        try { await webpush.sendNotification(sub, JSON.stringify(message(r.status)), { TTL: 6 * 3600 }); sent += 1; } catch (e) { if ([404, 410].includes(e?.statusCode)) gone.push(r.id); }
      }));
    }
    for (let i = 0; i < gone.length; i += 100) await fetch(`${table}?id=in.(${gone.slice(i, i + 100).join(',')})`, { method: 'DELETE', headers }).catch(() => {});
    return { sent, removed: gone.length };
  };
  const subscribers = async (lang) => {
    const all = [];
    for (let from = 0; from < 20000; from += 1000) {
      const page = await get(`job_name=eq.push_guest${lang ? `&status=eq.${lang}` : ''}&select=id,status,details&order=id&limit=1000&offset=${from}`);
      all.push(...page);
      if (page.length < 1000) break;
    }
    return all;
  };

  try {
    if (b.action === 'guest_subscribe') {
      const subscription = cleanSubscription(b.subscription);
      if (!subscription || b.consent !== true) return res.status(400).json({ error: 'Geçersiz abonelik' });
      const lang = LANGS.includes(b.lang) ? b.lang : 'en';
      const details = { subscription, lang, consent_at: new Date().toISOString(), consent: 'yilbasi+kampanya v1' };
      const [old] = await get(`${byEndpoint(subscription.endpoint)}&select=id&limit=1`);
      if (!old) {
        const since = new Date(Date.now() - 10 * 60000).toISOString();
        if (await count(`job_name=eq.push_guest&created_at=gte.${since}`) >= 120 || await count('job_name=eq.push_guest') >= 20000) return res.status(429).json({ error: 'Daha sonra deneyin' });
      }
      const r = old
        ? await fetch(`${table}?id=eq.${old.id}`, { method: 'PATCH', headers, body: JSON.stringify({ status: lang, details }) })
        : await fetch(table, { method: 'POST', headers, body: JSON.stringify({ job_name: 'push_guest', status: lang, details }) });
      return res.status(r.ok ? 200 : 502).json({ ok: r.ok });
    }
    if (b.action === 'guest_unsubscribe') {
      const endpoint = String(b.endpoint || '');
      if (!/^https:\/\/\S{20,1000}$/.test(endpoint)) return res.status(400).json({ error: 'Geçersiz abonelik' });
      const r = await fetch(`${table}?${byEndpoint(endpoint)}`, { method: 'DELETE', headers });
      return res.status(r.ok ? 200 : 502).json({ ok: r.ok });
    }
    // Gece yarısı kutlaması: metin ve saat sunucuda sabit, yılda bir kez gider. Otel PC'si veya açık olan site sayfası tetikler.
    if (b.action === 'guest_newyear') {
      const year = newYearNow();
      if (!year) return res.status(200).json({ ok: false, reason: 'Saati değil' });
      if ((await get(`job_name=eq.guest_newyear&status=eq.${year}&select=id&limit=1`)).length) return res.status(200).json({ ok: true, already: true });
      const ins = await fetch(table, { method: 'POST', headers: { ...headers, Prefer: 'return=representation' }, body: JSON.stringify({ job_name: 'guest_newyear', status: String(year), details: {} }) });
      const mine = (await ins.json().catch(() => []))?.[0]?.id;
      const [first] = await get(`job_name=eq.guest_newyear&status=eq.${year}&select=id&order=created_at,id&limit=1`);
      if (!mine || first?.id !== mine) return res.status(200).json({ ok: true, already: true });
      const out = await sendAll(await subscribers(''), (lang) => ({ ...newYearMessage(lang, year), url: `${SITE}/`, image: `${SITE}/assets/yilbasi/bildirim-2027.jpg`, tag: `yilbasi-${year}` }));
      await fetch(`${table}?id=eq.${mine}`, { method: 'PATCH', headers, body: JSON.stringify({ details: out }) }).catch(() => {});
      return res.status(200).json({ ok: true, ...out });
    }

    // Buradan sonrası yalnız patron / yazılımcı
    const gate = await verifyStaff(req, b);
    if (!gate.ok || (gate.kind === 'pin' && !['patron', 'developer'].includes(String(gate.role).toLowerCase()))) return res.status(401).json({ error: 'Unauthorized' });
    if (b.action === 'guest_stats') {
      const [total, last] = await Promise.all([count('job_name=eq.push_guest'), get('job_name=eq.guest_campaign&select=created_at,details&order=created_at.desc&limit=5')]);
      return res.status(200).json({ ok: true, total, last });
    }
    if (b.action === 'guest_campaign') {
      const c = cleanCampaign(b);
      if (c.error) return res.status(400).json({ error: c.error });
      const day = new Date(Date.now() - 24 * 3600000).toISOString();
      if (await count(`job_name=eq.guest_campaign&created_at=gte.${day}`) >= 3) return res.status(429).json({ error: 'Günde en fazla 3 kampanya bildirimi gönderilebilir' });
      const { lang, ...m } = c;
      const out = await sendAll(await subscribers(lang), () => ({ ...m, tag: `kampanya-${Date.now()}` }));
      await fetch(table, { method: 'POST', headers, body: JSON.stringify({ job_name: 'guest_campaign', status: 'sent', details: { ...c, ...out } }) }).catch(() => {});
      return res.status(200).json({ ok: true, ...out });
    }
    return res.status(400).json({ error: 'Bilinmeyen işlem' });
  } catch (e) {
    return res.status(502).json({ error: `İşlem tamamlanamadı (${String(e?.message || e).slice(0, 80)})` });
  }
}
