import React, { useMemo, useState } from 'react';
import { nightlyPrice, isHolidayDate, HOLIDAY_RATE } from '../utils/pricing';

// Panel aracı: müşteri WhatsApp'tan tarih verip ödeme/rezervasyon linki istediğinde
// oda + tarih + gece + kişi seçilir, fiyat aynı kuralla (src/utils/pricing.js) hesaplanır,
// hazır mesaj ve link kopyalanır ya da WhatsApp'ta açılır (mesajı gönder tuşuna personel basar).
const SITE = 'https://www.modasuitehotel.com/';

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const addDays = (dateStr, n) => {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d;
};
const fmtDate = (d) => d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const tl = (n) => `₺${Math.round(Number(n || 0)).toLocaleString('tr-TR')}`;

export default function PaymentLinkTool({ rooms = [] }) {
  const sellable = useMemo(
    () =>
      rooms
        .filter((r) => r.is_public !== false && Number(r.weekday_price) > 0)
        .sort((a, b) => Number(a.room_number) - Number(b.room_number)),
    [rooms]
  );
  const [mode, setMode] = useState('yeni'); // yeni: müşteri siteden rezervasyon + ödeme | mevcut: rezervasyon zaten panelde, sadece ödeme
  const [roomNo, setRoomNo] = useState('');
  const [checkIn, setCheckIn] = useState(todayStr());
  const [nights, setNights] = useState(1);
  const [guests, setGuests] = useState(2);
  const [code, setCode] = useState('');
  const [amountOverride, setAmountOverride] = useState('');
  const [phone, setPhone] = useState('');
  const [copied, setCopied] = useState('');

  const room = sellable.find((r) => String(r.room_number) === String(roomNo)) || sellable[0];

  const calc = useMemo(() => {
    if (!room || !checkIn) return { total: 0, holidayNights: 0, lines: [] };
    let total = 0;
    let holidayNights = 0;
    const lines = [];
    for (let i = 0; i < nights; i++) {
      const d = addDays(checkIn, i);
      const p = nightlyPrice(room.weekday_price, room.weekend_price, d);
      if (isHolidayDate(d)) holidayNights += 1;
      total += p;
      lines.push({ d, p });
    }
    return { total, holidayNights, lines };
  }, [room, checkIn, nights]);

  const total = Number(String(amountOverride).replace(/[^\d]/g, '')) || calc.total;
  const checkOut = checkIn ? addDays(checkIn, nights) : null;

  const link =
    mode === 'yeni'
      ? `${SITE}?rez=1&oda=${room?.room_number || ''}&giris=${checkIn}&gece=${nights}&kisi=${guests}`
      : `${SITE}?odeme=${encodeURIComponent(code.trim().toUpperCase())}&tutar=${Math.round(total)}`;

  const message =
    mode === 'yeni'
      ? `Merhaba, Moda Suite Hotel'den yazıyoruz 🌿\n\nOda ${room?.room_number} • ${checkIn ? fmtDate(addDays(checkIn, 0)) : ''} giriş – ${checkOut ? fmtDate(checkOut) : ''} çıkış • ${nights} gece • ${guests} kişi\nToplam: ${tl(total)} (KDV ve konaklama vergisi dahil)${calc.holidayNights ? `\n(${calc.holidayNights} gece yılbaşı dönemi fiyatıdır)` : ''}\n\nAşağıdaki linkten bilgilerinizi girip rezervasyonu tamamlayabilir, havale/EFT ile ödeyip dekontu yükleyebilirsiniz:\n${link}`
      : `Merhaba, Moda Suite Hotel'den yazıyoruz 🌿\n\nRezervasyon kodunuz: ${code.trim().toUpperCase() || '—'}\nÖdenecek tutar: ${tl(total)}\n\nHavale/EFT bilgilerimiz ve dekont yükleme sayfası:\n${link}`;

  const copy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(key);
    setTimeout(() => setCopied(''), 1800);
  };

  const waDigits = phone.replace(/\D/g, '').replace(/^0/, '90');
  const waHref = waDigits.length >= 11 ? `https://wa.me/${waDigits}?text=${encodeURIComponent(message)}` : '';
  const ready = mode === 'yeni' ? Boolean(room && checkIn) : code.trim().length >= 4 && total > 0;

  const inp = 'w-full rounded-xl bg-black/30 border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-400';

  return (
    <div className="rounded-3xl bg-[#182a50]/85 border border-emerald-400/30 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-serif text-lg font-bold text-white">🔗 Müşteriye fiyat & ödeme linki hazırla</h3>
        <div className="flex rounded-xl bg-black/30 border border-white/10 p-0.5 text-xs">
          {[
            ['yeni', 'Yeni müşteri'],
            ['mevcut', 'Rezervasyonu var'],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setMode(k)}
              className={`px-3 py-1.5 rounded-lg font-semibold ${mode === k ? 'bg-amber-400 text-black' : 'text-gray-300 hover:text-white'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-[11px] text-gray-400">
        {mode === 'yeni'
          ? 'Müşteri linke tıklayınca oda, tarih ve kişi seçili rezervasyon penceresi açılır; adını yazıp rezervasyonu yapar, sonra havale/EFT dekontunu yükler.'
          : 'Rezervasyon panelde zaten varsa: müşteri yalnızca IBAN bilgilerini ve dekont yükleme formunu görür.'}
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-xs">
        {mode === 'yeni' ? (
          <>
            <label className="space-y-1">
              <span className="text-gray-300">Oda</span>
              <select className={inp} value={room?.room_number || ''} onChange={(e) => setRoomNo(e.target.value)}>
                {sellable.map((r) => (
                  <option key={r.id} value={r.room_number} className="bg-[#152547]">
                    Oda {r.room_number}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-gray-300">Giriş tarihi</span>
              <input type="date" className={inp} value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="text-gray-300">Gece</span>
              <input type="number" min={1} max={30} className={inp} value={nights} onChange={(e) => setNights(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
            </label>
            <label className="space-y-1">
              <span className="text-gray-300">Kişi</span>
              <input type="number" min={1} max={8} className={inp} value={guests} onChange={(e) => setGuests(Math.max(1, Math.min(8, Number(e.target.value) || 1)))} />
            </label>
          </>
        ) : (
          <>
            <label className="space-y-1 col-span-2">
              <span className="text-gray-300">Rezervasyon kodu</span>
              <input className={`${inp} font-mono uppercase`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Örn: MS-20261231-R7-FUNDA" />
            </label>
            <label className="space-y-1 col-span-2">
              <span className="text-gray-300">Ödenecek tutar (₺)</span>
              <input className={inp} inputMode="numeric" value={amountOverride} onChange={(e) => setAmountOverride(e.target.value)} placeholder="Örn: 5000 (kapora veya kalan)" />
            </label>
          </>
        )}
        <label className="space-y-1 col-span-2 md:col-span-4">
          <span className="text-gray-300">Müşterinin WhatsApp numarası (isteğe bağlı, &quot;WhatsApp&apos;ta aç&quot; için)</span>
          <input type="tel" className={inp} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+90 5XX XXX XX XX" />
        </label>
      </div>

      {mode === 'yeni' && room && (
        <div className="rounded-2xl bg-black/25 border border-white/10 p-3 text-xs space-y-1.5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="text-gray-300">
              Oda {room.room_number} • {fmtDate(addDays(checkIn, 0))} → {checkOut && fmtDate(checkOut)} • {nights} gece • {guests} kişi
            </div>
            <div className="text-xl font-bold text-amber-300">{tl(calc.total)}</div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {calc.lines.map(({ d, p }) => (
              <span
                key={d.toISOString()}
                className={`px-2 py-0.5 rounded-lg border text-[10px] ${isHolidayDate(d) ? 'bg-rose-500/15 border-rose-400/40 text-rose-100' : 'bg-white/5 border-white/10 text-gray-300'}`}
              >
                {d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', weekday: 'short' })}: {tl(p)}
              </span>
            ))}
          </div>
          {calc.holidayNights > 0 && (
            <div className="text-[11px] text-rose-200">
              {calc.holidayNights} gece yılbaşı dönemi (+%{Math.round((HOLIDAY_RATE - 1) * 100)}) dahil.
            </div>
          )}
          <label className="flex items-center gap-2 pt-1">
            <span className="text-gray-400">Farklı fiyat verdiyseniz mesajdaki toplam:</span>
            <input className={`${inp} max-w-[140px] py-1`} inputMode="numeric" value={amountOverride} onChange={(e) => setAmountOverride(e.target.value)} placeholder={String(calc.total)} />
          </label>
          <div className="text-[10px] text-gray-500">
            Not: Sitede müşteri rezervasyonu yaparken toplam yeniden hesaplanır; site fiyatı bu tabloyla aynıdır. Farklı fiyat yalnızca mesaj metnine yazılır.
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-black/30 border border-white/10 p-3">
        <pre className="whitespace-pre-wrap break-words text-[11px] text-gray-200 font-sans">{ready ? message : 'Bilgileri doldurun, mesaj burada hazırlanır.'}</pre>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!ready} onClick={() => copy(message, 'msg')} className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs disabled:opacity-40">
          {copied === 'msg' ? '✓ Mesaj kopyalandı' : 'Mesajı kopyala'}
        </button>
        <button type="button" disabled={!ready} onClick={() => copy(link, 'link')} className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-xs disabled:opacity-40">
          {copied === 'link' ? '✓ Link kopyalandı' : 'Sadece linki kopyala'}
        </button>
        {waHref && ready && (
          <a href={waHref} target="_blank" rel="noreferrer" className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs">
            WhatsApp&apos;ta aç
          </a>
        )}
        {ready && (
          <a href={link} target="_blank" rel="noreferrer" className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs">
            Linki önizle
          </a>
        )}
      </div>
    </div>
  );
}
