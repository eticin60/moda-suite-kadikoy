// Ortak personel doğrulaması (Vercel: "_" ile başlayan klasör fonksiyon sayılmaz).
// Kabul edilen kanıtlar: (1) sunucu içi gizli başlık, (2) Supabase oturum anahtarı
// (yalnız @modasuitehotel.com hesapları), (3) personel kodu + PIN.
export async function verifyStaff(req, body = {}) {
  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  const internal = process.env.CRONJOB_SECRET;
  const h = req.headers || {};

  if (internal && h['x-internal-secret'] && h['x-internal-secret'] === internal) {
    return { ok: true, kind: 'internal' };
  }

  const auth = String(h.authorization || '');
  if (baseUrl && secret && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token) {
      const r = await fetch(`${baseUrl}/auth/v1/user`, {
        headers: { apikey: secret, Authorization: `Bearer ${token}` },
      }).catch(() => null);
      if (r && r.ok) {
        const user = await r.json().catch(() => null);
        const email = String(user?.email || '').toLowerCase();
        if (user?.id && email.endsWith('@modasuitehotel.com')) return { ok: true, kind: 'user', email };
      }
    }
  }

  const staffCode = String(body.staff_code || body.staffCode || '').trim();
  const pinCode = String(body.pin_code || body.staffPin || '').trim();
  if (baseUrl && secret && staffCode && pinCode) {
    const r = await fetch(`${baseUrl}/rest/v1/rpc/staff_pin_login`, {
      method: 'POST',
      headers: { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_staff_code: staffCode, p_pin_code: pinCode, p_expected_role: null }),
    }).catch(() => null);
    if (r && r.ok) {
      const staff = await r.json().catch(() => null);
      if (staff?.id) return { ok: true, kind: 'pin', role: String(staff.role || '') };
    }
  }

  return { ok: false };
}
