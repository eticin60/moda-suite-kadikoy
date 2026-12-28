import React, { useCallback, useEffect, useState } from 'react';

// Dekontta yazanların kısa özeti: hangi hesabımıza yatmış, kim göndermiş, ne kadar, ne zaman.
// Bekleyen dekontta kendiliğinden okunur; sonuç sunucuda saklandığı için ikinci açılışta kredi harcanmaz.
export default function ReceiptDetails({ noticeId, apiAuth, auto = false }) {
  const [s, setS] = useState({});
  const read = useCallback(async (force) => {
    setS({ busy: true });
    try {
      const { headers = { 'Content-Type': 'application/json' }, creds = {} } = apiAuth ? await apiAuth() : {};
      const r = await fetch(window.location.hostname.includes('vercel.app') ? '/api/ai-parse' : 'https://panel.modasuitehotel.com/api/ai-parse', {
        method: 'POST', headers, body: JSON.stringify({ ...creds, mode: 'receipt_check', notice_id: noticeId, force }),
      });
      const j = await r.json().catch(() => ({}));
      setS(r.ok && !j.error ? { data: j } : { error: j.error || 'Dekont okunamadı.' });
    } catch { setS({ error: 'Dekont okunamadı, bağlantıyı kontrol edin.' }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeId]);
  useEffect(() => { if (auto) void read(false); }, [auto, read]);

  if (s.busy) return <p role="status" className="text-amber-200">Dekont okunuyor…</p>;
  const btn = <button type="button" onClick={() => read(Boolean(s.data || s.error))} className="min-h-[40px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 font-semibold">{s.data || s.error ? 'Yeniden oku' : 'Dekontu oku'}</button>;
  if (s.error) return <div className="flex flex-wrap items-center gap-2"><span role="alert" className="text-rose-300">{s.error}</span>{btn}</div>;
  if (!s.data) return btn;
  const { rows = [], warnings = [], account } = s.data;
  return (
    <div className={`rounded-xl border p-2.5 space-y-1.5 bg-black/35 ${account?.ok ? 'border-emerald-400/40' : 'border-rose-400/50'}`}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
        {rows.map(([k, v]) => (
          <React.Fragment key={k}>
            <dt className="text-gray-400">{k}</dt>
            <dd className={`min-w-0 break-words ${k === 'Yatan hesap' ? `font-bold ${account?.ok ? 'text-emerald-200' : 'text-rose-200'}` : 'text-gray-100'}`}>{v}</dd>
          </React.Fragment>
        ))}
      </dl>
      {warnings.map((w) => <p key={w} className="text-rose-200 text-[12px]">⚠️ {w}</p>)}
      <p className="text-[11px] text-gray-400">Yapay zekâ dekonttan okudu. Paranın geldiğini bankadan kontrol edin.</p>
    </div>
  );
}
