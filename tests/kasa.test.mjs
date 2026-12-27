import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTutar, periodRange, ciroSummary } from '../src/lib/kasaMath.js';

test('tutar okuma: Türkçe ve İngilizce klavye', () => {
  const cases = { '2500': 2500, '2.500': 2500, '2,500': 2500, '2500.50': 2500.5, '2500,5': 2500.5, '2.500,75': 2500.75, '2,500.75': 2500.75, '1.234.567': 1234567, '₺ 4.000': 4000, '0,125': 0.125, '': 0, 'abc': 0 };
  for (const [k, v] of Object.entries(cases)) assert.equal(parseTutar(k), v, k);
});

test('dönem aralıkları yıl sonunda doğru', () => {
  assert.deepEqual(periodRange('month', '2026-12-28'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(periodRange('next', '2026-12-28'), { from: '2027-01-01', to: '2027-01-31' });
  assert.deepEqual(periodRange('week', '2026-12-27'), { from: '2026-12-21', to: '2026-12-27' });
});

test('alınan + alınacak = toplam; döviz ve gecikmiş alacak', () => {
  const ledger = [
    { entry_date: '2026-12-10', entry_type: 'gelir', amount: 1000, payment_method: 'Nakit [TRY]' },
    { entry_date: '2026-12-11', entry_type: 'gelir', amount: 100, payment_method: 'Nakit [EUR]' },
    { entry_date: '2026-12-12', entry_type: 'gelir', amount: 3000, payment_method: 'Airbnb [TRY]' },
    { entry_date: '2026-12-13', entry_type: 'gider', amount: 400, payment_method: 'Nakit [TRY]' },
    { entry_date: '2026-11-30', entry_type: 'gelir', amount: 9999, payment_method: 'Nakit [TRY]' },
  ];
  const expected = [
    { source: 'otel', date: '2026-12-05', amount: 700 }, // gecikmiş → bugün sayılır
    { source: 'airbnb', date: '2026-12-30', amount: 2000 },
    { source: 'expedia', date: '2027-01-04', amount: 5000 },
  ];
  const r = ciroSummary({ ledger, expected, range: periodRange('month', '2026-12-28'), today: '2026-12-28', fx: { EUR: 50 } });
  assert.equal(r.alinan, 1000 + 5000 + 3000);
  assert.equal(r.alinacak, 2700);
  assert.equal(r.toplam, 11700);
  assert.equal(r.gider, 400);
  assert.equal(r.net, 8600);
  assert.equal(r.kaynak.airbnb.alinan, 3000);
  assert.equal(r.kaynak.airbnb.alinacak, 2000);
  const noFx = ciroSummary({ ledger, expected: [], range: periodRange('month', '2026-12-28'), today: '2026-12-28', fx: {} });
  assert.equal(noFx.kurEksik, true);
  assert.equal(noFx.alinan, 4000);
});
