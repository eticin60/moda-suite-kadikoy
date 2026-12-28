import test from 'node:test';
import assert from 'node:assert/strict';
import { attributeReservations, readSourceNote, sourceFrom, sourceFromWhatsApp, sourceNote, withRef } from '../src/lib/leadSource.js';

test('Instagram reklamı Google sayılmaz, kampanya saklanır', () => {
  assert.deepEqual(sourceFrom('?utm_source=ig&utm_medium=paid&utm_campaign=120249747327030340'), { source: 'Instagram Reklam', paid: true, campaign: '120249747327030340' });
  assert.equal(sourceFrom('?utm_source=instagram&utm_medium=cpc').source, 'Instagram Reklam');
  assert.equal(sourceFrom('?utm_source=fb&utm_medium=paid').source, 'Facebook Reklam');
  assert.equal(sourceFrom('?gclid=x').source, 'Google Reklam');
  assert.equal(sourceFrom('?utm_source=google&utm_medium=cpc').source, 'Google Reklam');
});

test('Reklamsız kaynaklar', () => {
  assert.equal(sourceFrom('?utm_source=ig&utm_medium=social').source, 'Instagram');
  assert.equal(sourceFrom('', 'https://www.google.com/').source, 'Google');
  assert.equal(sourceFrom('', 'https://l.instagram.com/?u=x').source, 'Instagram');
  assert.equal(sourceFrom('', '', 'Mozilla Instagram 300').source, 'Instagram');
  assert.equal(sourceFrom('?utm_source=chatgpt.com').source, 'ChatGPT');
  assert.equal(sourceFrom('', 'https://www.modasuitehotel.com/odalar/').source, 'Direkt');
  assert.equal(sourceFrom().source, 'Direkt');
});

test('Not yazılır ve geri okunur', () => {
  const n = `${sourceNote({ source: 'Instagram Reklam', campaign: '1202' })} • Oda 4 (Giriş: 13:00)`;
  assert.deepEqual(readSourceNote(n), { source: 'Instagram Reklam', campaign: '1202' });
  assert.deepEqual(readSourceNote('Tel: 5 • 📣 Kaynak: Google Reklam'), { source: 'Google Reklam', campaign: '' });
  assert.equal(sourceNote({ source: 'Direkt' }), '');
  assert.equal(readSourceNote('Oda 4'), null);
});

test('WhatsApp kodu eklenir ve okunur', () => {
  const href = withRef('https://wa.me/905350000000?text=Merhaba', 'Instagram Reklam');
  const text = new URL(href).searchParams.get('text');
  assert.equal(text, 'Merhaba\n(Ref: IGR)');
  assert.equal(withRef(href, 'Instagram Reklam'), href);
  assert.equal(withRef('https://wa.me/?text=x', 'Instagram Reklam'), 'https://wa.me/?text=x');
  assert.equal(withRef('https://wa.me/905350000000', 'Direkt'), 'https://wa.me/905350000000');
  assert.equal(sourceFromWhatsApp(text).source, 'Instagram Reklam');
  assert.equal(sourceFromWhatsApp('selam', { ctwaContext: { sourceUrl: 'https://www.instagram.com/p/x' } }).source, 'Instagram Reklam');
  assert.equal(sourceFromWhatsApp('selam', {}), null);
});

test('Rezervasyon telefonla kaynağa bağlanır', () => {
  const leads = [{ status: '905391112233', created_at: '2026-12-20T10:00:00Z', details: { source: 'Instagram Reklam' } }];
  const res = [
    { id: 1, notes: '', created_at: '2026-12-21T10:00:00Z', reservation_guests: [{ phone: '0539 111 22 33' }] },
    { id: 2, notes: 'Tel: 5391112233 • x', created_at: '2026-12-10T10:00:00Z' }, // önce rezervasyon, sonra mesaj
    { id: 3, notes: '📣 Kaynak: Google Reklam • Oda 2', created_at: '2026-12-10T10:00:00Z' },
    { id: 4, notes: '', created_at: '2026-12-21T10:00:00Z' },
  ];
  assert.deepEqual(attributeReservations(res, leads).map((x) => [x.r.id, x.source, x.via]), [[1, 'Instagram Reklam', 'WhatsApp'], [3, 'Google Reklam', 'site']]);
});
