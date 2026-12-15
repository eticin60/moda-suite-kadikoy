// Airbnb ödeme geçmişi CSV'sini ota_payouts tablosuna aktarır ve rezervasyonlarla eşler.
// Kullanım: node --env-file=.env.local scripts/import-airbnb-payouts.mjs <dosya.csv>
// Aynı dosya tekrar aktarılırsa satırlar çoğalmaz (channel + line_key benzersiz).
import fs from 'fs';
import { parseAirbnbPayoutCsv, reservationAirbnbCode, toPayoutDbRow } from '../src/lib/otaPayouts.js';

const file = process.argv[2];
if (!file) { console.error('Kullanım: node --env-file=.env.local scripts/import-airbnb-payouts.mjs <dosya.csv>'); process.exit(1); }
const U = process.env.VITE_SUPABASE_URL;
const K = process.env.SUPABASE_SECRET_KEY;
const H = { apikey: K, Authorization: `Bearer ${K}`, 'Content-Type': 'application/json' };

const { lines, skipped } = parseAirbnbPayoutCsv(fs.readFileSync(file, 'utf8'));
const resRows = await (await fetch(`${U}/rest/v1/reservations?or=(channel.eq.airbnb,payment_collector.eq.airbnb_payout)&select=id,reservation_code,external_reservation_id,notes,raw_excel_text,payment_breakdown,status&order=created_at`, { headers: H })).json();
const byCode = new Map();
for (const r of resRows) {
  const c = reservationAirbnbCode(r);
  if (c && (!byCode.has(c) || byCode.get(c).status === 'cancelled')) byCode.set(c, r);
}
const payload = lines.map((l) => ({ ...toPayoutDbRow(l), reservation_id: l.confirmation_code ? byCode.get(l.confirmation_code)?.id || null : null, imported_by: 'script' }));
const resp = await fetch(`${U}/rest/v1/ota_payouts?on_conflict=channel,line_key`, { method: 'POST', headers: { ...H, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(payload) });
if (!resp.ok) { console.error('Aktarım hatası:', resp.status, await resp.text()); process.exit(1); }
const unmatched = payload.filter((p) => p.line_type !== 'payout' && !p.reservation_id);
console.log(`Aktarıldı: ${payload.length} satır (${payload.filter((p) => p.line_type === 'payout').length} ödeme). Atlanan (devir öncesi): ${skipped.length}. Eşleşmeyen: ${unmatched.map((u) => u.confirmation_code).join(', ') || 'yok'}`);
