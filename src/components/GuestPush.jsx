import React, { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';

// Ziyaretçi bildirimleri: yılbaşı kutlaması ve kampanya. İzin kutusu kendiliğinden tarayıcı izni istemez;
// önce ne gönderileceğini anlatır, tarayıcı sorusu ancak "Bildirim al"a basılınca çıkar.
const API = 'https://panel.modasuitehotel.com/api/push-notify';
const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY || 'BCvvdcplMA3UFfZqV9NyQ0w5ow5R_mYkSzjJlhvoQuOF6h8vqxJkDdnE3HusZT4i2ha19FzncQWx4NrwweEhjVM';
const KEY = 'ms_push_v1'; // 'on' | 'no:<zaman>' | 'off'
const read = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
const write = (v) => { try { localStorage.setItem(KEY, v); } catch { /* gizli pencere */ } };
const post = (body) => fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const keyBytes = (s) => Uint8Array.from(atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

const T = {
  tr: { title: 'Yeni yılı birlikte kutlayalım', text: 'Gece yarısı kutlama mesajımızı, arada bir de kampanyalarımızı telefonunuza gönderelim mi? İstediğiniz an kapatabilirsiniz.', yes: 'Bildirim al', no: 'Şimdi değil', info: 'Aydınlatma Metni', ok: 'Tamam, haber vereceğiz.', denied: 'Tarayıcınız bildirimleri engellemiş. Adres çubuğundaki site ayarlarından açabilirsiniz.', fail: 'Şu an kaydedilemedi, biraz sonra tekrar deneyin.', on: 'Bildirimleri aç', off: 'Bildirimleri kapat', closed: 'Bildirimler kapatıldı.' },
  en: { title: 'Celebrate the New Year with us', text: 'May we send you our midnight greeting, and an offer now and then? You can turn it off at any time.', yes: 'Notify me', no: 'Not now', info: 'Privacy notice', ok: 'Done, we will let you know.', denied: 'Your browser blocks notifications. You can allow them in the site settings.', fail: 'Could not save right now, please try again later.', on: 'Turn on notifications', off: 'Turn off notifications', closed: 'Notifications are off.' },
  ru: { title: 'Встретим Новый год вместе', text: 'Прислать вам поздравление в полночь и иногда наши предложения? Отключить можно в любой момент.', yes: 'Получать', no: 'Не сейчас', info: 'О персональных данных', ok: 'Готово, мы сообщим.', denied: 'Браузер блокирует уведомления. Разрешите их в настройках сайта.', fail: 'Не удалось сохранить, попробуйте позже.', on: 'Включить уведомления', off: 'Отключить уведомления', closed: 'Уведомления отключены.' },
  de: { title: 'Feiern Sie Neujahr mit uns', text: 'Dürfen wir Ihnen unseren Mitternachtsgruß und ab und zu ein Angebot schicken? Jederzeit abschaltbar.', yes: 'Benachrichtigen', no: 'Nicht jetzt', info: 'Datenschutzhinweis', ok: 'Alles klar, wir melden uns.', denied: 'Ihr Browser blockiert Mitteilungen. Sie können sie in den Website-Einstellungen erlauben.', fail: 'Speichern nicht möglich, bitte später erneut versuchen.', on: 'Mitteilungen einschalten', off: 'Mitteilungen ausschalten', closed: 'Mitteilungen sind aus.' },
};
const pick = (lang) => T[lang] || T.en;

async function subscribe(lang) {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'no';
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) });
  const r = await post({ action: 'guest_subscribe', consent: true, lang, subscription: sub.toJSON() });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  write('on');
  return 'ok';
}
async function unsubscribe() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) {
    const r = await post({ action: 'guest_unsubscribe', endpoint: sub.endpoint });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    // Tarayıcı aboneliği silinmez: aynı cihazda personel paneli de bunu kullanıyor olabilir. Kaydı silmek yeterli.
  }
  write('off');
}

/** İzin kutusu: çerez tercihi yapıldıktan ve sitede 25 sn gezildikten sonra bir kez; "Şimdi değil" 30 gün sorulmaz. */
export function GuestPushPrompt({ lang, ready, blocked }) {
  const t = pick(lang);
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!ready || !supported() || Notification.permission === 'denied') return undefined;
    const s = read();
    if (s === 'on' || s === 'off' || (s.startsWith('no:') && Date.now() - Number(s.slice(3)) < 30 * 86400000)) return undefined;
    const id = setTimeout(() => setShow(true), 25000);
    return () => clearTimeout(id);
  }, [ready]);
  useEffect(() => {
    if (!msg) return undefined;
    const id = setTimeout(() => setShow(false), 6000);
    return () => clearTimeout(id);
  }, [msg]);
  if (!show || blocked) return null;
  const later = () => { if (!msg) write(`no:${Date.now()}`); setShow(false); };
  const accept = async () => {
    setBusy(true);
    try {
      const r = await subscribe(lang);
      if (r === 'no') { later(); return; }
      setMsg(r === 'ok' ? t.ok : t.denied);
    } catch { setMsg(t.fail); } finally { setBusy(false); }
  };
  return (
    <div role="region" aria-label={t.title} className="gpush fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] sm:left-5 sm:right-auto sm:bottom-6 sm:w-[380px] z-[46] flex gap-3 rounded-2xl border border-white/20 bg-[#0e172c]/95 p-3.5 text-stone-100 shadow-2xl">
      <img src="/assets/yilbasi/bildirim-2027.jpg" alt="" width="84" height="84" className="h-[84px] w-[84px] shrink-0 rounded-xl object-cover object-right" />
      <div className="min-w-0 flex-1">
        {msg ? <p role="status" className="py-3 text-sm leading-relaxed">{msg}</p> : (
          <>
            <p className="pr-8 text-sm font-bold text-white">{t.title}</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-stone-200">{t.text} <a href="/kvkk-aydinlatma-metni.html#bildirim" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{t.info}</a></p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={accept} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-400 px-4 text-[13px] font-bold text-stone-950 hover:bg-amber-300 disabled:opacity-60"><Bell className="h-4 w-4" aria-hidden="true" />{t.yes}</button>
              <button type="button" onClick={later} className="min-h-[44px] rounded-xl bg-white/10 px-3.5 text-[13px] font-semibold text-white hover:bg-white/20">{t.no}</button>
            </div>
          </>
        )}
      </div>
      <button type="button" onClick={later} aria-label={t.no} className="absolute right-0.5 top-0.5 grid h-11 w-11 place-items-center text-stone-300 hover:text-white"><X className="h-4 w-4" /></button>
    </div>
  );
}

/** KVKK penceresindeki açma/kapama düğmesi */
export function GuestPushToggle({ lang, className }) {
  const t = pick(lang);
  const [state, setState] = useState(read());
  const [msg, setMsg] = useState('');
  if (!supported()) return null;
  const on = state === 'on';
  const click = async () => {
    try {
      if (on) { await unsubscribe(); setMsg(t.closed); } else { const r = await subscribe(lang); setMsg(r === 'ok' ? t.ok : r === 'denied' ? t.denied : ''); }
    } catch { setMsg(t.fail); }
    setState(read());
  };
  return <><button type="button" onClick={click} className={className}>{on ? t.off : t.on}</button>{msg && <span role="status" className="self-center text-xs text-amber-200">{msg}</span>}</>;
}
