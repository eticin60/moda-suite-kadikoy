import React, { useEffect, useState } from 'react';
import { Star, Gift, CheckCircle2, Sparkles, ExternalLink, Copy, Camera } from 'lucide-react';
import Tesseract from 'tesseract.js';

const COUPON_API = 'https://moda-suite-kadikoy.vercel.app/api/coupon';
const GOOGLE_REVIEW_URL = 'https://search.google.com/local/writereview?placeid=ChIJF86CM164yhQRgbvcN5BD8tY';
const INSTAGRAM_URL = 'https://www.instagram.com/moda.suit34/';
const TIKTOK_URL = 'https://www.tiktok.com/@moda.suite';

export default function RewardGiftCardModal({ onClose, initialCode = '' }) {
  const [guestName, setGuestName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [partySize, setPartySize] = useState(2);

  const [googleOpenedAt, setGoogleOpenedAt] = useState(0);
  const [didGoogleReview, setDidGoogleReview] = useState(false);
  const [googleReviewerName, setGoogleReviewerName] = useState('');

  const [instaOpenedAt, setInstaOpenedAt] = useState(0);
  const [didInstagram, setDidInstagram] = useState(false);
  const [didInstaStory, setDidInstaStory] = useState(false);
  const [instagramHandle, setInstagramHandle] = useState('');

  const [tiktokOpenedAt, setTiktokOpenedAt] = useState(0);
  const [didTiktok, setDidTiktok] = useState(false);
  const [tiktokHandle, setTiktokHandle] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [coupon, setCoupon] = useState(null);
  const [copied, setCopied] = useState(false);
  const [recognizedGuest, setRecognizedGuest] = useState(null);
  const [idNumber, setIdNumber] = useState('');
  const [ocrBusy, setOcrBusy] = useState('');
  const [ocrVerifiedSteps, setOcrVerifiedSteps] = useState({});

  const FOLLOWING_KEYWORDS = [
    'takip ediliyor', 'takiptesin', 'following', 'requested', 'вы подписаны', 'подписки',
    'تتابعه', 'أتابع', 'يتابع', 'gefolgt', 'abonniert', 'suivi', 'abonné',
    'siguiendo', 'segui già', 'segui', 'izləyirsiniz', 'volgend', 'seguindo',
  ];

  const verifyScreenshotOcr = async (step, file) => {
    if (!file) return;
    setOcrBusy(step);
    setError('');
    try {
      const res = await Tesseract.recognize(file, 'tur+eng');
      const txt = String(res?.data?.text || '').toLowerCase().replace(/\s+/g, ' ');
      const hasBrand = /moda\.?suit|arka\s*bah[cç]e|kad[ıi]k[öo]y|modasuite/i.test(txt);
      const hasFollow = FOLLOWING_KEYWORDS.some((kw) => txt.includes(kw));
      const hasReview = /yorum|review|local guide|отзыв|تقييم|rezension|5[\s/]*5|★/i.test(txt);

      if (step === 'google' && (hasBrand || hasReview)) {
        setGoogleOpenedAt(Date.now() - 6000);
        setDidGoogleReview(true);
        setOcrVerifiedSteps((p) => ({ ...p, google: true }));
      } else if (step === 'instagram' && (hasFollow || hasBrand)) {
        setInstaOpenedAt(Date.now() - 4000);
        setDidInstagram(true);
        if (txt.includes('hikaye') || txt.includes('story')) setDidInstaStory(true);
        setOcrVerifiedSteps((p) => ({ ...p, instagram: true }));
      } else if (step === 'tiktok' && (hasFollow || hasBrand)) {
        setTiktokOpenedAt(Date.now() - 4000);
        setDidTiktok(true);
        setOcrVerifiedSteps((p) => ({ ...p, tiktok: true }));
      } else {
        setError('Ekran görüntüsünde takip/yorum bilgisi net okunamadı; kutucuğu manuel işaretleyebilirsiniz.');
      }
    } catch {
      setError('Ekran görüntüsü okunamadı, kutucuğu manuel işaretleyebilirsiniz.');
    } finally {
      setOcrBusy('');
    }
  };

  useEffect(() => {
    const code = String(initialCode || '').trim();
    if (!code || code.toLowerCase() === 'yeni') return;
    fetch(`${COUPON_API}?code=${encodeURIComponent(code)}&lookupGuest=1`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.coupon) {
          setCoupon(d.coupon);
        } else if (d?.ok && d.status === 'guest_found' && d.guest) {
          setRecognizedGuest(d.guest);
          if (d.guest.fullName) setGuestName(d.guest.fullName);
          if (d.guest.phone) setPhone(d.guest.phone);
          if (d.guest.email) setEmail(d.guest.email);
          if (d.guest.idNumber) setIdNumber(d.guest.idNumber);
          if (d.guest.partySize) setPartySize(d.guest.partySize >= 2 ? 2 : 1);
        }
      })
      .catch(() => {});
  }, [initialCode]);

  const isCouple = Number(partySize || 1) >= 2;
  const drinkTxt = isCouple ? 'Çift Kişilik Çay / Kahve İkramı' : 'Tek Kişilik Çay / Kahve İkramı';

  const handleClaim = async (e) => {
    e.preventDefault();
    setError('');
    if (!guestName.trim()) { setError('Lütfen Ad Soyad girin.'); return; }
    if (!didGoogleReview && !didInstagram && !didInstaStory && !didTiktok) {
      setError('Hediye kartı oluşturmak için en az 1 adımı (Google Yorum, Instagram/Story veya TikTok) tamamlayıp doğrulayın.');
      return;
    }
    if (didGoogleReview && (!googleReviewerName.trim() || Date.now() - googleOpenedAt < 5000)) {
      setError('Google Yorum doğrulaması için lütfen yorum linkini açıp 5 yıldız yorumunuzu yazın ve Google görünen adınızı girin.');
      return;
    }
    if (didInstagram && (!instagramHandle.trim() || Date.now() - instaOpenedAt < 3000)) {
      setError('Instagram doğrulaması için @moda.suit34 hesabını takip edip kendi Instagram kullanıcı adınızı yazın.');
      return;
    }
    if (didTiktok && (!tiktokHandle.trim() || Date.now() - tiktokOpenedAt < 3000)) {
      setError('TikTok doğrulaması için @moda.suite hesabını takip edip kendi TikTok kullanıcı adınızı yazın.');
      return;
    }

    setBusy(true);
    try {
      const r = await fetch(COUPON_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'claim',
          guestName,
          email,
          phone,
          idNumber,
          partySize,
          didGoogleReview,
          googleReviewerName,
          didInstagram,
          instagramHandle,
          didInstaStory,
          didTiktok,
          tiktokHandle,
          ocrVerifiedSteps,
          refCode: initialCode,
        }),
      });
      const data = await r.json();
      if (!r.ok || !data.ok) {
        setError(data.error || 'Hediye kartı oluşturulamadı.');
        return;
      }
      setCoupon(data.coupon);
    } catch {
      setError('Bağlantı hatası. Lütfen tekrar deneyin.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-xl rounded-3xl bg-gradient-to-br from-[#121f3d] via-[#0e172c] to-[#09101f] border border-amber-400/40 p-5 sm:p-6 space-y-4 text-xs shadow-2xl my-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <img src="/og-preview.jpg" alt="Moda Suit Hotel" className="w-10 h-10 rounded-xl object-cover border border-amber-400/50" />
            <div>
              <div className="text-[10px] uppercase tracking-widest text-amber-300 font-bold">KADIKÖY MODA SUIT HOTEL</div>
              <h2 className="font-serif text-lg font-bold text-white flex items-center gap-1.5">
                <Gift className="w-4 h-4 text-amber-400" /> VIP Hediye Kartı &amp; İndirim Merkezi
              </h2>
            </div>
          </div>
          {onClose && (
            <button type="button" onClick={onClose} className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white font-bold">✕</button>
          )}
        </div>

        {!coupon ? (
          <form onSubmit={handleClaim} className="space-y-4">
            {recognizedGuest && (
              <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/45 p-3 flex items-center justify-between gap-2 text-[11px]">
                <div>
                  <div className="font-extrabold text-emerald-300">👋 Hoş Geldiniz, {recognizedGuest.fullName}</div>
                  <div className="text-gray-200">
                    {recognizedGuest.roomName || (recognizedGuest.roomNumber ? `Oda ${recognizedGuest.roomNumber}` : '')} • Bilgileriniz otomatik tanındı ✓
                  </div>
                </div>
                <span className="font-mono text-[10px] px-2 py-1 rounded-lg bg-black/40 text-amber-300">{recognizedGuest.reservationCode}</span>
              </div>
            )}
            <div className="rounded-2xl bg-amber-400/10 border border-amber-400/30 p-3 space-y-1 text-[11px] text-amber-100">
              <div className="font-bold text-amber-300 flex items-center gap-1"><Sparkles className="w-3.5 h-3.5" /> Anında İkram &amp; VIP Ödül Tablosu (7 Gün Geçerli)</div>
              <div>• ⭐ <strong>Google 5 Yıldız Yorum:</strong> <strong>Anında</strong> Türk Kahvesi / Çay İkramı + <strong>Sonraki Direkt Konaklamada</strong> %5 İndirim</div>
              <div>• 📸 <strong>Instagram (@moda.suit34)</strong> veya 🎵 <strong>TikTok (@moda.suite) Takip:</strong> <strong>Anında</strong> veya Sonraki Gelişte {drinkTxt}</div>
              <div>• 📲 <strong>Instagram Story (@moda.suit34) Etiketleme:</strong> <strong>Anında</strong> Soğuk / Sıcak İçecek İkramı (Arka Bahçe veya Odada)</div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input required placeholder="Adınız Soyadınız *" value={guestName} onChange={(e) => setGuestName(e.target.value)} className="rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white" />
              <input type="email" placeholder="E-posta Adresiniz" value={email} onChange={(e) => setEmail(e.target.value)} className="rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white" />
              <input placeholder="Telefon (05xx...)" value={phone} onChange={(e) => setPhone(e.target.value)} className="rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white" />
              <select value={partySize} onChange={(e) => setPartySize(Number(e.target.value))} className="rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-white">
                <option value={1}>👤 Tek Kişi Konaklama</option>
                <option value={2}>👥 Çift / 2+ Kişi Konaklama</option>
              </select>
            </div>

            {/* 1. Google Yorum */}
            <div className={`rounded-2xl border p-3.5 space-y-2 ${didGoogleReview ? 'bg-emerald-500/15 border-emerald-400/50' : 'bg-white/[0.04] border-white/15'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-white flex items-center gap-1.5">
                  <Star className="w-4 h-4 text-amber-400 fill-amber-400" /> 1. Google 5 Yıldız &amp; Yorum (%5 İndirim)
                </div>
                <a
                  href={GOOGLE_REVIEW_URL}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setGoogleOpenedAt(Date.now())}
                  className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold flex items-center gap-1"
                >
                  Yorum Yap <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  placeholder="Google profil adınız (doğrulama için)"
                  value={googleReviewerName}
                  onChange={(e) => setGoogleReviewerName(e.target.value)}
                  className="flex-1 rounded-xl bg-black/50 border border-white/15 px-3 py-1.5 text-white"
                />
                <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/40 border border-white/15 cursor-pointer text-emerald-200 font-semibold">
                  <input type="checkbox" checked={didGoogleReview} onChange={(e) => { if (!googleOpenedAt) setGoogleOpenedAt(Date.now() - 6000); setDidGoogleReview(e.target.checked); }} />
                  <span>5 Yıldız &amp; Yorum Yaptım ✓</span>
                </label>
                <label className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-400/15 border border-amber-400/35 cursor-pointer text-amber-200 font-semibold text-[11px]">
                  <Camera className="w-3.5 h-3.5" />
                  <span>{ocrBusy === 'google' ? 'Okunuyor...' : ocrVerifiedSteps.google ? '🤖 SS Doğrulandı' : 'SS Yükle'}</span>
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => { void verifyScreenshotOcr('google', e.target.files?.[0]); e.target.value = ''; }} />
                </label>
              </div>
            </div>

            {/* 2. Instagram Takip */}
            <div className={`rounded-2xl border p-3.5 space-y-2 ${didInstagram ? 'bg-emerald-500/15 border-emerald-400/50' : 'bg-white/[0.04] border-white/15'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-white">📸 2. Instagram Takip (@moda.suit34)</div>
                <a
                  href={INSTAGRAM_URL}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setInstaOpenedAt(Date.now())}
                  className="px-3 py-1.5 rounded-xl bg-pink-500 hover:bg-pink-400 text-white font-extrabold flex items-center gap-1"
                >
                  Takip Et <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  placeholder="Instagram kullanıcı adınız (@...)"
                  value={instagramHandle}
                  onChange={(e) => setInstagramHandle(e.target.value)}
                  className="flex-1 rounded-xl bg-black/50 border border-white/15 px-3 py-1.5 text-white"
                />
                <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/40 border border-white/15 cursor-pointer text-emerald-200 font-semibold">
                  <input type="checkbox" checked={didInstagram} onChange={(e) => { if (!instaOpenedAt) setInstaOpenedAt(Date.now() - 4000); setDidInstagram(e.target.checked); }} />
                  <span>Takip Ettim ✓</span>
                </label>
                <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-pink-500/20 border border-pink-400/35 cursor-pointer text-pink-200 font-semibold">
                  <input type="checkbox" checked={didInstaStory} onChange={(e) => { if (!instaOpenedAt) setInstaOpenedAt(Date.now() - 4000); setDidInstaStory(e.target.checked); }} />
                  <span>📲 Story Etiketledim ✓</span>
                </label>
                <label className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 border border-white/20 cursor-pointer text-white font-semibold text-[11px]">
                  <Camera className="w-3.5 h-3.5" />
                  <span>{ocrBusy === 'instagram' ? 'Okunuyor...' : ocrVerifiedSteps.instagram ? '🤖 SS Doğrulandı' : 'SS Yükle'}</span>
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => { void verifyScreenshotOcr('instagram', e.target.files?.[0]); e.target.value = ''; }} />
                </label>
              </div>
            </div>

            {/* 3. TikTok Takip */}
            <div className={`rounded-2xl border p-3.5 space-y-2 ${didTiktok ? 'bg-emerald-500/15 border-emerald-400/50' : 'bg-white/[0.04] border-white/15'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-white">🎵 3. TikTok Takip (@moda.suite)</div>
                <a
                  href={TIKTOK_URL}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setTiktokOpenedAt(Date.now())}
                  className="px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold flex items-center gap-1"
                >
                  Takip Et <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  placeholder="TikTok kullanıcı adınız (@...)"
                  value={tiktokHandle}
                  onChange={(e) => setTiktokHandle(e.target.value)}
                  className="flex-1 rounded-xl bg-black/50 border border-white/15 px-3 py-1.5 text-white"
                />
                <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/40 border border-white/15 cursor-pointer text-emerald-200 font-semibold">
                  <input type="checkbox" checked={didTiktok} onChange={(e) => { if (!tiktokOpenedAt) setTiktokOpenedAt(Date.now() - 4000); setDidTiktok(e.target.checked); }} />
                  <span>Takip Ettim ✓</span>
                </label>
                <label className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 border border-white/20 cursor-pointer text-white font-semibold text-[11px]">
                  <Camera className="w-3.5 h-3.5" />
                  <span>{ocrBusy === 'tiktok' ? 'Okunuyor...' : ocrVerifiedSteps.tiktok ? '🤖 SS Doğrulandı' : 'SS Yükle'}</span>
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => { void verifyScreenshotOcr('tiktok', e.target.files?.[0]); e.target.value = ''; }} />
                </label>
              </div>
            </div>

            {error && <div className="rounded-xl bg-rose-500/20 border border-rose-400/45 p-3 text-rose-200 font-semibold">⚠️ {error}</div>}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 hover:brightness-110 disabled:opacity-50 text-slate-950 font-extrabold text-sm shadow-lg"
            >
              {busy ? '⏳ Doğrulanıyor & Kart Oluşturuluyor...' : '🎁 Doğrula ve QR Hediye Kartımı Oluştur'}
            </button>
          </form>
        ) : (
          <div className="rounded-3xl bg-gradient-to-br from-[#1b2c54] to-[#0a1326] border-2 border-amber-400 p-5 space-y-4 text-center shadow-2xl">
            <div className="flex items-center justify-center gap-2 text-emerald-300 font-bold">
              <CheckCircle2 className="w-5 h-5" /> Doğrulama Başarılı! Hediye Kartınız Hazır
            </div>
            <div className="flex items-center justify-center gap-3">
              <img src="/og-preview.jpg" alt="Moda Suit Hotel" className="w-12 h-12 rounded-xl border border-amber-400/60" />
              <div className="text-left">
                <div className="font-serif text-base font-bold text-amber-300">KADIKÖY MODA SUIT HOTEL</div>
                <div className="text-[11px] text-gray-300">www.modasuitehotel.com</div>
              </div>
            </div>

            <div className="rounded-2xl bg-black/40 border border-white/15 p-3 space-y-1">
              <div className="text-sm font-extrabold text-white">{coupon.guest_name}</div>
              <div className="text-xs font-bold text-emerald-300">{coupon.reward_title}</div>
              <div className="text-[11px] text-gray-300">
                Düzenlenme: {new Date(coupon.issued_at).toLocaleString('tr-TR')} • Son Kullanma: <strong className="text-amber-300">{new Date(coupon.expires_at).toLocaleDateString('tr-TR')}</strong> (7 Gün)
              </div>
            </div>

            <div className="flex flex-col items-center gap-2">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(coupon.code)}`}
                alt={coupon.code}
                className="w-40 h-40 rounded-2xl bg-white p-2 border-2 border-amber-400"
              />
              <div className="font-mono text-base font-extrabold tracking-wider text-amber-300">{coupon.code}</div>
              <button
                type="button"
                onClick={async () => {
                  try { await navigator.clipboard.writeText(coupon.code); setCopied(true); } catch {}
                }}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" /> {copied ? 'Kod Kopyalandı ✓' : 'Kupon Kodunu Kopyala'}
              </button>
            </div>
            <p className="text-[11px] text-gray-400">Resepsiyonda veya Arka Bahçe’de bu QR kodu okutarak indiriminizi/ikramınızı kullanabilirsiniz.</p>
          </div>
        )}
      </div>
    </div>
  );
}
