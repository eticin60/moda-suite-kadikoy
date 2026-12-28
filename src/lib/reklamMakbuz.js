// Google Ads ve Instagram/Meta ödeme makbuzu mailleri → kasaya reklam gideri (nakit esası: karttan çekildiği gün).
const MONTHS = { oca: '01', şub: '02', mar: '03', nis: '04', may: '05', haz: '06', tem: '07', ağu: '08', eyl: '09', eki: '10', kas: '11', ara: '12' };
const amountOf = (s) => {
  const v = String(s || '').trim();
  const n = /,\d{1,2}$/.test(v) ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  return Number(n) || 0;
};
const MAX = 50000; // tek makbuzda bundan büyük tutar otomatik yazılmaz

// Yalnız gerçek gönderen adresi kabul edilir; görünen ad ("Google Payments <x@baska.com>") yetmez.
export function adSender(from = '') {
  const addr = (String(from).match(/<([^<>]+)>\s*$/)?.[1] || String(from)).trim().toLowerCase();
  if (addr === 'payments-noreply@google.com') return 'google';
  if (/^[^@\s]+@(?:[a-z0-9-]+\.)*(?:instagram\.com|facebookmail\.com|facebook\.com|meta\.com)$/.test(addr)) return 'meta';
  return null;
}

export function parseAdReceipt({ subject = '', body = '', from = '', messageId = '', sentOn = '' } = {}) {
  const platform = adSender(from);
  if (!platform) return null;
  const text = String(body).replace(/\s+/g, ' ');
  if (platform === 'google') {
    if (!/ödemenizi aldık|payment received|we received your payment/i.test(subject) || !messageId) return null;
    const m = text.match(/₺\s?([\d.,]+\d)\s+tutarındaki ödemeniz\s+(\d{1,2})\s+(\S{3})\S*\s+(20\d\d)/i);
    const amount = amountOf(m?.[1] || text.match(/(?:₺|TRY)\s?([\d.,]+\d)/)?.[1]);
    if (!(amount > 0) || amount > MAX) return null;
    const mm = m && MONTHS[m[3].toLocaleLowerCase('tr')];
    return { platform, amount, date: mm ? `${m[4]}-${mm}-${m[2].padStart(2, '0')}` : sentOn, ref: messageId, method: 'Kart' };
  }
  if (!/makbuz|receipt/i.test(subject)) return null;
  const ref = text.match(/\b(\d{12,20}-\d{12,20})\b/)?.[1];
  const card = text.match(/(Visa|Mastercard|Troy|American Express)[^\d]{0,12}(\d{4})/i);
  if (!ref || !card) return null; // "Ön ödemeli bakiye" ile ödenen makbuz: para yüklenirken zaten yazıldı
  const amount = amountOf((text.match(/Faturalandırılan tutar\s*₺?\s?([\d.,]+\d)/i) || text.match(/Para Eklendi\s*(?:TRY|₺)\s?([\d.,]+\d)/i) || text.match(/Amount billed\s*(?:TRY|₺)?\s?([\d.,]+\d)/i))?.[1]);
  if (!(amount > 0) || amount > MAX) return null;
  return { platform, amount, date: sentOn, ref, method: `${card[1]} ${card[2]}` };
}

export const AD_PLATFORM = { google: 'Google Ads', meta: 'Instagram / Meta' };
export const adLedgerRow = (r) => ({
  entry_date: r.date, entry_type: 'gider', category: 'reklam', amount: r.amount, payment_method: 'Onur [TRY]',
  description: `${AD_PLATFORM[r.platform]} reklam ödemesi • ${r.method} • otomatik: ödeme makbuzu`,
  external_uid: `reklam:${r.platform}:${r.ref}`,
});
export const adPlatformOf = (l) => {
  const t = `${l.external_uid || ''} ${l.description || ''}`.toLocaleLowerCase('tr');
  return /google/.test(t) ? 'google' : /meta|instagram|facebook|whatsapp/.test(t) ? 'meta' : 'diger';
};
