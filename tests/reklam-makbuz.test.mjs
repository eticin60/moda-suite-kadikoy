import test from 'node:test';
import assert from 'node:assert/strict';
import { adLedgerRow, adPlatformOf, adSender, parseAdReceipt } from '../src/lib/reklamMakbuz.js';

const G = 'Google Payments <payments-noreply@google.com>';
const M = 'Instagram Business <business-noreply@mail.instagram.com>';

test('Google Ads ödeme maili', () => {
  const r = parseAdReceipt({ from: G, messageId: 'abc', sentOn: '2026-12-26', subject: 'Google Ads: 588-422-8347 için ödemenizi aldık', body: 'Google Ads. Ödeme alındı. ₺1.270,00 tutarındaki ödemeniz 25 Ara 2026 tarihinde Google Ads tarafından alındı.' });
  assert.deepEqual(r, { platform: 'google', amount: 1270, date: '2026-12-25', ref: 'abc', method: 'Kart' });
  assert.equal(adLedgerRow(r).external_uid, 'reklam:google:abc');
});

test('Instagram makbuzu karttan ödendiyse yazılır, ön ödemeli bakiyeyse yazılmaz', () => {
  const base = 'İşlem Kodu\n30215123861511805-30344447195246130\nFaturalandırılan tutar\n₺550,11 TRY\nTarih aralığı\nÖdeme yöntemi\n';
  const s = { from: M, sentOn: '2026-12-27', subject: 'Instagram reklamlar makbuzunuz (Hesap Numarası: 836)' };
  const r = parseAdReceipt({ ...s, body: `${base}Visa ···· 8327\nReferans` });
  assert.equal(r.amount, 550.11); assert.equal(r.ref, '30215123861511805-30344447195246130'); assert.equal(r.date, '2026-12-27');
  assert.equal(parseAdReceipt({ ...s, body: `${base}Ön ödemeli bakiye\nReferans` }), null);
  const top = parseAdReceipt({ ...s, subject: 'Meta bakiye makbuzunuz', body: 'TRY25.00 ekledin İşlem Kodu 30616525758038280-30312941311730057 Özet Para Eklendi TRY25.00 Ödeme yöntemi Visa ···· 8327' });
  assert.equal(top.amount, 25);
});

test('sahte gönderen ve başka mailler reddedilir', () => {
  assert.equal(adSender('payments-noreply@google.com <x@evil.com>'), null);
  assert.equal(adSender('A <a@mail.instagram.com.evil.com>'), null);
  assert.equal(adSender('A <a@notfacebook.com>'), null);
  assert.equal(parseAdReceipt({ from: M, subject: 'Ödeme sorunu nedeniyle reklamlar devre dışı', body: '₺400,00 Visa 8327' }), null);
  assert.equal(adPlatformOf({ description: 'Instagram / Meta reklam ödemesi' }), 'meta');
});
