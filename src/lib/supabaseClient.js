import { createClient } from '@supabase/supabase-js';

// Yalnızca herkese açık Supabase URL ve Publishable Key kullanılır (Gizli anahtar ASLA istemciye konulmaz)
export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://fodikrynhxjxlwchgyvs.supabase.co';

export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_KGDBX251nuYMsnuVq8bN-Q_C03rjKWF';

// ── PIN portalı geçidi ──────────────────────────────────────────────────────────────────────────────
// Personel kodu + PIN ile girişte Supabase oturumu yoktur; tablo istekleri RLS yüzünden sessizce boş dönerdi.
// PIN girişinde tablo istekleri PIN'i sunucuda doğrulayan /api/push-notify (action: portal_rest) üzerinden gider.
let portalCreds = null; // { staff_code, pin_code }
export const setPortalCreds = (c) => { portalCreds = c && c.staff_code && c.pin_code ? { ...c } : null; };

const GATEWAY = typeof window !== 'undefined' && window.location.hostname.includes('vercel.app')
  ? '/api/push-notify'
  : 'https://panel.modasuitehotel.com/api/push-notify';
const VIA_GATEWAY = /^\/(rest\/v1\/(?!rpc\/)|rest\/v1\/rpc\/sync_ota_payouts_to_ledger$|storage\/v1\/object\/sign\/payment_receipts\/)/;

const portalFetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input?.url || String(input);
  const path = url.startsWith(SUPABASE_URL) ? url.slice(SUPABASE_URL.length) : '';
  if (!portalCreds || !VIA_GATEWAY.test(path)) return fetch(input, init);
  const h = new Headers(init.headers || {});
  const method = String(init.method || 'GET').toUpperCase();
  const isRead = method === 'GET' || method === 'HEAD';
  let payload;
  try { payload = init.body ? JSON.parse(init.body) : undefined; } catch { payload = undefined; }
  let res = null;
  try {
    res = await fetch(GATEWAY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: init.signal,
      body: JSON.stringify({
        action: 'portal_rest', ...portalCreds, method, path, payload,
        accept: h.get('accept') || undefined, prefer: h.get('prefer') || undefined, range: h.get('range') || undefined,
      }),
    });
  } catch (e) {
    if (isRead) return fetch(input, init);
    throw e;
  }
  if (res.ok) return res;
  if (isRead && (res.status === 403 || res.status >= 500)) return fetch(input, init); // rolün göremediği tablo: herkese açık görünüme düş
  if (!isRead && typeof window !== 'undefined') {
    const msg = await res.clone().json().then((j) => j?.message).catch(() => '');
    window.dispatchEvent(new CustomEvent('ms-portal-write-failed', { detail: msg || `Sunucu hatası (${res.status})` }));
  }
  return res;
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
  },
  global: { fetch: portalFetch },
});
