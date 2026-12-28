// Telefona kurulu uygulama (PWA) kabuğu: tam ekran ve uygulama içinde kalma.
// Android: manifest "fullscreen" durum ve gezinme çubuğunu gizler. Eski kurulumlar "standalone" kaldıysa ilk dokunuşta tam ekrana geçilir.
// iPhone: Apple, web uygulamalarında durum çubuğunu gizletmez; sayfa çubuğun altına kadar uzanır (black-translucent).

const mm = (q) => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches;
const embedded = () => { try { return window.parent !== window; } catch { return true; } };

export const isInstalledApp = () => mm('(display-mode: fullscreen)') || mm('(display-mode: standalone)') || (typeof navigator !== 'undefined' && navigator.standalone === true);

export function keepFullscreen() {
  if (typeof window === 'undefined' || embedded() || !mm('(pointer: coarse)')) return;
  if (!mm('(display-mode: standalone)') || navigator.standalone === true) return; // yalnız çubukları görünen Android kurulumu
  const root = document.documentElement;
  if (!root.requestFullscreen) return;
  window.addEventListener('pointerup', (e) => {
    if (document.fullscreenElement || e.target?.closest?.('input,textarea,select,[contenteditable="true"],video')) return;
    root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }, { passive: true });
}

const CLOSE = 'ms-app-close';
let frame = null;

function closeFrame() {
  if (!frame) return;
  frame.remove();
  frame = null;
  document.documentElement.style.overflow = '';
}

// Kurulu uygulamada başka bir panel sayfası (kamera <-> yönetim) yeni sekmede açılırsa üstte beyaz tarayıcı çubuğu çıkar.
// Bunun yerine sayfa uygulamanın içinde, tam ekran bir çerçevede açılır; oturum da korunur.
export function openInApp(event, url, title) {
  if (embedded()) { // zaten çerçevedeyiz: geri dönmek istiyor
    event.preventDefault();
    window.parent.postMessage(CLOSE, window.location.origin);
    return;
  }
  if (!isInstalledApp()) return; // tarayıcıda bağlantı normal çalışsın
  event.preventDefault();
  closeFrame();
  frame = document.createElement('div');
  frame.setAttribute('role', 'dialog');
  frame.setAttribute('aria-label', title);
  frame.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#0b1324;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);';
  const page = document.createElement('iframe');
  page.src = url;
  page.title = title;
  page.allow = 'autoplay; fullscreen; microphone; camera; clipboard-write; picture-in-picture';
  page.style.cssText = 'width:100%;height:100%;border:0;background:#0b1324;display:block;';
  frame.appendChild(page);
  document.body.appendChild(frame);
  document.documentElement.style.overflow = 'hidden';
  window.history.pushState({ msFrame: true }, ''); // telefonun geri tuşu çerçeveyi kapatsın
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', closeFrame);
  window.addEventListener('message', (e) => {
    if (e.origin === window.location.origin && e.data === CLOSE && frame) window.history.back();
  });
}
