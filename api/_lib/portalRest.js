import { createHash } from 'crypto';

// PIN ile giren personel için dar veritabanı geçidi (Vercel "_" klasörü fonksiyon sayılmaz).
// Neden: PIN girişinde tarayıcı Supabase'e "anon" olarak bağlanır; RLS okumada boş liste, yazmada 0 satır döndürür
// ve panel bunu "kasa 0" / "kaydedildi" gibi gösterirdi. Burada PIN her istekte doğrulanır, yalnız aşağıdaki
// tablo + işlem listesi geçer. staff_members bilerek yoktur (PIN yönetimi yalnız e-posta girişiyle).
const MANAGER = {
  reservations: 'SIU', reservation_guests: 'SIUD', reservation_extras: 'SIUD', rooms: 'SU',
  finance_ledger: 'SIUD', kasa_hareket: 'SIU', kasa_yukumluluk: 'SI', ota_payouts: 'SIU', payment_notices: 'SU',
  folio_orders: 'SU', folio_order_items: 'S', table_reservations: 'SU', garden_tables: 'S',
  cafe_menu_items: 'SIUD', cafe_inventory: 'SIU', housekeeping_logs: 'SI', ical_feeds: 'SIUD',
  social_posts_queue: 'SIU', hotel_digital_accounts: 'SIU', cafe_customers: 'SU', cameras: 'S', automation_logs: 'SI',
  staff_action_logs: 'S', staff_messages: 'SD',
};
const FRONT = {
  reservations: 'SIU', reservation_guests: 'SIUD', reservation_extras: 'SIUD', rooms: 'SU',
  finance_ledger: 'I', folio_orders: 'S', folio_order_items: 'S', table_reservations: 'SU', garden_tables: 'S',
  cafe_menu_items: 'S', cafe_inventory: 'S', housekeeping_logs: 'SI', cameras: 'S', automation_logs: 'SI',
};
// Resepsiyon dekontları görür, onaylar veya reddeder (sahibinin kararı, 28.12.2026). Tutar ve kişi bilgisi değiştirilemez.
const RECEPTION = { ...FRONT, payment_notices: 'SU' };
const NOTICE_FIELDS = new Set(['status', 'reviewed_at', 'note']);
const RULES = {
  patron: MANAGER,
  developer: MANAGER,
  reception: RECEPTION,
  technical: FRONT,
  kitchen: { rooms: 'S', folio_orders: 'S', folio_order_items: 'S', cafe_menu_items: 'SIU', cafe_inventory: 'SU' },
  housekeeping: { rooms: 'S', housekeeping_logs: 'S' },
};
const OP = { GET: 'S', HEAD: 'S', POST: 'I', PATCH: 'U', DELETE: 'D' };
const LOG_JOBS_INSERT = new Set(['wa_outbox']);
// Resepsiyon günlüklerden yalnız kupon / davet kayıtlarını görür
const FRONT_LOG_FILTER = /^(eq\.guest_coupon|in\.\(wa_1h_review_sent,wa_checkout_reward_sent,wa_coupon_expiry_reminder_sent\))$/;
const deny = (message, status = 403) => ({ status, error: message });

// select içindeki gömülü tablolar da izinli olmalı (servis anahtarı RLS'i aştığı için şart)
export function embeddedNames(select) {
  const s = String(select || '');
  if (/["\\]/.test(s)) return null;
  const out = [];
  const rx = /([A-Za-z0-9_]+)((?:![A-Za-z0-9_]+)*)\(/g;
  for (let m = rx.exec(s); m; m = rx.exec(s)) out.push(m[1]);
  return out;
}

export function checkRequest(role, method, path, body) {
  const m = String(method || 'GET').toUpperCase();
  const raw = String(path || '');
  if (raw.length > 8000 || raw.includes('..') || raw.includes('\\')) return deny('Geçersiz istek', 400);
  let u;
  try { u = new URL(raw, 'https://x.invalid'); } catch { return deny('Geçersiz istek', 400); }
  if (u.origin !== 'https://x.invalid') return deny('Geçersiz istek', 400);
  const rules = RULES[String(role || '').toLowerCase()];
  if (!rules) return deny('Bu işlem için yetkiniz yok');
  const manager = rules === MANAGER;
  const receipts = String(rules.payment_notices || '').includes('S');

  if (/^\/storage\/v1\/object\/sign\/payment_receipts\/receipts\/[A-Za-z0-9._\-/]+$/.test(u.pathname) && m === 'POST') {
    return receipts ? { ok: true, path: u.pathname, body: { expiresIn: 300 } } : deny('Dekontları yalnız yönetici ve resepsiyon açabilir');
  }
  if (u.pathname === '/rest/v1/rpc/sync_ota_payouts_to_ledger' && m === 'POST') {
    return manager ? { ok: true, path: u.pathname, body: {} } : deny('Bu işlem için yetkiniz yok');
  }
  const t = /^\/rest\/v1\/([a-z_]+)$/.exec(u.pathname);
  if (!t) return deny('Bu adrese izin yok');
  const table = t[1];
  const op = OP[m];
  if (!op || !String(rules[table] || '').includes(op)) return deny(`Bu işlem için yetkiniz yok (${table})`);

  const embeds = embeddedNames(u.searchParams.getAll('select').join(','));
  if (!embeds || embeds.some((n) => !String(rules[n] || '').includes('S'))) return deny('Bu ilişkiye izin yok');

  if (op === 'U' || op === 'D') {
    const target = [...u.searchParams.entries()].some(([k, v]) => /^(id|reservation_id|order_id|room_id|external_uid)$/.test(k) && /^(eq|in)\./.test(v));
    if (!target) return deny('Hangi kaydın değişeceği belirtilmeli', 400);
  }
  if (table === 'payment_notices' && op === 'U' && !manager) {
    const row = body && typeof body === 'object' && !Array.isArray(body) ? body : null;
    if (!row || Object.keys(row).some((k) => !NOTICE_FIELDS.has(k)) || (row.status && !['pending', 'approved', 'rejected'].includes(row.status))) return deny('Dekontta yalnız onay durumu değiştirilebilir');
  }
  if (op === 'I') {
    const rows = Array.isArray(body) ? body : [body];
    if (!rows.length || rows.length > 600 || rows.some((r) => !r || typeof r !== 'object')) return deny('Geçersiz kayıt', 400);
    if (table === 'finance_ledger') {
      if (rows.some((r) => !(Number(r.amount) > 0) || !['gelir', 'gider', 'avans_maas'].includes(r.entry_type))) return deny('Tutar 0’dan büyük, tür gelir/gider olmalı', 400);
      if (!manager && rows.some((r) => r.entry_type !== 'gelir')) return deny('Gider kaydını yalnız yönetici girebilir');
    }
    if (table === 'kasa_hareket' && rows.some((r) => !(Number(r.amount) > 0))) return deny('Tutar 0’dan büyük olmalı', 400);
    // Sabit ödeme tanımları panelden değişmez; yalnız bankanın POS kesinti yüzdesi yazılır
    if (table === 'kasa_yukumluluk' && rows.some((r) => r.key !== 'pos_komisyon' || r.active !== false || !(Number(r.monthly_amount) >= 0 && Number(r.monthly_amount) <= 10))) return deny('Bu kayıt türüne izin yok');
    if (table === 'automation_logs' && rows.some((r) => !LOG_JOBS_INSERT.has(r.job_name))) return deny('Bu kayıt türüne izin yok');
  }
  if (table === 'automation_logs' && op === 'S' && !manager) {
    const jobs = u.searchParams.getAll('job_name');
    if (jobs.length !== 1 || !FRONT_LOG_FILTER.test(jobs[0].replace(/"/g, '')) || u.searchParams.has('or')) return deny('Bu kayıtlara izin yok');
  }
  // Push abonelikleri cihaz anahtarı içerir: panele asla gönderilmez
  if (table === 'automation_logs' && op === 'S') u.searchParams.append('job_name', 'not.like.push_*');
  return { ok: true, path: `${u.pathname}${u.search}`, body };
}

const seen = new Map(); // doğrulanmış PIN'i 60 sn hatırla (her istekte bcrypt/deneme sayacı yormasın)
export async function verifyPin(baseUrl, headers, code, pin) {
  const key = createHash('sha256').update(`${String(code).trim().toUpperCase()}\n${pin}\n${headers.apikey}`).digest('hex');
  const hit = seen.get(key);
  if (hit && hit.until > Date.now()) return hit.staff;
  const r = await fetch(`${baseUrl}/rest/v1/rpc/staff_pin_login`, {
    method: 'POST', headers, body: JSON.stringify({ p_staff_code: String(code), p_pin_code: String(pin) }),
  }).catch(() => null);
  const staff = r && r.ok ? await r.json().catch(() => null) : null;
  if (!staff?.id) return null;
  if (seen.size > 200) seen.clear();
  seen.set(key, { staff, until: Date.now() + 60000 });
  return staff;
}

export async function handlePortalRest(req, res, baseUrl, headers) {
  const b = req.body || {};
  if (!b.staff_code || !b.pin_code) return res.status(401).json({ message: 'Oturum bilgisi eksik' });
  const staff = await verifyPin(baseUrl, headers, b.staff_code, b.pin_code);
  if (!staff) return res.status(401).json({ message: 'PIN doğrulanamadı. Lütfen tekrar giriş yapın.' });
  const method = String(b.method || 'GET').toUpperCase();
  const chk = checkRequest(staff.role, method, b.path, b.payload);
  if (!chk.ok) return res.status(chk.status).json({ message: chk.error, code: 'PORTAL_DENIED' });

  const h = { ...headers };
  if (b.accept === 'application/vnd.pgrst.object+json') h.Accept = b.accept;
  if (typeof b.prefer === 'string' && /^[a-z0-9=,\- ]{1,120}$/i.test(b.prefer)) h.Prefer = b.prefer;
  if (typeof b.range === 'string' && /^\d+-\d*$/.test(b.range)) { h.Range = b.range; h['Range-Unit'] = 'items'; }
  const r = await fetch(`${baseUrl}${chk.path}`, {
    method, headers: h, body: ['GET', 'HEAD', 'DELETE'].includes(method) ? undefined : JSON.stringify(chk.body ?? {}),
  }).catch(() => null);
  if (!r) return res.status(502).json({ message: 'Veritabanına ulaşılamadı' });
  const text = await r.text();
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range');
  const cr = r.headers.get('content-range');
  if (cr) res.setHeader('Content-Range', cr);
  if (!text) return res.status(r.status).end();
  res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json');
  return res.status(r.status).send(text);
}
