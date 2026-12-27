// KVKK Uyumlu Çerez Onayı & Detaylı Müşteri Davranış Analitiği (PII içermez)
const CONSENT_KEY = 'modasuite_cookie_consent_v1';
const VISITOR_KEY = 'modasuite_visitor_id_v1';
const SESSION_KEY = 'modasuite_session_id_v1';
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

function detectSourceChannel() {
  if (typeof window === 'undefined') return { source: 'direct', referrer: 'direct', utm: {} };
  const params = new URLSearchParams(window.location.search);
  const utm_source = params.get('utm_source') || '';
  const utm_medium = params.get('utm_medium') || '';
  const utm_campaign = params.get('utm_campaign') || '';
  const rawRef = document.referrer || '';
  const combined = `${utm_source} ${rawRef}`.toLowerCase();

  let source = 'Direkt';
  const isAdClick = params.has('gclid') || params.has('gbraid') || params.has('wbraid') || utm_medium.toLowerCase() === 'cpc';
  let stored = '';
  try { stored = sessionStorage.getItem('ms_src') || ''; } catch {}
  if (isAdClick) source = 'Google Reklam';
  else if (stored) source = stored;
  else if (/google\./i.test(combined) || utm_source.toLowerCase() === 'google') source = 'Google';
  else if (/instagram\.com|l\.instagram/i.test(combined) || utm_source.toLowerCase() === 'instagram') source = 'Instagram';
  else if (/tiktok\.com/i.test(combined)) source = 'TikTok';
  else if (/whatsapp|wa\.me/i.test(combined)) source = 'WhatsApp';
  else if (/facebook\.com|fb\.com/i.test(combined)) source = 'Facebook';
  else if (/airbnb/i.test(combined)) source = 'Airbnb';
  else if (/booking|expedia/i.test(combined)) source = 'OTA';
  else if (utm_source) source = utm_source;
  else if (rawRef && !rawRef.includes('modasuitehotel.com')) {
    try {
      source = new URL(rawRef).hostname.replace(/^www\./, '');
    } catch {
      source = 'Dış Link';
    }
  }

  try { if (!stored || isAdClick) sessionStorage.setItem('ms_src', source); } catch {}
  return {
    source,
    referrer: rawRef || utm_source || 'direct',
    utm: {
      ...(utm_source ? { utm_source } : {}),
      ...(utm_medium ? { utm_medium } : {}),
      ...(utm_campaign ? { utm_campaign } : {}),
    },
  };
}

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
