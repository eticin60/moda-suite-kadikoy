import React, { useEffect, useState } from 'react';
import { Check, Copy, CreditCard, Landmark, Lock, Upload, FileText, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

// Havale/EFT hesap bilgisi — sitede herkese açık gösterilen alıcı hesabı (otelin kendi hesabı).
export const BANK_ACCOUNT = {
  holder: 'Gulex Turizm Otelcilik Limited Şirketi',
  iban: 'TR740001500158007334965174',
  ibanEur: 'TR810001500158048024412431',
};
const formatIban = (iban) => iban.replace(/(.{4})/g, '$1 ').trim();

const TEXT = {
  tr: {
    copy: 'Kopyala', copied: 'Kopyalandı', copyAria: 'kopyala',
    errSize: 'Dekont dosyası 10 MB’tan büyük. Lütfen daha küçük bir PDF veya fotoğraf seçin.',
    errType: 'Dekont PDF, JPG, PNG veya HEIC olmalı.',
    errName: 'Ad soyadınızı yazın.', errPhone: 'Telefon numaranızı en az 10 hane olarak yazın.',
    errId: 'T.C. kimlik veya pasaport numaranızı yazın.', errAmount: 'Gönderdiğiniz tutarı yazın.',
    errFile: 'Dekontu (PDF veya fotoğraf) ekleyin.', errConsent: 'Devam etmek için KVKK aydınlatma metnini onaylayın.',
    errSave: 'Bildirim kaydedilemedi.', errGeneric: 'Dekont şu an gönderilemedi. Lütfen tekrar deneyin veya dekontu WhatsApp’tan gönderin.',
    due: 'Ödenecek tutar', code: 'Rezervasyon kodu', methodAria: 'Ödeme yöntemi',
    bank: 'Havale / EFT', bankSub: 'Aşağıdaki hesaba gönderin, dekontu yükleyin.',
    card: 'Kredi / banka kartı', soon: 'Yakında', cardSub: 'Online kartla ödeme çok yakında aktif olacak.', cardTitle: 'Sanal POS başvurumuz onay aşamasında',
    holder: 'Alıcı', desc: 'Açıklama kısmına yazın', descFallback: 'rezervasyon',
    hint: 'Gönderim yaparken alıcı adını hesapta yazdığı gibi girin. Açıklamaya rezervasyon kodunuzu (yoksa adınızı ve giriş tarihinizi) yazmanız ödemenizi hızlı eşleştirmemizi sağlar.',
    doneTitle: 'Dekontunuz bize ulaştı',
    doneText: 'Ekibimiz ödemenizi kontrol edip rezervasyon onayınızı WhatsApp’tan gönderecek. Sorunuz olursa bize WhatsApp’tan yazabilirsiniz.',
    formTitle: 'Ödeme yaptım, dekontu gönder', name: 'Ad soyad', phone: 'Telefon',
    idNo: 'T.C. kimlik / pasaport no', idHint: 'Yasal konaklama bildirimi (KBS) için gereklidir.',
    amount: 'Gönderilen tutar (₺)', amountPh: 'Örn: 5000', codeHint: 'Siteden rezervasyon yaptıysanız otomatik dolar.', codePh: 'Varsa',
    note: 'Not', notePh: 'Örn: kapora, giriş 31 Aralık',
    file: 'Dekont (PDF veya fotoğraf, en fazla 10 MB)', fileChoose: 'Dosya seçin',
    consent: 'Ad, telefon, kimlik numarası ve dekontumun 6698 sayılı KVKK kapsamında yalnızca rezervasyon, ödeme kontrolü ve yasal KBS bildirimi için işlenmesini kabul ediyorum.',
    consentLink: 'Aydınlatma metni', sending: 'Gönderiliyor…', send: 'Dekontu gönder',
    privacy: 'Dekontunuz gizli bir alanda saklanır; yalnızca otel yönetimi görür.',
    identityTitle: 'Önce kimlik bilgilerinizi alalım', identityNote: 'Türkiye\'de konaklama yapan her misafirin yasal bildirimi (KBS) zorunludur. Hesap bilgilerini bu adımdan sonra göstereceğiz.',
    continueBtn: 'Devam — Ödeme Bilgilerini Göster', editIdentity: '✏️ Bilgileri düzenle',
  },
  en: {
    copy: 'Copy', copied: 'Copied', copyAria: 'copy',
    errSize: 'The receipt is larger than 10 MB. Please choose a smaller PDF or photo.',
    errType: 'The receipt must be a PDF, JPG, PNG or HEIC file.',
    errName: 'Please enter your full name.', errPhone: 'Please enter a phone number with at least 10 digits.',
    errId: 'Please enter your passport or ID number.', errAmount: 'Please enter the amount you sent.',
    errFile: 'Please attach the receipt (PDF or photo).', errConsent: 'Please accept the privacy notice to continue.',
    errSave: 'The notice could not be saved.', errGeneric: 'The receipt could not be sent right now. Please try again or send it to us on WhatsApp.',
    due: 'Amount due', code: 'Booking code', methodAria: 'Payment method',
    bank: 'Bank transfer (IBAN)', bankSub: 'Send to the account below and upload the receipt.',
    card: 'Credit / debit card', soon: 'Coming soon', cardSub: 'Online card payment will be available very soon.', cardTitle: 'Card payments are being activated',
    holder: 'Account holder', desc: 'Write in the payment reference', descFallback: 'booking',
    hint: 'Enter the account holder name exactly as shown. Writing your booking code (or your name and arrival date) in the reference helps us match your payment quickly.',
    doneTitle: 'We received your receipt',
    doneText: 'Our team will check your payment and send your booking confirmation on WhatsApp. Feel free to message us there with any questions.',
    formTitle: 'I have paid — send the receipt', name: 'Full name', phone: 'Phone',
    idNo: 'Passport / ID number', idHint: 'Required for the legal guest registration (KBS) in Turkey.',
    amount: 'Amount sent (₺)', amountPh: 'e.g. 5000', codeHint: 'Filled in automatically if you booked on our website.', codePh: 'If any',
    note: 'Note', notePh: 'e.g. deposit, arriving 31 December',
    file: 'Receipt (PDF or photo, max 10 MB)', fileChoose: 'Choose file',
    consent: 'I agree that my name, phone, ID number and receipt are processed under Turkish data protection law (KVKK) only for my booking, payment check and the legal guest registration.',
    consentLink: 'Privacy notice', sending: 'Sending…', send: 'Send receipt',
    privacy: 'Your receipt is stored privately and only the hotel management can see it.',
    identityTitle: 'First, let\'s get your identity details', identityNote: 'Every guest staying in Turkey must be legally registered (KBS). We will show the account details after this step.',
    continueBtn: 'Continue — Show Payment Details', editIdentity: '✏️ Edit details',
  },
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

const CopyRow = ({ label, value, display, mono = false, T }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 border-b border-white/10 last:border-b-0">
      <div className="min-w-0">
        <div className="text-[11px] text-stone-400">{label}</div>
        <div className={`text-sm text-white font-semibold break-words ${mono ? 'font-mono tracking-wide' : ''}`}>
          {display || value}
        </div>
      </div>
      <button
        type="button"
        onClick={copy}
        aria-label={`${label} ${T.copyAria}`}
        className={`shrink-0 min-h-[40px] px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
          copied
            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
            : 'bg-white/[0.12] backdrop-blur-md border-white/25 text-stone-100 hover:bg-white/[0.2]'
        }`}
      >
        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
        {copied ? T.copied : T.copy}
      </button>
    </div>
  );
};

const Field = ({ label, required, children, hint }) => (
  <label className="block">
    <span className="block text-xs text-stone-300 mb-1">
      {label}
      {required && <span className="text-amber-300"> *</span>}
    </span>
    {children}
    {hint && <span className="block text-[10px] text-stone-400 mt-1">{hint}</span>}
  </label>
);

const inputCls =
  'w-full rounded-xl bg-white/[0.08] hover:bg-white/[0.12] backdrop-blur-md border border-white/20 transition px-3.5 py-2.5 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-amber-400 focus-visible:ring-2 focus-visible:ring-amber-400/40';

export default function PaymentPanel({ reservationCode = '', total = 0, defaultName = '', defaultPhone = '', defaultIdNumber = '', lang = 'tr' }) {
  const T = TEXT[lang === 'tr' ? 'tr' : 'en'];
  const [bankCur, setBankCur] = useState('TRY');
  const [form, setForm] = useState({
    code: reservationCode,
    name: defaultName,
    phone: defaultPhone,
    idNumber: defaultIdNumber,
    amount: total ? String(total) : '',
    note: '',
  });
  const [file, setFile] = useState(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  // Kurumsal/yasal akış: TC kimlik/pasaport + ad + telefon alınmadan IBAN/ödeme bilgisi EKRANA GELMEZ.
  const [identityConfirmed, setIdentityConfirmed] = useState(
    defaultName.trim().length >= 3 && defaultPhone.replace(/\D/g, '').length >= 10 && defaultIdNumber.replace(/\s/g, '').length >= 5
  );
  const [identityError, setIdentityError] = useState('');

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const confirmIdentity = (e) => {
    e.preventDefault();
    setIdentityError('');
    if (form.name.trim().length < 3) return setIdentityError(T.errName);
    if (form.phone.replace(/\D/g, '').length < 10) return setIdentityError(T.errPhone);
    if (form.idNumber.replace(/\s/g, '').length < 5) return setIdentityError(T.errId);
    setIdentityConfirmed(true);
  };
  const descriptionText = form.code || reservationCode || `${(form.name || T.name).trim()} ${T.descFallback}`;

  const onFile = (e) => {
    setError('');
    const f = e.target.files?.[0];
    if (!f) return setFile(null);
    if (f.size > MAX_FILE_BYTES) {
      setFile(null);
      return setError(T.errSize);
    }
    if (f.type && !ACCEPTED_TYPES.includes(f.type)) {
      setFile(null);
      return setError(T.errType);
    }
    setFile(f);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.name.trim().length < 3) return setError(T.errName);
    if (form.phone.replace(/\D/g, '').length < 10) return setError(T.errPhone);
    if (form.idNumber.replace(/\s/g, '').length < 5) return setError(T.errId);
    if (!(Number(String(form.amount).replace(/[^\d.,]/g, '').replace(',', '.')) > 0)) return setError(T.errAmount);
    if (!file) return setError(T.errFile);
    if (!consent) return setError(T.errConsent);

    setBusy(true);
    try {
      const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'pdf';
      const path = `receipts/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const up = await supabase.storage.from('payment_receipts').upload(path, file, {
        contentType: file.type || 'application/octet-stream',
        upsert: false,
      });
      if (up.error) throw new Error('upload');

      const amount = Number(String(form.amount).replace(/[^\d.,]/g, '').replace(',', '.'));
      const { data, error: rpcErr } = await supabase.rpc('submit_payment_notice', {
        p_reservation_code: form.code.trim(),
        p_full_name: form.name.trim(),
        p_phone: form.phone.trim(),
        p_id_number: form.idNumber.trim(),
        p_amount: amount,
        p_receipt_path: path,
        p_note: form.note.trim(),
      });
      if (rpcErr) throw new Error('rpc');
      if (data && data.ok === false) {
        setError(lang === 'tr' ? data.error || T.errSave : T.errSave);
        return;
      }

      fetch('https://panel.modasuitehotel.com/api/push-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          action: 'send',
          kind: 'dekont',
          ref: path,
          title: '💳 Yeni dekont yüklendi',
          body: `${form.name.trim()} • ₺${amount.toLocaleString('tr-TR')}${form.code ? ` • ${form.code.trim()}` : ''}`,
          url: '/yonetim.html',
          tag: `dekont-${path}`,
        }),
      }).catch(() => {});

      setDone(true);
    } catch {
      setError(T.errGeneric);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 text-left">
      {total > 0 && (
        <div className="rounded-2xl bg-amber-400/10 border border-amber-400/35 px-4 py-3 flex items-end justify-between gap-3">
          <div>
            <div className="text-[11px] text-amber-200/80">{T.due}</div>
            <div className="text-2xl font-bold text-amber-300 leading-tight">₺{Number(total).toLocaleString('tr-TR')}</div>
          </div>
          {reservationCode && (
            <div className="text-right">
              <div className="text-[11px] text-stone-400">{T.code}</div>
              <div className="text-sm font-mono font-semibold text-white">{reservationCode}</div>
            </div>
          )}
        </div>
      )}

      {!identityConfirmed ? (
        <form onSubmit={confirmIdentity} className="rounded-2xl bg-gradient-to-br from-white/[0.1] via-[#1b2b4d]/30 to-white/[0.04] backdrop-blur-xl border border-amber-400/30 p-4 space-y-3" noValidate>
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Lock className="w-4 h-4 text-amber-300" /> {T.identityTitle}
          </div>
          <p className="text-[11px] text-stone-400 leading-relaxed">{T.identityNote}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={T.name} required>
              <input className={inputCls} value={form.name} onChange={set('name')} autoComplete="name" />
            </Field>
            <Field label={T.phone} required>
              <input className={inputCls} type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" placeholder="+90 5XX XXX XX XX" />
            </Field>
            <Field label={T.idNo} required hint={T.idHint}>
              <input className={`${inputCls} font-mono`} value={form.idNumber} onChange={set('idNumber')} inputMode="text" autoComplete="off" />
            </Field>
          </div>
          {identityError && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 px-3.5 py-2.5 text-xs font-semibold text-rose-200" role="alert">
              {identityError}
            </div>
          )}
          <button
            type="submit"
            className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-bold text-sm shadow-lg hover:brightness-110 flex items-center justify-center gap-2"
          >
            <Lock className="w-4 h-4" /> {T.continueBtn}
          </button>
          <p className="text-[10px] text-stone-400 flex items-center gap-1.5">
            <Lock className="w-3 h-3" /> {T.privacy}
          </p>
        </form>
      ) : (
      <>
      <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] border border-white/10 px-3.5 py-2">
        <div className="text-xs text-stone-300 truncate">
          <span className="text-emerald-300 font-bold">✓</span> {form.name} · {form.phone} · <span className="font-mono">{form.idNumber}</span>
        </div>
        <button type="button" onClick={() => setIdentityConfirmed(false)} className="shrink-0 text-[11px] text-amber-300 underline">{T.editIdentity}</button>
      </div>
      {/* Ödeme yöntemi */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" role="radiogroup" aria-label={T.methodAria}>
        <div
          role="radio"
          aria-checked="true"
          className="rounded-2xl border-2 border-amber-400/70 bg-amber-400/15 backdrop-blur-md p-3.5 flex items-start gap-3"
        >
          <Landmark className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-bold text-white">{T.bank}</div>
            <div className="text-[11px] text-stone-300">{T.bankSub}</div>
          </div>
        </div>
        <div
          role="radio"
          aria-checked="false"
          aria-disabled="true"
          title={T.cardTitle}
          className="rounded-2xl border border-white/15 bg-white/[0.06] backdrop-blur-md p-3.5 flex items-start gap-3 opacity-60 cursor-not-allowed select-none"
        >
          <CreditCard className="w-5 h-5 text-stone-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-stone-300 flex items-center gap-2">
              {T.card}
              <span className="px-1.5 py-0.5 rounded-md bg-white/10 border border-white/15 text-[10px] font-bold text-stone-300">{T.soon}</span>
            </div>
            <div className="text-[11px] text-stone-400">{T.cardSub}</div>
          </div>
        </div>
      </div>

      {/* Para birimi sekmeleri (TRY / EUR) */}
      <div className="flex items-center gap-2 rounded-2xl bg-white/[0.06] border border-white/15 p-1" role="tablist" aria-label={lang === 'tr' ? 'Hesap para birimi' : 'Account currency'}>
        <button
          type="button"
          role="tab"
          aria-selected={bankCur === 'TRY'}
          onClick={() => setBankCur('TRY')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition ${bankCur === 'TRY' ? 'bg-amber-400 text-stone-950 shadow' : 'text-stone-300 hover:text-white'}`}
        >
          🇹🇷 TRY (₺) — {lang === 'tr' ? 'Yurt İçi' : 'Domestic'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={bankCur === 'EUR'}
          onClick={() => setBankCur('EUR')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition ${bankCur === 'EUR' ? 'bg-amber-400 text-stone-950 shadow' : 'text-stone-300 hover:text-white'}`}
        >
          🇪🇺 EUR (€) — {lang === 'tr' ? 'Yurt Dışı / Yabancı' : 'International'}
        </button>
      </div>

      {/* Hesap bilgileri */}
      <div className="rounded-2xl bg-white/[0.08] backdrop-blur-md border border-white/20 shadow-[0_8px_32px_rgba(0,0,0,0.25)] px-4 py-1.5">
        <CopyRow T={T} label={T.holder} value={BANK_ACCOUNT.holder} />
        {bankCur === 'TRY' ? (
          <CopyRow T={T} label="IBAN (TRY)" value={BANK_ACCOUNT.iban} display={formatIban(BANK_ACCOUNT.iban)} mono />
        ) : (
          <CopyRow
            T={T}
            label={lang === 'tr' ? 'IBAN (EUR — Yurt dışı / Yabancı)' : 'IBAN (EUR — International)'}
            value={BANK_ACCOUNT.ibanEur}
            display={formatIban(BANK_ACCOUNT.ibanEur)}
            mono
          />
        )}
        <CopyRow T={T} label={T.desc} value={descriptionText} mono={Boolean(form.code || reservationCode)} />
      </div>
      <p className="text-[11px] text-stone-400 leading-relaxed">
        {T.hint}{' '}
        {lang === 'tr'
          ? 'Mevzuat gereği Türkiye’de yerleşik misafirler ödemelerini TL hesabı üzerinden yapar; EUR hesabı yalnızca yurt dışı ve yabancı misafir transferleri içindir.'
          : 'TRY account is for domestic Turkish transfers; EUR account is available for international / foreign guest transfers.'}
      </p>

      {/* Dekont formu */}
      {done ? (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/45 p-4 flex items-start gap-3" role="status">
          <Check className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-bold text-emerald-200">{T.doneTitle}</div>
            <p className="text-xs text-stone-200 mt-1 leading-relaxed">
              {T.doneText}
            </p>
            {form.code.trim() && (
              <a href={`/?durum=${encodeURIComponent(form.code.trim())}`} className="inline-block mt-2 text-xs font-semibold text-amber-300 underline underline-offset-4">
                {lang === 'tr' ? 'Rezervasyon durumunu gör' : 'See booking status'}
              </a>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="rounded-2xl bg-gradient-to-br from-white/[0.1] via-[#1b2b4d]/30 to-white/[0.04] backdrop-blur-xl border border-white/20 p-4 space-y-3" noValidate>
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <FileText className="w-4 h-4 text-amber-300" /> {T.formTitle}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={T.amount} required>
              <input className={inputCls} inputMode="decimal" value={form.amount} onChange={set('amount')} placeholder={T.amountPh} />
            </Field>
            <Field label={T.code} hint={T.codeHint}>
              <input className={`${inputCls} font-mono uppercase`} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder={T.codePh} />
            </Field>
            <Field label={T.note}>
              <input className={inputCls} value={form.note} onChange={set('note')} placeholder={T.notePh} />
            </Field>
          </div>

          <Field label={T.file} required>
            <span className={`flex items-center gap-3 rounded-xl border border-dashed px-3.5 py-3 cursor-pointer transition ${file ? 'border-emerald-400/60 bg-emerald-500/10' : 'border-white/25 bg-white/[0.03] hover:border-amber-400/60'}`}>
              <Upload className={`w-4 h-4 shrink-0 ${file ? 'text-emerald-300' : 'text-amber-300'}`} />
              <span className="text-xs text-stone-200 truncate">{file ? file.name : T.fileChoose}</span>
              <input type="file" accept=".pdf,image/*" onChange={onFile} className="sr-only" />
            </span>
          </Field>

          <label className="flex items-start gap-2.5 text-[11px] text-stone-300 leading-relaxed cursor-pointer">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 w-4 h-4 accent-amber-400 shrink-0" />
            <span>
              {T.consent}{' '}
              <a href="/kvkk-aydinlatma-metni.html" target="_blank" rel="noopener noreferrer" className="underline text-amber-300">
                {T.consentLink}
              </a>
            </span>
          </label>

          {error && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 px-3.5 py-2.5 text-xs font-semibold text-rose-200" role="alert">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-bold text-sm shadow-lg hover:brightness-110 disabled:opacity-60 flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            {busy ? T.sending : T.send}
          </button>
          <p className="text-[10px] text-stone-400 flex items-center gap-1.5">
            <Lock className="w-3 h-3" /> {T.privacy}
          </p>
        </form>
      )}
      </>
      )}
    </div>
  );
}
