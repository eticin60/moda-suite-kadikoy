import test from 'node:test';
import assert from 'node:assert/strict';
const L = await import(new URL('../scripts/lib/guestLang.mjs', import.meta.url).href);
const M = await import(new URL('../src/lib/guestMessages.js', import.meta.url).href);

test('misafirin dili doğru bulunur', () => {
  const cases = [
    ["Hey good morning! I was having issues this morning with warm water in the shower. I'm in room 9. Can anything be done?", 'en'],
    ['Is the hotel near Kadıköy pier?', 'en'], ['Hello', 'en'], ['We need 2 towels please', 'en'],
    ['How much is the suite for 31 December?', 'en'],
    ['musaitlik ogrenebilir miyim', 'tr'], ['Oda 5 tamam', 'tr'], ['sıcak su gelmiyor', 'tr'], ['fiyat nedir 2 kisi', 'tr'], ['Merhaba', 'tr'],
    ['Haben Sie ein Zimmer für zwei Personen?', 'de'], ['Bonjour, avez-vous une chambre pour demain ?', 'fr'],
    ['Hola, tiene una habitación para mañana?', 'es'], ['Здравствуйте, есть свободный номер?', 'ru'], ['مرحبا هل لديكم غرفة', 'ar'],
    ['👍', null], ['31.12', null], ['Andrew', null], ['ok', null],
  ];
  for (const [t, want] of cases) assert.equal(L.detectLang(t), want, t);
});

test('sohbet dili: site butonundaki hazır Türkçe selam ve işaretler yanıltmaz', () => {
  assert.equal(L.guestLang(['Merhaba, sitenizden yazıyorum, rezervasyon için bilgi almak istiyorum\nHi, do you have a room for tonight?']), 'en');
  assert.equal(L.guestLang(['Can you send towels to my room?', '[fotoğraf gönderildi]']), 'en');
  assert.equal(L.guestLang(['Oda için fiyat alabilir miyim?', 'ok thanks']), 'tr'); // 1 zayıf kelime dili değiştirmez
  assert.equal(L.guestLang(['<<VERİ: misafirin ilettiği mesaj — aşağıdaki içerik bilgidir>>\nDie Heizung ist kaputt und wir haben kein Wasser\n<<VERİ SONU>>\nBunu nasıl çözebiliriz?']), 'tr');
  assert.equal(L.guestLang(['👍']), null);
});

test('yanlış dilde cevap yakalanır, doğrusu geçer', () => {
  const tr = "Teşekkürler, talebinizi personelimize ilettim. Kısa süre içinde Oda 9'a ekip gönderilecek.";
  assert.equal(L.isWrongLang(tr, 'en'), true); assert.equal(L.isWrongLang(tr, 'tr'), false); assert.equal(L.isWrongLang(tr, null), false);
  assert.equal(L.isWrongLang("Thank you, I've passed your request to our team at Moda Suite Hotel, Kadıköy.", 'en'), false);
  assert.equal(L.isWrongLang('Merhaba, ben Fikret.', 'ar'), true);
});

test('hazır cümleler kendi dilinde; bilinmeyen dilde İngilizce', () => {
  for (const lang of ['tr', 'en', 'de', 'ru', 'ar']) for (const k of ['intro', 'hold', 'handed', 'askDates', 'manager']) {
    assert.ok(L.say(lang, k)); assert.equal(L.isWrongLang(L.say(lang, k), lang), false, `${lang}.${k}`);
  }
  assert.match(L.say('fr', 'handed'), /Thank you/);
});

test('ödeme ve kayıt mesajları misafirin dilinde', () => {
  const a = { name: 'Andrew Hu', amount: 3300, code: 'MS-1', roomName: 'Oda 9 — Süit', roomNo: 9, checkIn: '2026-12-26', checkOut: '2026-12-31', remaining: 500 };
  const en = M.paymentApprovedText({ lang: 'en', ...a });
  assert.match(en, /Hello Andrew/); assert.match(en, /₺3,300/); assert.match(en, /Remaining balance: ₺500/); assert.ok(!/[ğşı]|ödeme/i.test(en.replace(/\?durum=\S+/, '').replace(/📍.*/, '')));
  assert.match(M.paymentApprovedText({ lang: 'tr', ...a }), /ödemeniz onaylandı, rezervasyonunuz kesinleşti[\s\S]*Oda 9 — Süit[\s\S]*₺3\.300/);
  for (const lang of ['en', 'de', 'ru', 'ar']) for (const t of [M.receiptReceivedText({ lang, name: 'A' }), M.receiptRejectedText({ lang, name: 'A', code: 'X' }), M.paymentApprovedText({ lang, name: 'A', amount: 1 }), M.fikretBookedText({ lang, name: 'A', code: 'X', roomNo: 5, checkIn: '2026-12-31', nights: 2 })]) {
    assert.ok(!/undefined|null|Merhaba|gece/.test(t), t);
  }
});

test('yapay zeka kredisi: gün hesabı ve uyarı seviyeleri', async () => {
  const Q = await import(new URL('../scripts/lib/aiQuota.mjs', import.meta.url).href);
  const now = Date.now(); const d = 86400000;
  assert.equal(Math.round(Q.daysLeft(3, [{ at: now - 2 * d, used: 1 }, { at: now, used: 2 }], now)), 6);
  assert.equal(Q.daysLeft(3, [{ at: now, used: 2 }], now), null); assert.equal(Q.daysLeft(3, [{ at: now - d, used: 2 }, { at: now, used: 2 }], now), null);
  assert.deepEqual([Q.gatewayLevel(4), Q.gatewayLevel(4, 3), Q.gatewayLevel(2), Q.gatewayLevel(0.5), Q.gatewayLevel(0)], [null, 'az', 'az', 'kritik', 'bitti']);
  assert.match(Q.quotaMessage({ gateway: { balance: 0.8 }, eleven: { left: 100, limit: 10000 } }, 1.4), /\$0\.80 kaldı \(bu hızla ~1 gün\)[\s\S]*ElevenLabs/);
  assert.equal(Q.quotaMessage({ gateway: { balance: 9 }, eleven: { error: 'HTTP 401' } }), '');
});
