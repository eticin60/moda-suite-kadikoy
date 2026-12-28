import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { mailPayoutTwins, TAKEOVER_DATE, airbnbNetByCode, parseAirbnbPayoutCsv, reservationAirbnbCode, toPayoutDbRow } from '../lib/otaPayouts';

// Kasa & Ciro → Airbnb Ödemeleri: Airbnb'nin bankaya yatırdığı paralar, rezervasyon bazında komisyon/net
// ve panel kayıtlarıyla mutabakat (tutar farkı, iptal/geri alınan ödeme, ödemesi görünmeyen rezervasyon).
const tl = (n) => `₺${Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const dTR = (s) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const pad = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export default function AirbnbPayoutsPanel({ onOpenRoom, setStatusMsg, setConfirmAction, recordStaffAction, onChanged, staffName = 'Yönetici' }) {
  const [rows, setRows] = useState([]);
  const [resList, setResList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState('');
  const [openPayout, setOpenPayout] = useState(null);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [p, r] = await Promise.all([
      supabase.from('ota_payouts').select('*').eq('channel', 'airbnb').order('line_date', { ascending: false }),
      supabase.from('reservations')
        .select('id,reservation_code,external_reservation_id,notes,raw_excel_text,payment_breakdown,room_id,check_in,check_out,status,guest_paid_total,paid_amount,currency,rooms(room_number),reservation_guests(full_name)')
        .or('channel.eq.airbnb,payment_collector.eq.airbnb_payout')
        .gte('check_in', TAKEOVER_DATE)
        .order('check_in', { ascending: false }),
    ]);
    if (p.error) setStatusMsg?.(`Airbnb ödemeleri okunamadı: ${p.error.message}`);
    setRows(p.data || []);
    setResList(r.data || []);
    setLoading(false);
  }, [setStatusMsg]);

  useEffect(() => { void load(); }, [load]);

  const months = useMemo(() => Array.from(new Set(rows.filter((x) => x.line_type === 'payout').map((x) => String(x.line_date || '').slice(0, 7)).filter(Boolean))).sort().reverse(), [rows]);
  useEffect(() => { if (!month && months.length) setMonth(months[0]); }, [months, month]);

  const resById = useMemo(() => new Map(resList.map((r) => [r.id, r])), [resList]);
  const resByCode = useMemo(() => {
    const m = new Map();
    for (const r of resList) { const c = reservationAirbnbCode(r); if (c && (!m.has(c) || m.get(c).status === 'cancelled')) m.set(c, r); }
    return m;
  }, [resList]);

  const inMonth = (x) => !month || String(x.line_date || '').startsWith(month);
  const payouts = rows.filter((x) => x.line_type === 'payout' && inMonth(x));
  const linesOf = (p) => rows.filter((x) => x.line_type !== 'payout' && x.payout_ref && x.payout_ref === p.payout_ref);
  const monthLines = rows.filter((x) => x.line_type !== 'payout' && inMonth(x));
  const today = todayStr();
  const stats = {
    banked: payouts.filter((p) => p.arrival_date && p.arrival_date <= today).reduce((s, p) => s + Number(p.paid_out || 0), 0),
    onTheWay: payouts.filter((p) => !p.arrival_date || p.arrival_date > today).reduce((s, p) => s + Number(p.paid_out || 0), 0),
    fee: monthLines.reduce((s, x) => s + Number(x.host_fee || 0), 0),
    gross: monthLines.reduce((s, x) => s + Number(x.gross || 0), 0),
    count: new Set(monthLines.filter((x) => x.line_type === 'reservation').map((x) => x.confirmation_code)).size,
  };

  // Mutabakat
  const netByCode = useMemo(() => airbnbNetByCode(rows), [rows]);
  const issues = useMemo(() => {
    const out = [];
    for (const [code, info] of netByCode) {
      const res = (info.lines.find((l) => l.reservation_id) && resById.get(info.lines.find((l) => l.reservation_id).reservation_id)) || resByCode.get(code);
      const guest = info.lines[0]?.guest_name || '';
      const hasAdj = info.lines.some((l) => l.line_type === 'adjustment');
      if (!res) { out.push({ kind: 'missing_res', code, guest, net: info.net, text: `Airbnb ödedi (${tl(info.net)}) ama panelde bu kodla rezervasyon yok.` }); continue; }
      const panel = Number(res.guest_paid_total || 0);
      if (Math.abs(panel - info.net) > 1) {
        out.push({
          kind: hasAdj ? 'clawback' : 'diff', code, guest, net: info.net, res, panel,
          text: hasAdj
            ? `Airbnb bu rezervasyonda düzeltme yaptı (iptal/iade). Airbnb'nin net ödediği ${tl(info.net)}, panelde ${tl(panel)} görünüyor.`
            : `Panelde ${tl(panel)}, Airbnb'nin gerçekte ödediği ${tl(info.net)} (fark ${tl(info.net - panel)}).`,
        });
      }
    }
    const lastLine = rows.filter((x) => x.line_type !== 'payout').map((x) => x.line_date).sort().pop() || '';
    for (const r of resList) {
      if (r.status === 'cancelled' || r.status === 'no_show' || r.status === 'blocked') continue;
      if (!lastLine || r.check_in > lastLine || r.check_in >= today) continue;
      const code = reservationAirbnbCode(r);
      if (code && netByCode.has(code)) continue;
      out.push({ kind: 'no_payout', code: code || r.reservation_code, guest: (r.reservation_guests || []).map((g) => g.full_name).join(', '), res: r, panel: Number(r.guest_paid_total || 0), text: `Panelde Airbnb rezervasyonu (${dTR(r.check_in)} → ${dTR(r.check_out)}, ${tl(r.guest_paid_total)}) var ama Airbnb ödeme dosyasında yok. İptal mi oldu, misafir geldi mi? Kontrol edin.` });
    }
    return out;
  }, [netByCode, resById, resByCode, resList, rows, today]);

  const applyNet = (it) => {
    setConfirmAction?.({
      title: `Paneli Airbnb tutarına eşitle — ${it.code}`,
      message: `${it.guest || 'Misafir'}: konaklama tutarı ${tl(it.panel)} → ${tl(it.net)} olacak.`,
      details: 'Tahsil edilen tutar da aynı farkla düzeltilir. Odaya işlenmiş ekstralar etkilenmez.',
      confirmLabel: '✅ Eşitle',
      tone: 'amber',
      onConfirm: async () => {
        const r = it.res;
        const delta = Number(it.net) - Number(r.guest_paid_total || 0);
        const { error } = await supabase.from('reservations').update({
          guest_paid_total: Number(it.net),
          paid_amount: Math.max(0, Number(r.paid_amount || 0) + delta),
          payment_breakdown: { ...(r.payment_breakdown || {}), ota_payout_amount: Number(it.net), ota_payout_synced_at: new Date().toISOString() },
        }).eq('id', r.id);
        if (error) { setStatusMsg?.(`Güncellenemedi: ${error.message}`); return; }
        await recordStaffAction?.('OTA_MUTABAKAT', r.reservation_code, `Airbnb ${it.code}: ${tl(r.guest_paid_total)} → ${tl(it.net)}`);
        setStatusMsg?.(`✅ ${r.reservation_code} Airbnb tutarına eşitlendi.`);
        await load();
        onChanged?.();
      },
    });
  };

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    try {
      const { lines, skipped } = parseAirbnbPayoutCsv(await f.text());
      const payload = lines.map((l) => toPayoutDbRow(l, { reservation_id: (l.confirmation_code && resByCode.get(l.confirmation_code)?.id) || null, imported_by: staffName }));
      if (!payload.length) throw new Error('Dosyada aktarılacak satır bulunamadı.');
      // Mailden açılmış geçici ödemeler resmî referansa çevrilir (kasada çift kayıt olmasın)
      const { data: mailRows, error: mailErr } = await supabase.from('ota_payouts').select('line_type,payout_ref,line_date,paid_out,amount').eq('channel', 'airbnb').eq('line_type', 'payout').like('payout_ref', 'MAIL-%');
      if (mailErr) throw mailErr;
      for (const t of mailPayoutTwins(mailRows, lines)) {
        const u = await supabase.from('finance_ledger').update({ external_uid: `airbnb-payout:${t.ref}` }).eq('external_uid', `airbnb-payout:${t.mailRef}`);
        if (u.error) throw u.error;
        const d = await supabase.from('ota_payouts').delete().eq('channel', 'airbnb').eq('payout_ref', t.mailRef);
        if (d.error) throw d.error;
      }
      const { error } = await supabase.from('ota_payouts').upsert(payload, { onConflict: 'channel,line_key' });
      if (error) throw error;
      await recordStaffAction?.('OTA_ODEME_AKTARIM', 'AIRBNB', `${payload.length} satır aktarıldı (${skipped.length} devir öncesi atlandı) • ${f.name}`);
      setStatusMsg?.(`✅ Airbnb dosyası aktarıldı: ${payload.filter((p) => p.line_type === 'payout').length} ödeme, ${payload.length} satır.${skipped.length ? ` ${skipped.length} satır 1 Aralık öncesi olduğu için atlandı.` : ''}`);
      setMonth('');
      await load();
    } catch (err) {
      setStatusMsg?.(`❌ Airbnb dosyası okunamadı: ${err.message || err}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-rose-400/30 bg-rose-500/[0.05] p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-rose-100">🏠 Airbnb Ödemeleri (bankaya yatan para)</h3>
          <p className="text-[11px] text-gray-400 mt-0.5 max-w-xl">
            Airbnb → Menü → <b>Kazançlar</b> → <b>Ödeme geçmişi</b> → <b>Dışa aktar (CSV)</b>. İndirdiğiniz dosyayı buraya yükleyin. Aynı dosyayı tekrar yüklemek sorun çıkarmaz.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {months.length > 0 && (
            <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Ay seç" className="bg-[#101c36] border border-white/15 rounded-lg px-2 py-1.5 text-xs text-white">
              {months.map((m) => <option key={m} value={m}>{new Date(`${m}-15T12:00:00`).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })}</option>)}
              <option value="">Tüm aylar</option>
            </select>
          )}
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} />
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="px-3 py-1.5 rounded-lg bg-rose-500/80 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50">
            {busy ? '⏳ Aktarılıyor…' : '📤 Airbnb CSV Yükle'}
          </button>
        </div>
      </div>

      {loading ? <div className="text-xs text-gray-400">Yükleniyor…</div> : rows.length === 0 ? (
        <div className="text-xs text-gray-300 rounded-xl bg-white/[0.04] p-3">Henüz Airbnb ödeme dosyası yüklenmedi.</div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            {[
              ['Bankaya yatan', tl(stats.banked), 'text-emerald-300'],
              ['Yolda (yatacak)', tl(stats.onTheWay), 'text-sky-300'],
              ['Misafirin ödediği (brüt)', tl(stats.gross), 'text-white'],
              ['Airbnb komisyonu', tl(stats.fee), 'text-rose-300'],
              ['Rezervasyon', String(stats.count), 'text-amber-200'],
            ].map(([k, v, c]) => (
              <div key={k} className="rounded-xl bg-white/[0.05] border border-white/10 p-2.5">
                <div className="text-[10px] text-gray-400">{k}</div>
                <div className={`text-sm font-bold ${c}`}>{v}</div>
              </div>
            ))}
          </div>

          {issues.length > 0 && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-500/[0.07] p-3 space-y-2">
              <div className="text-xs font-bold text-amber-200">⚠️ Mutabakat — kontrol edilmesi gerekenler ({issues.length})</div>
              {issues.map((it) => (
                <div key={`${it.kind}-${it.code}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-black/20 p-2 text-[11px]">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-white">{it.guest || 'Misafir'} <span className="text-gray-400 font-mono">{it.code}</span>{it.res ? <span className="text-amber-200"> • Oda {it.res.rooms?.room_number || it.res.room_id}</span> : null}</div>
                    <div className="text-gray-300">{it.text}</div>
                  </div>
                  <div className="flex gap-1.5">
                    {it.res && <button type="button" onClick={() => onOpenRoom?.(it.res.id, it.res.room_id)} className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-bold">Odayı aç</button>}
                    {(it.kind === 'diff' || it.kind === 'clawback') && <button type="button" onClick={() => applyNet(it)} className="px-2 py-1 rounded bg-amber-500/80 hover:bg-amber-500 text-black font-bold">Airbnb tutarına eşitle</button>}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2">
            {payouts.length === 0 && <div className="text-xs text-gray-400">Bu ayda ödeme yok.</div>}
            {payouts.map((p) => {
              const ls = linesOf(p);
              const isOpen = openPayout === p.id;
              const arrived = p.arrival_date && p.arrival_date <= today;
              return (
                <div key={p.id} className="rounded-xl bg-white/[0.04] border border-white/10">
                  <button type="button" onClick={() => setOpenPayout(isOpen ? null : p.id)} className="w-full flex flex-wrap items-center justify-between gap-2 p-3 text-left">
                    <div className="text-xs">
                      <div className="font-bold text-white">{dTR(p.line_date)} ödemesi • {ls.length} rezervasyon</div>
                      <div className="text-[11px] text-gray-400">Ref: {p.payout_ref || '—'} • {arrived ? `✅ Bankaya geçti (${dTR(p.arrival_date)})` : `⏳ Bankaya geçecek: ${dTR(p.arrival_date)}`}</div>
                    </div>
                    <div className="text-right">
                      <div className={`text-sm font-bold ${arrived ? 'text-emerald-300' : 'text-sky-300'}`}>{tl(p.paid_out)}</div>
                      <div className="text-[10px] text-gray-400">{isOpen ? '▲ gizle' : '▼ ayrıntı'}</div>
                    </div>
                  </button>
                  {isOpen && (
                    <div className="border-t border-white/10 p-2 space-y-1.5">
                      {ls.map((l) => {
                        const res = (l.reservation_id && resById.get(l.reservation_id)) || resByCode.get(l.confirmation_code);
                        return (
                          <div key={l.id} className={`rounded-lg p-2 text-[11px] flex flex-wrap justify-between gap-2 ${l.line_type === 'adjustment' ? 'bg-rose-500/10' : 'bg-black/20'}`}>
                            <div className="min-w-0">
                              <div className="font-bold text-white">{l.line_type === 'adjustment' ? '↩️ Düzeltme • ' : ''}{l.guest_name || 'Misafir'} <span className="font-mono text-gray-400">{l.confirmation_code}</span></div>
                              <div className="text-gray-300">{dTR(l.check_in)} → {dTR(l.check_out)} • {l.nights || '?'} gece • {l.listing}</div>
                              <div className="text-gray-400">{l.status_text}{res ? ` • Panel: Oda ${res.rooms?.room_number || res.room_id} (${res.reservation_code})` : ' • Panelde eşleşmedi'}</div>
                            </div>
                            <div className="text-right whitespace-nowrap">
                              {l.gross != null && <div className="text-gray-300">Brüt {tl(l.gross)}</div>}
                              {l.host_fee != null && <div className="text-rose-300">Komisyon −{tl(Math.abs(l.host_fee))}</div>}
                              <div className={`font-bold ${Number(l.amount) < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>Net {tl(l.amount)}</div>
                              {res && <button type="button" onClick={() => onOpenRoom?.(res.id, res.room_id)} className="mt-1 px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white">Odayı aç</button>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
