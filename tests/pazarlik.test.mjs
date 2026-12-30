import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteStay, negotiate, tierFor, checkAgreedPrice, loadEmptyShares } from '../scripts/lib/pazarlik.mjs';

const q = (o = {}) => quoteStay({ weekday: 4000, weekend: 5000, checkIn: '2027-02-09', nights: 2, empty: 0.7, today: '2027-02-08', ...o });

test('indirim payı doluluğa göre; nakit %40, kart %12 sınırı aşılmaz', () => {
  for (const [empty, cash, card] of [[0.7, 5000, 7100], [0.45, 5400, 7500], [0.25, 5900, 7800], [0.1, 8000, 8000]]) {
    const r = q({ empty }); assert.deepEqual([r.cashFloor, r.cardFloor], [cash, card], String(empty));
  }
  for (let wk = 2500; wk < 12000; wk += 137) for (const empty of [0, 0.3, 0.5, 0.9]) for (const checkIn of ['2027-02-09', '2026-12-30', '2027-01-01']) {
    const r = q({ weekday: wk, weekend: wk + 700, empty, checkIn });
    assert.ok(r.cashFloor >= r.siteList * 0.60 - 1e-6 || r.cashFloor === r.list); assert.ok(r.cardFloor >= r.siteList * 0.88 - 1e-6 || r.cardFloor === r.list);
    for (const n of [r.list, r.cashFloor, r.cardFloor, ...r.cashSteps, ...r.cardSteps]) assert.equal(n % 100, 0, `küsurat ${n}`);
    assert.ok(r.cardFloor >= r.cashFloor);
  }
});
test('yılbaşı: otel boşsa iner, doluysa inmez', () => {
  const s = { checkIn: '2026-12-30', nights: 1, today: '2026-12-28' };
  const e = q({ ...s, empty: 0.67 }); assert.equal(e.list, 5400); assert.equal(e.cashFloor, 3300); assert.ok(e.openCash > e.cashFloor && e.openCash < e.list);
  const d = q({ ...s, empty: 0.1 }); assert.equal(d.cashFloor, d.list); assert.equal(d.openCash, null);
  assert.equal(negotiate({ quote: d, method: 'cash' }).sonuc, 'son');
});
test('ileri tarihte bir basamak az, bu akşam boşsa bir basamak fazla', () => {
  assert.equal(tierFor(0.9, { leadDays: 30 }).cash, 0.33); assert.equal(tierFor(0.45, { leadDays: 0, hour: 19 }).cash, 0.40);
  assert.equal(tierFor(0.45, { leadDays: 0, hour: 11 }).cash, 0.33); assert.equal(tierFor(0.1, { leadDays: 0, hour: 22 }).cash, 0.27); assert.equal(tierFor(0.1, { leadDays: 0, hour: 18 }).cash, 0);
});
test('gece gece hesap: dolu gece indirim almaz', () => {
  const r = q({ empty: [0.7, 0] }); assert.equal(r.cashFloor, 6400);
});
test('pazarlık adım adım iner, sınırda durur', () => {
  const quote = q(); let state = null; const said = [];
  for (let i = 0; i < 6; i += 1) { const r = negotiate({ quote, method: 'cash', state }); state = r.state; said.push(r.fiyat); if (r.sonuc === 'son') break; }
  assert.deepEqual([...said].sort((a, b) => b - a), said); assert.equal(said.at(-1), quote.cashFloor); assert.ok(Math.min(...said) >= quote.cashFloor);
});
test('misafirin teklifi: yakınsa kabul, aradaysa bir kez ortada buluşma, düşükse sıradaki adım', () => {
  const quote = q(); const st = { price: 7600, met: false };
  assert.deepEqual(negotiate({ quote, method: 'cash', state: st, customerOffer: 7450 }).sonuc, 'kabul');
  const m = negotiate({ quote, method: 'cash', state: st, customerOffer: 7000 }); assert.deepEqual([m.sonuc, m.fiyat], ['teklif', 7300]);
  const k = negotiate({ quote, method: 'cash', state: m.state, customerOffer: 7000 }); assert.deepEqual([k.sonuc, k.fiyat], ['kabul', 7000]);
  const low = negotiate({ quote, method: 'cash', state: st, customerOffer: 4000 }); assert.equal(low.sonuc, 'teklif'); assert.ok(low.fiyat >= quote.cashFloor);
  const end = { price: quote.cashFloor }; assert.equal(negotiate({ quote, method: 'cash', state: end, customerOffer: 4700 }).mudureSor, true); assert.equal(negotiate({ quote, method: 'cash', state: end, customerOffer: 3000 }).mudureSor, false);
  assert.equal(negotiate({ quote, method: 'cash', state: st, customerOffer: 9999 }).fiyat, 7600);
});
test('verilen söz doluluk artsa da geçerli, altı değil', () => {
  const full = q({ empty: 0 }); assert.equal(checkAgreedPrice(full, 7000, 'cash').ok, false);
  assert.equal(checkAgreedPrice(full, 7000, 'cash', 7000).total, 7000); assert.equal(checkAgreedPrice(full, 6900, 'cash', 7000).ok, false);
});
test('gece gece boş oran takvimden okunur, okunamazsa yedek', async () => {
  const rows = [{ room_id: 2, check_in: '2027-02-09', check_out: '2027-02-10' }, { room_id: 3, check_in: '2027-02-08', check_out: '2027-02-11' }, { room_id: 1, check_in: '2027-01-01', check_out: '2027-12-01' }];
  const o = { checkIn: '2027-02-09', nights: 2, sellableIds: [2, 3, 4, 5], fallback: 0.3 };
  assert.deepEqual(await loadEmptyShares(async () => rows, o), [0.5, 0.75]); assert.deepEqual(await loadEmptyShares(async () => { throw new Error('x'); }, o), [0.3, 0.3]);
});
test('uzun konaklama: 14 geceden önce kural değişmez; aylıkta aralık verilir, doldukça yükselir', () => {
  const o = { checkIn: '2027-01-15', today: '2026-12-28' };
  assert.equal(q({ ...o, nights: 13 }).longStay, undefined);
  const m = q({ ...o, nights: 30, empty: 0.8 }); assert.deepEqual([m.cashFloor, m.list], [65000, 80000]); // sahibin verdiği örnek: oda 3-4
  let prev = 0;
  for (const empty of [0.8, 0.5, 0.3, 0.1]) {
    const r = q({ ...o, nights: 30, empty });
    assert.ok(r.longStay && r.cashFloor < r.list && r.list < r.siteList && r.cashFloor > prev, String(empty)); prev = r.cashFloor;
    for (const n of [r.list, r.cashFloor]) assert.equal(n % 5000, 0);
  }
  const a = q({ ...o, nights: 14, empty: 0.8 }); assert.ok(a.cashFloor < a.list && a.list < a.siteList);
});

test('hafta sonu indirimi daha az: 5.000 liste, nakit en az 4.000', () => {
  const r = q({ checkIn: '2027-01-09', nights: 1, empty: 0.8, today: '2026-12-31' });
  assert.deepEqual([r.list, r.cashFloor, r.openCash], [5000, 4000, 4400]);
});
