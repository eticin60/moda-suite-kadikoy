import test from 'node:test';
import assert from 'node:assert/strict';
import { createStaffShift, worksOn } from '../scripts/lib/staffShift.mjs';

test('Haftalık izin: Özlem pazartesi, Kirve çarşamba', () => {
  assert.equal(worksOn('Özlem', '2026-12-28'), false); // Pazartesi
  assert.equal(worksOn('Özlem', '2026-12-29'), true);
  assert.equal(worksOn('Kirve', '2026-12-30'), false); // Çarşamba
  assert.equal(worksOn('Kirve', '2026-12-28'), true);
  assert.equal(worksOn('Onurcan', '2026-12-28'), true);
});

test('Tek günlük değişiklik izin gününden önce gelir', async () => {
  const rows = [
    { status: 'Özlem|2026-12-28', details: { works: true } },
    { status: 'Özlem|2026-12-29', details: { works: true } },
    { status: 'Özlem|2026-12-29', details: { works: false } }, // son kayıt geçerli
  ];
  const s = createStaffShift({ sbGet: async () => rows, logAutomation: async () => {} });
  await s.refresh();
  assert.equal(s.works('Özlem', '2026-12-28'), true);
  assert.equal(s.works('Özlem', '2026-12-29'), false);
  assert.equal(s.receptionOnDuty(new Date('2026-12-28T08:00:00Z')), true); // 11:00
  assert.equal(s.receptionOnDuty(new Date('2026-12-28T15:30:00Z')), false); // 18:30
  assert.equal(s.receptionOnDuty(new Date('2027-01-04T08:00:00Z')), false); // sonraki pazartesi izinli
});

test('Liste okunamazsa bot durmaz, haftalık izin geçerli kalır', async () => {
  const s = createStaffShift({ sbGet: async () => { throw new Error('ağ yok'); }, logAutomation: async () => {} });
  await s.refresh();
  assert.equal(s.works('Özlem', '2027-01-04'), false);
});
