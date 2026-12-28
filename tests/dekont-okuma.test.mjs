import test from 'node:test';
import assert from 'node:assert/strict';
import { readReceipt, receiptSummary, sameReceipt, whichAccount } from '../api/_lib/receiptRead.js';
import { BANK_ACCOUNT } from '../src/lib/bankAccount.js';

const row = (r, k) => r.rows.find(([x]) => x === k)?.[1];
const base = { is_receipt: true, sender_name: 'Ali Veli', recipient_name: BANK_ACCOUNT.holder, recipient_iban: BANK_ACCOUNT.iban, amount: 6750, currency: 'TRY', date: '2026-12-27', time: '14:05' };

test('hangi hesaba yattığı IBAN’dan bulunur', () => {
  assert.equal(whichAccount(BANK_ACCOUNT.iban, '').label, 'Gulex Şirket IBAN (TL)');
  assert.equal(whichAccount(BANK_ACCOUNT.ibanEur.replace(/(.{4})/g, '$1 '), '').label, 'Gulex Şirket IBAN (EUR)');
  assert.equal(whichAccount(`TR** **** ${BANK_ACCOUNT.iban.slice(-4)}`, 'GULEX TURIZM OTELCILIK LTD').ok, true);
  assert.equal(whichAccount('TR000000000000000000000000', BANK_ACCOUNT.holder).ok, false);
  assert.equal(whichAccount('', 'Nurcan Örnek').ok, false);
  assert.equal(whichAccount('', '').ok, null);
});

test('özet: doğru dekontta uyarı yok, yanlışta var', () => {
  const ok = receiptSummary(base, { full_name: 'ALİ VELİ', amount: 6750 });
  assert.deepEqual(ok.warnings, []);
  assert.equal(row(ok, 'Tarih'), '27.12.2026 14:05');
  const bad = receiptSummary({ ...base, amount: 675, recipient_iban: 'TR000000000000000000000000', sender_name: 'Can Yılmaz' }, { full_name: 'Ali Veli', amount: 6750 });
  assert.equal(bad.warnings.length, 3);
  assert.equal(receiptSummary({ is_receipt: false }, {}).rows.length, 0);
});

test('saklanan sonuç varsa yapay zekâ çağrılmaz; yabancı IBAN tam saklanmaz', async () => {
  const id = '11111111-1111-1111-1111-111111111111';
  const real = globalThis.fetch;
  let cached = [{ details: base }], calls = 0, saved = '';
  globalThis.fetch = async (u, o) => {
    if (o?.method === 'POST') { saved = o.body; return new Response('', { status: 201 }); }
    if (u.includes('payment_notices?')) return Response.json([{ id, full_name: 'Ali Veli', amount: 6750, receipt_path: 'receipts/a.pdf' }]);
    if (u.includes('automation_logs')) return Response.json(cached);
    return new Response('%PDF');
  };
  const llm = async (b) => { calls += 1; assert.equal(b.messages[0].content[1].type, 'file'); return Response.json({ choices: [{ message: { content: JSON.stringify({ ...base, recipient_iban: 'TR000000000000000000001234' }) } }] }); };
  try {
    const p = { noticeId: id, baseUrl: 'https://x', headers: {}, llm };
    assert.equal((await readReceipt(p)).account.ok, true);
    assert.equal(calls, 0);
    cached = [];
    assert.equal((await readReceipt(p)).account.ok, false);
    assert.equal(calls, 1);
    assert.ok(!saved.includes('TR0000') && saved.includes('***1234'));
    assert.equal((await readReceipt({ ...p, noticeId: 'x' })).status, 400);
  } finally { globalThis.fetch = real; }
});

test('kontrol: kalan borç, tarih, tekrar, iptal ve gönderen', () => {
  const n = { full_name: 'Ali Veli', amount: 6750, status: 'pending', created_at: '2026-12-27T20:15:00Z', reservation_id: 'r', reservation_code: 'K1', reservations: { status: 'confirmed', currency: 'TRY', remaining_balance: 13500, created_at: '2026-12-27T19:00:00Z' } };
  const st = (r, k) => r.checks.find((c) => c.label === k)?.ok;
  const ok = receiptSummary(base, n, false);
  assert.equal(ok.verdict, 'ok');
  assert.match(ok.checks.find((c) => c.label === 'Kalan borç').text, /6\.750/);
  assert.equal(st(receiptSummary(base, { ...n, reservations: { ...n.reservations, remaining_balance: 1000 } }, false), 'Kalan borç'), false);
  assert.equal(st(receiptSummary({ ...base, date: '2026-12-20' }, n, false), 'Tarih'), false);
  assert.equal(st(receiptSummary({ ...base, date: '2026-12-29' }, n, false), 'Tarih'), false);
  assert.equal(receiptSummary(base, n, { reservation_code: 'K0' }).verdict, 'bad');
  assert.equal(receiptSummary(base, { ...n, reservation_id: null, reservations: null }, false).verdict, 'bad');
  assert.equal(receiptSummary(base, { ...n, reservations: { ...n.reservations, status: 'cancelled' } }, false).verdict, 'bad');
  assert.equal(receiptSummary({ ...base, sender_name: 'Can Yılmaz' }, n, false).verdict, 'check');
  assert.equal(receiptSummary({ ...base, recipient_name: 'Can Yılmaz' }, n, false).verdict, 'bad');
  assert.equal(receiptSummary({ is_receipt: false }, n).verdict, 'bad');
});

test('aynı dekont: işlem numarası ya da tutar, saat ve gönderen', () => {
  assert.equal(sameReceipt({ ...base, reference: 'ABC-123456' }, { ...base, time: '', reference: 'abc123456' }), true);
  assert.equal(sameReceipt({ ...base, reference: '111111' }, { ...base, reference: '222222' }), false);
  assert.equal(sameReceipt(base, base), true);
  assert.equal(sameReceipt(base, { ...base, time: '15:00' }), false);
});
