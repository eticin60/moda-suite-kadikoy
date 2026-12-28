import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Grid3x3,
  Heart,
  Home,
  Instagram,
  MapPin,
  MessageCircle,
  Send,
} from 'lucide-react';
import feed from '../data/instagramFeed.json';
import { isNewYearSeason, pickLang } from './NewYearKit';

// Oteldeki neon Instagram ekranının dijitali. Kırmızı kapı fotoğrafındaki ekranın tam üstüne oturur.
// Gönderiler scripts/sync-instagram.mjs ile güncellenir.

const TEXT = {
  tr: {
    title: 'Neon ekranımız artık burada da',
    body: 'Girişteki Instagram ekranımızın dijitali. Gönderilerimizi kaydırın, videolarımızı izleyin. Fotoğraf çekerseniz @modasuitehotel hesabını etiketleyin.',
    tap: 'Telefonunu Dokundur', review: 'Yorum Yap', follow: 'Takip Et', place: 'İstanbul',
    posts: 'Gönderi', grid: 'Tüm gönderiler', reels: 'Videolar', stories: 'Hikâyeler', prev: 'Önceki', next: 'Sonraki',
    open: 'Instagram’da aç', like: 'Instagram’da beğen', comment: 'Instagram’da yorum yap', share: 'Paylaş', profile: 'Instagram profilimiz',
    region: 'Moda Suite Hotel Instagram ekranı', rose: 'Moda Suite Hotel ışıklı tabelası ve kırmızı gül', poster: '2027 Mutlu yıllar, Moda Suite Hotel',
  },
  en: {
    title: 'Our neon screen, now online',
    body: 'The digital twin of the Instagram screen at our entrance. Swipe through our posts, watch our videos, and tag @modasuitehotel when you take a photo.',
    tap: 'Tap your phone', review: 'Review us', follow: 'Follow', place: 'Istanbul',
    posts: 'Post', grid: 'All posts', reels: 'Videos', stories: 'Stories', prev: 'Previous', next: 'Next',
    open: 'Open on Instagram', like: 'Like on Instagram', comment: 'Comment on Instagram', share: 'Share', profile: 'Our Instagram profile',
    region: 'Moda Suite Hotel Instagram screen', rose: 'Moda Suite Hotel illuminated sign with a red rose', poster: 'Happy New Year 2027, Moda Suite Hotel',
  },
  ru: {
    title: 'Наш неоновый экран теперь онлайн',
    body: 'Цифровая версия экрана Instagram у нашего входа. Листайте публикации, смотрите видео и отмечайте @modasuitehotel на своих фото.',
    tap: 'Поднесите телефон', review: 'Отзыв', follow: 'Подписаться', place: 'Стамбул',
    posts: 'Публикация', grid: 'Все публикации', reels: 'Видео', stories: 'Истории', prev: 'Назад', next: 'Вперёд',
    open: 'Открыть в Instagram', like: 'Нравится в Instagram', comment: 'Комментировать в Instagram', share: 'Поделиться', profile: 'Наш профиль в Instagram',
    region: 'Экран Instagram отеля Moda Suite Hotel', rose: 'Светящаяся вывеска Moda Suite Hotel и красная роза', poster: 'С Новым 2027 годом, Moda Suite Hotel',
  },
  de: {
    title: 'Unser Neon-Bildschirm, jetzt online',
    body: 'Das digitale Gegenstück zum Instagram-Bildschirm an unserem Eingang. Blättern Sie durch unsere Beiträge, sehen Sie unsere Videos und markieren Sie @modasuitehotel auf Ihren Fotos.',
    tap: 'Handy antippen', review: 'Bewerten', follow: 'Folgen', place: 'Istanbul',
    posts: 'Beitrag', grid: 'Alle Beiträge', reels: 'Videos', stories: 'Storys', prev: 'Zurück', next: 'Weiter',
    open: 'Auf Instagram öffnen', like: 'Auf Instagram liken', comment: 'Auf Instagram kommentieren', share: 'Teilen', profile: 'Unser Instagram-Profil',
    region: 'Instagram-Bildschirm des Moda Suite Hotel', rose: 'Leuchtschild des Moda Suite Hotel mit roter Rose', poster: 'Frohes neues Jahr 2027, Moda Suite Hotel',
  },
};

const img = (code) => `assets/instagram/${code}.webp`;
const clock = () => new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const GRID_PAGES = Array.from({ length: Math.ceil(feed.posts.length / 9) }, (_, i) => feed.posts.slice(i * 9, i * 9 + 9));

const GoogleG = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
    <path fill="#4285F4" d="M23 12.3c0-.8-.1-1.5-.2-2.3H12v4.4h6.200a5.300 5.300 0 0 1-2.300 3.500v2.900h3.700c2.200-2 3.400-5 3.400-8.500z" />
    <path fill="#34A853" d="M12 23.500c3.100 0 5.700-1 7.600-2.800l-3.700-2.900c-1 .7-2.300 1.100-3.900 1.100-3 0-5.500-2-6.400-4.700H1.800v3A11.500 11.500 0 0 0 12 23.500z" />
    <path fill="#FBBC05" d="M5.600 14.200a6.900 6.900 0 0 1 0-4.400v-3H1.800a11.500 11.500 0 0 0 0 10.400z" />
    <path fill="#EA4335" d="M12 5.100c1.700 0 3.200.6 4.400 1.700l3.300-3.300A11.500 11.500 0 0 0 1.800 6.800l3.800 3C6.500 7.100 9 5.100 12 5.100z" />
  </svg>
);

// Google yorum formuna yönlendiren kendi kısa adresimiz (public/yorum/index.html)
const REVIEW_URL = 'https://www.modasuitehotel.com/yorum';

export default function InstagramTablet({ lang, instagramUrl }) {
  const l = TEXT[pickLang(lang)];
  const [view, setView] = useState('post');
  const [index, setIndex] = useState(0);
  const [time, setTime] = useState(clock);
  const track = useRef(null);
  const target = useRef(0);

  useEffect(() => {
    const id = setInterval(() => setTime(clock()), 20000);
    return () => clearInterval(id);
  }, []);

  const stories = feed.stories.filter((s) => new Date(s.ends) > new Date());
  const lists = { post: feed.posts, grid: GRID_PAGES, reels: feed.reels, stories };
  const items = lists[view];
  const current = view === 'grid' ? null : items[index];

  // Görünüm değişince ilgili kareye atla (kaydırma animasyonu olmadan)
  useLayoutEffect(() => {
    const el = track.current;
    if (el) el.scrollTo({ left: target.current * el.clientWidth, behavior: 'instant' });
  }, [view]);

  const show = (nextView, at = 0) => {
    target.current = at;
    setIndex(at);
    setView(nextView);
    if (nextView === view) go(at);
  };
  const go = (at) => {
    const el = track.current;
    if (el) el.scrollTo({ left: Math.max(0, Math.min(items.length - 1, at)) * el.clientWidth, behavior: 'smooth' });
  };
  const onScroll = (e) => {
    const el = e.currentTarget;
    const at = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
    if (at === index || !items[at]) return;
    el.querySelectorAll('video').forEach((v) => v.pause());
    setIndex(at);
  };
  const share = async () => {
    const url = current?.link || instagramUrl;
    try {
      if (navigator.share) await navigator.share({ title: 'Moda Suite Hotel', url });
      else window.open(url, '_blank', 'noopener');
    } catch { /* kullanıcı paylaşmaktan vazgeçti */ }
  };

  const NAV = [
    ['post', Home, l.posts],
    ['grid', Grid3x3, l.grid],
    ['reels', Clapperboard, l.reels],
    ...(stories.length ? [['stories', Heart, l.stories]] : []),
  ];
  const iconBtn = 'grid h-11 w-10 place-items-center rounded-full transition-colors hover:bg-white/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b0a4c]';

  return (
    <div className="mx-auto grid max-w-7xl items-center gap-8 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-12">
      <style>{`
        .ig-stage{--w:min(310px,calc(100vw - 72px));--pw:calc(var(--w) * 2.262);--top:44px;--left:calc(50% - var(--w) / 2);width:100%;
          height:calc(var(--w) * 2.221 + var(--top) + 48px)}
        .ig-photo{display:none;width:var(--pw);max-width:none;left:calc(var(--left) - var(--pw) * .0446);top:calc(var(--top) - var(--pw) * .5462)}
        .ig-tablet{width:var(--w);height:calc(var(--w) * 2.221);left:var(--left);top:var(--top);border-radius:calc(var(--w) * .15);
          background:linear-gradient(180deg,#ffc9f1,#ffdff7 22%,#ffd3f3 70%,#ff9fe6);color:#2a0522;
          box-shadow:0 0 0 4px #ff4df0,0 0 0 6px #ffb8f8,0 0 34px 8px rgba(255,46,226,.75),0 0 90px 24px rgba(255,46,226,.35)}
        .ig-track{scrollbar-width:none}.ig-track::-webkit-scrollbar{display:none}
        @media(min-width:1024px){.ig-stage{--w:310px;--top:120px;--left:calc(var(--pw) * .0446);width:calc(var(--pw) * .985);
          height:calc(var(--w) * 2.221 + var(--top) + 64px)}
          .ig-photo{display:block}}
      `}</style>

      <div className="ig-stage relative lg:overflow-hidden lg:rounded-3xl lg:border lg:border-white/15 lg:bg-black lg:shadow-2xl">
        <img src="assets/yilbasi/kirmizi-kapi.webp" alt="" loading="lazy" className="ig-photo pointer-events-none absolute select-none" />
        <div className="ig-tablet absolute flex flex-col overflow-hidden px-3 pb-2 pt-2.5" role="region" aria-label={l.region}>
          <div className="relative flex h-6 shrink-0 items-center justify-between px-4 text-[11px] font-bold" aria-hidden="true">
            <span className="tabular-nums">{time}</span>
            <span className="absolute left-1/2 top-0 h-[22px] w-[84px] -translate-x-1/2 rounded-full bg-black" />
            <span className="flex items-end gap-[2px]">
              {[4, 6, 8, 10].map((h) => <i key={h} className="w-[3px] rounded-sm bg-current" style={{ height: h }} />)}
              <i className="ml-1 h-[9px] w-[17px] rounded-[3px] border border-current p-[1px]"><b className="block h-full w-4/5 rounded-[1px] bg-current" /></i>
            </span>
          </div>

          <div className="mt-1 flex shrink-0 items-center gap-2">
            <a href={instagramUrl} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-2" title="Instagram @modasuitehotel">
              <img src="assets/yilbasi/logo-yilbasi.webp" alt="" className="h-10 w-10 shrink-0 rounded-full border-2 border-[#ff2ee2] object-cover" />
              <span className="min-w-0">
                <b className="block truncate text-[13px] leading-tight">modasuitehotel</b>
                <span className="flex items-center gap-0.5 text-[11px]"><MapPin className="h-3 w-3" /> {l.place}</span>
              </span>
            </a>
            <div className="shrink-0 text-center">
              <span className="block text-[9px] font-bold leading-none">{l.tap}</span>
              <span className="mt-1 flex justify-end gap-1">
                <a href={REVIEW_URL} target="_blank" rel="noreferrer" className="flex min-w-[46px] flex-col items-center gap-0.5 rounded-lg bg-white/60 px-1 py-1 text-[9px] font-semibold leading-none hover:bg-white">
                  <GoogleG />{l.review}
                </a>
                <a href={instagramUrl} target="_blank" rel="noreferrer" className="flex min-w-[46px] flex-col items-center gap-0.5 rounded-lg bg-white/60 px-1 py-1 text-[9px] font-semibold leading-none hover:bg-white">
                  <Instagram className="h-4 w-4 text-[#d6249f]" />{l.follow}
                </a>
              </span>
            </div>
          </div>

          <div className="relative mt-2 aspect-[3/4] w-full shrink-0 overflow-hidden rounded-lg bg-black">
            <div
              ref={track}
              onScroll={onScroll}
              tabIndex={0}
              aria-label={NAV.find((n) => n[0] === view)?.[2]}
              className="ig-track flex h-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain outline-none focus-visible:ring-2 focus-visible:ring-[#ff2ee2]"
            >
              {view === 'grid'
                ? items.map((page, p) => (
                  <div key={page[0].code} className="grid h-full w-full shrink-0 snap-start grid-cols-3 grid-rows-3 gap-px bg-white">
                    {page.map((m, i) => (
                      <button key={m.code} type="button" onClick={() => show('post', p * 9 + i)} aria-label={`${l.posts} ${p * 9 + i + 1}: ${m.caption}`} className="min-h-0 overflow-hidden bg-black/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ff2ee2]">
                        <img src={img(m.code)} alt="" loading="lazy" className="h-full w-full object-cover" />
                      </button>
                    ))}
                  </div>
                ))
                : items.map((m) => (
                  <div key={m.code} className="h-full w-full shrink-0 snap-start">
                    {m.video
                      ? <video src={`assets/instagram/${m.code}.mp4`} poster={img(m.code)} controls playsInline preload="none" aria-label={m.caption} className="h-full w-full bg-black object-contain" />
                      : <img src={img(m.code)} alt={m.caption} loading="lazy" className="h-full w-full object-cover" />}
                  </div>
                ))}
            </div>
            {index > 0 && (
              <button type="button" onClick={() => go(index - 1)} aria-label={l.prev} className="absolute left-0 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-black/55 text-white"><ChevronLeft className="h-4 w-4" /></span>
              </button>
            )}
            {index < items.length - 1 && (
              <button type="button" onClick={() => go(index + 1)} aria-label={l.next} className="absolute right-0 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-black/55 text-white"><ChevronRight className="h-4 w-4" /></span>
              </button>
            )}
          </div>

          <div className="flex h-9 shrink-0 items-center">
            <a href={current?.link || instagramUrl} target="_blank" rel="noreferrer" aria-label={l.like} title={l.like} className={iconBtn}><Heart className="h-5 w-5 fill-[#ff2d55] text-[#ff2d55]" /></a>
            <a href={current?.link || instagramUrl} target="_blank" rel="noreferrer" aria-label={l.comment} title={l.comment} className={iconBtn}><MessageCircle className="h-5 w-5" /></a>
            <button type="button" onClick={share} aria-label={l.share} title={l.share} className={iconBtn}><Send className="h-5 w-5" /></button>
            <span className="ml-auto text-[11px] font-semibold tabular-nums">{index + 1}/{items.length}</span>
          </div>
          <p className="line-clamp-3 min-h-0 flex-1 px-1 text-[12px] leading-snug">
            <b>modasuitehotel</b> {current ? current.caption : l.grid}
          </p>

          <nav className="flex shrink-0 items-center justify-around px-3" aria-label={l.region}>
            {NAV.map(([key, Icon, label]) => (
              <button key={key} type="button" onClick={() => show(key)} aria-label={label} title={label} aria-pressed={view === key} className={iconBtn}>
                <Icon className="h-5 w-5" strokeWidth={view === key ? 2.8 : 1.7} />
              </button>
            ))}
            <a href={instagramUrl} target="_blank" rel="noreferrer" aria-label={l.profile} title={l.profile} className={iconBtn}>
              <img src="assets/yilbasi/logo-yilbasi.webp" alt="" className="h-7 w-7 rounded-full border border-[#2a0522] object-cover" />
            </a>
          </nav>
        </div>
      </div>

      <div className="min-w-0">
        <h2 className="font-serif text-3xl font-bold leading-tight text-white sm:text-5xl">{l.title}</h2>
        <p className="mt-4 max-w-prose text-base leading-relaxed text-stone-200">{l.body}</p>
        <a href={instagramUrl} target="_blank" rel="noreferrer" className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#ff4df0] px-5 py-2.5 text-sm font-bold text-[#2a0522] transition-colors hover:bg-[#ff86f5]">
          <Instagram className="h-4 w-4" /> @modasuitehotel
        </a>
        <div className="mt-8 grid max-w-[540px] grid-cols-2 gap-3 sm:gap-4">
          <img src="assets/yilbasi/gul-tabela.webp" alt={l.rose} loading="lazy" className="aspect-[4/5] w-full rounded-2xl border border-white/15 object-cover" />
          {isNewYearSeason() && (
            <img src="assets/yilbasi/mutlu-yillar-2027.webp" alt={l.poster} loading="lazy" className="aspect-[4/5] w-full rounded-2xl border border-white/15 object-cover object-[50%_30%]" />
          )}
        </div>
      </div>
    </div>
  );
}
