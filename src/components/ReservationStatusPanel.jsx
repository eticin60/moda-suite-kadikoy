import React, { useState } from 'react';
import { Loader2, Search, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

// Misafirin kendi rezervasyonunu KOD + TELEFON ile sorguladığı güvenli panel.
// DB'ye SECURITY DEFINER RPC (lookup_reservation_status) üzerinden gider; iki alan da eşleşmezse hiçbir şey dönmez,
// yani biri kod tahmin edip başkasının adını/tarihini/tutarını göremez.
const TEXT = {
  tr: {
    title: 'Rezervasyon durumu', code: 'Rezervasyon kodu', phone: 'Telefon numaranız',
    codePh: 'Örn: WEB-20270202-R6-325', phonePh: '05xx xxx xx xx',
    btn: 'Sorgula', checking: 'Sorgulanıyor…',
    errCode: 'Rezervasyon kodunu yazın.', errPhone: 'Telefon numaranızı yazın.',
    notFound: 'Rezervasyon bulunamadı. Kod ve telefon numarasını kontrol edin.',
    status: { wa: 'Ön rezervasyon: onayınız bekleniyor', pending: 'Ön rezervasyon: ödeme bekleniyor', confirmed: 'Onaylı', no_show: 'Gelinmedi', checked_in: 'Konaklıyor', checked_out: 'Çıkış yapıldı', cancelled: 'İptal edildi' },
    room: 'Oda', dates: 'Tarihler', total: 'Toplam tutar', paid: 'Ödenen',
    depositPending: 'Kapora bekleniyor', depositDue: 'Kapora son tarihi',
    depositWarn: 'Bu tarihe kadar kapora yatmazsa rezervasyon otomatik iptal edilir.',
    receipt: { pending: 'Dekontunuz alındı, ekibimiz kontrol ediyor.', approved: 'Dekontunuz onaylandı.', rejected: 'Dekontunuz onaylanamadı. Lütfen doğru dekontu tekrar yükleyin.' },
    pay: 'Ödeme bilgileri ve dekont yükleme',
    waHint: 'WhatsApp’tan gelen mesajımızı yanıtlayarak onaylayın. Onay için son saat:',
    genericErr: 'Sorgu şu an yapılamadı, lütfen tekrar deneyin.',
  },
  en: {
    title: 'Booking status', code: 'Booking code', phone: 'Your phone number',
    codePh: 'e.g. WEB-20270202-R6-325', phonePh: '+90 5xx xxx xx xx',
    btn: 'Check', checking: 'Checking…',
    errCode: 'Please enter your booking code.', errPhone: 'Please enter your phone number.',
    notFound: 'Booking not found. Please check the code and phone number.',
    status: { wa: 'Provisional: awaiting your confirmation', pending: 'Provisional: awaiting payment', confirmed: 'Confirmed', no_show: 'No show', checked_in: 'Checked in', checked_out: 'Checked out', cancelled: 'Cancelled' },
    room: 'Room', dates: 'Dates', total: 'Total amount', paid: 'Paid',
    depositPending: 'Deposit pending', depositDue: 'Deposit deadline',
    depositWarn: 'If the deposit is not paid by this date, the booking is cancelled automatically.',
    receipt: { pending: 'We received your receipt and are checking it.', approved: 'Your receipt is approved.', rejected: 'Your receipt could not be approved. Please upload the correct one again.' },
    pay: 'Payment details and receipt upload',
    waHint: 'Please confirm by replying to our WhatsApp message. Deadline:',
    genericErr: 'Could not check right now, please try again.',
  },
};

const inputCls = 'w-full rounded-xl bg-white/[0.08] hover:bg-white/[0.12] backdrop-blur-md border border-white/20 transition px-3.5 py-2.5 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-amber-400 focus-visible:ring-2 focus-visible:ring-amber-400/40';

export default function ReservationStatusPanel({ prefillCode = '', lang = 'tr', onPay = null }) {
  const T = TEXT[lang === 'tr' ? 'tr' : 'en'];
  const [code, setCode] = useState(prefillCode);
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setResult(null);
    if (code.trim().length < 5) { setError(T.errCode); return; }
    if (phone.replace(/\D/g, '').length < 10) { setError(T.errPhone); return; }
    setLoading(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('lookup_reservation_status', {
        p_code: code.trim(), p_phone: phone,
      });
      if (rpcErr) throw rpcErr;
      if (!data?.ok) { setError(data?.error || T.notFound); return; }
      setResult(data);
    } catch {
      setError(T.genericErr);
    } finally {
      setLoading(false);
    }
  };

  // Siteden gelen kayıt veritabanında hemen 'confirmed' olur; WhatsApp onayı ya da kapora beklerken misafire "Onaylı" denmez.
  const shown = result?.durum !== 'confirmed' ? result?.durum
    : result.wa_onay === 'pending' ? 'wa'
    : result.kapora_durumu === 'pending' ? 'pending' : 'confirmed';

  const statusIcon = {
    confirmed: <CheckCircle2 className="w-5 h-5 text-emerald-400" />,
    checked_in: <CheckCircle2 className="w-5 h-5 text-emerald-400" />,
    checked_out: <CheckCircle2 className="w-5 h-5 text-stone-400" />,
    cancelled: <XCircle className="w-5 h-5 text-rose-400" />,
  };

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-3">
        <label className="block">
          <span className="block text-xs text-stone-300 mb-1">{T.code}</span>
          <input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} placeholder={T.codePh} maxLength={40} />
        </label>
        <label className="block">
          <span className="block text-xs text-stone-300 mb-1">{T.phone}</span>
          <input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={T.phonePh} inputMode="tel" maxLength={20} />
        </label>
        {error && <div className="text-xs text-rose-300">{error}</div>}
        <button
          type="submit"
          disabled={loading}
          className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-black font-bold text-sm flex items-center justify-center gap-2"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          {loading ? T.checking : T.btn}
        </button>
      </form>

      {result && (
        <div className="rounded-2xl bg-white/[0.06] border border-white/15 p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            {statusIcon[shown] || <Clock className="w-5 h-5 text-amber-300" />}
            <span className="text-white font-bold text-sm">{T.status[shown] || shown}</span>
          </div>
          <div className="text-xs text-stone-300 space-y-1">
            <div>🔖 {result.kod}</div>
            {result.oda && <div>🏨 {T.room}: {result.oda}</div>}
            <div>📅 {T.dates}: {result.giris} → {result.cikis}</div>
            {Number(result.toplam_tutar) > 0 && <div>💳 {T.total}: ₺{Number(result.toplam_tutar).toLocaleString('tr-TR')}</div>}
            {Number(result.odenen) > 0 && <div>✅ {T.paid}: ₺{Number(result.odenen).toLocaleString('tr-TR')}</div>}
          </div>
          {shown === 'wa' && result.wa_son_tarih && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 text-xs text-amber-200">
              {T.waHint} <strong>{new Date(result.wa_son_tarih).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' })}</strong>
            </div>
          )}
          {T.receipt[result.dekont] && (
            <div className={`rounded-xl border p-3 text-xs ${result.dekont === 'rejected' ? 'bg-rose-500/10 border-rose-400/30 text-rose-200' : result.dekont === 'approved' ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200' : 'bg-sky-500/10 border-sky-400/30 text-sky-200'}`}>
              🧾 {T.receipt[result.dekont]}
            </div>
          )}
          {result.kapora_durumu === 'pending' && (
            <div className="mt-2 rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 text-xs text-amber-200">
              <div className="font-bold">{T.depositPending}</div>
              {result.kapora_son_tarih && (
                <div>{T.depositDue}: {new Date(result.kapora_son_tarih).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB')}</div>
              )}
              <div className="mt-1 text-amber-300/90">{T.depositWarn}</div>
            </div>
          )}
          {onPay && ['pending', 'confirmed'].includes(result.durum) && (!result.dekont || result.dekont === 'rejected') && Number(result.toplam_tutar) > Number(result.odenen) && (
            <button type="button" onClick={() => onPay(result.kod, Number(result.toplam_tutar) - Number(result.odenen))} className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 border border-amber-400/40 text-amber-200 font-semibold text-sm">
              {T.pay}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
