import test from 'node:test';
import assert from 'node:assert/strict';
const { dueReminders, istanbulClock, reminderMessage } = await import(new URL('../scripts/lib/opsReminders.mjs', import.meta.url).href);

const at = (hm, day = '2026-12-28') => new Date(`${day}T${hm}:00+03:00`);
const rez = (o = {}) => ({ id: 'a', status: 'confirmed', check_in: '2026-12-28', check_out: '2026-12-29', check_in_time: '15:00', check_out_time: '11:00', remaining_balance: 0, currency: 'TRY', reservation_code: 'MS-1', rooms: { room_number: '8', housekeeping_status: 'clean' }, reservation_guests: [{ full_name: 'Laura V', id_number: '' }], ...o });
const keys = (r, hm, o = {}) => dueReminders({ reservations: [r], at: at(hm), ...o }).map((x) => x.key.split(':')[0]);

test('saat İstanbul saatidir', () => assert.deepEqual(istanbulClock(new Date('2026-12-28T22:30:00Z')), { day: '2026-12-29', min: 90 }));

test('yaklaşan giriş: temiz odada 1 saat, kirli odada 2,5 saat önce', () => {
  assert.deepEqual(keys(rez(), '13:55'), []); assert.deepEqual(keys(rez(), '14:00'), ['giris']);
  const dirty = rez({ rooms: { room_number: '8', housekeeping_status: 'dirty' }, remaining_balance: 3000 });
  assert.deepEqual(keys(dirty, '12:29'), []); assert.deepEqual(keys(dirty, '12:30'), ['giris']); assert.deepEqual(keys(dirty, '14:35'), ['giris', 'kirli']);
  const t = dueReminders({ reservations: [dirty], at: at('12:30') })[0].text;
  assert.match(t, /15:00 giriş: \*Oda 8\* — Laura V/); assert.match(t, /TEMİZ DEĞİL/); assert.match(t, /₺3\.000/); assert.match(t, /Kimlik alınacak/);
});

test('gelmeyen misafir bir kez; giriş yapılınca susar; gece sessiz', () => {
  assert.deepEqual(keys(rez(), '16:30'), ['gelmedi']); assert.deepEqual(keys(rez({ status: 'checked_in' }), '16:30'), []);
  assert.deepEqual(keys(rez(), '16:30', { sent: new Set(['gelmedi:a:2026-12-28']) }), []);
  assert.deepEqual(keys(rez(), '22:30'), []); assert.deepEqual(keys(rez({ check_in_time: '08:00' }), '08:30'), []);
});

test('geciken çıkış: içerideki kayıt ve giriş yapılmamış uzatma kaydı', () => {
  const out = rez({ status: 'checked_in', check_in: '2026-12-26', check_out: '2026-12-28' });
  assert.deepEqual(keys(out, '11:29'), []); assert.deepEqual(keys(out, '11:30'), ['cikis']);
  assert.deepEqual(keys({ ...out, status: 'confirmed' }, '11:30'), ['cikis']);
  assert.deepEqual(keys({ ...out, late_checkout_at: '14:00' }, '12:00'), []); assert.deepEqual(keys({ ...out, late_checkout_at: '14:00' }, '14:30'), ['cikis']);
  assert.deepEqual(keys({ ...out, check_out: '2026-12-27' }, '09:05'), ['cikis']);
});

test('tahsil edilmemiş borç: bir gün önce 17:00 ve çıkış sabahı; döviz doğru', () => {
  const hu = rez({ status: 'checked_in', check_in: '2026-12-26', check_out: '2026-12-29', remaining_balance: 350.95, currency: 'EUR' });
  assert.deepEqual(keys(hu, '16:59'), []); const l = dueReminders({ reservations: [hu], at: at('17:00') });
  assert.equal(l[0].level, 'owner'); assert.match(l[0].text, /€350,95/);
  assert.deepEqual(dueReminders({ reservations: [hu], at: at('09:10', '2026-12-29') }).map((x) => x.key.split(':')[0]), ['borc0']);
});

test('bekleyen dekont 2 saat sonra, günde bir kez', () => {
  const n = { id: 'n1', created_at: '2026-12-28T09:00:00+03:00', full_name: 'Ali', amount: 6750, reservation_code: 'WEB-1' };
  assert.equal(dueReminders({ notices: [n], at: at('10:59') }).length, 0);
  const l = dueReminders({ notices: [n], at: at('11:00') }); assert.match(reminderMessage(l), /Hatırlatma[\s\S]*₺6\.750 · WEB-1/);
  assert.equal(dueReminders({ notices: [n], at: at('15:00'), sent: new Set(l.map((x) => x.key)) }).length, 0);
});
