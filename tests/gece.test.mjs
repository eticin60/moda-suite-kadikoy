import test from 'node:test';
import assert from 'node:assert/strict';
const { createNightPresence, nightClock, parsePresence } = await import(new URL('../scripts/lib/nightPresence.mjs', import.meta.url).href);

function make(start) {
  let t = new Date(`${start}:00+03:00`); const logs = [];
  const p = createNightPresence({
    now: () => t,
    logAutomation: async (job_name, status, details) => { logs.push({ job_name, status, details, created_at: t.toISOString() }); },
    sbGet: async (path) => {
      const job = /job_name=eq\.(\w+)/.exec(path)[1]; const st = /status=eq\.([\d-]+)/.exec(path)[1];
      const rows = logs.filter((l) => l.job_name === job && l.status === st);
      return path.includes('order=created_at.desc') ? rows.reverse().slice(0, 1) : rows;
    },
  });
  return { p, logs, to: (s) => { t = new Date(`${s}:00+03:00`); } };
}

test('gece yarısından sonrası önceki akşama aittir', () => {
  assert.equal(nightClock(new Date('2026-12-29T01:00:00+03:00')).night, '2026-12-28');
  assert.equal(nightClock(new Date('2026-12-29T08:00:00+03:00')).night, '2026-12-29');
});

test('cevaplar doğru anlaşılır; başkasından söz eden mesaj karışmaz', () => {
  for (const s of ['Çıktım', 'çıktım ablacım iyi geceler', 'eve geçtim', 'evdeyim', 'otelde değilim', 'ben çıkıyorum']) assert.equal(parsePresence(s), 'away', s);
  for (const s of ['oteldeyim', 'Buradayım', 'burdayım daha', 'daha çıkmadım', 'bu gece kalıyorum']) assert.equal(parsePresence(s), 'here', s);
  for (const s of ['oda 5 çıktı', 'misafir çıktı mı', 'evet', 'hayır', 'müşteri oda 3 ten çıkıyorum dedi parasını aldım sonra yazarım']) assert.equal(parsePresence(s), null, s);
  assert.equal(parsePresence('evet', true), 'here'); assert.equal(parsePresence('Hayır', true), 'away');
});

test('23:00te bir kez sorar; çıktıysa sabaha kadar sessiz, sabah özet', async () => {
  const { p, to } = make('2026-12-28T22:59');
  assert.equal(await p.askDue(), false); to('2026-12-28T23:01');
  assert.equal(await p.askDue(), true); assert.equal(await p.askDue(), false);
  assert.equal(p.quiet(), false); // cevap beklenirken henüz sessiz değil
  assert.match(await p.onMessage('çıktım'), /iyi geceler/);
  assert.equal(p.quiet(), true); assert.equal(p.shouldHold(), false); // az önce kendisi yazdı
  to('2026-12-29T02:00'); await p.refresh(); assert.equal(p.shouldHold(), true);
  await p.hold('🔔 *Misafir isteği* — Fikret\nAli:\n“havlu”'); assert.match(p.describe(), /otomatik bildirim gitmiyor/);
  to('2026-12-29T08:00'); assert.equal(p.quiet(), false);
  const d = await p.digest(); assert.match(d, /1 bildirim/); assert.match(d, /02:00 🔔 Misafir isteği — Fikret · Ali: · “havlu”/);
  assert.equal(await p.digest(), null);
});

test('oteldeyse bildirim gece boyu gider; dönünce açılır', async () => {
  const { p, to } = make('2026-12-28T20:00');
  await p.onMessage('çıkıyorum'); to('2026-12-28T23:05'); assert.equal(await p.askDue(), false); assert.equal(p.shouldHold(), true);
  assert.match(await p.onMessage('oteldeyim'), /kolay gelsin/); to('2026-12-29T03:00'); await p.refresh(); assert.equal(p.quiet(), false);
});

test('cevap yoksa gece yarısından sonra sessiz; gündüz yazılan "çıktım" etkilemez', async () => {
  const { p, to } = make('2026-12-28T23:10'); await p.askDue();
  to('2026-12-28T23:55'); assert.equal(p.quiet(), false); to('2026-12-29T00:05'); assert.equal(p.quiet(), true);
  to('2026-12-29T12:00'); assert.equal(await p.onMessage('çıktım'), null); assert.equal(p.quiet(), false);
});

test('onay bekleyen iş varken "evet" gece cevabı sayılmaz', async () => {
  const { p } = make('2026-12-28T23:10'); await p.askDue();
  assert.equal(await p.onMessage('evet', { pendingApproval: true }), null); assert.match(await p.onMessage('evet'), /kolay gelsin/);
});
