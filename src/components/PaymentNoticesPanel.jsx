import React, { useEffect, useState, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';
import ReceiptPreview from './ReceiptPreview';
import ReceiptDetails from './ReceiptDetails';
import { detectGuestLanguage } from '../lib/automationUtils';
import { paymentApprovedText, receiptRejectedText } from '../lib/guestMessages';

// Patron paneli: misafirlerin siteden yüklediği havale/EFT dekontları (tablo: payment_notices, bucket: payment_receipts).
// Patron oturumu veya PIN'li yönetici/resepsiyon görür (yetki: api/_lib/portalRest.js).
const STATUS = {
  pending: { label: 'Kontrol bekliyor', cls: 'bg-amber-400/15 text-amber-200 border-amber-400/40' },
  approved: { label: 'Onaylandı', cls: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/40' },
  rejected: { label: 'Reddedildi', cls: 'bg-rose-500/15 text-rose-200 border-rose-400/40' },
};

export default function PaymentNoticesPanel({ onPosted, apiAuth } = {}) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [info, setInfo] = useState('');
  const [checked, setChecked] = useState({}); // dekont kontrol sonuçları {id: {verdict, checks}}
  const onResult = useCallback((id, j) => setChecked((c) => ({ ...c, [id]: j })), []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: err } = await supabase
      .from('payment_notices')
      .select('id, created_at, reservation_code, reservation_id, full_name, phone, id_number, amount, receipt_path, note, status')
      .order('created_at', { ascending: false })
      .limit(50);
    if (err) setError('Dekontlar yüklenemedi. Oturumu kapatıp tekrar giriş yapın.');
    setRows(data || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const setStatus = async (id, status) => {
    const { error: err } = await supabase
      .from('payment_notices')
      .update({ status, reviewed_at: new Date().toISOString() })
      .eq('id', id);
    if (err) { setError('Durum güncellenemedi.'); return false; }
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, status } : r)));
    return true;
  };

  // Onay mesajını misafire wa_outbox üzerinden kuyruğa yazar; bot (whatsapp-bot.mjs processOutboxQueue) gönderir.
  // Bu mesaj aynı zamanda misafirin "oda fişi/folyosu" niteliğinde kanıtı: oda, tarih, kod, tutar, kalan bakiye.
  const sendApprovalReceipt = async (phone, message) => {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 10) return;
    await supabase.from('automation_logs').insert({
      job_name: 'wa_outbox', status: 'pending',
      details: { phone: digits, source: 'payment_approved', message },
    });
  };

  // Red: dekontu reddeder, misafire NEDEN belirterek bilgilendirme gönderir (sessiz reddetmez).
  const rejectNotice = async (r, reason) => {
    if (!(await setStatus(r.id, 'rejected'))) return;
    await supabase.from('payment_notices').update({ note: reason ? `${r.note || ''}\n[RED: ${reason}]` : r.note }).eq('id', r.id);
    await sendApprovalReceipt(r.phone, receiptRejectedText({ lang: detectGuestLanguage({ phone: r.phone }), name: r.full_name, reason, code: r.reservation_code }));
    setInfo('Dekont reddedildi, misafire bilgi gönderildi.');
  };

  // "Ödeme geldi": eşleşen rezervasyonun ödenen tutarına ekler + Kasa Defteri'ne Havale/IBAN (Gulex) geliri yazar.
  // Kod eşleşmediyse yalnızca dekontu onaylar; tutarı rezervasyon kartından girmeniz istenir.
  const approve = async (r) => {
    if (busyId) return;
    const k = checked[r.id];
    if (k?.verdict !== 'ok') {
      const bad = (k?.checks || []).filter((c) => c.ok !== true).map((c) => `• ${c.label}: ${c.text}`);
      const text = bad.length ? `Dekontta uyuşmayan veya emin olunamayan bilgi var:\n${bad.join('\n')}` : 'Dekont otomatik kontrol edilemedi.';
      if (!window.confirm(`${text}\n\nPara bankaya GERÇEKTEN geldi mi? Yine de onaylansın mı?`)) return;
    }
    setBusyId(r.id);
    setError('');
    setInfo('');
    try {
      const amt = Number(r.amount || 0);
      if (!r.reservation_id || amt <= 0) {
        if (await setStatus(r.id, 'approved')) {
          setInfo('Dekont onaylandı. Rezervasyon kodu eşleşmediği için tutarı ilgili rezervasyon kartından tahsilat olarak girin.');
          await sendApprovalReceipt(r.phone, paymentApprovedText({ lang: detectGuestLanguage({ phone: r.phone }), name: r.full_name, amount: amt }));
        }
        return;
      }
      const { data: res, error: rErr } = await supabase
        .from('reservations')
        .select('id, reservation_code, check_in, check_out, paid_amount, remaining_balance, currency, rooms(room_number, name)')
        .eq('id', r.reservation_id)
        .maybeSingle();
      if (rErr || !res) { setError('Rezervasyon okunamadı; dekont onaylanmadı.'); return; }
      const rem = Number(res.remaining_balance || 0);
      if (amt > rem + 0.5) {
        setError(`Dekont tutarı (₺${amt.toLocaleString('tr-TR')}) kalan borçtan (₺${rem.toLocaleString('tr-TR')}) fazla. Tutarı rezervasyon kartından elle girin.`);
        return;
      }
      const d = new Date();
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const roomNo = res.rooms?.room_number || '';
      // Aynı dekont iki cihazdan onaylanırsa kasaya iki kez yazılmasın: önce sahiplen
      const { data: claimed, error: cErr } = await supabase.from('payment_notices')
        .update({ status: 'approved', reviewed_at: new Date().toISOString() }).eq('id', r.id).eq('status', 'pending').select('id');
      if (cErr || !claimed?.length) { setError(cErr ? `Onaylanamadı: ${cErr.message}` : 'Bu dekont zaten işlenmiş.'); await load(); return; }
      const { error: lErr } = await supabase.from('finance_ledger').insert({
        entry_date: today,
        entry_type: 'gelir',
        category: 'konaklama',
        payment_method: `IBAN (Gulex Şirket) [${res.currency || 'TRY'}]`,
        amount: amt,
        description: `Oda ${roomNo} • Havale dekontu • ${r.full_name} (${res.reservation_code})`,
      });
      if (lErr) { await setStatus(r.id, 'pending'); setError(`Kasa kaydı yazılamadı, hiçbir şey değişmedi: ${lErr.message}`); return; }
      const nextPaid = Number(res.paid_amount || 0) + amt;
      const remainingAfter = Math.max(0, rem - amt);
      const fullyPaid = remainingAfter <= 0.5;
      const { error: uErr } = await supabase
        .from('reservations')
        .update({ paid_amount: nextPaid, payment_status: fullyPaid ? 'paid' : 'partial', deposit_status: 'paid' })
        .eq('id', res.id);
      if (uErr) { setError(`⚠️ Kasaya yazıldı ama rezervasyona işlenemedi: ${uErr.message}. Rezervasyon kartından düzeltin.`); return; }
      setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, status: 'approved' } : x)));
      setInfo(`✅ ₺${amt.toLocaleString('tr-TR')} kasaya (IBAN Gulex) ve ${res.reservation_code} rezervasyonuna işlendi.`);
      await sendApprovalReceipt(r.phone, paymentApprovedText({
        lang: detectGuestLanguage({ phone: r.phone }), name: r.full_name, amount: amt, code: res.reservation_code,
        roomName: res.rooms?.name, roomNo, checkIn: res.check_in, checkOut: res.check_out, remaining: fullyPaid ? 0 : remainingAfter,
      }));
      if (typeof onPosted === 'function') onPosted();
    } finally {
      setBusyId(null);
    }
  };

  const pending = rows.filter((r) => r.status === 'pending');
  const visible = showAll ? rows : pending;

  return (
    <div className="rounded-3xl bg-[#182a50]/85 border border-amber-400/30 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif text-lg font-bold text-white">
          💳 Dekontlar
          {pending.length > 0 && (
            <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-400 text-black text-[11px] font-extrabold align-middle">{pending.length} yeni</span>
          )}
        </h3>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setShowAll((v) => !v)} className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-white">
            {showAll ? 'Yalnızca bekleyenler' : 'Tümünü göster'}
          </button>
          <button type="button" onClick={load} className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-white">
            Yenile
          </button>
        </div>
      </div>

      {error && <div className="text-xs text-rose-300">{error}</div>}
      {info && <div className="text-xs text-emerald-300">{info}</div>}
      {loading ? (
        <div className="text-xs text-gray-400">Yükleniyor…</div>
      ) : visible.length === 0 ? (
        <div className="text-xs text-gray-400">{showAll ? 'Henüz dekont yüklenmedi.' : 'Kontrol bekleyen dekont yok.'}</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          {visible.map((r) => {
            const st = STATUS[r.status] || STATUS.pending;
            return (
              <div key={r.id} className="rounded-2xl bg-black/25 border border-white/10 p-3 text-xs space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white break-words">{r.full_name}</div>
                    <div className="text-gray-400">
                      {new Date(r.created_at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} • {r.phone}
                    </div>
                  </div>
                  <span className={`shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-gray-300">
                  <span>
                    Tutar: <strong className="text-amber-300">₺{Number(r.amount || 0).toLocaleString('tr-TR')}</strong>
                  </span>
                  <span>Kimlik: <span className="font-mono">{r.id_number || '—'}</span></span>
                  <span>
                    Kod: <span className="font-mono">{r.reservation_code || '—'}</span>
                    {r.reservation_code && !r.reservation_id && <span className="text-rose-300"> (eşleşmedi)</span>}
                  </span>
                </div>
                {r.note && <div className="text-gray-400">Not: {r.note}</div>}
                <ReceiptDetails noticeId={r.id} apiAuth={apiAuth} auto={r.status === 'pending'} onResult={onResult} />
                <ReceiptPreview path={r.receipt_path} defaultOpen={r.status === 'pending'} />
                <div className="flex flex-wrap gap-2 pt-1">
                  {r.status !== 'approved' && (
                    <button type="button" disabled={busyId === r.id} onClick={() => approve(r)} className="min-h-[44px] px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold disabled:opacity-50">
                      {busyId === r.id ? 'İşleniyor…' : r.reservation_id ? 'Ödeme geldi • kasaya işle' : 'Ödeme geldi'}
                    </button>
                  )}
                  {r.status !== 'rejected' && (
                    <button
                      type="button"
                      onClick={() => {
                        const reason = typeof window !== 'undefined' ? window.prompt('Red sebebi (misafire bu şekilde iletilecek):', 'Dekont tutarı / bilgileri eşleşmedi') : '';
                        if (reason === null) return;
                        rejectNotice(r, reason);
                      }}
                      className="min-h-[44px] px-3 py-1.5 rounded-xl bg-rose-500/25 hover:bg-rose-500/35 text-rose-100 font-semibold"
                    >
                      Ödeme yok / Reddet
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-[11px] text-gray-400">
        Kodu eşleşen dekontta &quot;Ödeme geldi&quot; tutarı rezervasyona ve Kasa Defteri&apos;ne (IBAN Gulex) işler. Kodu eşleşmeyenlerde tutarı rezervasyon kartından girin.
      </p>
    </div>
  );
}
