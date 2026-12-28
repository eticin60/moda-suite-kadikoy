// Yapay zeka kredisi / kotası takibi: bitmeden haber verir. Salt okunur; anahtar değerleri hiçbir yere yazılmaz.
//
// - Vercel AI Gateway: Fikret, müşteri asistanı ve paneldeki yapay zeka buradan çalışır. Kredi (USD) biterse hepsi durur.
// - ElevenLabs: Fikret'in sesli mesajları (dinleme + konuşma). Karakter kotası biterse yalnız ses durur, yazı çalışır.

const get = async (url, headers) => {
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  } catch (e) { return { status: 0, json: {}, error: String(e?.message || e).slice(0, 120) }; }
};

export async function readAiQuota({ gatewayKey, elevenKey }) {
  const out = {};
  if (gatewayKey) {
    const { status, json } = await get('https://ai-gateway.vercel.sh/v1/credits', { Authorization: `Bearer ${gatewayKey}` });
    const balance = Number(json.balance); const used = Number(json.total_used);
    out.gateway = status === 200 && Number.isFinite(balance) ? { balance, used: Number.isFinite(used) ? used : null } : { error: `HTTP ${status}` };
  }
  if (elevenKey) {
    const { status, json } = await get('https://api.elevenlabs.io/v1/user/subscription', { 'xi-api-key': elevenKey });
    const limit = Number(json.character_limit); const used = Number(json.character_count);
    out.eleven = status === 200 && limit > 0
      ? { used, limit, left: Math.max(0, limit - used), resetAt: json.next_character_count_reset_unix ? new Date(json.next_character_count_reset_unix * 1000).toISOString() : null, tier: json.tier || null }
      : { error: `HTTP ${status}` };
  }
  return out;
}

// Son ölçümlere bakıp "bu hızla kaç gün yeter" hesabı. samples: [{ at: ms, used: usd }]
export function daysLeft(balance, samples, nowMs = Date.now()) {
  const s = (samples || []).filter((x) => Number.isFinite(x.used) && nowMs - x.at <= 7 * 86400000).sort((a, b) => a.at - b.at);
  if (s.length < 2) return null;
  const days = (s.at(-1).at - s[0].at) / 86400000;
  const spent = s.at(-1).used - s[0].used;
  if (days < 0.5 || spent <= 0) return null;
  return balance / (spent / days);
}

// Uyarı seviyesi: 'bitti' | 'kritik' | 'az' | null
export function gatewayLevel(balance, days = null) {
  if (balance <= 0.05) return 'bitti';
  if (balance < 1 || (days !== null && days < 2)) return 'kritik';
  if (balance < 2.5 || (days !== null && days < 5)) return 'az';
  return null;
}
export function elevenLevel(q) {
  if (!q || q.error || !q.limit) return null;
  const p = q.left / q.limit;
  return p <= 0.01 ? 'bitti' : p < 0.05 ? 'kritik' : p < 0.15 ? 'az' : null;
}

export function quotaMessage(q, days = null) {
  const lines = [];
  const g = q.gateway; const e = q.eleven;
  if (g && !g.error) {
    const lvl = gatewayLevel(g.balance, days);
    if (lvl) lines.push(
      `${lvl === 'az' ? '🟡' : '🔴'} *Yapay zeka kredisi ${lvl === 'bitti' ? 'BİTTİ' : 'azaldı'}*: $${g.balance.toFixed(2)} kaldı${days !== null ? ` (bu hızla ~${Math.max(0, Math.floor(days))} gün)` : ''}.`,
      'Biterse Fikret hem misafire hem ekibe cevap veremez. Yükleme: vercel.com → AI Gateway → Credits.',
    );
  }
  const el = elevenLevel(e);
  if (el) lines.push(`${el === 'az' ? '🟡' : '🔴'} *Ses kotası (ElevenLabs)*: ${e.left.toLocaleString('tr-TR')} karakter kaldı${e.resetAt ? `, ${e.resetAt.slice(8, 10)}.${e.resetAt.slice(5, 7)} tarihinde yenilenir` : ''}. Biterse Fikret yazıyla devam eder.`);
  return lines.join('\n');
}

// node --env-file=.env.local scripts/lib/aiQuota.mjs → o anki durum
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const q = await readAiQuota({ gatewayKey: process.env.VERCEL_AI_GATEWAY_API_KEY, elevenKey: process.env.ELEVENLABS_API_KEY });
  console.log(JSON.stringify(q, null, 1));
}
