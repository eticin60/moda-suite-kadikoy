// Telefon numarasını ülke koduna göre okunaklı biçimde gösterir.
// Harici kütüphane eklemeden (libphonenumber yok), en sık görülen ülke alan kodlarını tanıyan hafif bir biçimlendirici.
// Türkiye özel: +90 5XX XXX XX XX. Diğer ülkeler: +<kod> <geri kalanı 2-3'erli gruplanmış>.
// Tanınamayan/yabancı format: olduğu gibi + işaretiyle döner (asla veri kaybı/yanlış kesme yapmaz).

// (ülke kodu, toplam ulusal basamak aralığı yok sayılıp sadece kod uzunluğuna göre ayrılıyor — en sık misafir ülkeleri)
const CC_LEN = {
  1: 1, // ABD/Kanada
  7: 1, // Rusya/Kazakistan
  20: 2, 27: 2, 30: 2, 31: 2, 32: 2, 33: 2, 34: 2, 36: 2, 39: 2, 40: 2, 41: 2, 43: 2, 44: 2, 45: 2, 46: 2, 47: 2, 48: 2, 49: 2,
  51: 2, 52: 2, 53: 2, 54: 2, 55: 2, 56: 2, 57: 2, 58: 2, 60: 2, 61: 2, 62: 2, 63: 2, 64: 2, 65: 2, 66: 2,
  90: 2, 91: 2, 92: 2, 93: 2, 94: 2, 95: 2, 98: 2,
  212: 3, 213: 3, 216: 3, 218: 3, 220: 3, 221: 3, 222: 3, 223: 3, 224: 3, 225: 3, 226: 3, 227: 3, 228: 3, 229: 3, 230: 3,
  351: 3, 352: 3, 353: 3, 354: 3, 355: 3, 356: 3, 357: 3, 358: 3, 359: 3,
  370: 3, 371: 3, 372: 3, 373: 3, 374: 3, 375: 3, 376: 3, 377: 3, 378: 3, 380: 3, 381: 3, 382: 3, 385: 3, 386: 3, 387: 3, 389: 3,
  420: 3, 421: 3,
  960: 3, 961: 3, 962: 3, 963: 3, 964: 3, 965: 3, 966: 3, 967: 3, 968: 3, 970: 3, 971: 3, 972: 3, 973: 3, 974: 3, 975: 3, 976: 3, 977: 3,
  992: 3, 993: 3, 994: 3, 995: 3, 996: 3, 998: 3,
};

const groupDigits = (str, sizes) => {
  const out = [];
  let i = 0;
  for (const n of sizes) { out.push(str.slice(i, i + n)); i += n; }
  if (i < str.length) out.push(str.slice(i));
  return out.filter(Boolean);
};

export function formatPhoneDisplay(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  // 10 haneli yerel TR GSM (0 olmadan, 5 ile başlar) → +90 ekle
  let d = digits;
  if (d.length === 10 && d.startsWith('5')) d = `90${d}`;
  if (d.length === 11 && d.startsWith('0')) d = `90${d.slice(1)}`;

  if (d.startsWith('90') && d.length === 12) {
    const national = d.slice(2); // 5XX XXX XX XX
    return `+90 ${groupDigits(national, [3, 3, 2, 2]).join(' ')}`;
  }
  // Diğer ülkeler: bilinen alan kodu uzunluğuna göre ayır.
  for (let len = 3; len >= 1; len--) {
    const cc = d.slice(0, len);
    if (CC_LEN[Number(cc)] === len) {
      const national = d.slice(len);
      // 3'erli gruplama, kalan parça başa eklenir (ör. 500 000 00 00 → 2-2-3-3 yerine genel 3'lü deneriz)
      const sizes = national.length > 7 ? [Math.max(2, national.length % 3 || 3), 3, 3].slice(0, Math.ceil(national.length / 3)) : [national.length];
      return `+${cc} ${groupDigits(national, sizes.length ? sizes : [3, 3, 3]).join(' ')}`;
    }
  }
  // Tanınmayan kod: güvenli varsayım, 3'lü grupla.
  return `+${groupDigits(d, [Math.max(1, d.length - 9), 3, 3, 3]).join(' ')}`;
}
