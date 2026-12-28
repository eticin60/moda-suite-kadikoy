import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRequest, embeddedNames } from '../api/_lib/portalRest.js';

const ok = (...a) => assert.equal(checkRequest(...a).ok, true, JSON.stringify(a));
const no = (...a) => assert.notEqual(checkRequest(...a).ok, true, JSON.stringify(a));

test('patron kasayı okur ve yazar; resepsiyon kasayı okuyamaz', () => {
  ok('patron', 'GET', '/rest/v1/finance_ledger?select=*');
  ok('developer', 'GET', '/rest/v1/kasa_hareket?select=*');
  no('reception', 'GET', '/rest/v1/finance_ledger?select=*');
  no('housekeeping', 'GET', '/rest/v1/reservations?select=*');
  ok('reception', 'POST', '/rest/v1/finance_ledger', { entry_type: 'gelir', amount: 10 });
  no('reception', 'POST', '/rest/v1/finance_ledger', { entry_type: 'gider', amount: 10 });
  no('patron', 'POST', '/rest/v1/finance_ledger', { entry_type: 'gelir', amount: -5 });
});

test('personel PIN tablosu ve bilinmeyen tablolar herkese kapalı', () => {
  no('patron', 'GET', '/rest/v1/staff_members?select=*');
  no('developer', 'PATCH', '/rest/v1/staff_members?id=eq.1', {});
  no('patron', 'GET', '/rest/v1/pg_catalog?select=*');
  no('patron', 'POST', '/rest/v1/rpc/portal_perform_action', {});
  no('patron', 'GET', '/auth/v1/admin/users');
  no('yok', 'GET', '/rest/v1/rooms');
});

test('gömülü ilişkiyle izinsiz tabloya sızılamaz', () => {
  no('reception', 'GET', '/rest/v1/rooms?select=*,staff_members(*)');
  no('technical', 'GET', '/rest/v1/reservations?select=*,payment_notices(*)');
  no('technical', 'GET', '/rest/v1/reservations?select=id,x:payment_notices!fk_x(*)');
  no('reception', 'GET', '/rest/v1/reservations?select=id,...ota_payouts(id)');
  no('patron', 'GET', '/rest/v1/reservations?select=%22staff_members%22(*)');
  ok('patron', 'GET', '/rest/v1/reservations?select=*,rooms(room_number),reservation_guests(*)');
  assert.deepEqual(embeddedNames('*, rooms(room_number), y:folio_order_items!a!inner(*)'), ['rooms', 'folio_order_items']);
});

test('filtresiz toplu değişiklik ve adres oyunları reddedilir', () => {
  no('patron', 'PATCH', '/rest/v1/reservations', { status: 'cancelled' });
  no('patron', 'PATCH', '/rest/v1/reservations?status=eq.confirmed', { status: 'cancelled' });
  no('patron', 'DELETE', '/rest/v1/finance_ledger?id=gt.0');
  ok('patron', 'DELETE', '/rest/v1/finance_ledger?id=eq.abc');
  no('patron', 'DELETE', '/rest/v1/reservations?id=eq.abc');
  no('patron', 'GET', '//evil.com/rest/v1/rooms');
  no('patron', 'GET', '/rest/v1/../auth/v1/admin/users');
  no('patron', 'GET', '/rest/v1/rooms/../staff_members');
});

test('resepsiyon günlüklerden yalnız kuponları görür', () => {
  ok('reception', 'GET', '/rest/v1/automation_logs?select=id&job_name=eq.guest_coupon');
  no('reception', 'GET', '/rest/v1/automation_logs?select=*');
  no('reception', 'GET', '/rest/v1/automation_logs?select=*&job_name=eq.wa_outbox');
  no('kitchen', 'GET', '/rest/v1/automation_logs?select=*&job_name=eq.guest_coupon');
});

test('mesaj kuyruğu ve dekont', () => {
  ok('patron', 'POST', '/rest/v1/automation_logs', { job_name: 'wa_outbox' });
  no('patron', 'POST', '/rest/v1/automation_logs', { job_name: 'push_subscription' });
  assert.match(checkRequest('patron', 'GET', '/rest/v1/automation_logs?select=*').path, /not\.like\.push_/);
  ok('patron', 'POST', '/storage/v1/object/sign/payment_receipts/receipts/a-1.jpg', {});
  ok('reception', 'POST', '/storage/v1/object/sign/payment_receipts/receipts/a-1.jpg', {});
  no('technical', 'POST', '/storage/v1/object/sign/payment_receipts/receipts/a-1.jpg', {});
  ok('reception', 'GET', '/rest/v1/payment_notices?select=*,reservations(id,rooms(room_number,name))&limit=200');
  ok('reception', 'PATCH', '/rest/v1/payment_notices?id=eq.a&status=eq.pending&select=id', { status: 'approved', reviewed_at: 'x' });
  no('reception', 'PATCH', '/rest/v1/payment_notices?id=eq.a', { amount: 1 });
  no('reception', 'PATCH', '/rest/v1/payment_notices?id=eq.a', { status: 'paid' });
  no('reception', 'DELETE', '/rest/v1/payment_notices?id=eq.a');
  no('kitchen', 'GET', '/rest/v1/payment_notices?select=*');
  no('patron', 'POST', '/storage/v1/object/sign/id_documents/x.jpg', {});
});

test('Sabit ödeme tanımları korunur, yalnız POS kesinti yüzdesi yazılabilir', () => {
  const p = '/rest/v1/kasa_yukumluluk?on_conflict=key';
  const row = { key: 'pos_komisyon', active: false, monthly_amount: 2 };
  assert.equal(checkRequest('patron', 'POST', p, row).ok, true);
  assert.ok(!checkRequest('patron', 'POST', p, { ...row, key: 'kira_net' }).ok);
  assert.ok(!checkRequest('patron', 'POST', p, { ...row, monthly_amount: 60 }).ok);
  assert.ok(!checkRequest('reception', 'POST', p, row).ok);
});
