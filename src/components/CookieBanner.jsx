import React from 'react';

// Çerez izni: iki seçenek eşit görünür. Analitik ve reklam çerezleri onaydan önce kapalıdır (index.html, Consent Mode v2).
const T = {
  tr: { title: 'Çerez tercihiniz', text: 'Zorunlu çerezler sitenin çalışması içindir. Analitik ve reklam (Google) çerezleri yalnızca onayınızla kullanılır; onayı dilediğiniz zaman geri alabilirsiniz.', info: 'Aydınlatma Metni', all: 'Tüm Çerezleri Kabul Et', min: 'Sadece Zorunlu Çerezler' },
  en: { title: 'Your cookie choice', text: 'Essential cookies keep the site working. Analytics and advertising (Google) cookies are used only with your consent, which you can withdraw at any time.', info: 'Privacy notice', all: 'Accept all cookies', min: 'Essential cookies only' },
  ru: { title: 'Настройка cookie', text: 'Необходимые cookie нужны для работы сайта. Аналитические и рекламные (Google) используются только с вашего согласия, его можно отозвать в любой момент.', info: 'О персональных данных', all: 'Принять все', min: 'Только необходимые' },
  de: { title: 'Ihre Cookie-Auswahl', text: 'Notwendige Cookies halten die Website am Laufen. Analyse- und Werbe-Cookies (Google) nutzen wir nur mit Ihrer Einwilligung, die Sie jederzeit widerrufen können.', info: 'Datenschutzhinweis', all: 'Alle akzeptieren', min: 'Nur notwendige' },
};

export default function CookieBanner({ lang, onChoose }) {
  const t = T[lang] || T.en;
  return (
    <div role="region" aria-label={t.title} className="fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom))] sm:left-auto sm:right-5 sm:max-w-md z-[60] rounded-2xl bg-[#0e172c]/95 border border-amber-400/35 p-4 shadow-2xl text-stone-200 space-y-3">
      <div className="text-sm font-semibold text-amber-300">{t.title}</div>
      <p className="text-[12.5px] leading-relaxed">{t.text} <a href="/kvkk-aydinlatma-metni.html" target="_blank" rel="noopener noreferrer" className="underline text-amber-300">{t.info}</a></p>
      <div className="flex flex-wrap gap-2 text-[13px]">
        <button type="button" onClick={() => onChoose(true)} className="flex-1 min-h-[44px] px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 font-bold">{t.all}</button>
        <button type="button" onClick={() => onChoose(false)} className="flex-1 min-h-[44px] px-3 rounded-xl bg-stone-100 hover:bg-white text-stone-950 font-bold">{t.min}</button>
      </div>
    </div>
  );
}
