import test from 'node:test';
import assert from 'node:assert/strict';
import { airbnbArrivalDate, mailPayoutTwins, parseAirbnbPayoutMail, payoutRowsFromMail } from '../src/lib/otaPayouts.js';

test('bankaya geçiş günü: +7, hafta sonuysa önceki cuma (Aralık 2026 gerçek ödemeler)', () => {
  const real = { '2026-12-02': '2026-12-09', '2026-12-05': '2026-12-11', '2026-12-06': '2026-12-11', '2026-12-12': '2026-12-18', '2026-12-13': '2026-12-18', '2026-12-20': '2026-12-25', '2026-12-25': '2027-01-01', '2026-12-27': '2027-01-01', '2026-12-28': '2027-01-04' };
  for (const [s, a] of Object.entries(real)) assert.equal(airbnbArrivalDate(s), a, s);
});

test('ödeme maili: tutar konu satırından, her iki yazım biçiminde', () => {
  assert.deepEqual(parseAirbnbPayoutMail('₺4.395,67 TRY tutarında bir ödeme gönderdik', 'Kod HMADX445DD ... HMADX445DD'), { amount: 4395.67, currency: 'TRY', codes: ['HMADX445DD'] });
  assert.equal(parseAirbnbPayoutMail('9.279,60 ₺ TRY tutarında bir ödeme gönderdik', '').amount, 9279.6);
  assert.equal(parseAirbnbPayoutMail('We sent you a payout of 1,234.50 TRY', '').amount, 1234.5);
  assert.equal(parseAirbnbPayoutMail('Rezervasyon onaylandı', '₺4.395,67'), null);
});

test('toplu ödemede pay yalnız toplam tutuyorsa yazılır', () => {
  const mail = { amount: 300, currency: 'TRY', codes: ['HMAAAAAAA1', 'HMAAAAAAA2'] };
  const ok = payoutRowsFromMail({ mail, messageId: 'x', sentOn: '2026-12-28', nets: { HMAAAAAAA1: 100, HMAAAAAAA2: 200 } });
  assert.deepEqual(ok.map((r) => r.amount), [300, 100, 200]);
  const no = payoutRowsFromMail({ mail, messageId: 'x', sentOn: '2026-12-28', nets: { HMAAAAAAA1: 100, HMAAAAAAA2: 900 } });
  assert.deepEqual(no.map((r) => r.amount), [300, null, null]);
});

test('CSV sonradan gelince mail kaydı bir kez eşleşir', () => {
  const mails = [{ line_type: 'payout', payout_ref: 'MAIL-a', line_date: '2026-12-28', paid_out: 100 }, { line_type: 'payout', payout_ref: 'MAIL-b', line_date: '2026-12-10', paid_out: 100 }];
  const csv = [{ line_type: 'payout', payout_ref: 'PZ1', line_date: '2026-12-27', paid_out: 100 }, { line_type: 'payout', payout_ref: 'PZ2', line_date: '2026-12-27', paid_out: 100 }];
  assert.deepEqual(mailPayoutTwins(mails, csv), [{ mailRef: 'MAIL-a', ref: 'PZ1' }]);
});
