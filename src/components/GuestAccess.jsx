import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { BedDouble, Coffee, Copy, Download, Wifi } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

// Misafir sayfasının iki ayrı kapısı: otel misafiri (kimlik no + oda no) ve Arka Bahçe üyesi (telefon + şifre).
// Hiçbir şifre bu dosyada durmaz; Wi-Fi bilgisi yalnız odaya girişi yapılmış konaklamada sunucudan gelir.
const TEXTS = {
  tr: {
    chooseTitle: 'Hoş geldiniz. Nereye gitmek istersiniz?',
    hotelCard: 'Otel Misafiri', hotelCardSub: 'Odam, Wi-Fi, online giriş, oda servisi',
    gardenCard: 'Arka Bahçe', gardenCardSub: 'Menü, kahvaltı, masa rezervasyonu, üyelik',
    switchHotel: '🏨 Otel', switchGarden: '🌿 Arka Bahçe',
    hotelTitle: '🏨 Otel Misafiri Girişi', gardenTitle: '🌿 Arka Bahçe Üyeliği',
    login: 'Giriş Yap', register: 'Kayıt Ol',
    idLabel: 'T.C. kimlik / pasaport no', roomLabel: 'Oda numarası (örn. 6)',
    phone: 'Telefon (05xx…)', password: 'Şifre', newPassword: 'Şifre belirleyin (en az 6 karakter)', name: 'Ad Soyad',
    kvkkA: 'KVKK aydınlatma metnini', kvkkB: 'okudum.', forgot: 'Şifrenizi unuttuysanız personelimize söyleyin, sıfırlasın.',
    gardenHint: 'Üyelik ücretsizdir. Masa ayırtırken bilgileriniz hazır gelir, önceki siparişlerinizi görürsünüz.',
    wifiLogin: 'Wi-Fi şifresi için otel misafiri girişi yapın.',
    wifiWait: 'Wi-Fi şifresi, resepsiyon odanıza girişinizi yaptığında burada kendiliğinden açılır.',
    wifiEmpty: 'Wi-Fi bilgisi için resepsiyona yazın.',
    copy: 'Şifreyi Kopyala', copied: 'şifresi kopyalandı.', ios: 'iPhone Profili',
    iosNote: 'profili indirildi. Ayarlar > Profil İndirildi bölümünden yükleyin.',
    sessionEnded: 'Konaklamanız sona erdiği için otel misafiri oturumunuz kapandı. Bizi tercih ettiğiniz için teşekkür ederiz.',
    gardenEnded: 'Arka Bahçe oturumunuzun süresi doldu. Lütfen yeniden giriş yapın.',
    myOrders: 'Önceki siparişlerim', noOrders: 'Henüz siparişiniz yok.', close: 'Kapat', sending: 'Gönderiliyor…',
    net: 'İşlem tamamlanamadı, lütfen tekrar deneyin.',
  },
  en: {
    chooseTitle: 'Welcome. Where would you like to go?',
    hotelCard: 'Hotel guest', hotelCardSub: 'My room, Wi-Fi, online check-in, room service',
    gardenCard: 'Arka Bahçe garden café', gardenCardSub: 'Menu, breakfast, table booking, membership',
    switchHotel: '🏨 Hotel', switchGarden: '🌿 Garden café',
    hotelTitle: '🏨 Hotel guest sign-in', gardenTitle: '🌿 Garden café membership',
    login: 'Sign in', register: 'Register',
    idLabel: 'Passport / national ID number', roomLabel: 'Room number (e.g. 6)',
    phone: 'Phone (with country code)', password: 'Password', newPassword: 'Choose a password (min. 6 characters)', name: 'Full name',
    kvkkA: 'I have read the', kvkkB: 'privacy notice.', forgot: 'Forgot your password? Ask our staff to reset it.',
    gardenHint: 'Membership is free. Your details are ready when you book a table, and you can see your past orders.',
    wifiLogin: 'Sign in as a hotel guest to see the Wi-Fi password.',
    wifiWait: 'The Wi-Fi password appears here automatically once reception checks you in to your room.',
    wifiEmpty: 'Please message reception for the Wi-Fi details.',
    copy: 'Copy password', copied: 'password copied.', ios: 'iPhone profile',
    iosNote: 'profile downloaded. Install it from Settings > Profile Downloaded.',
    sessionEnded: 'Your stay has ended, so your guest session was closed. Thank you for staying with us.',
    gardenEnded: 'Your garden café session has expired. Please sign in again.',
    myOrders: 'My past orders', noOrders: 'No orders yet.', close: 'Close', sending: 'Sending…',
    net: 'Something went wrong, please try again.',
  },
  ru: {
    chooseTitle: 'Добро пожаловать. Куда вы хотите перейти?',
    hotelCard: 'Гость отеля', hotelCardSub: 'Мой номер, Wi-Fi, онлайн-заезд, обслуживание',
    gardenCard: 'Кафе Arka Bahçe', gardenCardSub: 'Меню, завтрак, бронь стола, участие',
    switchHotel: '🏨 Отель', switchGarden: '🌿 Кафе',
    hotelTitle: '🏨 Вход для гостей отеля', gardenTitle: '🌿 Участие в кафе Arka Bahçe',
    login: 'Войти', register: 'Регистрация',
    idLabel: 'Номер паспорта / ID', roomLabel: 'Номер комнаты (например, 6)',
    phone: 'Телефон (с кодом страны)', password: 'Пароль', newPassword: 'Придумайте пароль (мин. 6 символов)', name: 'Имя и фамилия',
    kvkkA: 'Я прочитал(а)', kvkkB: '— уведомление о данных.', forgot: 'Забыли пароль? Попросите персонал сбросить его.',
    gardenHint: 'Участие бесплатное. Данные подставляются при брони стола, видны прошлые заказы.',
    wifiLogin: 'Войдите как гость отеля, чтобы увидеть пароль Wi-Fi.',
    wifiWait: 'Пароль Wi-Fi появится здесь автоматически после заселения на стойке.',
    wifiEmpty: 'Напишите на стойку, чтобы получить данные Wi-Fi.',
    copy: 'Скопировать пароль', copied: '— пароль скопирован.', ios: 'Профиль iPhone',
    iosNote: '— профиль загружен. Установите его в Настройках.',
    sessionEnded: 'Ваше проживание завершено, сеанс гостя закрыт. Спасибо, что выбрали нас.',
    gardenEnded: 'Сеанс кафе истёк. Войдите снова.',
    myOrders: 'Мои заказы', noOrders: 'Заказов пока нет.', close: 'Закрыть', sending: 'Отправка…',
    net: 'Не удалось выполнить, попробуйте ещё раз.',
  },
};
export const accessTexts = (lang) => TEXTS[lang] || TEXTS.tr;

const INPUT = 'w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-white';

export function AreaChooser({ lang, onPick }) {
  const t = accessTexts(lang);
  const cards = [
    { id: 'otel', icon: BedDouble, title: t.hotelCard, sub: t.hotelCardSub, cls: 'border-amber-300/50 from-amber-400/25 text-amber-200' },
    { id: 'bahce', icon: Coffee, title: t.gardenCard, sub: t.gardenCardSub, cls: 'border-emerald-300/50 from-emerald-400/25 text-emerald-200' },
  ];
  return (
    <section className="space-y-5 py-4">
      <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white text-center">{t.chooseTitle}</h2>
      <div className="grid sm:grid-cols-2 gap-4">
        {cards.map(({ id, icon: Icon, title, sub, cls }) => (
          <button key={id} type="button" onClick={() => onPick(id)} className={`text-left rounded-3xl border bg-gradient-to-br to-[#0a1226]/90 backdrop-blur-2xl p-6 transition hover:brightness-125 ${cls}`}>
            <Icon className="w-8 h-8" />
            <span className="block font-serif text-xl font-bold text-white mt-3">{title}</span>
            <span className="block text-sm text-stone-300 mt-1">{sub}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function Dialog({ title, onClose, children, tone, closeLabel }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div onClick={onClose} className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className={`max-w-md w-full max-h-[92vh] overflow-y-auto rounded-3xl bg-gradient-to-br from-[#132042] to-[#0a1226] border p-6 space-y-4 text-sm shadow-[0_28px_70px_rgba(0,0,0,0.7)] ${tone}`}>
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
          <h3 className="font-bold text-white text-base">{title}</h3>
          <button type="button" onClick={onClose} aria-label={closeLabel} className="w-11 h-11 shrink-0 rounded-full bg-white/10 text-white font-bold">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ErrorBox({ text }) {
  return text ? <div role="alert" className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-2.5 text-rose-200">{text}</div> : null;
}

function Field({ label, ...input }) {
  return (
    <label className="block space-y-1 text-gray-300">
      <span>{label}</span>
      <input required {...input} className={INPUT} />
    </label>
  );
}

export function HotelLoginDialog({ lang, message, busy, onSubmit, onClose }) {
  const t = accessTexts(lang);
  const [idNumber, setIdNumber] = useState('');
  const [room, setRoom] = useState('');
  return (
    <Dialog title={t.hotelTitle} onClose={onClose} tone="border-amber-400/35" closeLabel={t.close}>
      <ErrorBox text={message} />
      <form onSubmit={(e) => { e.preventDefault(); onSubmit(idNumber, room); }} className="space-y-3">
        <Field label={t.idLabel} name="kimlik" autoComplete="off" value={idNumber} onChange={(e) => setIdNumber(e.target.value)} />
        <Field label={t.roomLabel} name="oda" autoComplete="off" value={room} onChange={(e) => setRoom(e.target.value)} />
        <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-amber-400 text-black font-bold disabled:opacity-60">{busy ? t.sending : t.login}</button>
      </form>
    </Dialog>
  );
}

export function CafeLoginDialog({ lang, initialMode = 'login', onDone, onClose }) {
  const t = accessTexts(lang);
  const [mode, setMode] = useState(initialMode);
  const [form, setForm] = useState({ name: '', phone: '', password: '', kvkk: false });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [k]: value }));
  };
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      const { data, error } = mode === 'login'
        ? await supabase.rpc('cafe_member_login', { p_phone: form.phone, p_password: form.password })
        : await supabase.rpc('cafe_member_register', { p_full_name: form.name, p_phone: form.phone, p_password: form.password, p_kvkk: form.kvkk });
      if (error || data?.ok !== true) { setErr(data?.error || t.net); return; }
      onDone(data);
    } catch {
      setErr(t.net);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={t.gardenTitle} onClose={onClose} tone="border-emerald-400/35" closeLabel={t.close}>
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-black/40 p-1 border border-white/10">
        {['login', 'register'].map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setErr(''); setMode(m); }} className={`py-2 rounded-lg font-bold ${mode === m ? 'bg-emerald-500 text-black' : 'text-gray-300'}`}>{t[m]}</button>
        ))}
      </div>
      <ErrorBox text={err} />
      <form onSubmit={submit} className="space-y-3">
        {mode === 'register' && <p className="text-gray-300">{t.gardenHint}</p>}
        {mode === 'register' && <Field label={t.name} name="ad" minLength={3} autoComplete="name" value={form.name} onChange={set('name')} />}
        <Field label={t.phone} name="telefon" type="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} />
        <Field label={mode === 'login' ? t.password : t.newPassword} name="sifre" type="password" minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={form.password} onChange={set('password')} />
        {mode === 'register' ? (
          <label className="flex items-start gap-2.5 text-gray-300">
            <input required type="checkbox" checked={form.kvkk} onChange={set('kvkk')} className="mt-0.5 w-5 h-5 shrink-0" />
            <span>{t.kvkkA} <a href="/kvkk-aydinlatma-metni.html" target="_blank" rel="noreferrer" className="underline text-emerald-300">{t.kvkkA === 'KVKK aydınlatma metnini' ? '(metni aç)' : 'KVKK'}</a> {t.kvkkB}</span>
          </label>
        ) : <p className="text-xs text-gray-400">{t.forgot}</p>}
        <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-emerald-500 text-black font-bold disabled:opacity-60">{busy ? t.sending : t[mode]}</button>
      </form>
    </Dialog>
  );
}

// hotel_digital_accounts satırı "Wi-Fi • Bölge" adıyla girilirse ağ sayılır (kullanıcı = ağ adı)
const isWifi = (a) => /^wi-?fi/i.test(a?.service_name || '');
export const splitAccounts = (list) => ({ wifi: (list || []).filter(isWifi), others: (list || []).filter((a) => !isWifi(a)) });

function downloadWifiProfile(ssid, pass) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const slug = ssid.replace(/[^a-zA-Z0-9]/g, '');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>PayloadContent</key><array><dict>
    <key>AutoJoin</key><true/>
    <key>EncryptionType</key><string>WPA</string>
    <key>HIDDEN_NETWORK</key><false/>
    <key>Password</key><string>${esc(pass)}</string>
    <key>PayloadDisplayName</key><string>${esc(ssid)}</string>
    <key>PayloadIdentifier</key><string>com.modasuitehotel.wifi.${slug}</string>
    <key>PayloadType</key><string>com.apple.wifi.managed</string>
    <key>PayloadUUID</key><string>${crypto.randomUUID()}</string>
    <key>PayloadVersion</key><integer>1</integer>
    <key>SSID_STR</key><string>${esc(ssid)}</string>
  </dict></array>
  <key>PayloadDisplayName</key><string>Moda Suite Wi-Fi (${esc(ssid)})</string>
  <key>PayloadIdentifier</key><string>com.modasuitehotel.profile.${slug}</string>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadUUID</key><string>${crypto.randomUUID()}</string>
  <key>PayloadVersion</key><integer>1</integer>
</dict></plist>`;
  const url = URL.createObjectURL(new Blob([xml], { type: 'application/x-apple-aspen-config' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ModaSuite_${slug}.mobileconfig`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Giriş yoksa giriş çağrısı, odaya giriş yapılmadıysa bekleme notu, yapıldıysa ağ kartları
export function WifiPanel({ lang, session, networks, onNotice, onLogin }) {
  const t = accessTexts(lang);
  const [qr, setQr] = useState({});
  const key = networks.map((n) => `${n.account_email}|${n.account_secret}`).join('~');
  useEffect(() => {
    let active = true;
    const q = (s) => String(s).replace(/([\\;,:"])/g, '\\$1');
    Promise.all(networks.map((n) => QRCode.toDataURL(`WIFI:T:WPA;S:${q(n.account_email)};P:${q(n.account_secret)};;`, { width: 200, margin: 1 })
      .then((u) => [n.account_email, u], () => [n.account_email, ''])))
      .then((entries) => { if (active) setQr(Object.fromEntries(entries)); });
    return () => { active = false; };
  }, [key]);
  if (!session) {
    return (
      <div className="rounded-2xl bg-sky-500/10 border border-sky-300/30 p-4 text-sm text-sky-100 flex flex-wrap items-center justify-between gap-3">
        <span>📶 {t.wifiLogin}</span>
        <button type="button" onClick={onLogin} className="px-4 py-2 rounded-xl bg-amber-400 text-black font-bold">{t.login}</button>
      </div>
    );
  }
  if (!networks.length) {
    return <div className="rounded-2xl bg-sky-500/10 border border-sky-300/30 p-4 text-sm text-sky-100">📶 {session.checked_in ? t.wifiEmpty : t.wifiWait}</div>;
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {networks.map((n) => (
        <div key={n.account_email} className="rounded-2xl bg-black/45 border border-sky-300/25 p-4 space-y-3 text-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-bold text-white flex items-center gap-1.5 break-words"><Wifi className="w-4 h-4 text-sky-300 shrink-0" />{n.account_email}</div>
              <div className="text-xs text-gray-400 mt-0.5">{n.service_name.replace(/^wi-?fi\s*[•-]?\s*/i, '')}</div>
              <div className="mt-2 font-mono font-bold text-amber-300 break-all">{n.account_secret}</div>
            </div>
            {qr[n.account_email] && <img src={qr[n.account_email]} alt={`${n.account_email} QR`} className="w-20 h-20 rounded-lg bg-white p-0.5 shrink-0" />}
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <button type="button" onClick={() => { navigator.clipboard?.writeText(n.account_secret); onNotice(`${n.account_email} ${t.copied}`); }} className="py-1.5 px-2 rounded-lg bg-amber-400 text-black font-bold flex items-center justify-center gap-1"><Copy className="w-3.5 h-3.5" />{t.copy}</button>
            <button type="button" onClick={() => { downloadWifiProfile(n.account_email, n.account_secret); onNotice(`${n.account_email} ${t.iosNote}`); }} className="py-1.5 px-2 rounded-lg bg-sky-500/20 border border-sky-400/35 text-sky-200 font-bold flex items-center justify-center gap-1"><Download className="w-3.5 h-3.5" />{t.ios}</button>
          </div>
        </div>
      ))}
    </div>
  );
}
