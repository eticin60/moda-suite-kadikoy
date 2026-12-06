// KVKK Uyumlu Çerez Onayı & Müşteri Davranış Analitiği
const CONSENT_KEY = 'modasuite_cookie_consent_v1';
const TRACK_URL = 'https://moda-suite-kadikoy.vercel.app/api/track';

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
  // Zorunlu/anonim temel ölçüm veya onaylı analitik
  if (consent === 'essential_only' && event !== 'booking_submit' && event !== 'booking_error') return;
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || '');
  const payload = {
    event,
    lang,
    device: isMobile ? 'mobile' : 'desktop',
    referrer: document.referrer || new URLSearchParams(window.location.search).get('utm_source') || 'direct',
    meta,
  };
  try {
    fetch(TRACK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify(payload),
    }).catch(() => {});
  } catch {}
}
