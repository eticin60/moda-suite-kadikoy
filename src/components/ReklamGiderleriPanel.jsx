import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { parseTutar } from '../lib/kasaMath';
import { AD_PLATFORM, adPlatformOf } from '../lib/reklamMakbuz';
import { METHOD_OF, accountOfLedger, ACCOUNTS, splitNote } from './KasaHesaplarPanel';

// Reklam giderleri: Google Ads ve Instagram/Meta ödeme makbuzu mailinden kendiliğinden gelir (api/gmail-import.js).
// Otomatik gelmeyen reklam harcaması (TikTok, broşür vb.) buradan elle eklenir.
const TABS = [['all', 'Hepsi'], ['google', AD_PLATFORM.google], ['meta', AD_PLATFORM.meta], ['diger', 'Diğer']];
const money = (n) => `₺${Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const today = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
const fmt = (d) => String(d || '').split('-').reverse().join('.');
const accLabel = (l) => ACCOUNTS.find((a) => a.key === accountOfLedger(l))?.label || '';
const input = 'w-full min-h-[44px] rounded-lg bg-black/40 border border-white/15 px-2.5 py-2 text-white text-base sm:text-sm';

export default function ReklamGiderleriPanel({ setStatusMsg, recordStaffAction, onReload }) {
  const [rows, setRows] = useState(null);
  const [tab, setTab] = useState('all');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('finance_ledger').select('*').eq('category', 'reklam').order('entry_date', { ascending: false }).order('created_at', { ascending: false }).limit(1000);
    if (error) setStatusMsg?.(`⚠️ Reklam giderleri yüklenemedi: ${error.message}`);
    setRows((old) => (error ? old || [] : data || []));
  // setStatusMsg her çizimde yeni olabilir
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => (rows || []).filter((r) => tab === 'all' || adPlatformOf(r) === tab), [rows, tab]);
  const sum = (from) => shown.filter((r) => r.entry_date >= from).reduce((t, r) => t + Number(r.amount || 0), 0);
  const t = today();
  const weekAgo = new Date(Date.parse(`${t}T12:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10);
  const months = useMemo(() => {
    const m = {};
    shown.forEach((r) => { const k = String(r.entry_date).slice(0, 7); m[k] = (m[k] || 0) + Number(r.amount || 0); });
    return Object.entries(m).sort().reverse();
  }, [shown]);

  const save = async () => {
    const amount = parseTutar(form.amount);
    if (!(amount > 0)) { setStatusMsg?.('Tutar girin.'); return; }
    setBusy(true);
    const name = AD_PLATFORM[form.platform] || 'Diğer';
    const { error } = await supabase.from('finance_ledger').insert({
      entry_date: form.date || t, entry_type: 'gider', category: 'reklam', amount, payment_method: METHOD_OF[form.account],
      description: `${name} reklam ödemesi • elle girildi${form.note?.trim() ? ` 📝 ${form.note.trim()}` : ''}`,
    });
    setBusy(false);
    if (error) { setStatusMsg?.(`❌ Kaydedilmedi: ${error.message}`); return; }
    void recordStaffAction?.('KASA_HAREKET', 'Reklam gideri', `${name} • ${money(amount)}`);
    setStatusMsg?.(`✅ Reklam gideri kaydedildi: ${money(amount)}`);
    setForm(null);
    await load();
    onReload?.();
  };

  return (
    <section className="rounded-3xl bg-[#13244a] border border-amber-400/30 p-3 sm:p-5 space-y-3 text-sm">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif text-lg sm:text-xl font-bold text-white">📣 Reklam giderleri</h2>
        <button type="button" onClick={() => setForm(form ? null : { date: t, platform: 'meta', account: 'onur', amount: '', note: '' })} className="min-h-[44px] px-3 rounded-xl bg-rose-500 text-white text-[12.5px] font-bold">➖ Reklam gideri ekle</button>
      </header>
      <div className="flex gap-1.5 overflow-x-auto" role="tablist" aria-label="Reklam platformu">
        {TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-[44px] shrink-0 px-3 rounded-xl text-[12.5px] font-bold ${tab === k ? 'bg-amber-400 text-black' : 'bg-white/10 text-white'}`}>{l}</button>)}
      </div>
      {form && (
        <div className="rounded-2xl bg-black/40 border border-white/20 p-3 space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-gray-300">
            <label className="space-y-1"><span>Tarih</span><input type="date" className={input} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
            <label className="space-y-1"><span>Tutar</span><input inputMode="decimal" className={input} value={form.amount} placeholder="0" onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
            <label className="space-y-1"><span>Nereye</span><select className={input} value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>{TABS.slice(1).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="space-y-1"><span>Hangi hesaptan çıktı</span><select className={input} value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })}>{ACCOUNTS.filter((a) => METHOD_OF[a.key] && a.cur === 'TRY').map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
            <label className="space-y-1 col-span-2 sm:col-span-4"><span>Dip not</span><input className={input} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setForm(null)} className="min-h-[44px] px-3 rounded-lg bg-white/10 text-white text-xs">Vazgeç</button>
            <button type="button" disabled={busy} onClick={save} className="min-h-[44px] px-4 rounded-lg bg-emerald-500 text-black font-bold text-xs disabled:opacity-50">Kaydet</button>
          </div>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2">
        {[['Bugün', sum(t)], ['Son 7 gün', sum(weekAgo)], ['Bu ay', sum(`${t.slice(0, 7)}-01`)]].map(([l, v]) => (
          <div key={l} className="rounded-2xl bg-black/25 border border-white/10 px-2.5 py-2"><div className="text-[11px] text-gray-300">{l}</div><div className="font-bold text-white tabular-nums text-[13px] sm:text-lg">{money(v)}</div></div>
        ))}
      </div>
      {months.length > 1 && <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-gray-300">{months.map(([m, v]) => <span key={m}>{m.split('-').reverse().join('.')}: <b className="text-white tabular-nums">{money(v)}</b></span>)}</div>}
      <ul className="rounded-2xl bg-black/25 border border-white/10 divide-y divide-white/5">
        {rows === null && <li className="px-3 py-4 text-gray-300">Yükleniyor…</li>}
        {rows !== null && !shown.length && <li className="px-3 py-4 text-gray-300">Henüz kayıt yok.</li>}
        {shown.map((r) => { const [text, note] = splitNote(r.description); return (
          <li key={r.id} className="px-3 py-2 flex items-start justify-between gap-3">
            <div className="min-w-0 text-[12.5px]"><div className="text-gray-100 break-words">{text}</div><div className="text-[11px] text-gray-400">{fmt(r.entry_date)} • {accLabel(r)}</div>{note && <div className="text-[11.5px] text-amber-200 break-words">📝 {note}</div>}</div>
            <div className="shrink-0 font-bold text-rose-300 tabular-nums">−{money(r.amount)}</div>
          </li>
        ); })}
      </ul>
      <p className="text-[11.5px] text-gray-400">Google Ads ve Instagram ödemeleri, karttan çekilince gelen makbuz mailinden yazılır. 16 Aralık öncesi reklamlar “1–15 Aralık toplu gider” satırının içinde sayılır.</p>
    </section>
  );
}
