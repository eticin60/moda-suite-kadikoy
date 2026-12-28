import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanCampaign, cleanSubscription, handleGuestPush, newYearMessage, newYearNow, siteUrl } from '../api/_lib/guestPush.js';

const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
const sub = (endpoint) => ({ endpoint, keys });

test('yalnız tarayıcı bildirim sunucuları kabul edilir', () => {
  assert.ok(cleanSubscription(sub('https://fcm.googleapis.com/fcm/send/abc')));
  assert.ok(cleanSubscription(sub('https://web.push.apple.com/abc')));
  for (const e of ['http://fcm.googleapis.com/x', 'https://evil.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://fcm.googleapis.com:8080/x', 'https://a@127.0.0.1/x', '']) assert.equal(cleanSubscription(sub(e)), null, e);
  assert.equal(cleanSubscription({ endpoint: 'https://fcm.googleapis.com/x', keys: {} }), null);
});

test('kampanya: bağlantı ve görsel yalnız kendi sitemizden', () => {
  assert.equal(siteUrl('//evil.com/x'), null);
  assert.equal(cleanCampaign({ title: 'Kampanya', body: 'Metin', url: '/#odalar' }).url, 'https://www.modasuitehotel.com/#odalar');
  assert.ok(cleanCampaign({ title: 'Kampanya', body: 'Metin', image: 'https://evil.com/a.jpg' }).error);
  assert.ok(cleanCampaign({ title: '', body: 'Metin' }).error);
});

test('yılbaşı bildirimi yalnız 00:00–00:30 İstanbul', () => {
  assert.equal(newYearNow(Date.parse('2026-12-31T20:59:59Z')), null);
  assert.equal(newYearNow(Date.parse('2026-12-31T21:00:00Z')), 2027);
  assert.equal(newYearNow(Date.parse('2026-12-31T21:30:00Z')), null);
  assert.match(newYearMessage('xx', 2027).title, /Happy New Year 2027/);
});

test('izinsiz kayıt ve yetkisiz kampanya reddedilir', async () => {
  const call = async (body) => { const out = {}; const res = { status(c) { out.code = c; return this; }, json(j) { out.body = j; return this; } }; await handleGuestPush({ headers: {}, body }, res, { baseUrl: '', headers: {}, webpush: {} }); return out.code; };
  assert.equal(await call({ action: 'guest_subscribe', subscription: sub('https://fcm.googleapis.com/x') }), 400);
  assert.equal(await call({ action: 'guest_campaign', title: 'aaa', body: 'bbb' }), 401);
  assert.equal(await call({ action: 'guest_stats' }), 401);
});
