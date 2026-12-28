import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { parseTutar, periodRange, ciroSummary, periodReport, addDaysIso, airbnbPaidMap, monthStatement, otaAudit, payTrail, accountOfLedger, posDays, posFeeRows, posRateFrom, companySources } from '../lib/kasaMath';

// Kasa = paranın NEREDE durduğu. Her hareket bir hesaba yazılır:
//   finance_ledger (gelir/gider)  +  kasa_hareket (borç, borç ödeme, virman, sayım, açılış)
// Borç asla gelir değildir; virman kârı değiştirmez, yalnız parayı hesaplar arasında taşır.
// 15.12.2026 akşamı (kira ödemesi) tüm hesaplar sıfırlandı (sahibi bildirdi 21.12) → hesap bakiyeleri 16.12'den başlar.
// Daha eski hareketler silinmedi; sabit ödemeler / borçlar bölümünde ve kasa defterinde görünmeye devam eder.
const START = '2026-12-16';
const RESET_NOTE = '15 Aralık akşamı kira ödemesiyle tüm hesaplar sıfırlandı; bakiyeler 16 Aralık\'tan itibaren hesaplanır. Aktarımlar toplama eklenmez.';
const LEDGER_FROM = '2026-12-01';

export const ACCOUNTS = [
  { key: 'nakit_try', label: 'Nakit Kasa (₺)', icon: '💵', cur: 'TRY' },
  { key: 'nakit_eur', label: 'Nakit Kasa (€)', icon: '💶', cur: 'EUR' },
  { key: 'gulex', label: 'Gulex Şirket hesabı', icon: '🏦', cur: 'TRY', hint: 'POS, Airbnb ve havaleler burada; kartla harcama buradan düşer' },
  { key: 'gulex_eur', label: 'Gulex Şirket hesabı (€)', icon: '🏦', cur: 'EUR', hint: 'Expedia ödemeleri' },
  { key: 'nurcan', label: 'Nurcan IBAN', icon: '👤', cur: 'TRY' },
  { key: 'onur', label: 'Onurcan (IBAN / kart)', icon: '📣', cur: 'TRY', hint: 'Reklam bütçesi buradan ödenir' },
  { key: 'belirsiz', label: 'Hesabı belirtilmemiş', icon: '❓', cur: 'TRY' },
];
const ACC = Object.fromEntries(ACCOUNTS.map((a) => [a.key, a]));
const REAL_ACCOUNTS = ACCOUNTS.filter((a) => a.key !== 'belirsiz');
// POS ayrı hesap değildir; yalnız gelir girerken "karttan çekildi" diye işaretlenir (banka kesintisi hesaplansın)
const INCOME_ACCOUNTS = REAL_ACCOUNTS.flatMap((a) => (a.key === 'gulex' ? [{ key: 'pos', label: 'Gulex (POS’tan çekildi)' }, { ...a, label: 'Gulex (havale / EFT)' }] : [a]));

const ledgerCur = (l) => (/\[EUR\]/i.test(l.payment_method || '') ? 'EUR' : /\[USD\]/i.test(l.payment_method || '') ? 'USD' : 'TRY');
export { accountOfLedger };
// Dip not açıklamanın sonunda " 📝 " ile durur (ayrı sütun yok); ekranda kendi satırında gösterilir.
export const splitNote = (d) => { const s = String(d || ''); const i = s.indexOf('📝'); return i < 0 ? [s, ''] : [s.slice(0, i).trim(), s.slice(i + 2).trim()]; };
export const METHOD_OF = { nakit_try: 'Nakit [TRY]', nakit_eur: 'Nakit [EUR]', pos: 'POS [TRY]', gulex: 'IBAN (Gulex Şirket) [TRY]', gulex_eur: 'IBAN (Gulex Şirket) [EUR]', nurcan: 'IBAN (Nurcan) [TRY]', onur: 'Onur [TRY]' };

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

const inputCls = 'w-full min-h-[44px] rounded-lg bg-black/40 border border-white/15 px-2.5 py-2 text-white text-base sm:text-sm';

export default function KasaHesaplarPanel({ ledger: ledgerProp = [], fxRates = {}, setStatusMsg, recordStaffAction, onReload, staffName = 'Yönetici' }) {
  const [moves, setMoves] = useState([]);
  // Kasa defterini panelin genel önbelleğine bırakmadan doğrudan DB'den çek (eski/kısmi önbellek eksik veri gösteriyordu).
  const [freshLedger, setFreshLedger] = useState(null);
  // Boş gelen yanıt doğru veriyi asla ezmez (mobil PIN girişinde kasa bu yüzden 0 görünüyordu)
  const book = freshLedger?.length ? freshLedger : ledgerProp;
  const [posRate, setPosRate] = useState(0); // bankanın POS kesintisi, yüzde (kasa_yukumluluk: pos_komisyon)
  const [posNet, setPosNet] = useState('');
  const pos = useMemo(() => posDays(book, START, todayIst(), posRate), [book, posRate]);
  const ledger = useMemo(() => [...book, ...posFeeRows(pos)], [book, pos]);
  const [loadState, setLoadState] = useState('loading'); // loading | ok | error
  const [period, setPeriod] = useState('month');
  const [custom, setCustom] = useState({ from: LEDGER_FROM, to: todayIst() });
  const [repGroup, setRepGroup] = useState('day'); // day | week | month
  const [obligations, setObligations] = useState([]);
  const [obForm, setObForm] = useState(null);
  const [obTab, setObTab] = useState('ozet');
  const [range, setRange] = useState({ from: START, to: todayIst() });
  const [accFilter, setAccFilter] = useState('all');
  const [kindFilter, setKindFilter] = useState('all');
  const [q, setQ] = useState('');
  const [form, setForm] = useState(null); // {kind,...}
  const [split, setSplit] = useState(null); // {row, parts:{acc:amount}}
  const [busy, setBusy] = useState(false);
  const [noteEdit, setNoteEdit] = useState(null); // {id, text}
  const [resList, setResList] = useState([]);
  const [paidCodes, setPaidCodes] = useState(() => new Set());
  const [openExp, setOpenExp] = useState(null);
  const [payoutsOnWay, setPayoutsOnWay] = useState([]);
  const [payoutRows, setPayoutRows] = useState([]);
  const [openMonth, setOpenMonth] = useState('');
  const [auditAll, setAuditAll] = useState(false);
  const eurRate = Number(fxRates.EUR || 0) || 0;

  const loadMoves = useCallback(async () => {
    try {
    // Borç listesi için tüm hareketler (15.12 öncesi borçlar da); bakiye hesabı ayrıca START'tan itibaren yapılır.
    const [mv, lg, ob, rs, op] = await Promise.all([
      supabase.from('kasa_hareket').select('*').order('move_date').order('created_at'),
      supabase.from('finance_ledger').select('*').gte('entry_date', LEDGER_FROM).order('entry_date').order('created_at').range(0, 4999),
      supabase.from('kasa_yukumluluk').select('*').order('sort'),
      supabase.from('reservations').select('id,channel,payment_collector,check_in,check_out,status,currency,guest_paid_total,net_payout_to_hotel,remaining_balance,external_reservation_id,reservation_code,payment_breakdown,notes,rooms(room_number)').gte('check_out', LEDGER_FROM).order('check_in').range(0, 1999),
      supabase.from('ota_payouts').select('confirmation_code,line_type,payout_ref,line_date,arrival_date,paid_out,amount').eq('channel', 'airbnb').range(0, 4999),
    ]);
    if (!mv.error) setMoves(mv.data || []);
    if (!lg.error && Array.isArray(lg.data)) setFreshLedger(lg.data);
    if (!ob.error) {
      setObligations((ob.data || []).filter((o) => o.active));
      setPosRate(Number((ob.data || []).find((o) => o.key === 'pos_komisyon')?.monthly_amount || 0));
    }
    if (!rs.error) setResList((rs.data || []).filter((r) => !['cancelled', 'no_show', 'blocked'].includes(r.status)));
    if (!op.error) {
      setPayoutRows(op.data || []);
      setPaidCodes(new Set((op.data || []).filter((x) => x.line_type !== 'payout' && x.confirmation_code).map((x) => String(x.confirmation_code).toUpperCase())));
      setPayoutsOnWay((op.data || []).filter((x) => x.line_type === 'payout' && x.arrival_date && x.arrival_date > todayIst() && Number(x.paid_out ?? x.amount ?? 0) > 0));
    }
    const bad = mv.error || lg.error || ob.error || rs.error || op.error;
    if (bad) setStatusMsg?.(`⚠️ Kasa verisi tam yüklenemedi: ${bad.message}`);
    setLoadState(bad ? 'error' : 'ok');
    } catch (e) {
      setLoadState('error');
      setStatusMsg?.(`⚠️ Kasa verisi yüklenemedi: ${e?.message || 'bağlantı hatası'}`);
    }
  // setStatusMsg her çizimde yeni olabilir; yükleme fonksiyonu sabit kalmalı (gereksiz tekrar istek atmasın)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Panelde başka yerden tahsilat/gider girilince (ledger prop değişince) burayı da tazele
  useEffect(() => { void loadMoves(); }, [ledgerProp, loadMoves]);

  // Tüm hareketleri tek listeye çevir: her satır bir hesaba +/− yazar
  const lines = useMemo(() => {
    const out = [];
    ledger.filter((l) => String(l.entry_date || '') >= START).forEach((l) => {
      const isIn = l.entry_type === 'gelir';
      out.push({
        id: `L-${l.id}`, src: l.auto ? 'auto' : 'ledger', row: l, date: l.entry_date, at: l.created_at || '', kind: l.entry_type,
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
  const obRows = useMemo(() => obligations.flatMap((o) => [...new Set([...periodsFrom(o.start_period), ...ledger.filter((l) => l.obligation_key === o.key && l.period).map((l) => l.period)])].filter((p) => !o.end_period || p <= o.end_period).map((p) => {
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
  // Kira ve stopaj tek sekmede; diğer her kişi ayrı sekmede
  const OB_TABS = [['ozet', '📋 Özet', []], ...(obligations.some((o) => /^kira/.test(o.key)) ? [['kira', '🏠 Kira + stopaj', obligations.filter((o) => /^kira/.test(o.key))]] : []), ...obligations.filter((o) => !/^kira/.test(o.key)).map((o) => [o.key, `👤 ${o.counterparty || o.label}`, [o]])];
  const obActive = OB_TABS.find(([k]) => k === obTab) || OB_TABS[0];
  // Açıklamanın başındaki ödeme adı ve dönem tekrar yazılmaz
  const payNote = (l) => String(l.description || '').replace(/^[^•—(]*[•—(]\s*/, '').replace(/\)$/, '');
  const lowTr = (s) => String(s || '').toLocaleLowerCase('tr');
  // Kişinin otele borcu: notunda "<ad> HESABI" yazan, tahsil edilmemiş rezervasyonlar
  const owesUs = (o) => resList.filter((r) => Number(r.remaining_balance || 0) > 0 && o.counterparty && lowTr(r.notes).includes(`${lowTr(o.counterparty)} hesabı`));
  // Aylığa sayılmayan ama o kişiye giden para (ör. eski borcun ödenmesi)
  const otherPaid = (o) => ledger.filter((l) => l.entry_type !== 'gelir' && !l.obligation_key && o.counterparty && lowTr(l.description).startsWith(lowTr(o.counterparty)));
  const PERIOD_TR = (p) => { const [y, m] = p.split('-'); return `${['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'][Number(m) - 1]} ${y}`; };

  const saveObPay = async () => {
    const f = obForm;
    const o = obligations.find((x) => x.key === f.key);
    const amount = parseTutar(f.amount);
    if (!o) { setStatusMsg?.('Ödeme türünü seçin.'); return; }
    if (!(amount > 0)) { setStatusMsg?.('Tutar girin.'); return; }
    if (!f.account || f.account === 'belirsiz') { setStatusMsg?.('Hangi hesaptan ödendiğini seçin.'); return; }
    setBusy(true);
    const { error } = await supabase.from('finance_ledger').insert({
      entry_date: f.date || todayIst(), entry_type: 'gider', category: o.key === 'kira_net' ? 'kira' : o.key === 'kira_stopaj' ? 'stopaj' : o.key,
      payment_method: METHOD_OF[f.account], amount, period: f.period, obligation_key: o.key,
      description: `${o.label} — ${PERIOD_TR(f.period)}${f.avans ? ' • Avans' : ''}${f.note ? ` • ${String(f.note).trim()}` : ''}`,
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
    const amount = parseTutar(f.amount);
    if (!(amount > 0)) { setStatusMsg?.('Tutar girin.'); return; }
    if (f.kind === 'gelir' || f.kind === 'gider') {
      if (!METHOD_OF[f.account]) { setStatusMsg?.('Hangi hesap olduğunu seçin.'); return; }
      if (!String(f.note || '').trim()) { setStatusMsg?.('Kısa bir açıklama yazın (ör. Oda 4 ekstra, market).'); return; }
      setBusy(true);
      const { error } = await supabase.from('finance_ledger').insert({
        entry_date: f.date || todayIst(), entry_type: f.kind, category: f.category || 'genel',
        payment_method: METHOD_OF[f.account], amount, description: String(f.note).trim(),
      });
      setBusy(false);
      if (error) { setStatusMsg?.(`❌ Kaydedilmedi: ${error.message}`); return; }
      void recordStaffAction?.('KASA_HAREKET', KIND_LABEL[f.kind], `${money(amount, ACC[f.account]?.cur)} • ${ACC[f.account]?.label} • ${String(f.note).trim()}`);
      setStatusMsg?.(`✅ ${KIND_LABEL[f.kind]} kaydedildi: ${money(amount, ACC[f.account]?.cur)}`);
      setForm(null);
      await loadMoves();
      onReload?.();
      return;
    }
    if (['borc_alindi', 'borc_odeme'].includes(f.kind) && !String(f.counterparty || '').trim()) { setStatusMsg?.('Kimden / kime? (kişi adı) girin.'); return; }
    if (f.kind === 'virman' && (!f.from_account || !f.to_account || f.from_account === f.to_account)) { setStatusMsg?.('Virman için iki farklı hesap seçin.'); return; }
    const row = {
      move_date: f.date || todayIst(), kind: f.kind, amount, currency: /_eur$/.test(f.kind === 'virman' ? f.from_account : f.account) ? 'EUR' : 'TRY',
      counterparty: String(f.counterparty || '').trim() || null, note: String(f.note || '').trim() || null, created_by: staffName,
      from_account: f.kind === 'virman' || f.kind === 'borc_odeme' ? (f.kind === 'virman' ? f.from_account : f.account) : null,
      to_account: f.kind === 'virman' ? f.to_account : f.kind === 'borc_odeme' ? null : f.account,
    };
    if (f.kind === 'sayim') {
      // Banka ekranında bugünkü POS henüz görünmez; sayım bankada olması gerekenle karşılaştırılır
      const sys = sysNow(f.account);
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

  // Dip not: tutara, tarihe, hesaba dokunmaz
  const saveNote = async (x) => {
    const text = noteEdit.text.trim();
    const ledgerRow = x.src === 'ledger';
    const next = ledgerRow ? `${splitNote(x.row.description)[0]}${text ? ` 📝 ${text}` : ''}` : text || null;
    setBusy(true);
    const r = await supabase.from(ledgerRow ? 'finance_ledger' : 'kasa_hareket').update(ledgerRow ? { description: next } : { note: next }).eq('id', x.row.id).select('id');
    setBusy(false);
    if (r.error || !r.data?.length) { setStatusMsg?.(`❌ Not kaydedilmedi: ${r.error?.message || 'oturumu yenileyin'}`); return; }
    void recordStaffAction?.('KASA_NOT', x.desc.slice(0, 60), text || 'not silindi');
    setNoteEdit(null);
    await loadMoves();
  };

  const saveSplit = async () => {
    const { row, parts } = split;
    const entries = Object.entries(parts).map(([k, v]) => [k, parseTutar(v)]).filter(([, v]) => v > 0);
    const total = entries.reduce((t, [, v]) => t + v, 0);
    const need = Math.abs(row.amount);
    if (Math.abs(total - need) > 0.5) { setStatusMsg?.(`Parçaların toplamı ${money(total)}; ${money(need)} olmalı.`); return; }
    setBusy(true);
    let err = null;
    if (row.src === 'ledger') {
      const l = row.row;
      const [first, ...rest] = entries;
      let added = [];
      if (rest.length) {
        const r2 = await supabase.from('finance_ledger').insert(rest.map(([k, v]) => ({ entry_date: l.entry_date, entry_type: l.entry_type, category: l.category, amount: v, payment_method: METHOD_OF[k], period: l.period || null, obligation_key: l.obligation_key || null, description: `${l.description || ''} (bölüm)`.trim() }))).select('id');
        err = r2.error; added = r2.data || [];
      }
      if (!err) {
        const r1 = await supabase.from('finance_ledger').update({ amount: first[1], payment_method: METHOD_OF[first[0]] }).eq('id', l.id).select('id');
        err = r1.error || (!r1.data?.length ? { message: 'satır güncellenemedi (oturum?)' } : null);
        if (err && added.length) await supabase.from('finance_ledger').delete().in('id', added.map((x) => x.id));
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

  const formTitle = { gelir: '➕ Para girdi', gider: '➖ Para çıktı', borc_alindi: '➕ Borç aldım', borc_odeme: '➖ Borç ödedim', virman: '🔁 Hesaplar arası aktarım', sayim: '🧮 Kasa sayımı', acilis: '📌 Açılış bakiyesi' };

  // ── 1) Para şu an nerede: hesap başına Aralık toplamı + 16.12'den bu yana giren/çıkan + şu an ──
  const today = todayIst();
  const acct = useMemo(() => {
    const blank = () => ({ totalIn: 0, inNow: 0, outNow: 0, inReal: 0, outReal: 0, now: 0 });
    const r = {};
    ACCOUNTS.forEach((a) => { r[a.key] = blank(); });
    ledger.filter((l) => l.entry_type === 'gelir' && String(l.entry_date || '') >= LEDGER_FROM && String(l.entry_date || '') <= today).forEach((l) => {
      const k = accountOfLedger(l);
      const t = r[k] || (r[k] = blank());
      t.totalIn += Number(l.amount || 0);
    });
    lines.filter((x) => x.date <= today).forEach((x) => {
      const t = r[x.account] || (r[x.account] = blank());
      if (x.amount >= 0) t.inNow += x.amount; else t.outNow += -x.amount;
      if (x.kind !== 'virman') { if (x.amount >= 0) t.inReal += x.amount; else t.outReal += -x.amount; }
      t.now += x.amount;
    });
    return r;
  }, [ledger, lines, today]);
  const posWait = pos.filter((p) => !p.arrived).reduce((t, p) => t + p.net, 0); // yarın bankaya düşecek
  const sysNow = (key) => (acct[key]?.now || 0) - (key === 'gulex' ? posWait : 0);
  const lastPos = pos.filter((p) => p.arrived).pop();
  const savePosRate = async () => {
    const rate = posRateFrom(lastPos?.amount, parseTutar(posNet));
    if (rate === null) { setStatusMsg?.(`Bankaya yatan tutarı girin (en çok ${money(lastPos?.amount)}).`); return; }
    setBusy(true);
    const { error } = await supabase.from('kasa_yukumluluk').upsert({ key: 'pos_komisyon', label: 'Banka POS kesintisi (%)', monthly_amount: rate, start_period: START.slice(0, 7), active: false, sort: 99 }, { onConflict: 'key' });
    setBusy(false);
    if (error) { setStatusMsg?.(`❌ Kaydedilmedi: ${error.message}`); return; }
    void recordStaffAction?.('POS_KESINTI', `%${rate}`, `${fmtDate(lastPos.day)} çekilen ${money(lastPos.amount)}, yatan ${money(parseTutar(posNet))}`);
    setStatusMsg?.(`✅ POS kesintisi %${String(rate).replace('.', ',')} olarak kaydedildi.`);
    setPosNet('');
    await loadMoves();
  };
  const acctKeys = ACCOUNTS.filter((a) => !['belirsiz', 'gulex_eur'].includes(a.key) || Math.abs(acct[a.key]?.now || 0) > 0.5 || acct[a.key]?.totalIn > 0).map((a) => a.key);
  const tryKeys = acctKeys.filter((k) => ACC[k].cur === 'TRY');
  const eurNow = (acct.nakit_eur?.now || 0) + (acct.gulex_eur?.now || 0);
  const company = useMemo(() => companySources(lines, today), [lines, today]);
  const sumKey = (f) => tryKeys.reduce((t, k) => t + (acct[k]?.[f] || 0), 0);

  // ── 2) Gelecek para: Airbnb / Expedia / misafir — bu ay, gelecek ay, sonrası ──
  const curM = today.slice(0, 7);
  const nextM = (() => { const [y, m] = curM.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; })();
  const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const mName = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1];
  const bucketOf = (d) => (!d || d.slice(0, 7) <= curM ? 'cur' : d.slice(0, 7) === nextM ? 'next' : 'later');
  const addDays = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const fxOf = (cur) => (cur === 'EUR' ? eurRate : cur === 'USD' ? Number(fxRates.USD || 0) : 1);
  const AIRBNB_FEE = 0.186; // net bilinmiyorsa tahmini Airbnb kesintisi
  const AIRBNB_BANK_DAYS = 7; // Airbnb CSV: gönderim (giriş+1) → hesaba geçiş 5-7 gün
  const EXPEDIA_PAY_DAYS = 38;
  const expected = useMemo(() => {
    const otaCollector = (r) => /airbnb_payout|expedia_payout|booking_payout/.test(String(r.payment_collector || ''));
    const codeOf = (r) => {
      const d = String(r.external_reservation_id || '').toUpperCase();
      if (/^HM[A-Z0-9]{6,12}$/.test(d)) return d;
      const m = String(r.reservation_code || '').toUpperCase().match(/HM[A-Z0-9]{8}/);
      return m ? m[0] : '';
    };
    const roomOf = (r) => r.rooms?.room_number || '?';
    const item = (r, date, amount, est, extra = '') => ({ id: r.id, date, amount, est, earned: r.check_in <= today, text: `Oda ${roomOf(r)} • ${fmtDate(r.check_in)} → ${fmtDate(r.check_out)}${extra}` });
    const groups = [
      { key: 'airbnb_banka', label: '🏠 Airbnb — gönderildi, bankaya geçecek', hint: 'Airbnb dosyasındaki "hesaba geçeceği tarih"', items: [] },
      { key: 'airbnb_yolda', label: '🏠 Airbnb — konaklama başladı, ödeme bekleniyor', hint: 'Airbnb girişten ~1 gün sonra gönderir, bankaya ~1 hafta içinde geçer', items: [] },
      { key: 'airbnb_ileri', label: '🏠 Airbnb — ileri rezervasyonlar', hint: 'giriş ayına yazılır', items: [] },
      { key: 'expedia', label: '✈️ Expedia — şirket euro IBAN’ına yatacak', hint: 'çıkıştan sonra ödeme talebi gönderilir, para talepten ~38 gün sonra gelir', items: [] },
      { key: 'misafir', label: '🧾 Misafirlerden alınacak (geçmiş)', hint: 'çıkış yapmış / konaklayan, ödenmemiş', items: [] },
      { key: 'otel_ileri', label: '🏨 Otelde tahsil edilecek (ileri)', hint: 'girişte alınacak kalan', items: [] },
    ];
    const G = Object.fromEntries(groups.map((g) => [g.key, g]));
    payoutsOnWay.forEach((p) => G.airbnb_banka.items.push({ id: p.payout_ref || p.line_date, date: p.arrival_date, amount: Number(p.paid_out ?? p.amount ?? 0), est: false, earned: true, text: `Ödeme ${p.payout_ref || ''} • gönderim ${fmtDate(p.line_date)}` }));
    resList.forEach((r) => {
      const fx = fxOf(r.currency);
      const gross = Number(r.guest_paid_total || 0);
      if (r.payment_collector === 'airbnb_payout' && gross > 0 && r.check_in >= LEDGER_FROM) {
        if (paidCodes.has(codeOf(r))) return;
        const knownNet = Number(r.net_payout_to_hotel || 0) > 0;
        const amt = (knownNet ? Number(r.net_payout_to_hotel) : gross * (1 - AIRBNB_FEE)) * fx;
        const payDate = addDays(r.check_in, AIRBNB_BANK_DAYS); // gönderim giriş+1, bankaya geçiş ~+5-7 gün
        if (r.check_in <= today) G.airbnb_yolda.items.push(item(r, payDate <= today ? addDays(today, 1) : payDate, amt, !knownNet));
        else G.airbnb_ileri.items.push(item(r, payDate, amt, !knownNet));
        return;
      }
      if (r.channel === 'expedia' && r.payment_collector === 'expedia_payout' && gross > 0 && !r.payment_breakdown?.ota_payout_received) {
        // 21.12.2026'dan beri sanal kart yok, EFT var: çıkıştan sonra talep gönderilir, talep + 38 gün
        const inv = r.payment_breakdown?.expedia_invoice_date;
        const due = addDays(inv || (r.check_out > today ? r.check_out : today), EXPEDIA_PAY_DAYS);
        const amt = (Number(r.net_payout_to_hotel || 0) > 0 ? Number(r.net_payout_to_hotel) : gross) * fx;
        G.expedia.items.push(item(r, due, amt, false, inv ? ` • talep ${fmtDate(inv)}` : r.check_out <= today ? ' • ⚠️ ödeme talebi gönderilmedi' : ' • çıkıştan sonra talep gönder'));
        return;
      }
      const rem = Number(r.remaining_balance || 0);
      if (otaCollector(r) || rem <= 0.5) return;
      if (r.check_in <= today && ['checked_in', 'checked_out', 'confirmed'].includes(r.status)) G.misafir.items.push(item(r, today, rem * fx, false));
      else if (r.check_in > today && r.status === 'confirmed') G.otel_ileri.items.push(item(r, r.check_in, rem * fx, false));
    });
    groups.forEach((g) => {
      g.items.sort((a, b) => (a.date < b.date ? -1 : 1));
      g.cur = 0; g.next = 0; g.later = 0;
      g.items.forEach((it) => { g[bucketOf(it.date)] += it.amount; });
      g.total = g.cur + g.next + g.later;
      g.est = g.items.some((it) => it.est);
    });
    return groups.filter((g) => g.items.length > 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resList, paidCodes, payoutsOnWay, eurRate, today]);
  const expTot = expected.reduce((t, g) => ({ cur: t.cur + g.cur, next: t.next + g.next, later: t.later + g.later, total: t.total + g.total }), { cur: 0, next: 0, later: 0, total: 0 });

  // ── Ciro: alınan + alınacak = toplam ──
  const SRC_OF_GROUP = { airbnb_banka: 'airbnb', airbnb_yolda: 'airbnb', airbnb_ileri: 'airbnb', expedia: 'expedia', misafir: 'otel', otel_ileri: 'otel' };
  const PERIODS = [['today', 'Bugün'], ['yesterday', 'Dün'], ['last7', 'Son 7 gün'], ['month', mName(curM)], ['next', mName(nextM)], ['all', 'Başından beri'], ['custom', '📅 Tarih seç']];
  const activeRange = period === 'custom' ? { from: custom.from, to: custom.to < custom.from ? custom.from : custom.to } : periodRange(period, today, LEDGER_FROM);
  const ciro = useMemo(() => ciroSummary({
    ledger: ledger.filter((l) => String(l.entry_date || '') >= LEDGER_FROM),
    expected: expected.flatMap((g) => g.items.map((it) => ({ source: SRC_OF_GROUP[g.key] || 'otel', date: it.date, amount: it.amount, earned: it.earned }))),
    range: activeRange, today, fx: { EUR: eurRate, USD: Number(fxRates.USD || 0) },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [ledger, expected, period, custom, today, eurRate]);
  // Gün / hafta / ay raporu: geçmiş dönemde bugüne kadar, gelecek dönemde rezervasyonlara göre
  const repRange = { from: activeRange.from < LEDGER_FROM ? LEDGER_FROM : activeRange.from, to: activeRange.from > today ? activeRange.to : activeRange.to < today ? activeRange.to : today };
  const paid = useMemo(() => airbnbPaidMap(payoutRows, today), [payoutRows, today]);
  const report = useMemo(() => periodReport({
    ledger, reservations: resList, range: repRange, group: repGroup, fx: { EUR: eurRate, USD: Number(fxRates.USD || 0) }, paid,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [ledger, resList, repRange.from, repRange.to, repGroup, eurRate, paid]);
  const statement = useMemo(() => monthStatement({
    ledger, reservations: resList, paid, from: LEDGER_FROM, today, fx: { EUR: eurRate, USD: Number(fxRates.USD || 0) },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [ledger, resList, paid, today, eurRate]);
  const audit = useMemo(() => otaAudit({ reservations: resList, paid, today, from: LEDGER_FROM }), [resList, paid, today]);
  const auditBad = audit.filter((x) => x.sorun);
  // Expedia başvuruları para gelene kadar hep görünür
  const auditMain = audit.filter((x) => x.sorun || (x.src === 'expedia' && x.durum !== 'geldi'));
  const AUDIT_TONE = { geldi: 'text-emerald-300', yolda: 'text-sky-300', bekliyor: 'text-gray-300', toplu: 'text-gray-300', iptal: 'text-gray-400', fark: 'text-amber-300', talep: 'text-amber-300', gecikti: 'text-rose-300', kod: 'text-rose-300' };
  const AUDIT_LABEL = { geldi: '✅ Geldi', yolda: '🚚 Yolda', bekliyor: '⏳ Bekliyor', toplu: '📦 Toplu ödeme', iptal: '↩️ İptal', fark: '⚠️ Fark', talep: '📨 Talep gönder', gecikti: '⛔ Gecikti', kod: '❓ Kod yok' };
  const trDates = (s) => s.replace(/(\d{4})-(\d{2})-(\d{2})/g, '$3.$2.$1');
  const repSum = report.reduce((t, x) => ({ dolu: t.dolu + x.dolu, gecelik: t.gecelik + x.gecelik, giren: t.giren + x.giren, gider: t.gider + x.gider + x.borc }), { dolu: 0, gecelik: 0, giren: 0, gider: 0 });
  const DAYS_TR = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  const repLabel = (x) => (repGroup === 'month' ? `${mName(x.key)} ${x.key.slice(0, 4)}` : repGroup === 'week' ? `${fmtDate(x.from).slice(0, 5)} – ${fmtDate(x.to).slice(0, 5)}` : `${fmtDate(x.key).slice(0, 5)} ${DAYS_TR[new Date(`${x.key}T12:00:00Z`).getUTCDay()]}`);
  const downloadReport = () => {
    const rows = [['Dönem', 'Dolu oda-gece', 'Gecelik ciro (₺)', 'Kasaya giren (₺)', 'Çıkan (₺)'], ...report.map((x) => [repLabel(x), x.dolu, Math.round(x.gecelik), Math.round(x.giren), Math.round(x.gider + x.borc)]), ['Toplam', repSum.dolu, Math.round(repSum.gecelik), Math.round(repSum.giren), Math.round(repSum.gider)]];
    const url = URL.createObjectURL(new Blob([`\ufeff${rows.map((r) => r.join(';')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `kasa-rapor-${repRange.from}_${repRange.to}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  // Gider yazılmadıysa "kalan" olduğundan yüksek görünür → uyar
  const lastExpense = ledger.reduce((m, l) => (l.entry_type !== 'gelir' && l.entry_date <= today && l.entry_date > m ? l.entry_date : m), '');
  const expenseGap = lastExpense ? Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${lastExpense}T12:00:00Z`)) / 86400000) : 0;
  const ciroPct = ciro.toplam > 0 ? Math.round((ciro.alinan / ciro.toplam) * 100) : 0;
  const SRC_LABEL = { otel: '🏨 Otel (nakit, POS, havale)', airbnb: '🏠 Airbnb', expedia: '✈️ Expedia', booking: '🅱️ Booking' };
  const lateCount = expected.find((g) => g.key === 'misafir')?.items.length || 0;
  const firstLoad = loadState === 'loading' && !ledger.length;

  const th = 'px-2 py-1.5 font-semibold text-gray-400 text-right whitespace-nowrap';
  const thL = th.replace('text-right', 'text-left');
  const td = 'px-2 py-1.5 text-right tabular-nums whitespace-nowrap';
  const box = 'rounded-2xl bg-black/25 border border-white/10 overflow-hidden';
  const boxHead = 'flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white/[0.04] border-b border-white/10';

  return (
    <section className="rounded-3xl bg-[#13244a] border border-amber-400/30 p-3 sm:p-5 space-y-3 text-sm">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif text-lg sm:text-xl font-bold text-white">💼 Kasa</h2>
        <button type="button" onClick={() => { setLoadState('loading'); void loadMoves(); onReload?.(); }} className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[12px] font-semibold">{loadState === 'loading' ? 'Yükleniyor…' : '🔄 Yenile'}</button>
      </header>

      {loadState === 'error' && (
        <div role="alert" className="rounded-xl bg-rose-500/15 border border-rose-400/50 px-3 py-2 text-[12px] text-rose-100">Kasanın bir kısmı yüklenemedi. Aşağıdaki rakamlar eksik olabilir; “Yenile”ye dokunun.</div>
      )}

      {/* 0) Ciro: alınan / alınacak / toplam */}
      <div className="rounded-2xl bg-black/25 border border-white/10 p-3 space-y-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Dönem">
          {PERIODS.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={period === k} onClick={() => setPeriod(k)} className={`shrink-0 min-h-[40px] px-3.5 rounded-xl text-[12.5px] font-bold border ${period === k ? 'bg-amber-400 text-black border-amber-300' : 'bg-white/5 text-gray-200 border-white/15'}`}>{l}</button>
          ))}
        </div>
        {period === 'custom' && (
          <div className="grid grid-cols-2 gap-2 text-[11px] text-gray-300 max-w-md">
            <label className="space-y-1"><span>Başlangıç</span><input type="date" className={inputCls} min={LEDGER_FROM} value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value || LEDGER_FROM }))} /></label>
            <label className="space-y-1"><span>Bitiş</span><input type="date" className={inputCls} min={custom.from} value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value || today }))} /></label>
          </div>
        )}
        {firstLoad ? (
          <div className="py-8 text-center text-gray-300 text-[13px]">Kasa yükleniyor…</div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-3">
                <div className="text-[12px] font-semibold text-emerald-200">Alınan ciro</div>
                <div className="text-lg sm:text-2xl font-bold text-white tabular-nums leading-tight mt-0.5">{money(ciro.alinan)}</div>
                <div className="text-[11px] text-emerald-200/80">kasaya / bankaya giren</div>
              </div>
              <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 p-3">
                <div className="text-[12px] font-semibold text-amber-200">Alacak</div>
                <div className="text-lg sm:text-2xl font-bold text-white tabular-nums leading-tight mt-0.5">{money(ciro.alinacak)}</div>
                <div className="text-[11px] text-amber-200/80">misafir geldi, para bekleniyor</div>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-xl bg-sky-500/15 border border-sky-400/40 p-3">
                <div className="text-[12px] font-semibold text-sky-200">Toplam ciro</div>
                <div className="text-xl sm:text-2xl font-bold text-white tabular-nums leading-tight mt-0.5">{money(ciro.toplam)}</div>
                <div className="text-[11px] text-sky-200/80">alınan + alacak</div>
              </div>
            </div>
            <div className="h-2.5 rounded-full bg-amber-400/30 overflow-hidden" role="img" aria-label={`Cironun yüzde ${ciroPct} kadarı alındı`}><div className="h-full bg-emerald-400" style={{ width: `${ciroPct}%` }} /></div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-gray-200 tabular-nums">
              <span>Alınan: <b className="text-emerald-300">%{ciroPct}</b></span>
              <span>Gider: <b className="text-rose-300">{money(ciro.gider)}</b></span>
              {ciro.borc > 0 && <span>Borç ödemesi: <b className="text-rose-300">{money(ciro.borc)}</b></span>}
              <span>Kalan (alınan − çıkan): <b className={ciro.net >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{money(ciro.net)}</b></span>
              {ciro.eur > 0 && <span className="text-gray-400">alınanın {money(ciro.eur, 'EUR')} kadarı euro</span>}
            </div>
            {ciro.ileri > 0 && (
              <div className="rounded-xl bg-white/[0.04] border border-dashed border-white/20 px-3 py-2 text-[12px] text-gray-200">📅 İleri rezervasyonlar: <b className="text-white tabular-nums">{money(ciro.ileri)}</b> <span className="text-gray-400">• misafir henüz gelmedi, iptal olabilir; ciroya katılmaz</span></div>
            )}
            {expenseGap >= 3 && activeRange.from <= today && activeRange.to >= addDaysIso(lastExpense, 1) && <div className="rounded-xl bg-amber-500/10 border border-amber-400/40 px-3 py-2 text-[12px] text-amber-100">⚠️ Son gider kaydı {fmtDate(lastExpense)}. {expenseGap} gündür gider yazılmadı; “kalan” gerçekte daha düşük olabilir.</div>}
            {ciro.kurEksik && <div className="text-[11px] text-amber-300">Euro/dolar kuru yüklenmedi; dövizli tahsilatlar ₺ toplamına katılmadı.</div>}
            <table className="w-full text-[12px]">
              <thead><tr className="border-b border-white/10"><th className="px-1.5 py-1.5 text-left font-semibold text-gray-400">Nereden</th><th className="px-1.5 py-1.5 text-right font-semibold text-emerald-300">Alınan</th><th className="px-1.5 py-1.5 text-right font-semibold text-amber-300">Alacak</th><th className="px-1.5 py-1.5 text-right font-semibold text-white">Toplam</th><th className="px-1.5 py-1.5 text-right font-semibold text-gray-400">İleri</th></tr></thead>
              <tbody>
                {Object.entries(SRC_LABEL).filter(([k]) => ciro.kaynak[k]).map(([k, l]) => (
                  <tr key={k} className="border-b border-white/5"><td className="px-1.5 py-2 text-gray-100">{l}</td><td className="px-1.5 py-2 text-right tabular-nums text-gray-100">{ciro.kaynak[k].alinan ? money(ciro.kaynak[k].alinan) : '—'}</td><td className="px-1.5 py-2 text-right tabular-nums text-gray-100">{ciro.kaynak[k].alinacak ? money(ciro.kaynak[k].alinacak) : '—'}</td><td className="px-1.5 py-2 text-right tabular-nums font-bold text-white">{money(ciro.kaynak[k].alinan + ciro.kaynak[k].alinacak)}</td><td className="px-1.5 py-2 text-right tabular-nums text-gray-400">{ciro.kaynak[k].ileri ? money(ciro.kaynak[k].ileri) : '—'}</td></tr>
                ))}
                {!Object.keys(ciro.kaynak).length && <tr><td colSpan={5} className="px-1.5 py-3 text-center text-gray-400">{period === 'today' ? 'Bugün kasaya henüz para girişi yazılmadı.' : 'Bu dönemde kayıt yok.'}</td></tr>}
              </tbody>
            </table>
            <div className="rounded-xl border border-white/10 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 bg-white/[0.04] border-b border-white/10">
                <span className="font-bold text-white text-[12.5px]">📊 Dönem raporu</span>
                <span className="flex items-center gap-1.5">
                  {[['day', 'Gün'], ['week', 'Hafta'], ['month', 'Ay']].map(([k, l]) => <button key={k} type="button" aria-pressed={repGroup === k} onClick={() => setRepGroup(k)} className={`min-h-[36px] px-2.5 rounded-lg text-[11.5px] font-bold ${repGroup === k ? 'bg-sky-400 text-black' : 'bg-white/10 text-gray-200'}`}>{l}</button>)}
                  <button type="button" onClick={downloadReport} className="min-h-[36px] px-2.5 rounded-lg text-[11.5px] font-bold bg-emerald-500/20 border border-emerald-400/40 text-emerald-200">Excel</button>
                </span>
              </div>
              <div className="max-h-[380px] overflow-y-auto">
                <table className="w-full text-[12px]">
                  <thead className="sticky top-0 bg-[#0f1c3a]"><tr><th className={`${thL}`}>{repGroup === 'day' ? 'Gün' : repGroup === 'week' ? 'Hafta' : 'Ay'}</th><th className={th}>{repGroup === 'day' ? 'Oda' : 'Gece'}</th><th className={th}>Gecelik ciro</th><th className={th}>Giren</th><th className={th}>Çıkan</th></tr></thead>
                  <tbody>
                    {[...report].reverse().map((x) => (
                      <tr key={x.key} className="border-t border-white/5"><td className="px-2 py-1.5 text-gray-100 whitespace-nowrap">{repLabel(x)}</td><td className={`${td} text-gray-300`}>{x.dolu || '—'}</td><td className={`${td} font-bold text-white`}>{x.gecelik ? money(x.gecelik) : '—'}</td><td className={`${td} text-emerald-300`}>{x.giren ? money(x.giren) : '—'}</td><td className={`${td} text-rose-300`}>{x.gider + x.borc ? money(x.gider + x.borc) : '—'}</td></tr>
                    ))}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-[#16264d]"><tr className="font-bold"><td className="px-2 py-1.5 text-white">Toplam</td><td className={`${td} text-gray-200`}>{repSum.dolu}</td><td className={`${td} text-white`}>{money(repSum.gecelik)}</td><td className={`${td} text-emerald-300`}>{money(repSum.giren)}</td><td className={`${td} text-rose-300`}>{money(repSum.gider)}</td></tr></tfoot>
                </table>
              </div>
              <div className="px-2.5 py-1.5 text-[10.5px] text-gray-400 border-t border-white/10">Gecelik ciro: o gece kalan misafirlerin otele kalan neti (Airbnb/Expedia dahil, ekstralar hariç). Giren: o gün kasaya veya bankaya giren para.</div>
            </div>
            {lateCount > 0 && <button type="button" onClick={() => { setOpenExp('misafir'); document.getElementById('kasa-gelecek')?.scrollIntoView({ behavior: 'smooth' }); }} className="w-full min-h-[40px] text-left rounded-xl bg-rose-500/10 border border-rose-400/40 px-3 text-[12px] text-rose-100">⚠️ {lateCount} konaklamanın ödemesi eksik. Listeyi göster</button>}
          </>
        )}
      </div>

      {/* Hızlı işlemler */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
        {Object.entries(formTitle).map(([k, t]) => (
          <button key={k} type="button" onClick={() => setForm({ kind: k, date: todayIst(), account: k === 'gider' ? 'gulex' : ['sayim', 'gelir'].includes(k) ? 'nakit_try' : 'belirsiz', category: k === 'gider' ? 'tedarik' : 'konaklama', from_account: 'gulex', to_account: 'nakit_try' })} className={`min-h-[44px] px-3 rounded-xl border font-bold text-[12.5px] ${k === 'gelir' ? 'bg-emerald-500 text-black border-emerald-300' : k === 'gider' ? 'bg-rose-500 text-white border-rose-300' : 'bg-white/10 text-white border-white/15'}`}>{t}</button>
        ))}
      </div>
      {form && (
        <div className="rounded-2xl bg-black/40 border border-white/20 p-3 space-y-2">
          <div className="font-bold text-white text-[13px]">{formTitle[form.kind]}</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-gray-300">
            <label className="space-y-1"><span>Tarih</span><input type="date" className={inputCls} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
            <label className="space-y-1"><span>{form.kind === 'sayim' ? 'Sayılan tutar' : 'Tutar'}</span><input inputMode="decimal" className={inputCls} value={form.amount || ''} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="0" /></label>
            {form.kind === 'virman' ? (
              <>
                <label className="space-y-1"><span>Nereden</span><select className={inputCls} value={form.from_account} onChange={(e) => setForm({ ...form, from_account: e.target.value })}>{REAL_ACCOUNTS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
                <label className="space-y-1"><span>Nereye</span><select className={inputCls} value={form.to_account} onChange={(e) => setForm({ ...form, to_account: e.target.value })}>{REAL_ACCOUNTS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
              </>
            ) : (
              <label className="space-y-1"><span>{form.kind === 'borc_odeme' || form.kind === 'gider' ? 'Hangi hesaptan çıktı' : form.kind === 'gelir' ? 'Hangi hesaba girdi' : form.kind === 'sayim' ? 'Sayılan hesap' : 'Hangi hesaba girdi'}</span><select className={inputCls} value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })}>{(form.kind === 'gelir' ? INCOME_ACCOUNTS : form.kind === 'gider' ? REAL_ACCOUNTS : ACCOUNTS).map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
            )}
            {(form.kind === 'gelir' || form.kind === 'gider') && (
              <label className="space-y-1"><span>Ne için</span><select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{(form.kind === 'gelir' ? [['konaklama', 'Konaklama'], ['bahce', 'Arka Bahçe'], ['oda_ekstra', 'Oda ekstrası'], ['genel', 'Diğer']] : [['tedarik', 'Market / mutfak'], ['temizlik', 'Temizlik'], ['bakim', 'Bakım / onarım'], ['fatura', 'Fatura'], ['reklam', 'Reklam'], ['maas', 'Maaş / avans'], ['genel', 'Diğer']]).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            )}
            {['borc_alindi', 'borc_odeme'].includes(form.kind) && (
              <label className="space-y-1"><span>Kişi</span><input className={inputCls} list="kasa-debtors" value={form.counterparty || ''} onChange={(e) => setForm({ ...form, counterparty: e.target.value })} placeholder="ör. Bilal abi" /></label>
            )}
            <label className="space-y-1 col-span-2 sm:col-span-4"><span>Not</span><input className={inputCls} value={form.note || ''} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder={form.kind === 'gelir' ? 'ör. Oda 4 minibar' : form.kind === 'gider' ? 'ör. market alışverişi' : 'Açıklama'} /></label>
          </div>
          <datalist id="kasa-debtors">{debts.map((d) => <option key={d.name} value={d.name} />)}</datalist>
          {form.kind === 'sayim' && <div className="text-[11px] text-gray-300">{form.account === 'gulex' ? 'Bankada olması gereken' : 'Sistem bakiyesi'}: <b className="tabular-nums">{money(sysNow(form.account), ACC[form.account]?.cur)}</b> — farkı otomatik kaydederim.</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setForm(null)} className="px-3 py-1.5 rounded-lg bg-white/10 text-white text-xs">Vazgeç</button>
            <button type="button" disabled={busy} onClick={saveMove} className="px-4 py-1.5 rounded-lg bg-emerald-500 text-black font-bold text-xs disabled:opacity-50">Kaydet</button>
          </div>
        </div>
      )}

      {/* 1) Para şu an nerede */}
      <div className={box}>
        <div className={boxHead}><span className="font-bold text-white text-[13px]">Para şu an nerede: {money(sumKey('now'))}{eurNow ? ` + ${money(eurNow, 'EUR')}` : ''}</span><span className="text-[10.5px] text-gray-400">{RESET_NOTE}</span></div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead><tr className="border-b border-white/10"><th className={`${thL}`}>Hesap</th><th className={`${th} hidden sm:table-cell`}>Toplam giren</th><th className={`${th} hidden sm:table-cell`}>Giren</th><th className={`${th} hidden sm:table-cell`}>Çıkan</th><th className={`${th} text-white`}>Şu an</th></tr></thead>
            <tbody>
              {acctKeys.map((k) => {
                const a = ACC[k]; const t = acct[k];
                return (
                  <tr key={k} onClick={() => setAccFilter(accFilter === k ? 'all' : k)} className={`border-b border-white/5 cursor-pointer ${accFilter === k ? 'bg-sky-500/10' : 'hover:bg-white/[0.03]'} ${k === 'belirsiz' ? 'bg-amber-500/10' : ''}`}>
                    <td className="px-2 py-1.5 text-gray-100">
                      <div className="font-semibold">{a.icon} {a.label}</div>
                      <div className="sm:hidden text-[12px] tabular-nums"><span className="text-emerald-300">+{money(t.inNow, a.cur)}</span> <span className="text-rose-300">−{money(t.outNow, a.cur)}</span></div>
                      {a.hint && <div className="text-[11px] text-gray-400 max-w-[260px]">{a.hint}</div>}
                      {k === 'gulex' && posWait > 0 && <div className="text-[11px] text-amber-200">{money(posWait)} yarın bankaya düşecek (bugünkü POS)</div>}
                    </td>
                    <td className={`${td} text-gray-300 hidden sm:table-cell`}>{money(t.totalIn, a.cur)}</td>
                    <td className={`${td} text-emerald-300 hidden sm:table-cell`}>{t.inNow ? `+${money(t.inNow, a.cur)}` : '—'}</td>
                    <td className={`${td} text-rose-300 hidden sm:table-cell`}>{t.outNow ? `−${money(t.outNow, a.cur)}` : '—'}</td>
                    <td className={`${td} font-bold ${t.now < 0 ? 'text-rose-300' : 'text-white'}`}>{money(t.now, a.cur)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr className="bg-white/[0.05] font-bold"><td className="px-2 py-1.5 text-white">Toplam (₺)</td><td className={`${td} text-gray-200 hidden sm:table-cell`}>{money(sumKey('totalIn'))}</td><td className={`${td} text-emerald-300 hidden sm:table-cell`}>+{money(sumKey('inReal'))}</td><td className={`${td} text-rose-300 hidden sm:table-cell`}>−{money(sumKey('outReal'))}</td><td className={`${td} text-white`}>{money(sumKey('now'))}</td></tr></tfoot>
          </table>
        </div>
      </div>

      {/* 1b) Şirket hesabı: nereden geldi, nereye gitti */}
      <details className={box}>
        <summary className="cursor-pointer select-none px-3 py-2.5 text-[13px] font-bold text-white">🏦 Şirket hesabı: <span className="tabular-nums text-emerald-300">{money(acct.gulex?.now || 0)}</span></summary>
        <div className="grid gap-3 border-t border-white/10 p-3 text-[12.5px] sm:grid-cols-2">
          <p className="sm:col-span-2 text-gray-200">Bugün bankada görünmesi gereken: <b className="tabular-nums text-white">{money(sysNow('gulex'))}</b>{posWait > 0 && <> • yarın düşecek POS: <b className="tabular-nums text-amber-200">{money(posWait)}</b></>}</p>
          {[['Gelen', company.in, 'text-emerald-300', '+'], ['Harcanan', company.out, 'text-rose-300', '−']].map(([title, list, tone, sign]) => (
            <div key={title}>
              <h3 className="mb-1 font-bold text-gray-200">{title}</h3>
              {list.length === 0 && <p className="text-gray-400">Kayıt yok.</p>}
              {list.map((x) => <div key={x.label} className="flex justify-between gap-3 border-b border-white/5 py-1.5"><span className="min-w-0 break-words text-gray-100">{x.label}{x.count > 1 ? <span className="text-gray-400"> ({x.count})</span> : null}</span><b className={`shrink-0 tabular-nums ${tone}`}>{sign}{money(x.amount)}</b></div>)}
            </div>
          ))}
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px] text-gray-300">Bankadaki rakam farklıysa girin, fark ayrıca yazılır.</p>
            <button type="button" onClick={() => setForm({ kind: 'sayim', date: todayIst(), account: 'gulex', note: 'Banka bakiyesi' })} className="min-h-[44px] rounded-xl bg-white/10 px-3 font-bold text-white hover:bg-white/20">Bankadaki bakiyeyi gir</button>
          </div>
          {lastPos && (
            <div className="sm:col-span-2 space-y-2 rounded-xl border border-white/10 bg-black/25 p-2.5">
              <p className="text-gray-100"><b>Banka POS kesintisi: {posRate > 0 ? `%${String(posRate).replace('.', ',')}` : 'girilmedi'}</b>{posRate > 0 ? ' • her çekimden kendiliğinden düşülür' : ' • girilene kadar POS tam tutarıyla sayılır'}</p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-[170px] flex-1 space-y-1 text-[12px] text-gray-300"><span>{fmtDate(lastPos.day)} günü {money(lastPos.amount)} çekildi. Bankaya kaç yattı?</span><input inputMode="decimal" className={inputCls} value={posNet} onChange={(e) => setPosNet(e.target.value)} /></label>
                <button type="button" disabled={busy || !posNet} onClick={savePosRate} className="min-h-[44px] rounded-xl bg-emerald-500 px-4 font-bold text-black disabled:opacity-50">Kaydet</button>
              </div>
            </div>
          )}
        </div>
      </details>

      {unassigned.length > 0 && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-400/50 p-2.5 space-y-1.5">
          <div className="font-bold text-amber-200 text-[12px]">⚠️ Hesabı belli olmayan {unassigned.length} hareket — dağıtınca bakiyeler doğru çıkar</div>
          {unassigned.map((x) => (
            <div key={x.id} className="flex items-center gap-2 rounded-lg bg-black/30 px-2.5 py-1.5 text-[11.5px]">
              <span className="text-gray-100 min-w-0 flex-1 break-words"><b className="tabular-nums">{fmtDate(x.date)}</b> • {x.desc}</span>
              <b className={`tabular-nums ${x.amount < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{money(x.amount)}</b>
              <button type="button" onClick={() => setSplit({ row: x, parts: {} })} className="px-2 py-1 rounded-md bg-amber-400 text-black font-bold text-[11px] shrink-0">Dağıt</button>
            </div>
          ))}
        </div>
      )}
      {split && (
        <div className="rounded-2xl bg-black/40 border border-amber-400/50 p-3 space-y-2">
          <div className="font-bold text-white text-[12.5px]">Dağıt: {split.row.desc.slice(0, 80)} — <span className="tabular-nums">{money(Math.abs(split.row.amount))}</span></div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {REAL_ACCOUNTS.filter((a) => a.cur === 'TRY').map((a) => (
              <label key={a.key} className="text-[11px] text-gray-300 space-y-1"><span>{a.icon} {a.label}</span>
                <input inputMode="decimal" className={inputCls} value={split.parts[a.key] || ''} onChange={(e) => setSplit((sp) => ({ ...sp, parts: { ...sp.parts, [a.key]: e.target.value } }))} placeholder="0" />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-gray-300 tabular-nums">Girilen: {money(Object.values(split.parts).reduce((t, v) => t + (parseTutar(v)), 0))} / {money(Math.abs(split.row.amount))}</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSplit(null)} className="px-3 py-1.5 rounded-lg bg-white/10 text-white">Vazgeç</button>
              <button type="button" disabled={busy} onClick={saveSplit} className="px-3 py-1.5 rounded-lg bg-emerald-500 text-black font-bold disabled:opacity-50">Kaydet</button>
            </div>
          </div>
        </div>
      )}

      {/* 2) Ay ay döküm */}
      {statement.length > 0 && (
        <div className={box}>
          <div className={boxHead}><span className="font-bold text-white text-[13px]">🗓️ Ay ay döküm</span><span className="text-[10.5px] text-gray-400">o ay giriş yapan misafirlerin parası • aya dokun → kaynaklar</span></div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead><tr className="border-b border-white/10"><th className={thL}>Ay</th><th className={`${th} text-white`}>Satış</th><th className={th}>Aldık</th><th className={th}>Alacağız</th><th className={th}>İleri</th><th className={th}>Gider</th></tr></thead>
              <tbody>
                {statement.filter((m) => m.satis || m.ileri || m.gider || m.borc).map((m) => (
                  <React.Fragment key={m.key}>
                    <tr onClick={() => setOpenMonth(openMonth === m.key ? '' : m.key)} className="border-b border-white/5 cursor-pointer hover:bg-white/[0.03]">
                      <td className="px-2 py-2 text-gray-100 font-semibold whitespace-nowrap">{openMonth === m.key ? '▾' : '▸'} {mName(m.key)} {m.key.slice(0, 4)}</td>
                      <td className={`${td} font-bold text-white`}>{m.satis ? money(m.satis) : '—'}</td>
                      <td className={`${td} text-emerald-300`}>{m.alinan ? money(m.alinan) : '—'}</td>
                      <td className={`${td} text-amber-300`}>{m.alacak > 0.5 ? money(m.alacak) : '—'}</td>
                      <td className={`${td} text-gray-400`}>{m.ileri ? money(m.ileri) : '—'}</td>
                      <td className={`${td} text-rose-300`}>{m.gider + m.borc ? money(m.gider + m.borc) : '—'}</td>
                    </tr>
                    {openMonth === m.key && Object.entries(m.kaynak).map(([k, v]) => (
                      <tr key={k} className="bg-black/30 text-[11.5px]">
                        <td className="pl-6 pr-2 py-1.5 text-gray-300">{SRC_LABEL[k] || k}{v.adet ? <span className="text-gray-500"> ({v.adet})</span> : null}</td>
                        <td className={`${td} text-gray-100`}>{v.satis ? money(v.satis) : '—'}</td><td className={`${td} text-emerald-300`}>{v.alinan ? money(v.alinan) : '—'}</td><td className={`${td} text-amber-300`}>{v.alacak > 0.5 ? money(v.alacak) : '—'}</td><td className={`${td} text-gray-400`}>{v.ileri ? money(v.ileri) : '—'}</td><td className={td} />
                      </tr>
                    ))}
                    {(openMonth === m.key || m.key === curM) && (Object.keys(m.sonra).length > 0 || m.onceki > 0.5) && (
                      <tr className="bg-sky-500/[0.07]"><td colSpan={6} className="px-3 py-2 text-[11.5px] text-gray-200 space-y-0.5">
                        {Object.entries(m.sonra).sort().map(([k, v]) => { const [ay, src] = k.split('|'); return <div key={k}>➡️ {mName(m.key)} konaklaması, parası {ay === 'talep' ? <b className="text-amber-300">talep gönderilince</b> : <b className="text-sky-300">{mName(ay)} {ay.slice(0, 4)}</b>} gelecek: {SRC_LABEL[src]} <b className="tabular-nums">{money(v)}</b></div>; })}
                        {m.onceki > 0.5 && <div>⬅️ Önceki ayların konaklamasından bu ay girecek para: <b className="tabular-nums text-emerald-300">{money(m.onceki)}</b></div>}
                      </td></tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-3 py-1.5 text-[10.5px] text-gray-400 border-t border-white/10">Para kasaya girdiği ayın gelirine yazılır; ayı geçen ödemeler mavi satırda. Satış = aldık + alacağız (otele kalan net, ekstralar hariç). İleri: misafir henüz gelmedi, iptal olabilir.</div>
        </div>
      )}

      {/* 2b) Airbnb / Expedia denetimi */}
      {audit.length > 0 && (
        <div className={box}>
          <div className={boxHead}>
            <span className="font-bold text-white text-[13px]">🔎 Airbnb & Expedia takibi {auditBad.length ? <span className="text-amber-300 font-semibold">• {auditBad.length} iş var</span> : <span className="text-emerald-300 font-semibold">• sorun yok</span>}</span>
            <button type="button" onClick={() => setAuditAll(!auditAll)} className="min-h-[36px] px-2.5 rounded-lg bg-white/10 text-gray-100 font-bold text-[11px]">{auditAll ? 'Kısa liste' : `Hepsini göster (${audit.length})`}</button>
          </div>
          <div className="px-3 py-1.5 text-[11.5px] text-gray-300 flex flex-wrap gap-x-3 gap-y-1">{['geldi', 'yolda', 'bekliyor', 'iptal'].map((k) => { const n = audit.filter((x) => x.durum === k).length; return n ? <span key={k} className={AUDIT_TONE[k]}>{AUDIT_LABEL[k]}: <b>{n}</b></span> : null; })}</div>
          <div className="max-h-[360px] overflow-y-auto divide-y divide-white/5">
            {(auditAll ? audit : auditMain).map((x) => (
              <div key={x.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]">
                <div className="min-w-0"><div className="text-gray-100">{x.src === 'airbnb' ? '🏠' : '✈️'} Oda {x.r.rooms?.room_number || '?'} • {fmtDate(x.r.check_in).slice(0, 5)}–{fmtDate(x.r.check_out).slice(0, 5)} <span className="text-gray-500">{x.r.external_reservation_id || x.r.reservation_code}</span></div><div className="text-[11px] text-gray-400">{trDates(x.metin)}</div></div>
                <div className="shrink-0 text-right"><div className={`font-bold ${AUDIT_TONE[x.durum]}`}>{AUDIT_LABEL[x.durum]}</div><div className="tabular-nums text-gray-200">{money(x.gelen ?? x.beklenen, x.cur)}</div></div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2c) Gelecek para */}
      {expected.length > 0 && (
        <div id="kasa-gelecek" className={`${box} scroll-mt-24`}>
          <div className={boxHead}><span className="font-bold text-white text-[13px]">Alınacak para (ayrıntı)</span><span className="text-[10.5px] text-gray-400">ödeme gününe göre • satıra dokun → liste{expected.some((g) => g.est) ? ' • ~ tahmini net' : ''}</span></div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead><tr className="border-b border-white/10"><th className={`${thL}`}>Kaynak</th><th className={th}>{mName(curM)}</th><th className={th}>{mName(nextM)}</th><th className={th}>Sonrası</th><th className={`${th} text-white`}>Toplam</th></tr></thead>
              <tbody>
                {expected.map((g) => (
                  <React.Fragment key={g.key}>
                    <tr onClick={() => setOpenExp(openExp === g.key ? null : g.key)} className="border-b border-white/5 cursor-pointer hover:bg-white/[0.03]">
                      <td className="px-2 py-1.5 text-gray-100"><div className="font-semibold">{openExp === g.key ? '▾' : '▸'} {g.label} <span className="text-gray-500 font-normal">({g.items.length})</span></div><div className="text-[10px] text-gray-500">{g.hint}</div></td>
                      <td className={`${td} text-emerald-300`}>{g.cur ? money(g.cur) : '—'}</td>
                      <td className={`${td} text-sky-300`}>{g.next ? money(g.next) : '—'}</td>
                      <td className={`${td} text-gray-300`}>{g.later ? money(g.later) : '—'}</td>
                      <td className={`${td} font-bold text-white`}>{g.est ? '~' : ''}{money(g.total)}</td>
                    </tr>
                    {openExp === g.key && (
                      <tr className="bg-black/30"><td colSpan={5} className="px-2 py-1.5">
                        <div className="max-h-64 overflow-y-auto divide-y divide-white/5">
                          {g.items.map((it) => (
                            <div key={`${g.key}-${it.id}`} className="flex items-center justify-between gap-2 py-1 text-[11.5px]">
                              <span className="text-gray-200 min-w-0 truncate">{it.text}</span>
                              <span className="shrink-0 tabular-nums text-gray-400">{fmtDate(it.date)} <b className="text-white ml-1">{it.est ? '~' : ''}{money(it.amount)}</b></span>
                            </div>
                          ))}
                        </div>
                      </td></tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
              <tfoot><tr className="bg-white/[0.05] font-bold"><td className="px-2 py-1.5 text-white">Toplam</td><td className={`${td} text-emerald-300`}>{money(expTot.cur)}</td><td className={`${td} text-sky-300`}>{money(expTot.next)}</td><td className={`${td} text-gray-200`}>{money(expTot.later)}</td><td className={`${td} text-white`}>{money(expTot.total)}</td></tr></tfoot>
            </table>
          </div>
          {!eurRate && <div className="px-3 py-1.5 text-[10.5px] text-amber-300">€ kuru yüklenmedi — Expedia tutarları eksik görünebilir.</div>}
        </div>
      )}

      {/* 3) Kira ve sabit ödemeler */}
      {obligations.length > 0 && (
        <div className={box}>
          <div className={boxHead}>
            <span className="font-bold text-white text-[13px]">🏠 Kira ve sabit ödemeler {obOpen > 0.5 ? <span className="text-rose-300 font-semibold">• kalan {money(obOpen)}</span> : <span className="text-emerald-300 font-semibold">• hepsi ödendi</span>}</span>
            <button type="button" onClick={() => setObForm({ key: (obActive[2][0] || obligations[0])?.key, period: curPeriod, date: todayIst(), account: 'gulex' })} className="px-2.5 py-1 rounded-lg bg-fuchsia-400 text-black font-bold text-[11px]">+ Ödeme gir</button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto px-3 py-2 border-b border-white/10" role="tablist" aria-label="Kişi ve kira hesapları">
            {OB_TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={obActive[0] === k} onClick={() => setObTab(k)} className={`min-h-[36px] shrink-0 px-3 rounded-lg text-[11.5px] font-bold ${obActive[0] === k ? 'bg-fuchsia-400 text-black' : 'bg-white/10 text-gray-100'}`}>{l}</button>)}
          </div>
          {obActive[2].map((o) => {
            const rows = obRows.filter((r) => r.o.key === o.key);
            const debt = owesUs(o); const debtSum = debt.reduce((t, r) => t + Number(r.remaining_balance), 0);
            const other = otherPaid(o); const left = rows.reduce((t, r) => t + r.left, 0);
            return (
              <div key={o.key} className="p-3 space-y-2.5 border-b border-white/10 last:border-b-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2"><b className="text-white text-[13px]">{o.label}</b><span className="text-[11px] text-gray-400">ayda {money(o.monthly_amount)}{o.due_day ? ` • her ayın ${o.due_day}'i` : ''}</span></div>
                {rows.map((r) => (
                  <div key={r.period} className="rounded-xl bg-black/25 border border-white/10 overflow-hidden">
                    <div className="grid grid-cols-3 gap-2 px-3 py-2 text-[11px] text-gray-400"><div>{PERIOD_TR(r.period)}<div className="text-gray-100 font-bold text-[13px] tabular-nums">{money(r.due)}</div></div><div>Ödenen<div className="text-emerald-300 font-bold text-[13px] tabular-nums">{money(r.paid)}</div></div><div>{r.paid > r.due + 0.5 ? 'Fazla ödenen' : 'Kalan'}<div className={`font-bold text-[13px] tabular-nums ${r.left > 0.5 ? 'text-rose-300' : 'text-emerald-300'}`}>{money(r.paid > r.due + 0.5 ? r.paid - r.due : r.left)}</div></div></div>
                    {r.pays.length > 0 && <table className="w-full text-[11.5px]"><thead><tr className="border-t border-white/10"><th className={thL}>Tarih</th><th className={thL}>Tür</th><th className={th}>Tutar</th><th className={th}>Sonra kalan</th></tr></thead><tbody>
                      {payTrail(r.due, r.pays).map((x) => (
                        <tr key={x.row.id} className="border-t border-white/5 align-top"><td className="px-2 py-1.5 text-gray-200 whitespace-nowrap">{fmtDate(x.row.entry_date)}</td><td className="px-2 py-1.5"><span className={x.tur === 'Ödeme' ? 'text-emerald-300' : 'text-amber-300'}>{x.tur}</span><div className="text-[10.5px] text-gray-500 max-w-[260px]">{ACC[accountOfLedger(x.row)]?.label || ''}{payNote(x.row) ? ` • ${payNote(x.row)}` : ''}</div></td><td className={`${td} text-gray-100`}>{money(x.amount)}</td><td className={`${td} ${x.kalan > 0.5 ? 'text-rose-300' : 'text-emerald-300'}`}>{money(Math.max(0, x.kalan))}</td></tr>
                      ))}
                    </tbody></table>}
                    {!r.pays.length && <div className="px-3 pb-2 text-[11.5px] text-gray-400">Bu ay için ödeme girilmedi.</div>}
                  </div>
                ))}
                {debt.length > 0 && <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 px-3 py-2 text-[11.5px] text-gray-100"><b className="text-amber-300">{o.counterparty} bize borçlu: {money(debtSum)}</b>{debt.map((r) => <div key={r.id} className="text-gray-300">Oda {r.rooms?.room_number || '?'} • {fmtDate(r.check_in)}–{fmtDate(r.check_out)} • {money(r.remaining_balance)}</div>)}<div className="mt-1 text-gray-200">Düşülürse ona kalan ödeme: <b className="tabular-nums">{money(Math.max(0, left - debtSum))}</b> <span className="text-gray-400">(henüz düşülmedi)</span></div></div>}
                {other.length > 0 && <div className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 text-[11.5px] text-gray-300"><b className="text-gray-100">Aylığa sayılmayan ödemeler</b>{other.map((l) => <div key={l.id} className="mt-0.5"><span className="tabular-nums text-gray-100">{fmtDate(l.entry_date)} • {money(l.amount)}</span> • {l.description}</div>)}</div>}
              </div>
            );
          })}
          {obActive[0] === 'ozet' && <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead><tr className="border-b border-white/10"><th className={`${thL}`}>Ödeme</th><th className={`${th} hidden sm:table-cell`}>Tutar</th><th className={th}>Ödenen</th><th className={th}>Kalan</th><th className={`${thL}`}>Durum</th></tr></thead>
              <tbody>
                {obRows.map((r) => (
                  <tr key={`${r.o.key}-${r.period}`} className="border-b border-white/5 align-top">
                    <td className="px-2 py-1.5 text-gray-100"><div className="font-semibold">{r.o.label}</div><div className="text-[10px] text-gray-500">{PERIOD_TR(r.period)}{r.pays.length ? ` • ${r.pays.map((l) => `${fmtDate(l.entry_date)} ${money(l.amount)}`).join(', ')}` : ''}</div></td>
                    <td className={`${td} text-gray-300 hidden sm:table-cell`}>{money(r.due)}</td>
                    <td className={`${td} text-emerald-300`}>{money(r.paid)}</td>
                    <td className={`${td} font-bold ${r.left > 0.5 ? 'text-rose-300' : 'text-emerald-300'}`}>{money(r.left)}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap text-[11px] font-bold">{r.left <= 0.5 ? <span className="text-emerald-300">✅ Ödendi</span> : r.late ? <span className="text-rose-300">⛔ Gecikti</span> : r.paid > 0 ? <span className="text-amber-300">◐ Kısmi</span> : <span className="text-amber-300">○ Bekliyor</span>}{r.left > 0.5 && r.dueDate ? <div className="font-normal text-gray-500">son {fmtDate(r.dueDate)}</div> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
          {obForm && (
            <div className="border-t border-white/10 p-3 grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px] text-gray-300">
              <label className="space-y-1 col-span-2"><span>Ödeme</span><select className={inputCls} value={obForm.key} onChange={(e) => setObForm({ ...obForm, key: e.target.value })}>{obligations.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
              <label className="space-y-1"><span>Dönem (ay)</span><input type="month" className={inputCls} value={obForm.period} onChange={(e) => setObForm({ ...obForm, period: e.target.value || curPeriod })} /></label>
              <label className="space-y-1"><span>Ödeme tarihi</span><input type="date" className={inputCls} value={obForm.date} onChange={(e) => setObForm({ ...obForm, date: e.target.value })} /></label>
              <label className="space-y-1"><span>Tutar</span><input inputMode="decimal" className={inputCls} value={obForm.amount || ''} onChange={(e) => setObForm({ ...obForm, amount: e.target.value })} placeholder="0" /></label>
              <label className="space-y-1"><span>Hangi hesaptan</span><select className={inputCls} value={obForm.account} onChange={(e) => setObForm({ ...obForm, account: e.target.value })}>{REAL_ACCOUNTS.filter((a) => a.cur === 'TRY').map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select></label>
              <label className="flex items-center gap-2 min-h-[36px] sm:self-end"><input type="checkbox" className="h-4 w-4" checked={!!obForm.avans} onChange={(e) => setObForm({ ...obForm, avans: e.target.checked })} /><span>Avans</span></label>
              <label className="space-y-1 col-span-2 sm:col-span-4"><span>Not</span><input className={inputCls} value={obForm.note || ''} onChange={(e) => setObForm({ ...obForm, note: e.target.value })} placeholder="ör. 1. parça" /></label>
              <div className="flex items-end justify-end gap-2 col-span-2 sm:col-span-1"><button type="button" onClick={() => setObForm(null)} className="px-3 py-2 rounded-lg bg-white/10 text-white">Vazgeç</button><button type="button" disabled={busy} onClick={saveObPay} className="px-3 py-2 rounded-lg bg-emerald-500 text-black font-bold disabled:opacity-50">Kaydet</button></div>
            </div>
          )}
        </div>
      )}

      {/* 4) Borçlarımız */}
      {debts.length > 0 && (
        <div className={box}>
          <div className={boxHead}><span className="font-bold text-white text-[13px]">🤝 Borçlarımız {debts.some((d) => d.left > 0) && <span className="text-amber-300 font-semibold">• kalan {money(debts.reduce((t, d) => t + Math.max(0, d.left), 0))}</span>}</span><span className="text-[10.5px] text-gray-400">gelir değildir, geri ödenecek</span></div>
          <table className="w-full text-[12px]">
            <thead><tr className="border-b border-white/10"><th className={`${thL}`}>Kişi</th><th className={th}>Alınan</th><th className={th}>Ödenen</th><th className={`${th} text-white`}>Kalan</th></tr></thead>
            <tbody>
              {debts.map((d) => (
                <tr key={d.name} className="border-b border-white/5"><td className="px-2 py-1.5 text-gray-100 font-semibold">{d.name}</td><td className={`${td} text-gray-300`}>{money(d.taken)}</td><td className={`${td} text-emerald-300`}>{money(d.paid)}</td><td className={`${td} font-bold ${d.left > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>{money(d.left)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 5) Hareket dökümü (kapalı) */}
      <details className="rounded-2xl bg-black/25 border border-white/10 group">
        <summary className="cursor-pointer select-none px-3 py-2 font-bold text-white text-[13px] flex items-center justify-between gap-2">
          <span>📒 Hareket dökümü <span className="text-gray-400 font-normal">({shown.length})</span></span>
          <span className="text-[11px] font-normal text-gray-400">Gelir {money(pnl.inc)} • Gider {money(pnl.exp)} • Net <b className={pnl.net >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{money(pnl.net)}</b></span>
        </summary>
        <div className="px-3 pb-3 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {[['today', 'Bugün'], ['yesterday', 'Dün'], ['week', 'Hafta'], ['month', 'Ay'], ['all', 'Tümü']].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setQuick(k)} className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white font-semibold">{l}</button>
            ))}
            <input type="date" value={range.from} min={START} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value || START }))} className="rounded-md bg-black/40 border border-white/15 px-1.5 py-1 text-white" aria-label="Başlangıç" />
            <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value || todayIst() }))} className="rounded-md bg-black/40 border border-white/15 px-1.5 py-1 text-white" aria-label="Bitiş" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <select value={accFilter} onChange={(e) => setAccFilter(e.target.value)} className="rounded-md bg-black/40 border border-white/15 px-1.5 py-1 text-white"><option value="all">Tüm hesaplar</option>{ACCOUNTS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</select>
            <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} className="rounded-md bg-black/40 border border-white/15 px-1.5 py-1 text-white"><option value="all">Tüm hareketler</option><option value="gelir">Gelir</option><option value="gider">Gider</option><option value="borc_alindi">Borç alındı</option><option value="borc_odeme">Borç ödendi</option><option value="virman">Aktarım</option><option value="sayim">Sayım</option></select>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ara" aria-label="Ara: oda, isim, kira" className="flex-1 min-w-[120px] rounded-md bg-black/40 border border-white/15 px-2 py-1 text-white" />
          </div>
          <div className="rounded-xl border border-white/10 overflow-hidden">
            <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
              <table className="w-full text-[11.5px]">
                <thead className="bg-black/50 text-gray-400 sticky top-0"><tr><th className="px-2 py-1.5 text-left">Açıklama</th><th className="px-2 py-1.5 text-left hidden sm:table-cell">Hesap</th><th className="px-2 py-1.5 text-right">Tutar</th><th className="px-2 py-1.5 text-right hidden sm:table-cell">Bakiye</th></tr></thead>
                <tbody>
                  {days.length === 0 && <tr><td colSpan={4} className="px-3 py-5 text-center text-gray-400">Bu aralıkta hareket yok.</td></tr>}
                  {days.map((d) => {
                    const rows = byDay[d];
                    const dIn = rows.filter((x) => x.amount > 0 && x.kind !== 'virman').reduce((t, x) => t + x.amount * (fxOf(x.cur) || 0), 0);
                    const dOut = rows.filter((x) => x.amount < 0 && x.kind !== 'virman').reduce((t, x) => t - x.amount * (fxOf(x.cur) || 0), 0);
                    return (
                      <React.Fragment key={d}>
                        <tr className="bg-white/[0.06]"><td colSpan={4} className="px-2 py-1 text-gray-200 font-bold">{fmtDate(d)} <span className="font-normal text-gray-400">• +<b className="text-emerald-300 tabular-nums">{money(dIn)}</b> • −<b className="text-rose-300 tabular-nums">{money(dOut)}</b></span></td></tr>
                        {rows.map((x) => (
                          <tr key={x.id} className="border-t border-white/5 align-top">
                            <td className="px-2 py-1 text-gray-100 break-words"><span className={`font-semibold ${KIND_TONE[x.kind] || 'text-gray-200'}`}>{KIND_LABEL[x.kind] || x.kind}</span> • {x.src === 'ledger' ? splitNote(x.desc)[0] : x.desc}
                              {x.src === 'ledger' && splitNote(x.desc)[1] && noteEdit?.id !== x.id && <div className="text-amber-200">📝 {splitNote(x.desc)[1]}</div>}
                              {noteEdit?.id === x.id ? (
                                <div className="mt-1 flex flex-wrap gap-1.5"><input autoFocus aria-label="Dip not" className={`${inputCls} flex-1 min-w-[160px]`} value={noteEdit.text} onChange={(e) => setNoteEdit({ id: x.id, text: e.target.value })} placeholder="ör. para Onurcan'ın hesabına geçti" /><button type="button" disabled={busy} onClick={() => saveNote(x)} className="min-h-[44px] px-3 rounded-lg bg-emerald-500 text-black font-bold disabled:opacity-50">Kaydet</button><button type="button" onClick={() => setNoteEdit(null)} className="min-h-[44px] px-3 rounded-lg bg-white/10 text-white">Vazgeç</button></div>
                              ) : x.src !== 'auto' && (x.src === 'ledger' || x.kind !== 'sayim') && <button type="button" onClick={() => setNoteEdit({ id: x.id, text: x.src === 'ledger' ? splitNote(x.desc)[1] : x.row.note || '' })} className="block py-1.5 text-[11px] text-sky-300 underline underline-offset-2">{(x.src === 'ledger' ? splitNote(x.desc)[1] : x.row.note) ? 'Notu düzenle' : 'Dip not ekle'}</button>}
                              <div className="sm:hidden text-[10px] text-gray-500">{ACC[x.account]?.label || x.account}</div></td>
                            <td className={`px-2 py-1 whitespace-nowrap hidden sm:table-cell ${x.account === 'belirsiz' ? 'text-amber-300 font-bold' : 'text-gray-300'}`}>{ACC[x.account]?.icon} {ACC[x.account]?.label || x.account}</td>
                            <td className={`px-2 py-1 text-right font-bold tabular-nums whitespace-nowrap ${x.amount < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{x.amount > 0 ? '+' : ''}{money(x.amount, x.cur)}</td>
                            <td className="px-2 py-1 text-right text-gray-400 tabular-nums whitespace-nowrap hidden sm:table-cell">{money(x.balance, x.cur)}</td>
                          </tr>
                        ))}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </details>
    </section>
  );
}
