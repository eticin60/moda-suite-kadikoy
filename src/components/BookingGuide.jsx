import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

// Fikret'in sitedeki rehberliği. Rezervasyon penceresinde formun ÜSTÜNE binmez: başlıkla form arasında
// kendi satırında durur, sıradaki adımı söyler, düğmesi ilgili alana götürür. Kapatılırsa o oturumda bir daha çıkmaz.

const TEXT = {
  tr: {
    who: 'Fikret • dijital asistan', close: 'Fikret rehberini kapat', hide: 'Gizle',
    full: (n) => (n ? `Bu oda seçtiğiniz tarihlerde dolu. Size ${n} boş oda buldum.` : 'Seçtiğiniz tarihlerde odalarımız dolu. Başka bir tarih deneyelim mi?'),
    fullBtn: (n) => (n ? 'Boş odaları göster' : 'Tarihi değiştir'),
    dates: (a, b, n, t) => `${a} – ${b}, ${n} gece, toplam ${t}. Tarihleriniz doğru mu?`, datesOk: 'Evet, doğru', datesNo: 'Değiştir',
    name: 'Oda müsait. Şimdi adınızı ve soyadınızı yazın.', phone: 'WhatsApp kullandığınız numarayı yazın. Onay mesajı oraya gelecek.', go: 'Oraya git',
    ready: 'Hazırsınız. Gönderince WhatsApp’tan bir mesaj gelecek: “EVET” yazın, ardından ödeme bağlantınız gelir.', readyBtn: 'Gönder düğmesine git',
    done: 'Talebiniz bize ulaştı. WhatsApp’tan gelen mesaja “EVET” yazın; ödeme bağlantısını hemen gönderirim.',
    nudge: 'Tarihinizi seçin, size boş odaları göstereyim.', nudgeBtn: 'Tarih seç',
  },
  en: {
    who: 'Fikret • digital assistant', close: 'Close Fikret’s guide', hide: 'Hide',
    full: (n) => (n ? `This room is taken on your dates. I found ${n} free rooms for you.` : 'We are full on these dates. Shall we try another date?'),
    fullBtn: (n) => (n ? 'Show free rooms' : 'Change dates'),
    dates: (a, b, n, t) => `${a} – ${b}, ${n} night${n > 1 ? 's' : ''}, total ${t}. Are these dates right?`, datesOk: 'Yes, correct', datesNo: 'Change',
    name: 'The room is free. Now type your full name.', phone: 'Type the number you use on WhatsApp. The confirmation goes there.', go: 'Take me there',
    ready: 'You are ready. After you send, you will get a WhatsApp message: reply “YES” and the payment link follows.', readyBtn: 'Go to the send button',
    done: 'We have your request. Reply “YES” to our WhatsApp message and I will send the payment link right away.',
    nudge: 'Pick your dates and I will show you the free rooms.', nudgeBtn: 'Pick dates',
  },
  ru: {
    who: 'Фикрет • цифровой помощник', close: 'Закрыть подсказки Фикрета', hide: 'Скрыть',
    full: (n) => (n ? `Этот номер занят на ваши даты. Свободных номеров: ${n}.` : 'На эти даты мест нет. Попробуем другую дату?'),
    fullBtn: (n) => (n ? 'Показать свободные' : 'Изменить даты'),
    dates: (a, b, n, t) => `${a} – ${b}, ночей: ${n}, всего ${t}. Даты верны?`, datesOk: 'Да, верно', datesNo: 'Изменить',
    name: 'Номер свободен. Теперь напишите имя и фамилию.', phone: 'Укажите номер, на котором есть WhatsApp. Подтверждение придёт туда.', go: 'Перейти к полю',
    ready: 'Всё готово. После отправки придёт сообщение в WhatsApp: ответьте «ДА», и вы получите ссылку на оплату.', readyBtn: 'К кнопке отправки',
    done: 'Заявка получена. Ответьте «ДА» на наше сообщение в WhatsApp, и я сразу пришлю ссылку на оплату.',
    nudge: 'Выберите даты, и я покажу свободные номера.', nudgeBtn: 'Выбрать даты',
  },
  de: {
    who: 'Fikret • digitaler Assistent', close: 'Fikrets Hilfe schließen', hide: 'Ausblenden',
    full: (n) => (n ? `Dieses Zimmer ist an Ihren Tagen belegt. Ich habe ${n} freie Zimmer gefunden.` : 'An diesen Tagen sind wir ausgebucht. Versuchen wir ein anderes Datum?'),
    fullBtn: (n) => (n ? 'Freie Zimmer zeigen' : 'Datum ändern'),
    dates: (a, b, n, t) => `${a} – ${b}, ${n} ${n > 1 ? 'Nächte' : 'Nacht'}, gesamt ${t}. Stimmen die Daten?`, datesOk: 'Ja, stimmt', datesNo: 'Ändern',
    name: 'Das Zimmer ist frei. Bitte jetzt Vor- und Nachnamen eingeben.', phone: 'Bitte Ihre WhatsApp-Nummer eingeben. Dorthin kommt die Bestätigung.', go: 'Zum Feld',
    ready: 'Alles bereit. Nach dem Senden kommt eine WhatsApp-Nachricht: Antworten Sie „JA“, dann folgt der Zahlungslink.', readyBtn: 'Zum Senden-Knopf',
    done: 'Ihre Anfrage ist da. Antworten Sie auf unsere WhatsApp-Nachricht mit „JA“, dann schicke ich sofort den Zahlungslink.',
    nudge: 'Wählen Sie Ihr Datum, ich zeige Ihnen die freien Zimmer.', nudgeBtn: 'Datum wählen',
  },
};

const KEY = 'ms_fikret_rehber';
const isOff = (k) => { try { return sessionStorage.getItem(`${KEY}_${k}`) === '1'; } catch { return false; } };
const setOff = (k) => { try { sessionStorage.setItem(`${KEY}_${k}`, '1'); } catch { /* gizli pencere */ } };
const day = (iso) => String(iso || '').split('-').reverse().slice(0, 2).join('.');

const Face = () => (
  <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-xl leading-none">🧔</span>
);

/** Sıradaki adım: 'full' | 'dates' | 'name' | 'phone' | 'ready' | 'done' */
export function nextStep({ confirmed, available, datesOk, name, phone }) {
  if (confirmed) return 'done';
  if (!available) return 'full';
  if (!datesOk) return 'dates';
  if (String(name || '').trim().length < 2) return 'name';
  if (String(phone || '').replace(/\D/g, '').length < 10) return 'phone';
  return 'ready';
}

export default function BookingGuide({ lang, confirmed, available, freeCount, checkIn, checkOut, nights, total, name, phone }) {
  const l = TEXT[lang] || TEXT.en;
  const [off, setOffState] = useState(() => isOff('form'));
  const [okFor, setOkFor] = useState('');
  const stayKey = `${checkIn}|${checkOut}`;
  if (off) return null;
  // İsim yazmaya başladıysa tarihi zaten kabul etmiştir
  const step = nextStep({ confirmed, available, datesOk: okFor === stayKey || String(name || '').trim().length > 0, name, phone });
  const go = (target) => {
    const el = document.querySelector(`[data-guide="${target}"]`);
    if (!el) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
    const field = el.matches('input,button') ? el : el.querySelector('input,button');
    field?.focus({ preventScroll: true });
  };
  const text = {
    full: l.full(freeCount), dates: l.dates(day(checkIn), day(checkOut), nights, `₺${Number(total || 0).toLocaleString('tr-TR')}`),
    name: l.name, phone: l.phone, ready: l.ready, done: l.done,
  }[step];
  const main = {
    full: [l.fullBtn(freeCount), () => go(freeCount ? 'alts' : 'dates')], dates: [l.datesOk, () => { setOkFor(stayKey); }],
    name: [l.go, () => go('name')], phone: [l.go, () => go('phone')], ready: [l.readyBtn, () => go('submit')],
  }[step];
  const btn = 'min-h-[36px] rounded-lg px-3 text-xs font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300';
  return (
    <div className="relative z-20 flex shrink-0 items-start gap-2.5 border-b border-white/15 bg-[#12213f] px-3.5 py-2.5 sm:px-7">
      <Face />
      <div className="min-w-0 flex-1">
        <div className="text-[11px] text-stone-300">{l.who}</div>
        <p className="text-sm leading-snug text-white" aria-live="polite">{text}</p>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {main && <button type="button" onClick={main[1]} className={`${btn} bg-amber-400 text-stone-950 hover:bg-amber-300`}>{main[0]}</button>}
          {step === 'dates' && <button type="button" onClick={() => go('dates')} className={`${btn} bg-white/10 text-white hover:bg-white/20`}>{l.datesNo}</button>}
          <button type="button" onClick={() => { setOff('form'); setOffState(true); }} aria-label={l.close} className={`${btn} ml-auto text-stone-300 underline underline-offset-2 hover:text-white`}>{l.hide}</button>
        </div>
      </div>
    </div>
  );
}

// Ana sayfada: ziyaretçi odalara baktı ama rezervasyonu açmadıysa bir kez, köşedeki düğmelerin üstünde kısa bir satır.
// 9 saniye sonra kendiliğinden kapanır; ekranın ortasına çıkmaz, sayfayı kilitlemez.
export function FikretNudge({ lang, onStart, blocked }) {
  const l = TEXT[lang] || TEXT.en;
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (blocked || isOff('davet') || typeof IntersectionObserver === 'undefined') return undefined;
    const el = document.getElementById('suitler');
    if (!el) return undefined;
    let wait = 0;
    const io = new IntersectionObserver(([e]) => {
      clearTimeout(wait);
      if (e.isIntersecting) wait = setTimeout(() => { io.disconnect(); setOff('davet'); setShow(true); }, 6000);
    }, { rootMargin: '-25% 0px' });
    io.observe(el);
    return () => { clearTimeout(wait); io.disconnect(); };
  }, [blocked]);
  useEffect(() => {
    if (!show) return undefined;
    const id = setTimeout(() => setShow(false), 9000);
    return () => clearTimeout(id);
  }, [show]);
  if (!show || blocked) return null;
  return (
    <div role="status" className="fixed bottom-[124px] right-4 z-40 flex max-w-[250px] items-start sm:bottom-[136px] sm:right-6 gap-2 rounded-2xl border border-white/20 bg-[#12213f] p-2.5 shadow-xl">
      <Face />
      <div className="min-w-0">
        <p className="text-xs leading-snug text-white">{l.nudge}</p>
        <button type="button" onClick={() => { setShow(false); onStart(); }} className="mt-1.5 min-h-[36px] rounded-lg bg-amber-400 px-3 text-xs font-bold text-stone-950 hover:bg-amber-300">{l.nudgeBtn}</button>
      </div>
      <button type="button" onClick={() => setShow(false)} aria-label={l.close} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-stone-300 hover:bg-white/10"><X className="h-4 w-4" /></button>
    </div>
  );
}
