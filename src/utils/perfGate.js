// Akıcılık anahtarları: hangi cihazda neyin kısılacağı tek yerde.

const mm = (q) => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches;

// Telefon / tablet / dar ekran: fareyle eğilen 3D kart, çok katmanlı ışık gibi yalnız masaüstünde anlamlı işler yapılmaz.
export const IS_LITE = typeof window !== 'undefined' && (window.innerWidth < 900 || mm('(pointer: coarse)'));

// Yılbaşı hikâyesi ekranı tamamen kapladığında arkadaki WebGL sahnesi görünmez; o sürede çizilmez.
export const stageGate = { covered: false };

// Kaydırma konumu olaydan okunur; her karede window.scrollY / getBoundingClientRect çağırıp yerleşimi zorlamamak için.
export const scrollState = { y: typeof window !== 'undefined' ? window.scrollY || 0 : 0, at: 0 };
if (typeof window !== 'undefined') {
  window.addEventListener('scroll', () => {
    scrollState.y = window.scrollY;
    scrollState.at = performance.now();
  }, { passive: true });
}
