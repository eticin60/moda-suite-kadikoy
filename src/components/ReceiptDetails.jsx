import React, { useCallback, useEffect, useState } from 'react';

// Dekontta yazanların kısa özeti: hangi hesabımıza yatmış, kim göndermiş, ne kadar, ne zaman.
// Bekleyen dekontta kendiliğinden okunur; sonuç sunucuda saklandığı için ikinci açılışta kredi harcanmaz.
export const VERDICT = {
  ok: ['✅ Hepsi uyuyor', 'Bankada parayı görünce onaylayın.', 'border-emerald-400/50 bg-emerald-500/10 text-emerald-100'],
  check: ['🔎 Bir noktaya bakın', 'Uyuşmayan yok ama emin olunamayan bilgi var.', 'border-amber-400/50 bg-amber-500/10 text-amber-100'],
  bad: ['⛔ Uyuşmuyor', 'Aşağıdaki kırmızı satırlar çözülmeden onaylamayın.', 'border-rose-400/60 bg-rose-500/15 text-rose-100'],
};

export default function ReceiptDetails({ noticeId, apiAuth, auto = false, onResult }) {
  const [s, setS] = useState({});
  const read = useCallback(async (force) => {
    setS({ busy: true });
    try {
      const { headers = { 'Content-Type': 'application/json' }, creds = {} } = apiAuth ? await apiAuth() : {};
      const r = await fetch(window.location.hostname.includes('vercel.app') ? '/api/ai-parse' : 'https://panel.modasuitehotel.com/api/ai-parse', {
        method: 'POST', headers, body: JSON.stringify({ ...creds, mode: 'receipt_check', notice_id: noticeId, force }),
      });
      const j = await r.json().catch(() => ({}));
      const good = r.ok && !j.error;
      setS(good ? { data: j } : { error: j.error || 'Dekont okunamadı.' });
      if (good) onResult?.(noticeId, j);
    } catch { setS({ error: 'Dekont okunamadı, bağlantıyı kontrol edin.' }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeId]);
  useEffect(() => { if (auto) void read(false); }, [auto, read]);

  if (s.busy) return <p role="status" className="text-amber-200">Dekont okunuyor…</p>;
  const btn = <button type="button" onClick={() => read(Boolean(s.data || s.error))} className="min-h-[40px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 font-semibold">{s.data || s.error ? 'Yeniden oku' : 'Dekontu oku'}</button>;
  if (s.error) return <div className="flex flex-wrap items-center gap-2"><span role="alert" className="text-rose-300">{s.error}</span>{btn}</div>;
  if (!s.data) return btn;
  const { rows = [], warnings = [], checks = [], verdict, account } = s.data;
  const v = VERDICT[verdict];
  return (
    <div className={`rounded-xl border p-2.5 space-y-1.5 bg-black/35 ${verdict === 'ok' ? 'border-emerald-400/40' : verdict === 'check' ? 'border-amber-400/40' : 'border-rose-400/50'}`}>
      {v && <div className={`rounded-lg border px-2.5 py-2 ${v[2]}`}><b className="block text-[13px]">{v[0]}</b><span className="text-[12px]">{v[1]}</span></div>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
        {rows.map(([k, v]) => (
          <React.Fragment key={k}>
            <dt className="text-gray-400">{k}</dt>
            <dd className={`min-w-0 break-words ${k === 'Yatan hesap' ? `font-bold ${account?.ok ? 'text-emerald-200' : 'text-rose-200'}` : 'text-gray-100'}`}>{v}</dd>
          </React.Fragment>
        ))}
      </dl>
      {checks.length > 0 ? (
        <ul className="space-y-1 border-t border-white/10 pt-1.5 text-[12px]">
          {checks.map((c) => (
            <li key={c.label} className={`flex gap-2 ${c.ok === false ? 'font-semibold text-rose-200' : c.ok === null ? 'text-amber-200' : 'text-gray-200'}`}>
              <span aria-hidden="true">{c.ok === false ? '✕' : c.ok === null ? '?' : '✓'}</span>
              <span className="min-w-0 break-words"><span className="sr-only">{c.ok === false ? 'Uyuşmuyor: ' : c.ok === null ? 'Kontrol edin: ' : 'Uyuyor: '}</span><b>{c.label}:</b> {c.text}</span>
            </li>
          ))}
        </ul>
      ) : warnings.map((w) => <p key={w} className="text-rose-200 text-[12px]">⚠️ {w}</p>)}
      <p className="text-[11px] text-gray-400">Dekont sahte olabilir; sistem bunu anlayamaz. Son kontrol her zaman bankadaki para.</p>
    </div>
  );
}
