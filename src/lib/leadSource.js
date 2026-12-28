// Misafir nereden geldi? (Instagram reklamı, Google reklamı, sosyal medya, arama…)
// Site, panel ve WhatsApp botu aynı kuralları kullanır. scripts/build-seo-pages.mjs içindeki
// kısa kopya bu dosyayla aynı kalmalı.

// WhatsApp mesajının sonuna eklenen kısa kod: "(Ref: IGR)"
export const REF_CODES = {
  'Instagram Reklam': 'IGR',
  'Facebook Reklam': 'FBR',
  'Google Reklam': 'GR',
  Instagram: 'IG',
  Facebook: 'FB',
  Google: 'G',
  TikTok: 'TT',
  ChatGPT: 'GPT',
};
const SOURCE_BY_REF = Object.fromEntries(Object.entries(REF_CODES).map(([k, v]) => [v, k]));

const PAID = /^(cpc|ppc|paid|ads?|paid[_-]?social|cpm)$/i;
const META = { ig: 'Instagram', instagram: 'Instagram', fb: 'Facebook', facebook: 'Facebook', msg: 'Facebook', an: 'Facebook' };

/** Adres çubuğu ve yönlendiren siteden kaynağı bulur. paid=true → reklam tıklaması. */
export function sourceFrom(search = '', referrer = '', userAgent = '') {
  const q = new URLSearchParams(search);
  const utm = (q.get('utm_source') || '').trim().toLowerCase();
  const campaign = (q.get('utm_campaign') || '').trim().slice(0, 40);
  const paid = PAID.test(q.get('utm_medium') || '');
  if (q.has('gclid') || q.has('gbraid') || q.has('wbraid')) return { source: 'Google Reklam', paid: true, campaign };
  if (paid) {
    const base = META[utm] || (utm.includes('instagram') ? 'Instagram' : utm.includes('facebook') || utm === 'meta' ? 'Facebook' : utm === 'tiktok' ? 'TikTok' : 'Google');
    return { source: `${base} Reklam`, paid: true, campaign };
  }
  let host = '';
  try { host = referrer ? new URL(referrer).hostname.replace(/^www\./, '') : ''; } catch { /* bozuk adres */ }
  if (host.endsWith('modasuitehotel.com')) host = '';
  const hay = `${utm} ${host}`;
  let source = 'Direkt';
  if (META[utm]) source = META[utm];
  else if (/google\./.test(host) || utm === 'google') source = 'Google';
  else if (/instagram/.test(hay)) source = 'Instagram';
  else if (/tiktok/.test(hay)) source = 'TikTok';
  else if (/whatsapp|wa\.me|(^|\s|\.)wl\.co/.test(hay)) source = 'WhatsApp';
  else if (/facebook|fb\.com/.test(hay)) source = 'Facebook';
  else if (/chatgpt|openai/.test(hay)) source = 'ChatGPT';
  else if (/airbnb/.test(hay)) source = 'Airbnb';
  else if (/booking|expedia/.test(hay)) source = 'OTA';
  else if (utm) source = utm.slice(0, 40);
  else if (host) source = host;
  else if (/Instagram/i.test(userAgent)) source = 'Instagram';
  else if (/FBAN|FBAV/i.test(userAgent)) source = 'Facebook';
  return { source, paid: false, campaign };
}

/** Rezervasyon notunun başına yazılan parça. Direkt gelen için boş. */
export const sourceNote = ({ source, campaign } = {}) =>
  (!source || source === 'Direkt' ? '' : `📣 Kaynak: ${source}${campaign ? ` (kampanya ${campaign.replace(/[()•]/g, ' ').trim()})` : ''}`);

/** Rezervasyon notundan kaynağı okur. */
export function readSourceNote(notes) {
  const m = String(notes || '').match(/📣 Kaynak: ([^•(]+?)\s*(?:\(kampanya ([^)]*)\))?(?=\s*(?:•|$))/);
  return m ? { source: m[1].trim(), campaign: (m[2] || '').trim() } : null;
}

/** wa.me bağlantısının metnine "(Ref: IGR)" ekler. Kod yoksa veya zaten eklenmişse aynen döner. */
export function withRef(href, source) {
  const code = REF_CODES[source];
  if (!code || !/^https:\/\/wa\.me\/\d/.test(href)) return href;
  const url = new URL(href);
  const text = url.searchParams.get('text') || 'Merhaba, Moda Suite Hotel hakkında bilgi almak istiyorum.';
  if (/\(Ref: [A-Z]{1,4}\)/.test(text)) return href;
  return `${url.origin}${url.pathname}?text=${encodeURIComponent(`${text}\n(Ref: ${code})`)}`;
}

/** Gelen WhatsApp mesajının kaynağı: "(Ref: IGR)" kodu veya reklamdan açılan sohbetin Meta bilgisi. */
export function sourceFromWhatsApp(body, data) {
  const code = String(body || '').match(/\(Ref: ([A-Z]{1,4})\)/)?.[1];
  if (code && SOURCE_BY_REF[code]) return { source: SOURCE_BY_REF[code], via: 'ref' };
  const ad = data?.ctwaContext || data?.contextInfo?.externalAdReply || data?.externalAdReply;
  if (!ad) return null;
  const origin = `${ad.sourceApp || ''} ${ad.sourceUrl || ''} ${ad.entryPointConversionApp || ''}`;
  return {
    source: /instagram/i.test(origin) ? 'Instagram Reklam' : 'Facebook Reklam',
    via: 'reklam',
    campaign: String(ad.sourceId || ad.title || '').slice(0, 40),
  };
}

const phoneKey = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };

/**
 * Rezervasyonları kaynağa bağlar: önce notta yazan kaynak, yoksa aynı telefonun WhatsApp kaydı
 * (rezervasyon açılmadan önceki 30 gün içinde yazmış olmalı).
 * leads: [{ status: telefon, created_at, details: { source, campaign } }]
 */
export function attributeReservations(reservations, leads) {
  const byPhone = new Map();
  for (const x of leads) {
    const k = phoneKey(x.status);
    if (k) byPhone.set(k, [...(byPhone.get(k) || []), x]);
  }
  return reservations.flatMap((r) => {
    const noted = readSourceNote(r.notes);
    if (noted) return [{ r, ...noted, via: 'site' }];
    const phones = [...(r.reservation_guests || []).map((g) => g.phone), String(r.notes || '').match(/Tel: ([+\d ]{10,})/)?.[1]].map(phoneKey).filter(Boolean);
    const made = new Date(r.created_at).getTime();
    const hit = phones.flatMap((p) => byPhone.get(p) || [])
      .filter((x) => { const t = new Date(x.created_at).getTime(); return t <= made + 3600e3 && t >= made - 30 * 864e5; })
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
    return hit ? [{ r, source: hit.details?.source || '?', campaign: hit.details?.campaign || '', via: 'WhatsApp' }] : [];
  });
}
