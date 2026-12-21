import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

// Kasa = paranın NEREDE durduğu. Her hareket bir hesaba yazılır:
//   finance_ledger (gelir/gider)  +  kasa_hareket (borç, borç ödeme, virman, sayım, açılış)
// Borç asla gelir değildir; virman kârı değiştirmez, yalnız parayı hesaplar arasında taşır.
// 15.12.2026 akşamı (kira ödemesi) tüm hesaplar sıfırlandı (sahibi bildirdi 21.12) → hesap bakiyeleri 16.12'den başlar.
// Daha eski hareketler silinmedi; sabit ödemeler / borçlar bölümünde ve kasa defterinde görünmeye devam eder.
const START = '2026-12-16';
const RESET_NOTE = '15 Aralık akşamı kira ödemesiyle tüm hesaplar sıfırlandı; bakiyeler 16 Aralık\'tan itibaren hesaplanır.';
const LEDGER_FROM = '2026-12-01';

export const ACCOUNTS = [
  { key: 'nakit_try', label: 'Nakit Kasa (₺)', icon: '💵', cur: 'TRY' },
  { key: 'nakit_eur', label: 'Nakit Kasa (€)', icon: '💶', cur: 'EUR' },
  { key: 'pos', label: 'POS / Kart (banka)', icon: '💳', cur: 'TRY' },
  { key: 'gulex', label: 'Gulex Şirket IBAN', icon: '🏦', cur: 'TRY', hint: 'Airbnb ödemeleri buraya yatar' },
  { key: 'nurcan', label: 'Nurcan IBAN', icon: '👤', cur: 'TRY' },
  { key: 'belirsiz', label: 'Hesabı belirtilmemiş', icon: '❓', cur: 'TRY' },
];
const ACC = Object.fromEntries(ACCOUNTS.map((a) => [a.key, a]));
const REAL_ACCOUNTS = ACCOUNTS.filter((a) => a.key !== 'belirsiz');

const ledgerCur = (l) => (/\[EUR\]/i.test(l.payment_method || '') ? 'EUR' : /\[USD\]/i.test(l.payment_method || '') ? 'USD' : 'TRY');
export function accountOfLedger(l) {
  const m = String(l.payment_method || '').toLowerCase();
  const cur = ledgerCur(l);
  if (/karma|belirsiz/.test(m)) return 'belirsiz';
  if (/airbnb|expedia|booking/.test(m)) return 'gulex';
  if (/nakit|cash/.test(m)) return cur === 'EUR' ? 'nakit_eur' : 'nakit_try';
  if (/nurcan|şahıs|sahis/.test(m)) return 'nurcan';
  if (/pos|kart|card/.test(m)) return 'pos';
  if (/gulex|şirket|sirket|iban|havale|eft/.test(m)) return 'gulex';
  return 'belirsiz';
}
const METHOD_OF = { nakit_try: 'Nakit [TRY]', nakit_eur: 'Nakit [EUR]', pos: 'POS [TRY]', gulex: 'IBAN (Gulex Şirket) [TRY]', nurcan: 'IBAN (Nurcan) [TRY]' };

const KIND_LABEL = { gelir: 'Gelir', gider: 'Gider', avans_maas: 'Maaş/Avans', borc_alindi: 'Borç alındı', borc_odeme: 'Borç ödendi', virman: 'Virman', sayim: 'Kasa sayımı', acilis: 'Açılış' };
const KIND_TONE = { gelir: 'text-emerald-300', gider: 'text-rose-300', avans_maas: 'text-rose-300', borc_alindi: 'text-sky-300', borc_odeme: 'text-amber-300', virman: 'text-violet-300', sayim: 'text-gray-300', acilis: 'text-gray-300' };

const money = (n, cur = 'TRY') => {
  const v = Math.round(Number(n || 0));
  const s = Math.abs(v).toLocaleString('tr-TR');
  const sym = cur === 'EUR' ? '€' : cur === 'USD' ? '$' : '₺';
  return `${v < 0 ? '−' : ''}${sym}${s}`;
};
const fmtDate = (d) => { const [y, m, dd] = String(d || '').split('-'); return dd ? `${dd}.${m}.${y}` : '—'; };
const todayIst = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);

const inputCls = 'w-full rounded-lg bg-black/40 border border-white/15 px-2.5 py-2 text-white text-sm';

export default function KasaHesaplarPanel({ ledger: ledgerProp = [], fxRates = {}, setStatusMsg, recordStaffAction, onReload, staffName = 'Yönetici' }) {
  const [moves, setMoves] = useState([]);
  // Kasa defterini panelin genel önbelleğine bırakmadan doğrudan DB'den çek (eski/kısmi önbellek eksik veri gösteriyordu).
  const [freshLedger, setFreshLedger] = useState(null);
  const ledger = freshLedger || ledgerProp;
  const [obligations, setObligations] = useState([]);
  const [obForm, setObForm] = useState(null);
  const [range, setRange] = useState({ from: START, to: todayIst() });
  const [accFilter, setAccFilter] = useState('all');
  const [kindFilter, setKindFilter] = useState('all');
  const [q, setQ] = useState('');
  const [form, setForm] = useState(null); // {kind,...}
  const [split, setSplit] = useState(null); // {row, parts:{acc:amount}}
  const [busy, setBusy] = useState(false);
  const eurRate = Number(fxRates.EUR || 0) || 0;

  const loadMoves = useCallback(async () => {
    // Borç listesi için tüm hareketler (15.12 öncesi borçlar da); bakiye hesabı ayrıca START'tan itibaren yapılır.
    const [mv, lg, ob] = await Promise.all([
      supabase.from('kasa_hareket').select('*').order('move_date').order('created_at'),
      supabase.from('finance_ledger').select('*').gte('entry_date', LEDGER_FROM).order('entry_date').order('created_at').range(0, 4999),
      supabase.from('kasa_yukumluluk').select('*').eq('active', true).order('sort'),
    ]);
    if (!mv.error) setMoves(mv.data || []);
    if (!lg.error && Array.isArray(lg.data)) setFreshLedger(lg.data);
    if (!ob.error) setObligations(ob.data || []);
    if (mv.error || lg.error) setStatusMsg?.(`⚠️ Kasa verisi tam yüklenemedi: ${(mv.error || lg.error).message}`);
  }, [setStatusMsg]);
  useEffect(() => { void loadMoves(); }, [loadMoves]);
  // Panelde başka yerden tahsilat/gider girilince (ledger prop değişince) burayı da tazele
  useEffect(() => { void loadMoves(); }, [ledgerProp, loadMoves]);

  // Tüm hareketleri tek listeye çevir: her satır bir hesaba +/− yazar
  const lines = useMemo(() => {
    const out = [];
    ledger.filter((l) => String(l.entry_date || '') >= START).forEach((l) => {
      const isIn = l.entry_type === 'gelir';
      out.push({
        id: `L-${l.id}`, src: 'ledger', row: l, date: l.entry_date, at: l.created_at || '', kind: l.entry_type,
        account: accountOfLedger(l), cur: ledgerCur(l), amount: Number(l.amount || 0) * (isIn ? 1 : -1),
        desc: l.description || l.category || '', category: l.category || '',
      });
    });
    moves.filter((m) => String(m.move_date || '') >= START).forEach((m) => {
      const base = { src: 'move', row: m, date: m.move_date, at: m.created_at || '', kind: m.kind, cur: m.currency || 'TRY', category: m.counterparty || '' };
      const who = m.counterparty ? `${m.counterparty} — ` : '';
      if (m.kind === 'virman') {
        out.push({ ...base, id: `M-${m.id}-o`, account: m.from_account || 'belirsiz', amount: -Number(m.amount), desc: `Virman → ${ACC[m.to_account]?.label || m.to_account}${m.note ? ` • ${m.note}` : ''}` });
        out.push({ ...base, id: `M-${m.id}-i`, account: m.to_account || 'belirsiz', amount: Number(m.amount), desc: `Virman ← ${ACC[m.from_account]?.label || m.from_account}${m.note ? ` • ${m.note}` : ''}` });
      } else if (m.kind === 'borc_odeme') {
        out.push({ ...base, id: `M-${m.id}`, account: m.from_account || 'belirsiz', amount: -Number(m.amount), desc: `${who}borç geri ödendi${m.note ? ` • ${m.note}` : ''}` });
      } else if (m.kind === 'sayim') {
        // sayım farkı: + fazla / − eksik (gerçek sayım − sistem)
        out.push({ ...base, id: `M-${m.id}`, account: m.to_account || 'nakit_try', amount: Number(m.amount) * (m.note?.startsWith('EKSİK') ? -1 : 1), desc: m.note || 'Kasa sayım farkı' });
      } else {
        out.push({ ...base, id: `M-${m.id}`, account: m.to_account || 'belirsiz', amount: Number(m.amount), desc: `${who}${m.kind === 'borc_alindi' ? 'borç alındı' : 'açılış bakiyesi'}${m.note ? ` • ${m.note}` : ''}` });
      }
    });
    out.sort((a, b) => (a.date === b.date ? String(a.at).localeCompare(String(b.at)) : a.date < b.date ? -1 : 1));
    // hesap bazlı yürüyen bakiye
    const bal = {};
    out.forEach((x) => { bal[x.account] = (bal[x.account] || 0) + x.amount; x.balance = bal[x.account]; });
    return out;
  }, [ledger, moves]);

  const inRange = (x) => x.date >= range.from && x.date <= range.to;
  const summary = useMemo(() => {
    const s = {};
    ACCOUNTS.forEach((a) => { s[a.key] = { open: 0, in: 0, out: 0, close: 0 }; });
    lines.forEach((x) => {
      const t = s[x.account] || (s[x.account] = { open: 0, in: 0, out: 0, close: 0 });
      if (x.date < range.from) t.open += x.amount;
      else if (x.date <= range.to) { if (x.amount >= 0) t.in += x.amount; else t.out += -x.amount; }
      if (x.date <= range.to) t.close += x.amount;
    });
    return s;
  }, [lines, range]);

  const pnl = useMemo(() => {
    let inc = 0; let exp = 0;
    lines.filter(inRange).forEach((x) => {
      const v = Math.abs(x.amount) * (x.cur === 'EUR' ? eurRate || 1 : 1);
      if (x.kind === 'gelir') inc += v;
      if (x.kind === 'gider' || x.kind === 'avans_maas') exp += v;
    });
    return { inc, exp, net: inc - exp };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, range, eurRate]);

  const debts = useMemo(() => {
    const d = {};
    moves.forEach((m) => {
      if (!m.counterparty || !['borc_alindi', 'borc_odeme'].includes(m.kind)) return;
      const t = d[m.counterparty] || (d[m.counterparty] = { taken: 0, paid: 0 });
      if (m.kind === 'borc_alindi') t.taken += Number(m.amount); else t.paid += Number(m.amount);
    });
    return Object.entries(d).map(([name, v]) => ({ name, ...v, left: v.taken - v.paid }));
  }, [moves]);

  const unassigned = lines.filter((x) => x.account === 'belirsiz');
  const tryTotal = REAL_ACCOUNTS.filter((a) => a.cur === 'TRY').reduce((t, a) => t + (summary[a.key]?.close || 0), 0) + (summary.belirsiz?.close || 0);

  const shown = lines.filter(inRange)
    .filter((x) => accFilter === 'all' || x.account === accFilter)
    .filter((x) => kindFilter === 'all' || x.kind === kindFilter || (kindFilter === 'gider' && x.kind === 'avans_maas'))
    .filter((x) => !q.trim() || `${x.desc} ${x.category}`.toLocaleLowerCase('tr').includes(q.trim().toLocaleLowerCase('tr')));
  const byDay = shown.reduce((m, x) => { (m[x.date] = m[x.date] || []).push(x); return m; }, {});
  const days = Object.keys(byDay).sort().reverse();

  // Sabit aylık ödemeler: her yükümlülük × her ay → borç / ödenen / kalan
  const curPeriod = todayIst().slice(0, 7);
  const periodsFrom = (start) => {
    const out = [];
    let [y, m] = start.split('-').map(Number);
    const [cy, cm] = curPeriod.split('-').map(Number);
    while (y < cy || (y === cy && m <= cm)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m += 1; if (m > 12) { m = 1; y += 1; } }
    return out;
  };
  const obRows = useMemo(() => obligations.flatMap((o) => periodsFrom(o.start_period).filter((p) => !o.end_period || p <= o.end_period).map((p) => {
    const pays = ledger.filter((l) => l.entry_type === 'gider' && l.obligation_key === o.key && l.period === p);
    const paid = pays.reduce((t, l) => t + Number(l.amount || 0), 0);
    const due = Number(o.monthly_amount || 0);
    const dueDate = o.due_day ? `${p}-${String(Math.min(o.due_day, 28)).padStart(2, '0')}` : null;
    const left = Math.max(0, due - paid);
    const late = left > 0.5 && dueDate && todayIst() > dueDate;
    return { o, period: p, due, paid, left, dueDate, late, pays };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })).sort((a, b) => (a.period === b.period ? a.o.sort - b.o.sort : a.period < b.period ? 1 : -1)), [obligations, ledger]);
  const obOpen = obRows.reduce((t, r) => t + r.left, 0);
  const PERIOD_TR = (p) => { const [y, m] = p.split('-'); return `${['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'][Number(m) - 1]} ${y}`; };

  const saveObPay = async () => {
    const f = obForm;
    const o = obligations.find((x) => x.key === f.key);
    const amount = Number(String(f.amount || '').replace(/\./g, '').replace(',', '.'));
    if (!o) { setStatusMsg?.('Ödeme türünü seçin.'); return; }
    if (!(amount > 0)) { setStatusMsg?.('Tutar girin.'); return; }
    if (!f.account || f.account === 'belirsiz') { setStatusMsg?.('Hangi hesaptan ödendiğini seçin.'); return; }
    setBusy(true);
    const { error } = await supabase.from('finance_ledger').insert({
      entry_date: f.date || todayIst(), entry_type: 'gider', category: o.key === 'kira_net' ? 'kira' : o.key === 'kira_stopaj' ? 'stopaj' : o.key,
      payment_method: METHOD_OF[f.account], amount, period: f.period, obligation_key: o.key,
      description: `${o.label} — ${PERIOD_TR(f.period)}${f.note ? ` • ${String(f.note).trim()}` : ''}`,
    });
    setBusy(false);
    if (error) { setStatusMsg?.(`❌ Kaydedilmedi: ${error.message}`); return; }
    void recordStaffAction?.('SABIT_ODEME', o.label, `${PERIOD_TR(f.period)} • ${money(amount)} • ${ACC[f.account]?.label}`);
    setStatusMsg?.(`✅ ${o.label} (${PERIOD_TR(f.period)}) ${money(amount)} kaydedildi.`);
    setObForm(null);
    await loadMoves();
    onReload?.();
  };

  const setQuick = (k) => {
    const t = todayIst();
    const d = new Date(`${t}T12:00:00Z`);
    const iso = (x) => x.toISOString().slice(0, 10);
    if (k === 'today') setRange({ from: t, to: t });
    if (k === 'yesterday') { d.setUTCDate(d.getUTCDate() - 1); setRange({ from: iso(d), to: iso(d) }); }
    if (k === 'week') { const w = new Date(d); w.setUTCDate(w.getUTCDate() - ((w.getUTCDay() + 6) % 7)); setRange({ from: iso(w) < START ? START : iso(w), to: t }); }
    if (k === 'month') setRange({ from: `${t.slice(0, 7)}-01` < START ? START : `${t.slice(0, 7)}-01`, to: t });
    if (k === 'all') setRange({ from: START, to: t });
  };

  const saveMove = async () => {
    const f = form;
    const amount = Number(String(f.amount || '').replace(/\./g, '').replace(',', '.'));
    if (!(amount > 0)) { setStatusMsg?.('Tutar girin.'); return; }
    if (['borc_alindi', 'borc_odeme'].includes(f.kind) && !String(f.counterparty || '').trim()) { setStatusMsg?.('Kimden / kime? (kişi adı) girin.'); return; }
    if (f.kind === 'virman' && (!f.from_account || !f.to_account || f.from_account === f.to_account)) { setStatusMsg?.('Virman için iki farklı hesap seçin.'); return; }
    const row = {
      move_date: f.date || todayIst(), kind: f.kind, amount, currency: f.account === 'nakit_eur' || f.from_account === 'nakit_eur' ? 'EUR' : 'TRY',
      counterparty: String(f.counterparty || '').trim() || null, note: String(f.note || '').trim() || null, created_by: staffName,
      from_account: f.kind === 'virman' || f.kind === 'borc_odeme' ? (f.kind === 'virman' ? f.from_account : f.account) : null,
      to_account: f.kind === 'virman' ? f.to_account : f.kind === 'borc_odeme' ? null : f.account,
    };
    if (f.kind === 'sayim') {
      const sys = summary[f.account]?.close || 0;
      const diff = amount - sys;
      if (Math.abs(diff) < 1) { setStatusMsg?.(`Sayım tutuyor: ${money(amount)} ✓`); setForm(null); return; }
      row.amount = Math.abs(diff);
      row.note = `${diff < 0 ? 'EKSİK' : 'FAZLA'} — sayılan ${money(amount)}, sistem ${money(sys)}${f.note ? ` • ${f.note}` : ''}`;
    }
    setBusy(true);
    const { error } = await supabase.from('kasa_hareket').insert(row);
    setBusy(false);
    if (error) { setStatusMsg?.(`❌ Kaydedilmedi: ${error.message}`); return; }
    void recordStaffAction?.('KASA_HAREKET', KIND_LABEL[row.kind], `${money(row.amount, row.currency)} ${row.counterparty || ''} ${row.note || ''}`.trim());
    setStatusMsg?.(`✅ ${KIND_LABEL[row.kind]} kaydedildi.`);
    setForm(null);
    await loadMoves();
  };

  const saveSplit = async () => {
    const { row, parts } = split;
    const entries = Object.entries(parts).map(([k, v]) => [k, Number(String(v || '').replace(/\./g, '').replace(',', '.')) || 0]).filter(([, v]) => v > 0);
    const total = entries.reduce((t, [, v]) => t + v, 0);
    const need = Math.abs(row.amount);
    if (Math.abs(total - need) > 0.5) { setStatusMsg?.(`Parçaların toplamı ${money(total)}; ${money(need)} olmalı.`); return; }
    setBusy(true);
    let err = null;
    if (row.src === 'ledger') {
      const l = row.row;
      const [first, ...rest] = entries;
      const r1 = await supabase.from('finance_ledger').update({ amount: first[1], payment_method: METHOD_OF[first[0]] }).eq('id', l.id).select('id');
      err = r1.error || (!r1.data?.length ? { message: 'satır güncellenemedi (oturum?)' } : null);
      if (!err && rest.length) {
        const r2 = await supabase.from('finance_ledger').insert(rest.map(([k, v]) => ({ entry_date: l.entry_date, entry_type: l.entry_type, category: l.category, amount: v, payment_method: METHOD_OF[k], period: l.period || null, obligation_key: l.obligation_key || null, description: `${l.description || ''} (bölüm)`.trim() })));
        err = r2.error;
      }
    } else {
      const m = row.row;
      const [first, ...rest] = entries;
      const r1 = await supabase.from('kasa_hareket').update({ amount: first[1], to_account: first[0] }).eq('id', m.id).select('id');
      err = r1.error || (!r1.data?.length ? { message: 'satır güncellenemedi' } : null);
      if (!err && rest.length) {
        const r2 = await supabase.from('kasa_hareket').insert(rest.map(([k, v]) => ({ move_date: m.move_date, kind: m.kind, amount: v, currency: m.currency, counterparty: m.counterparty, note: m.note, to_account: k, created_by: staffName })));
        err = r2.error;
      }
    }
    setBusy(false);
    if (err) { setStatusMsg?.(`❌ Bölme kaydedilmedi: ${err.message}`); return; }
    void recordStaffAction?.('KASA_HESAP_BOL', row.desc.slice(0, 60), entries.map(([k, v]) => `${ACC[k].label}: ${money(v)}`).join(', '));
    setStatusMsg?.('✅ Hesaplara dağıtıldı.');
    setSplit(null);
    await loadMoves();
    onReload?.();
  };

  const formTitle = { borc_alindi: '➕ Borç aldım', borc_odeme: '➖ Borç ödedim', virman: '🔁 Hesaplar arası para aktarımı', sayim: '🧮 Kasa sayımı (gerçekte olanı yaz)', acilis: '📌 Açılış bakiyesi' };

  return (
    <section className="rounded-3xl bg-[#13244a] border border-amber-400/30 p-4 sm:p-5 space-y-4 text-sm">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-bold text-white">💼 Hesaplar — para nerede?</h2>
          <p className="text-xs text-gray-300 mt-0.5">Her giriş/çıkış bir hesaba yazılır. Borç gelir değildir; aktarım kârı değiştirmez.</p>
          <p className="text-[11px] text-amber-200/90 mt-0.5">📌 {RESET_NOTE}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {[['today', 'Bugün'], ['yesterday', 'Dün'], ['week', 'Bu hafta'], ['month', 'Bu ay'], ['all', 'Tümü']].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setQuick(k)} className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold">{l}</button>
          ))}
          <input type="date" value={range.from} min={START} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value || START }))} className="rounded-lg bg-black/40 border border-white/15 px-2 py-1.5 text-white" aria-label="Başlangıç" />
          <span className="text-gray-400">→</span>
          <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value || todayIst() }))} className="rounded-lg bg-black/40 border border-white/15 px-2 py-1.5 text-white" aria-label="Bitiş" />
        </div>
      </header>

      {/* Dönem kâr/zarar */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 p-3"><div className="text-[11px] text-emerald-200">Gelir (gelen para)</div><div className="text-lg sm:text-xl font-bold text-emerald-300 tabular-nums">{money(pnl.inc)}</div></div>
        <div className="rounded-2xl bg-rose-500/10 border border-rose-400/30 p-3"><div className="text-[11px] text-rose-200">Gider</div><div className="text-lg sm:text-xl font-bold text-rose-300 tabular-nums">{money(pnl.exp)}</div></div>
        <div className="rounded-2xl bg-white/5 border border-white/15 p-3"><div className="text-[11px] text-gray-200">Net (gelir − gider)</div><div className={`text-lg sm:text-xl font-bold tabular-nums ${pnl.net >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{money(pnl.net)}</div></div>
      </div>

      {/* Hesap kartları */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
        {ACCOUNTS.filter((a) => a.key !== 'belirsiz' || Math.abs(summary.belirsiz?.close || 0) > 0.5 || (summary.belirsiz?.in || summary.belirsiz?.out)).map((a) => {
          const s = summary[a.key] || { open: 0, in: 0, out: 0, close: 0 };
          const active = accFilter === a.key;
          return (
            <button key={a.key} type="button" onClick={() => setAccFilter(active ? 'all' : a.key)} className={`text-left rounded-2xl p-3 border transition ${a.key === 'belirsiz' ? 'bg-amber-500/10 border-amber-400/50' : active ? 'bg-sky-500/15 border-sky-400/60' : 'bg-black/25 border-white/10 hover:border-white/30'}`}>
              <div className="flex items-center justify-between gap-2"><span className="font-bold text-white text-[13px]">{a.icon} {a.label}</span></div>
              <div className={`text-xl font-bold tabular-nums mt-1 ${s.close < 0 ? 'text-rose-300' : 'text-white'}`}>{money(s.close, a.cur)}</div>
              <div className="grid grid-cols-3 gap-1 mt-1.5 text-[10.5px] tabular-nums">
                <span className="text-gray-400">Devir<br /><b className="text-gray-200">{money(s.open, a.cur)}</b></span>
                <span className="text-emerald-300/80">Giren<br /><b className="text-emerald-300">{money(s.in, a.cur)}</b></span>
                <span className="text-rose-300/80">Çıkan<br /><b className="text-rose-300">{money(s.out, a.cur)}</b></span>
              </div>
              {a.hint && <div className="text-[10px] text-gray-400 mt-1">{a.hint}</div>}
            </button>
          );
        })}
      </div>
      <div className="rounded-xl bg-black/30 border border-white/10 px-3 py-2 text-xs text-gray-200 text-center">
        Sistemde olması gereken toplam (₺ hesaplar): <b className="text-white tabular-nums">{money(tryTotal)}</b>
        {summary.nakit_eur?.close ? <> + <b className="text-white tabular-nums">{money(summary.nakit_eur.close, 'EUR')}</b></> : null}
        {debts.some((d) => d.left > 0) && <> • içinde ödenecek borç: <b className="text-amber-300 tabular-nums">{money(debts.reduce((t, d) => t + Math.max(0, d.left), 0))}</b></>}
      </div>

      {unassigned.length > 0 && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-400/50 p-3 space-y-2">
          <div className="font-bold text-amber-200">⚠️ Hangi hesaptan/hesaba olduğu belli olmayan {unassigned.length} hareket — dağıtın ki bakiyeler doğru çıksın</div>
          {unassigned.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/30 px-3 py-2">
              <span className="text-gray-100 text-xs min-w-0 flex-1"><b className="tabular-nums">{fmtDate(x.date)}</b> • {KIND_LABEL[x.kind]} • {x.desc.slice(0, 110)}</span>
              <b className={`tabular-nums ${x.amount < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{money(x.amount)}</b>
              <button type="button" onClick={() => setSplit({ row: x, parts: {} })} className="px-3 py-1.5 rounded-lg bg-amber-400 text-black font-bold text-xs">Hesaplara dağıt</button>
            </div>
          ))}
        </div>
      )}

      {split && (
        <div className="rounded-2xl bg-black/40 border border-amber-400/50 p-3 space-y-2">
          <div className="font-bold text-white text-sm">Dağıt: {split.row.desc.slice(0, 90)} — toplam <span className="tabular-nums">{money(Math.abs(split.row.amount))}</span></div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {REAL_ACCOUNTS.filter((a) => a.cur === 'TRY').map((a) => (
              <label key={a.key} className="text-[11px] text-gray-300 space-y-1"><span>{a.icon} {a.label}</span>
                <input inputMode="decimal" className={inputCls} value={split.parts[a.key] || ''} onChange={(e) => setSplit((s) => ({ ...s, parts: { ...s.parts, [a.key]: e.target.value } }))} placeholder="0" />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-gray-300 tabular-nums">Girilen: {money(Object.values(split.parts).reduce((t, v) => t + (Number(String(v || '').replace(/\./g, '').replace(',', '.')) || 0), 0))} / {money(Math.abs(split.row.amount))}</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSplit(null)} className="px-3 py-1.5 rounded-lg bg-white/10 text-white">Vazgeç</button>
              <button type="button" disabled={busy} onClick={saveSplit} className="px-3 py-1.5 rounded-lg bg-emerald-500 text-black font-bold disabled:opacity-50">Kaydet</button>
            </div>
          </div>
        </div>
      )}

      {/* Sabit aylık ödemeler (kira, stopaj, Ferhat Gül) — yalnız patron/yazılımcı (Kasa sekmesi) */}
      {obligations.length > 0 && (
        <div className="rounded-2xl bg-fuchsia-500/10 border border-fuchsia-400/35 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-fuchsia-200">🏠 Kira ve sabit ödemeler {obOpen > 0.5 ? <span className="text-rose-300">• toplam kalan {money(obOpen)}</span> : <span className="text-emerald-300">• hepsi ödendi</span>}</div>
            <button type="button" onClick={() => setObForm({ key: obligations[0]?.key, period: curPeriod, date: todayIst(), account: 'gulex' })} className="px-3 py-1.5 rounded-lg bg-fuchsia-400 text-black font-bold text-xs">+ Ödeme gir</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead className="text-gray-300"><tr><th className="text-left px-2 py-1">Dönem</th><th className="text-left px-2 py-1">Ödeme</th><th className="text-right px-2 py-1">Tutar</th><th className="text-right px-2 py-1">Ödenen</th><th className="text-right px-2 py-1">Kalan</th><th className="text-left px-2 py-1">Durum</th></tr></thead>
              <tbody>
                {obRows.map((r) => (
                  <tr key={`${r.o.key}-${r.period}`} className="border-t border-white/10 align-top">
                    <td className="px-2 py-1.5 text-gray-200 whitespace-nowrap">{PERIOD_TR(r.period)}</td>
                    <td className="px-2 py-1.5 text-white">{r.o.label}{r.o.counterparty ? <span className="text-gray-400"> • {r.o.counterparty}</span> : null}
                      {r.pays.length > 0 && <div className="text-[10px] text-gray-400">{r.pays.map((l) => `${fmtDate(l.entry_date)} ${money(l.amount)} (${ACC[accountOfLedger(l)]?.label || '—'})`).join(' • ')}</div>}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-200">{money(r.due)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-emerald-300">{money(r.paid)}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums font-bold ${r.left > 0.5 ? 'text-rose-300' : 'text-emerald-300'}`}>{money(r.left)}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{r.left <= 0.5 ? <span className="text-emerald-300 font-bold">✅ Ödendi</span> : r.late ? <span className="text-rose-300 font-bold">⛔ Gecikti ({fmtDate(r.dueDate)})</span> : r.paid > 0 ? <span className="text-amber-300 font-bold">◐ Kısmi{r.dueDate ? ` • son ${fmtDate(r.dueDate)}` : ''}</span> : <span className="text-amber-300 font-bold">○ Ödenmedi{r.dueDate ? ` • son ${fmtDate(r.dueDate)}` : ''}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {obForm && (
            <div className="rounded-xl bg-black/40 border border-white/15 p-3 grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px] text-gray-300">
              <label className="space-y-1 col-span-2"><span>Ödeme</span><select className={inputCls} value={obForm.key} onChange={(e) => setObForm({ ...obForm, key: e.target.value })}>{obligations.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
              <label className="space-y-1"><span>Dönem (ay)</span><input type="month" className={inputCls} value={obForm.period} onChange={(e) => setObForm({ ...obForm, period: e.target.value || curPeriod })} /></label>
              <label className="space-y-1"><span>Ödeme tarihi</span><input type="date" className={inputCls} value={obForm.date} onChange={(e) => setObForm({ ...obForm, date: e.target.value })} /></label>
              <label className="space-y-1"><span>Tutar</span><input inputMode="decimal" className={inputCls} value={obForm.amount || ''} onChange={(e) => setObForm({ ...obForm, amount: e.target.value })} placeholder="0" /></label>
              <label className="space-y-1"><span>Hangi hesaptan</span><select className={inputCls} value={obForm.account} onChange={(e) => setObForm({ ...obForm, account: e.target.value })}>{REAL_ACCOUNTS.filter((a) => a.cur === 'TRY').map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
              <label className="space-y-1 col-span-2 sm:col-span-5"><span>Not</span><input className={inputCls} value={obForm.note || ''} onChange={(e) => setObForm({ ...obForm, note: e.target.value })} placeholder="ör. 1. parça" /></label>
              <div className="flex items-end justify-end gap-2"><button type="button" onClick={() => setObForm(null)} className="px-3 py-2 rounded-lg bg-white/10 text-white">Vazgeç</button><button type="button" disabled={busy} onClick={saveObPay} className="px-3 py-2 rounded-lg bg-emerald-500 text-black font-bold disabled:opacity-50">Kaydet</button></div>
            </div>
          )}
        </div>
      )}

      {/* Borçlar */}
      {debts.length > 0 && (
        <div className="rounded-2xl bg-sky-500/10 border border-sky-400/30 p-3">
          <div className="font-bold text-sky-200 mb-2">🤝 Borçlarımız (gelir değil, geri ödenecek)</div>
          <div className="grid sm:grid-cols-2 gap-2">
            {debts.map((d) => (
              <div key={d.name} className="rounded-xl bg-black/30 px-3 py-2 grid grid-cols-4 gap-1 items-center text-xs tabular-nums">
                <b className="text-white col-span-1 truncate">{d.name}</b>
                <span className="text-gray-300 text-center">Alınan<br /><b className="text-white">{money(d.taken)}</b></span>
                <span className="text-gray-300 text-center">Ödenen<br /><b className="text-emerald-300">{money(d.paid)}</b></span>
                <span className="text-gray-300 text-center">Kalan<br /><b className={d.left > 0 ? 'text-amber-300' : 'text-emerald-300'}>{money(d.left)}</b></span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* İşlem butonları */}
      <div className="flex flex-wrap gap-2 justify-center">
        {Object.entries(formTitle).map(([k, t]) => (
          <button key={k} type="button" onClick={() => setForm({ kind: k, date: todayIst(), account: k === 'sayim' ? 'nakit_try' : 'belirsiz', from_account: 'pos', to_account: 'gulex' })} className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-semibold text-xs">{t}</button>
        ))}
      </div>

      {form && (
        <div className="rounded-2xl bg-black/40 border border-white/20 p-3 space-y-2">
          <div className="font-bold text-white">{formTitle[form.kind]}</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-gray-300">
            <label className="space-y-1"><span>Tarih</span><input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
            <label className="space-y-1"><span>{form.kind === 'sayim' ? 'Sayılan tutar' : 'Tutar'}</span><input inputMode="decimal" className={inputCls} value={form.amount || ''} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="0" /></label>
            {form.kind === 'virman' ? (
              <>
                <label className="space-y-1"><span>Nereden</span><select className={inputCls} value={form.from_account} onChange={(e) => setForm({ ...form, from_account: e.target.value })}>{REAL_ACCOUNTS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
                <label className="space-y-1"><span>Nereye</span><select className={inputCls} value={form.to_account} onChange={(e) => setForm({ ...form, to_account: e.target.value })}>{REAL_ACCOUNTS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
              </>
            ) : (
              <label className="space-y-1"><span>{form.kind === 'borc_odeme' ? 'Hangi hesaptan ödendi' : form.kind === 'sayim' ? 'Sayılan hesap' : 'Hangi hesaba girdi'}</span><select className={inputCls} value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })}>{ACCOUNTS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
            )}
            {['borc_alindi', 'borc_odeme'].includes(form.kind) && (
              <label className="space-y-1"><span>Kişi</span><input className={inputCls} list="kasa-debtors" value={form.counterparty || ''} onChange={(e) => setForm({ ...form, counterparty: e.target.value })} placeholder="ör. Bilal abi" /></label>
            )}
            <label className="space-y-1 col-span-2 sm:col-span-4"><span>Not</span><input className={inputCls} value={form.note || ''} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Açıklama" /></label>
          </div>
          <datalist id="kasa-debtors">{debts.map((d) => <option key={d.name} value={d.name} />)}</datalist>
          {form.kind === 'sayim' && <div className="text-[11px] text-gray-300">Sistem bakiyesi: <b className="tabular-nums">{money(summary[form.account]?.close || 0, ACC[form.account]?.cur)}</b> — farkı otomatik kaydederim.</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setForm(null)} className="px-3 py-1.5 rounded-lg bg-white/10 text-white text-xs">Vazgeç</button>
            <button type="button" disabled={busy} onClick={saveMove} className="px-4 py-1.5 rounded-lg bg-emerald-500 text-black font-bold text-xs disabled:opacity-50">Kaydet</button>
          </div>
        </div>
      )}

      {/* Döküm */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select value={accFilter} onChange={(e) => setAccFilter(e.target.value)} className="rounded-lg bg-black/40 border border-white/15 px-2 py-1.5 text-white"><option value="all">Tüm hesaplar</option>{ACCOUNTS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select>
        <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} className="rounded-lg bg-black/40 border border-white/15 px-2 py-1.5 text-white"><option value="all">Tüm hareketler</option><option value="gelir">Gelir</option><option value="gider">Gider</option><option value="borc_alindi">Borç alındı</option><option value="borc_odeme">Borç ödendi</option><option value="virman">Virman</option><option value="sayim">Sayım</option></select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ara: oda, isim, kira…" className="flex-1 min-w-[140px] rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-white" />
        <span className="text-gray-400">{shown.length} hareket</span>
      </div>

      <div className="rounded-2xl border border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] table-fixed text-xs">
            <colgroup><col className="w-[92px]" /><col className="w-[96px]" /><col /><col className="w-[150px]" /><col className="w-[104px]" /><col className="w-[104px]" /></colgroup>
            <thead className="bg-black/40 text-gray-300">
              <tr><th className="px-2 py-2 text-left">Tarih</th><th className="px-2 py-2 text-left">Tür</th><th className="px-2 py-2 text-left">Açıklama</th><th className="px-2 py-2 text-left">Hesap</th><th className="px-2 py-2 text-right">Tutar</th><th className="px-2 py-2 text-right">Hesap bakiyesi</th></tr>
            </thead>
            <tbody>
              {days.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-gray-400">Bu aralıkta hareket yok.</td></tr>}
              {days.map((d) => {
                const rows = byDay[d];
                const dIn = rows.filter((x) => x.amount > 0 && x.kind !== 'virman').reduce((t, x) => t + x.amount, 0);
                const dOut = rows.filter((x) => x.amount < 0 && x.kind !== 'virman').reduce((t, x) => t - x.amount, 0);
                return (
                  <React.Fragment key={d}>
                    <tr className="bg-white/[0.06]"><td colSpan={6} className="px-2 py-1.5 text-gray-200 font-bold">{fmtDate(d)} <span className="font-normal text-gray-400">• giren <b className="text-emerald-300 tabular-nums">{money(dIn)}</b> • çıkan <b className="text-rose-300 tabular-nums">{money(dOut)}</b></span></td></tr>
                    {rows.map((x) => (
                      <tr key={x.id} className="border-t border-white/5 align-top">
                        <td className="px-2 py-1.5 text-gray-300 tabular-nums">{fmtDate(x.date)}</td>
                        <td className={`px-2 py-1.5 font-semibold ${KIND_TONE[x.kind] || 'text-gray-200'}`}>{KIND_LABEL[x.kind] || x.kind}{x.category && x.src === 'ledger' ? <div className="font-normal text-gray-400">{x.category}</div> : null}</td>
                        <td className="px-2 py-1.5 text-gray-100 break-words">{x.desc}</td>
                        <td className={`px-2 py-1.5 ${x.account === 'belirsiz' ? 'text-amber-300 font-bold' : 'text-gray-200'}`}>{ACC[x.account]?.icon} {ACC[x.account]?.label || x.account}</td>
                        <td className={`px-2 py-1.5 text-right font-bold tabular-nums ${x.amount < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{x.amount > 0 ? '+' : ''}{money(x.amount, x.cur)}</td>
                        <td className="px-2 py-1.5 text-right text-gray-300 tabular-nums">{money(x.balance, x.cur)}</td>
                      </tr>
                    ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
