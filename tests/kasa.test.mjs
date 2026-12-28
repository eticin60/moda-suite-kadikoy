import test from 'node:test';
import assert from 'node:assert/strict';
import { cashDueOn, parseTutar, periodRange, ciroSummary, periodReport, airbnbPaidMap, monthStatement, otaAudit, payTrail } from '../src/lib/kasaMath.js';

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

test('ileri rezervasyon ciroya katılmaz; borç ödemesi gider değildir', () => {
  const r = ciroSummary({
    ledger: [
      { entry_date: '2026-12-10', entry_type: 'gelir', amount: 1000, payment_method: 'Nakit [TRY]' },
      { entry_date: '2026-12-15', entry_type: 'gider', category: 'kira', amount: 300, payment_method: 'Nakit [TRY]' },
      { entry_date: '2026-12-15', entry_type: 'gider', category: 'borc_odeme', amount: 50, payment_method: 'Nakit [TRY]' },
    ],
    expected: [{ source: 'airbnb', date: '2026-12-30', amount: 200, earned: true }, { source: 'airbnb', date: '2027-10-07', amount: 37631, earned: false }],
    range: periodRange('all', '2026-12-28', '2026-12-01'), today: '2026-12-28', fx: {},
  });
  assert.equal(r.toplam, 1200);
  assert.equal(r.ileri, 37631);
  assert.equal(r.gider, 300);
  assert.equal(r.borc, 50);
  assert.equal(r.net, 650);
});

test('dönem raporu: gecelik ciro gecelere bölünür, para girdiği günde görünür', () => {
  const base = {
    ledger: [{ entry_date: '2026-12-29', entry_type: 'gelir', amount: 900, payment_method: 'Airbnb [TRY]' }, { entry_date: '2026-12-27', entry_type: 'gider', amount: 100, payment_method: 'Nakit [TRY]' }],
    reservations: [
      { id: 1, channel: 'airbnb', check_in: '2026-12-26', check_out: '2026-12-29', guest_paid_total: 1100, net_payout_to_hotel: 900, rooms: { room_number: 5 } },
      { id: 2, channel: 'expedia', currency: 'EUR', check_in: '2026-12-27', check_out: '2026-12-28', guest_paid_total: 12, net_payout_to_hotel: 10, rooms: { room_number: 7 } },
      { id: 3, channel: 'direct', check_in: '2026-12-28', check_out: '2026-12-28', guest_paid_total: 250, rooms: { room_number: 7 } }, // aynı gün giriş-çıkış
    ],
    fx: { EUR: 50 },
  };
  const day = periodReport({ ...base, range: { from: '2026-12-26', to: '2026-12-29' } });
  assert.deepEqual(day.map((x) => [x.key, x.dolu, x.gecelik, x.giren, x.gider]), [['2026-12-26', 1, 300, 0, 0], ['2026-12-27', 2, 800, 0, 100], ['2026-12-28', 2, 550, 0, 0], ['2026-12-29', 0, 0, 900, 0]]);
  const week = periodReport({ ...base, range: { from: '2026-12-26', to: '2026-12-29' }, group: 'week' });
  assert.deepEqual(week.map((x) => [x.from, x.to, x.gecelik]), [['2026-12-26', '2026-12-27', 1100], ['2026-12-28', '2026-12-29', 550]]);
  assert.deepEqual(periodRange('last7', '2026-12-28'), { from: '2026-12-22', to: '2026-12-28' });
  assert.deepEqual(periodRange('yesterday', '2027-01-01'), { from: '2026-12-31', to: '2026-12-31' });
});

test('Airbnb iptal edip parayı geri aldıysa satış sayılmaz; aylık döküm alınan + alacak', () => {
  const today = '2026-12-28';
  const paid = airbnbPaidMap([
    { line_type: 'reservation', confirmation_code: 'HM9B4AK3NM', amount: 7733.17, arrival_date: '2026-12-16' },
    { line_type: 'adjustment', confirmation_code: 'HM9B4AK3NM', amount: -7733.17, arrival_date: '2026-12-18' },
    { line_type: 'reservation', confirmation_code: 'HMAAAAAAA1', amount: 900, arrival_date: '2026-12-20' },
    { line_type: 'reservation', confirmation_code: 'HMAAAAAAA2', amount: 500, arrival_date: '2027-01-04' },
  ], today);
  const R = (o) => ({ status: 'checked_out', currency: 'TRY', check_out: '2026-12-15', payment_collector: 'airbnb_payout', channel: 'airbnb', ...o });
  const reservations = [
    R({ id: 1, external_reservation_id: 'HM9B4AK3NM', check_in: '2026-12-08', guest_paid_total: 9500 }),
    R({ id: 2, external_reservation_id: 'HMAAAAAAA1', check_in: '2026-12-12', guest_paid_total: 1100, net_payout_to_hotel: 900 }),
    R({ id: 3, external_reservation_id: 'HMAAAAAAA2', check_in: '2026-12-27', check_out: '2026-12-28', guest_paid_total: 610, net_payout_to_hotel: 500 }),
    R({ id: 4, external_reservation_id: 'HMAAAAAAA3', check_in: '2027-01-02', check_out: '2027-01-03', guest_paid_total: 370, net_payout_to_hotel: 300 }),
    R({ id: 5, channel: 'expedia', payment_collector: 'expedia_payout', currency: 'EUR', check_in: '2026-12-25', check_out: '2026-12-27', guest_paid_total: 12, net_payout_to_hotel: 10 }),
    R({ id: 6, channel: 'direct', payment_collector: 'hotel_cash', check_in: '2026-12-20', check_out: '2026-12-21', guest_paid_total: 2000, remaining_balance: 500 }),
    R({ id: 7, external_reservation_id: 'HMAAAAAAA7', check_in: '2026-12-20', check_out: '2026-12-21', guest_paid_total: 1000, net_payout_to_hotel: 800 }),
  ];
  const [dec, jan] = monthStatement({ reservations, paid, from: '2026-12-01', today, fx: { EUR: 50 }, ledger: [{ entry_date: '2026-12-15', entry_type: 'gider', amount: 700, payment_method: 'Nakit [TRY]' }] });
  assert.equal(dec.satis, 900 + 500 + 500 + 2000 + 800);
  assert.equal(dec.alinan, 900 + 1500);
  assert.equal(dec.alacak, 500 + 500 + 500 + 800);
  assert.equal(dec.gider, 700);
  assert.deepEqual([jan.satis, jan.ileri], [0, 300]);
  const a = Object.fromEntries(otaAudit({ reservations, paid, today, from: '2026-12-01' }).map((x) => [x.id, [x.durum, x.sorun]]));
  assert.deepEqual(a, { 1: ['iptal', false], 2: ['geldi', false], 3: ['yolda', false], 5: ['talep', true], 7: ['gecikti', true] });
});

test('ay geçişi: Aralık konaklamasının Ocak/Şubat parası iki ayda da görünür', () => {
  const base = { status: 'confirmed', currency: 'TRY', channel: 'airbnb', payment_collector: 'airbnb_payout', check_in: '2026-12-27', check_out: '2026-12-28', guest_paid_total: 610, net_payout_to_hotel: 500 };
  const paid = airbnbPaidMap([{ line_type: 'reservation', confirmation_code: 'HMBBBBBBB1', amount: 500, arrival_date: '2027-01-04' }], '2026-12-28');
  const m = monthStatement({ from: '2026-12-01', today: '2026-12-28', paid, reservations: [
    { ...base, id: 1, external_reservation_id: 'HMBBBBBBB1' },
    { ...base, id: 2, external_reservation_id: 'HMBBBBBBB2', check_in: '2026-12-31', check_out: '2027-01-01' },
    { ...base, id: 3, channel: 'expedia', payment_collector: 'expedia_payout', payment_breakdown: { expedia_invoice_date: '2026-12-25' } },
    { ...base, id: 4, channel: 'expedia', payment_collector: 'expedia_payout' },
  ] });
  const by = Object.fromEntries(m.map((x) => [x.key, x]));
  assert.deepEqual(by['2026-12'].sonra, { '2027-01|airbnb': 1000, '2027-02|expedia': 500, 'talep|expedia': 500 });
  assert.equal(by['2027-01'].onceki, 1000);
  assert.equal(by['2027-02'].onceki, 500);
});

test('ödeme hareketleri: parça parça kalan, mahsup ve avans türü', () => {
  const r = payTrail(100, [
    { id: 2, entry_date: '2026-12-19', amount: 30, description: 'Kirve maaşı — Aralık 2026 • Avans • nakit' },
    { id: 1, entry_date: '2026-12-15', amount: 20, description: 'X — Aralık ödemesinden mahsup' },
    { id: 3, entry_date: '2026-12-20', amount: 50, description: 'Kira (kredi kartı nakit avans)' },
  ]);
  assert.deepEqual(r.map((x) => [x.row.id, x.tur, x.kalan]), [[1, 'Düşüldü', 80], [2, 'Avans', 50], [3, 'Ödeme', 0]]);
});

test('O gün gelmesi beklenen para, gecelik oda payından ayrıdır', () => {
  const a = { channel: 'airbnb', payment_collector: 'airbnb_payout', status: 'confirmed', check_in: '2026-12-28', guest_paid_total: 3800, net_payout_to_hotel: 3093, remaining_balance: 0 };
  assert.equal(cashDueOn(a, '2026-12-28', '2026-12-28'), 0);
  assert.equal(cashDueOn(a, '2026-12-29', '2026-12-28'), 3093);
  const h = { channel: 'expedia', payment_collector: 'hotel', status: 'checked_in', check_in: '2026-12-26', remaining_balance: 350.95 };
  assert.equal(cashDueOn(h, '2026-12-28', '2026-12-28'), 350.95); // girmiş ama ödememiş: bugün istenir
  assert.equal(cashDueOn(h, '2026-12-29', '2026-12-28'), 0);
  assert.equal(cashDueOn({ ...h, payment_collector: 'expedia_payout' }, '2026-12-28', '2026-12-28'), 0);
  assert.equal(cashDueOn({ ...h, status: 'cancelled' }, '2026-12-28', '2026-12-28'), 0);
});

test('POS parası şirket hesabınındır; banka kesintisi düşülür, ertesi gün bankaya geçer', async () => {
  const K = await import(new URL('../src/lib/kasaMath.js', import.meta.url).href);
  const g = (entry_date, amount, payment_method, entry_type = 'gelir') => ({ entry_date, amount, payment_method, entry_type });
  const L = [g('2026-12-15', 999, 'POS [TRY]'), g('2026-12-27', 2500, 'POS [TRY]'), g('2026-12-27', 500, 'POS [TRY]'), g('2026-12-28', 13500, 'POS [TRY]'), g('2026-12-28', 100, 'POS [TRY]', 'gider'), g('2026-12-28', 50, 'Expedia [EUR]')];
  const days = K.posDays(L, '2026-12-16', '2026-12-28', 2);
  assert.deepEqual(days, [
    { day: '2026-12-27', date: '2026-12-28', amount: 3000, count: 2, fee: 60, net: 2940, arrived: true },
    { day: '2026-12-28', date: '2026-12-29', amount: 13500, count: 1, fee: 270, net: 13230, arrived: false },
  ]);
  const fees = K.posFeeRows(days);
  assert.deepEqual(fees.map((x) => [x.entry_type, x.amount, K.accountOfLedger(x)]), [['gider', 60, 'gulex'], ['gider', 270, 'gulex']]);
  assert.equal(K.posFeeRows(K.posDays(L, '2026-12-16', '2026-12-28')).length, 0); // oran girilmediyse kesinti yok
  assert.equal(K.posRateFrom(2500, 2450), 2);
  assert.equal(K.posRateFrom(2500, 2600), null);
  assert.equal(K.posRateFrom(2500, 250), null);
  assert.equal(K.accountOfLedger(L[1]), 'gulex'); // çekilen
  assert.equal(K.accountOfLedger(L[4]), 'gulex'); // kartla harcanan
  assert.equal(K.accountOfLedger(g('', 1, 'Expedia [EUR]')), 'gulex_eur');
  assert.equal(K.accountOfLedger(g('', 1, 'Airbnb [TRY]')), 'gulex');
  assert.equal(K.accountOfLedger(g('', 1, 'IBAN (Nurcan) [TRY]')), 'nurcan');
  const c = K.companySources([
    { account: 'gulex', date: '2026-12-27', amount: 2500, kind: 'gelir', src: 'ledger', row: L[1] },
    { account: 'gulex', date: '2026-12-27', amount: -60, kind: 'gider', src: 'auto', row: fees[0] },
    { account: 'gulex', date: '2026-12-28', amount: -100, kind: 'gider', src: 'ledger', desc: 'Market 📝 not', row: L[4] },
  ], '2026-12-28');
  assert.deepEqual(c, { in: [{ label: 'POS (kart çekimleri)', amount: 2500, count: 1 }], out: [{ label: 'Banka POS kesintisi', amount: 60, count: 1 }, { label: '28.12 Market', amount: 100, count: 1 }] });
});
