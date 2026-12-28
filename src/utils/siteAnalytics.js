// KVKK Uyumlu Çerez Onayı & Detaylı Müşteri Davranış Analitiği (PII içermez)
import { sourceFrom } from '../lib/leadSource.js';

const CONSENT_KEY = 'modasuite_cookie_consent_v1';
const VISITOR_KEY = 'modasuite_visitor_id_v1';
const SESSION_KEY = 'modasuite_session_id_v1';
const AD_KEY = 'modasuite_ad_source_v1';
const TRACK_URL = 'https://panel.modasuitehotel.com/api/track';

function randomId(prefix) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function getVisitorContext() {
  let visitorId = '';
  let sessionId = '';
  let isReturning = false;
  try {
    visitorId = localStorage.getItem(VISITOR_KEY) || '';
    if (visitorId) {
      isReturning = true;
    } else {
      visitorId = randomId('v');
      localStorage.setItem(VISITOR_KEY, visitorId);
    }
    sessionId = sessionStorage.getItem(SESSION_KEY) || '';
    if (!sessionId) {
      sessionId = randomId('s');
      sessionStorage.setItem(SESSION_KEY, sessionId);
    }
  } catch {}
  return { visitorId, sessionId, isReturning };
}

function detectClientEnv() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(ua);
  const os = /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
    ? 'Android'
    : /Windows/i.test(ua)
    ? 'Windows'
    : /Mac OS/i.test(ua)
    ? 'macOS'
    : /Linux/i.test(ua)
    ? 'Linux'
    : 'Diğer';
  const browser = /Instagram/i.test(ua)
    ? 'Instagram'
    : /FBAN|FBAV/i.test(ua)
    ? 'Facebook'
    : /WhatsApp/i.test(ua)
    ? 'WhatsApp'
    : /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua) && !/Edg\//i.test(ua)
    ? 'Chrome'
    : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
    ? 'Safari'
    : /Firefox\//i.test(ua)
    ? 'Firefox'
    : 'Tarayıcı';
  const screenRes = typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '';
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {}
  return { device: isMobile ? 'mobile' : 'desktop', os, browser, screenRes, tz };
}

// Kaynak oturum boyunca saklanır; reklam tıklaması eskisinin üstüne yazar.
// Tam çerez onayı varsa reklam kaynağı 30 gün hatırlanır (bugün gören, yarın ayırtan misafir).
function detectSourceChannel() {
  if (typeof window === 'undefined') return { source: 'Direkt', campaign: '', referrer: 'direct', utm: {} };
  const params = new URLSearchParams(window.location.search);
  const rawRef = document.referrer || '';
  const found = sourceFrom(window.location.search, rawRef, navigator.userAgent || '');
  let result = found;
  try {
    const stored = sessionStorage.getItem('ms_src') || '';
    if (!found.paid && stored) result = { source: stored, campaign: sessionStorage.getItem('ms_cmp') || '' };
    if (getCookieConsent() === 'all') {
      if (/Reklam$/.test(result.source)) {
        localStorage.setItem(AD_KEY, JSON.stringify({ source: result.source, campaign: result.campaign, at: Date.now() }));
      } else {
        const past = JSON.parse(localStorage.getItem(AD_KEY) || 'null');
        if (past && Date.now() - past.at < 30 * 86400000) result = past;
      }
    }
    sessionStorage.setItem('ms_src', result.source);
    sessionStorage.setItem('ms_cmp', result.campaign || '');
  } catch {}
  const utm = {};
  ['utm_source', 'utm_medium', 'utm_campaign'].forEach((k) => { if (params.get(k)) utm[k] = params.get(k); });
  return { source: result.source, campaign: result.campaign || '', referrer: rawRef || params.get('utm_source') || 'direct', utm };
}

/** Rezervasyon notuna ve WhatsApp mesajına yazılacak kaynak. */
export const getBookingSource = () => {
  const { source, campaign } = detectSourceChannel();
  return { source, campaign };
};

export function getCookieConsent() {
  try {
    return localStorage.getItem(CONSENT_KEY) || '';
  } catch {
    return '';
  }
}

export function setCookieConsent(val) {
  try {
    localStorage.setItem(CONSENT_KEY, val);
    document.cookie = `ms_consent=${val}; max-age=15552000; path=/; SameSite=Lax`;
  } catch {}
}

export function trackSiteEvent(event, meta = {}, lang = 'tr') {
  if (typeof window === 'undefined') return;
  const consent = getCookieConsent();
  const isContactClick = event === 'site_click' && (meta?.type === 'phone' || meta?.type === 'whatsapp');
  // KVKK: açık rıza ('all') yoksa yalnız rezervasyon sonucu (çerezsiz, işlem kaydı) gönderilir.
  // Telefon/WhatsApp tıklaması rıza olmadan da sayılır, ama kimliksiz: ziyaretçi/oturum/cihaz bilgisi gönderilmez.
  if (consent !== 'all' && isContactClick) {
    try {
      fetch(TRACK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          event,
          lang,
          consent: consent || 'pending',
          source: detectSourceChannel().source,
          meta: { type: meta.type, label: String(meta.label || '').slice(0, 60), path: window.location.pathname },
        }),
      }).catch(() => {});
    } catch {}
    return;
  }
  if (consent !== 'all' && event !== 'booking_submit' && event !== 'booking_error') return;

  const { visitorId, sessionId, isReturning } = getVisitorContext();
  const envInfo = detectClientEnv();
  const channel = detectSourceChannel();

  const payload = {
    event,
    lang,
    consent: consent || 'pending',
    visitor_id: visitorId,
    session_id: sessionId,
    is_returning: isReturning,
    device: envInfo.device,
    os: envInfo.os,
    browser: envInfo.browser,
    screen: envInfo.screenRes,
    tz: envInfo.tz,
    source: channel.source,
    referrer: channel.referrer,
    utm: channel.utm,
    meta,
  };
  try {
    if (
      typeof window.gtag === 'function' &&
      event === 'booking_submit'
    ) {
      // Telefon/WhatsApp dönüşümleri index.html'deki tıklama dinleyicisi tarafından gönderilir.
      window.gtag('event', 'conversion', {
        send_to: 'AW-18606224749/a9FFCK_Ej8cdEO3qkahF',
        value: Number(meta?.rate) > 0 ? Number(meta.rate) * Math.max(1, Number(meta.nights) || 1) : 1.0,
        currency: 'TRY',
      });
    }
  } catch {}
  try {
    fetch(TRACK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify(payload),
    }).catch(() => {});
  } catch {}
}
