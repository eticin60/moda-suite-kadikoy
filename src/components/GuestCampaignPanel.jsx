import React, { useEffect, useState } from 'react';

// Site ziyaretçilerine görselli kampanya / kutlama bildirimi (yalnız patron). Sadece sitede izin verenlere gider.
const API = 'https://panel.modasuitehotel.com/api/push-notify';
const SITE = 'https://www.modasuitehotel.com';
const IMAGES = [
  ['', 'Görselsiz'], ['/assets/yilbasi/bildirim-2027.jpg', 'Yılbaşı 2027'], ['/assets/yilbasi/afis/26.webp', 'Oda 2, şömine'],
  ['/assets/yilbasi/afis/25.webp', 'Oda 10, jakuzi'], ['/assets/yilbasi/afis/27.webp', 'Arka Bahçe'], ['/og-preview.jpg', 'Otel'],
];
const LINKS = [['/', 'Ana sayfa'], ['/#suitler', 'Odalar'], ['/#arkabahce', 'Arka Bahçe']];
const input = 'w-full min-h-[44px] rounded-lg bg-black/40 border border-white/15 px-2.5 py-2 text-white text-base sm:text-sm';

export default function GuestCampaignPanel({ apiAuth, setStatusMsg, recordStaffAction }) {
  const [stats, setStats] = useState(null);
  const [f, setF] = useState({ title: '', body: '', image: '', url: '/', lang: '' });
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const call = async (body) => {
    const { headers, creds } = await apiAuth();
    const r = await fetch(API, { method: 'POST', headers, body: JSON.stringify({ ...body, ...creds }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  };
  const load = () => call({ action: 'guest_stats' }).then(setStats).catch((e) => setStats({ error: e.message }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);
  const send = async () => {
    setBusy(true);
    try {
      const r = await call({ action: 'guest_campaign', ...f });
      setStatusMsg?.(`✅ Bildirim ${r.sent} cihaza gitti.`);
      void recordStaffAction?.('MISAFIR_BILDIRIM', f.title, `${r.sent} cihaz • ${f.body}`.slice(0, 200));
      setF({ title: '', body: '', image: '', url: '/', lang: '' });
      void load();
    } catch (e) { setStatusMsg?.(`❌ Gönderilmedi: ${e.message}`); } finally { setBusy(false); setAsk(false); }
  };
  const ready = f.title.trim().length >= 3 && f.body.trim().length >= 3;
  return (
    <section className="rounded-3xl bg-[#13244a] border border-amber-400/30 p-3 sm:p-5 space-y-3 text-sm">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-serif text-lg sm:text-xl font-bold text-white">🔔 Kampanya bildirimi</h2>
        <span className="text-[12px] text-gray-300">{stats?.error ? `Sayı alınamadı: ${stats.error}` : stats ? <>İzin veren cihaz: <b className="text-white">{stats.total}</b></> : 'Yükleniyor…'}</span>
      </header>
      <div className="grid gap-3 md:grid-cols-[1fr_320px]">
        <div className="space-y-2 text-[11px] text-gray-300">
          <label className="block space-y-1"><span>Başlık ({f.title.length}/60)</span><input className={input} maxLength={60} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="ör. Hafta içi iki gece" /></label>
          <label className="block space-y-1"><span>Metin ({f.body.length}/180)</span><textarea rows={3} className={input} maxLength={180} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="space-y-1"><span>Görsel</span><select className={input} value={f.image} onChange={(e) => setF({ ...f, image: e.target.value })}>{IMAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="space-y-1"><span>Dokununca açılsın</span><select className={input} value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })}>{LINKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="space-y-1"><span>Kime</span><select className={input} value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })}><option value="">Herkese</option><option value="tr">Türkçe gezenler</option><option value="en">İngilizce gezenler</option><option value="ru">Rusça gezenler</option><option value="de">Almanca gezenler</option></select></label>
          </div>
        </div>
        <div aria-label="Önizleme" className="self-start overflow-hidden rounded-2xl bg-[#f3f4f6] text-stone-900">
          <div className="flex gap-2.5 p-3"><img src="/app-icon-192.png" alt="" className="h-9 w-9 rounded-lg" /><div className="min-w-0"><b className="block break-words text-[13px]">{f.title || 'Başlık'}</b><span className="block break-words text-[12.5px]">{f.body || 'Metin burada görünür.'}</span></div></div>
          {f.image && <img src={`${SITE}${f.image}`} alt="" className="h-40 w-full object-cover" />}
        </div>
      </div>
      {ask ? (
        <div className="rounded-xl border border-amber-400/50 bg-black/30 p-3 space-y-2">
          <p className="text-[13px] text-white">Bu bildirim {f.lang ? 'seçtiğiniz dilde gezen' : 'izin veren bütün'} cihazlara hemen gidecek. Geri alınamaz.</p>
          <div className="flex gap-2"><button type="button" disabled={busy} onClick={send} className="min-h-[44px] rounded-lg bg-emerald-500 px-4 font-bold text-black disabled:opacity-50">{busy ? 'Gönderiliyor…' : 'Gönder'}</button><button type="button" onClick={() => setAsk(false)} className="min-h-[44px] rounded-lg bg-white/10 px-3 text-white">Vazgeç</button></div>
        </div>
      ) : <button type="button" disabled={!ready || !stats?.total} onClick={() => setAsk(true)} className="min-h-[44px] rounded-xl bg-amber-400 px-4 font-bold text-black disabled:opacity-50">Bildirimi gönder</button>}
      {stats?.last?.length > 0 && <ul className="divide-y divide-white/5 rounded-2xl border border-white/10 bg-black/25 text-[12px]">{stats.last.map((x) => <li key={x.created_at} className="px-3 py-2 text-gray-200"><b>{x.details?.title}</b> • {x.details?.sent ?? 0} cihaz • {new Date(x.created_at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</li>)}</ul>}
      <p className="text-[11.5px] text-gray-400">Yılbaşı gecesi 00.00 kutlaması kendiliğinden gider; buradan ayrıca göndermeyin. iPhone'da bildirim, ancak site ana ekrana eklenince ve görselsiz gelir.</p>
    </section>
  );
}
