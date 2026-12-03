const COUNTRY_MAP = {
  TUR: 'TÜRKİYE',
  DEU: 'ALMANYA',
  D: 'ALMANYA',
  RUS: 'RUSYA',
  GBR: 'İNGİLTERE',
  USA: 'ABD',
  AUT: 'AUSTRIA',
  MUS: 'MAURITIUS',
  RKS: 'KOSOVA CUMHURİYETİ',
  XKX: 'KOSOVA CUMHURİYETİ',
  NLD: 'HOLLANDA',
  FRA: 'FRANSA',
  IRN: 'İRAN',
  AZE: 'AZERBAYCAN',
  SAU: 'SUUDİ ARABİSTAN',
  UKR: 'UKRAYNA',
  ITA: 'İTALYA',
  ESP: 'İSPANYA',
  BGR: 'BULGARİSTAN',
  GRC: 'YUNANİSTAN',
  GEO: 'GÜRCİSTAN',
  IRQ: 'IRAK',
  SYR: 'SURİYE',
  ARE: 'BAE',
  KWT: 'KUVEYT',
  QAT: 'KATAR',
  CHE: 'İSVİÇRE',
  BEL: 'BELÇİKA',
  SWE: 'İSVEÇ',
  NOR: 'NORVEÇ',
  CAN: 'KANADA',
  AUS: 'AVUSTRALYA',
  JPN: 'JAPONYA',
  CHN: 'ÇİN',
  KOR: 'GÜNEY KORE',
};

let sharedWorkerPromise = null;
let currentProgressCb = null;

async function getOcrWorker() {
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker('tur+eng', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text' && currentProgressCb) {
            currentProgressCb(`Kimlik okunuyor... %${Math.round((m.progress || 0) * 100)}`);
          }
        },
      });
    })().catch((err) => {
      sharedWorkerPromise = null;
      throw err;
    });
  }
  return sharedWorkerPromise;
}

export function parseGuestImages(rawPath) {
  if (!rawPath) return { face: '', doc: '' };
  if (rawPath.startsWith('{')) {
    try {
      const obj = JSON.parse(rawPath);
      return { face: obj.face || obj.doc || '', doc: obj.doc || obj.face || '' };
    } catch {
      return { face: '', doc: '' };
    }
  }
  return { face: rawPath, doc: rawPath };
}

export function serializeGuestImages(face, doc) {
  if (!face && !doc) return null;
  if (face && doc && face !== doc) return JSON.stringify({ face, doc });
  return doc || face;
}

async function cropPortraitFromElement(img) {
  const w = img.width;
  const h = img.height;
  let box = null;

  // 1) Tarayıcı yerleşik FaceDetector API (Chrome / Edge / Android)
  if (typeof window !== 'undefined' && 'FaceDetector' in window) {
    try {
      const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 2 });
      const faces = await detector.detect(img);
      if (faces && faces.length > 0) {
        const b = faces[0].boundingBox;
        const padX = b.width * 0.35;
        const padY = b.height * 0.4;
        box = {
          sx: Math.max(0, b.x - padX),
          sy: Math.max(0, b.y - padY),
          sw: Math.min(w, b.width + padX * 2),
          sh: Math.min(h, b.height + padY * 2),
        };
      }
    } catch {
      // FaceDetector desteklenmiyorsa standart ICAO / T.C. Kimlik portre bölgesine geç
    }
  }

  // 2) T.C. Kimlik / Pasaport standart sol portre bölgesi (yatay kart ise sol %6-%35, dikey ise üst orta)
  if (!box) {
    if (w >= h * 1.15) {
      box = {
        sx: Math.round(w * 0.05),
        sy: Math.round(h * 0.22),
        sw: Math.round(w * 0.30),
        sh: Math.round(h * 0.58),
      };
    } else {
      box = {
        sx: Math.round(w * 0.2),
        sy: Math.round(h * 0.12),
        sw: Math.round(w * 0.6),
        sh: Math.round(h * 0.55),
      };
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = 180;
  canvas.height = 220;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, box.sx, box.sy, box.sw, box.sh, 0, 0, 180, 220);
  return canvas.toDataURL('image/jpeg', 0.8);
}

export function compressIdImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Görsel okunamadı'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Geçersiz görsel'));
      img.onload = async () => {
        const makeDataUrl = (maxW, quality, enhanceOcr = false) => {
          const scale = img.width > maxW ? maxW / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          if (enhanceOcr && 'filter' in ctx) {
            ctx.filter = 'contrast(1.38) brightness(1.04) grayscale(1)';
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', quality);
        };
        const faceDataUrl = await cropPortraitFromElement(img);
        resolve({
          ocrDataUrl: makeDataUrl(1350, 0.88, true),
          thumbDataUrl: makeDataUrl(640, 0.74, false),
          faceDataUrl,
        });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function isValidTcKimlik(tc) {
  if (!/^[1-9]\d{10}$/.test(tc)) return false;
  const d = tc.split('').map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  const c10 = ((odd * 7 - even) % 10 + 10) % 10;
  const c11 = d.slice(0, 10).reduce((s, n) => s + n, 0) % 10;
  return d[9] === c10 && d[10] === c11;
}

function calcAgeFromIso(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const b = new Date(`${isoDate}T12:00:00`);
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  const m = now.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
}

function parseMrzDate(raw6) {
  const cleaned = String(raw6 || '').replace(/O/g, '0').replace(/I|L/g, '1');
  if (!/^\d{6}$/.test(cleaned)) return '';
  const yy = Number(cleaned.slice(0, 2));
  const mm = Number(cleaned.slice(2, 4));
  const dd = Number(cleaned.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return '';
  const currentYY = new Date().getFullYear() % 100;
  const yyyy = yy > currentYY ? `19${String(yy).padStart(2, '0')}` : `20${String(yy).padStart(2, '0')}`;
  return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function parseIdText(rawText) {
  const text = (rawText || '').replace(/\r/g, '');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const upperLines = lines.map((l) => l.toUpperCase());

  let first_name = '';
  let last_name = '';
  let id_type = 'TC_KIMLIK';
  let id_number = '';
  let birth_date = '';
  let gender = 'belirtilmedi';
  let nationality = 'TÜRKİYE';
  let isMrzBack = false;

  // 1) MRZ (Pasaport 2-satır veya T.C. Kimlik arka yüz 3-satır)
  const mrzLineIdx = upperLines.findIndex((l) => /^(P<|I<|ID|A<|C<)[A-Z0-9<]{10,}/.test(l.replace(/\s+/g, '')));
  if (mrzLineIdx !== -1) {
    const l1 = upperLines[mrzLineIdx].replace(/\s+/g, '');
    const l2 = (upperLines[mrzLineIdx + 1] || '').replace(/\s+/g, '');
    const l3 = (upperLines[mrzLineIdx + 2] || '').replace(/\s+/g, '');

    if (l1.startsWith('P<')) {
      id_type = 'PASAPORT';
      const natCode = l1.slice(2, 5).replace(/</g, '');
      if (COUNTRY_MAP[natCode]) nationality = COUNTRY_MAP[natCode];
      else if (natCode) nationality = natCode;

      const namePart = l1.slice(5);
      const [sur, giv] = namePart.split('<<');
      if (sur) last_name = sur.replace(/</g, ' ').trim();
      if (giv) first_name = giv.replace(/</g, ' ').trim();

      if (l2.length >= 21) {
        id_number = l2.slice(0, 9).replace(/</g, '').trim();
        const l2Nat = l2.slice(10, 13).replace(/</g, '');
        if (COUNTRY_MAP[l2Nat]) nationality = COUNTRY_MAP[l2Nat];
        const dob = parseMrzDate(l2.slice(13, 19));
        if (dob) birth_date = dob;
        const gChar = l2[20];
        if (gChar === 'M') gender = 'erkek';
        else if (gChar === 'F') gender = 'kadin';
      }
    } else {
      isMrzBack = true;
      const natCode = l1.slice(2, 5).replace(/</g, '');
      if (COUNTRY_MAP[natCode]) nationality = COUNTRY_MAP[natCode];
      if (natCode && natCode !== 'TUR') id_type = 'PASAPORT';
      const tcMatch = l1.replace(/O/g, '0').match(/([1-9]\d{10})/);
      if (tcMatch) id_number = tcMatch[1];
      if (l2.length >= 15) {
        const dob = parseMrzDate(l2.slice(0, 6));
        if (dob) birth_date = dob;
        const gChar = l2[7];
        if (gChar === 'M') gender = 'erkek';
        else if (gChar === 'F') gender = 'kadin';
      }
      if (l3.includes('<<')) {
        const [sur, giv] = l3.split('<<');
        if (sur) last_name = sur.replace(/</g, ' ').trim();
        if (giv) first_name = giv.replace(/</g, ' ').trim();
      }
    }
  }

  // 2) T.C. Kimlik (önce algoritmik doğrulamalı 11 hane, yoksa normal 11 hane / pasaport)
  if (!id_number) {
    const all11 = [...text.matchAll(/\b([1-9]\d{10})\b/g)].map((m) => m[1]);
    const validTc = all11.find(isValidTcKimlik) || all11[0];
    if (validTc) {
      id_number = validTc;
      id_type = 'TC_KIMLIK';
    } else {
      const passMatch = text.match(/\b([A-Z]{1,2}\d{6,8})\b/);
      if (passMatch) {
        id_number = passMatch[1];
        id_type = 'PASAPORT';
      }
    }
  }

  // 3) Doğum tarihi (DD.MM.YYYY veya DD/MM/YYYY)
  if (!birth_date) {
    const dateMatches = [...text.matchAll(/\b(\d{2})[./-](\d{2})[./-](19\d{2}|20[0-2]\d)\b/g)];
    if (dateMatches.length > 0) {
      const birthCandidate = dateMatches.find((m) => Number(m[3]) <= new Date().getFullYear() - 1) || dateMatches[0];
      birth_date = `${birthCandidate[3]}-${birthCandidate[2]}-${birthCandidate[1]}`;
    }
  }

  // 4) Cinsiyet
  if (gender === 'belirtilmedi') {
    if (/\b(KADIN|K\s*\/\s*F|FEMALE)\b/i.test(text)) gender = 'kadin';
    else if (/\b(ERKEK|E\s*\/\s*M|MALE)\b/i.test(text)) gender = 'erkek';
  }

  // 5) Görsel Ad / Soyad satırları
  if (!last_name) {
    const surIdx = upperLines.findIndex((l) => /SOYAD|SURNAME/.test(l));
    if (surIdx !== -1 && lines[surIdx + 1]) {
      last_name = lines[surIdx + 1].replace(/[^a-zA-ZçğıöşüÇĞİÖŞÜ\s]/g, '').trim();
    }
  }
  if (!first_name) {
    const adIdx = upperLines.findIndex((l) => /\bADI\b|GIVEN\s*NAME/.test(l));
    if (adIdx !== -1 && lines[adIdx + 1]) {
      first_name = lines[adIdx + 1].replace(/[^a-zA-ZçğıöşüÇĞİÖŞÜ\s]/g, '').trim();
    }
  }

  if (id_number.startsWith('99') && nationality === 'TÜRKİYE') {
    nationality = 'YABANCI UYRUKLU';
  }

  const age = calcAgeFromIso(birth_date);

  return { first_name, last_name, id_type, id_number, birth_date, age, gender, nationality, isMrzBack };
}

export async function scanIdDocument(file, onProgress) {
  const { ocrDataUrl, thumbDataUrl, faceDataUrl } = await compressIdImage(file);
  if (onProgress) onProgress('OCR hazırlanıyor...');
  try {
    currentProgressCb = onProgress || null;
    const worker = await getOcrWorker();
    const { data } = await worker.recognize(ocrDataUrl);
    currentProgressCb = null;
    const parsed = parseIdText(data?.text || '');
    // Arka yüz (MRZ) ise portre kırpması yapma, ön yüz ise kırpılmış yüzü kullan
    const finalFace = parsed.isMrzBack ? '' : faceDataUrl;
    return {
      ...parsed,
      face_url: finalFace,
      doc_url: thumbDataUrl,
      id_document_path: serializeGuestImages(finalFace || thumbDataUrl, thumbDataUrl),
      raw_text: data?.text || '',
      ocr_ok: true,
    };
  } catch (err) {
    currentProgressCb = null;
    return {
      first_name: '',
      last_name: '',
      id_type: 'TC_KIMLIK',
      id_number: '',
      birth_date: '',
      age: null,
      gender: 'belirtilmedi',
      nationality: 'TÜRKİYE',
      face_url: faceDataUrl,
      doc_url: thumbDataUrl,
      id_document_path: serializeGuestImages(faceDataUrl, thumbDataUrl),
      raw_text: '',
      ocr_ok: false,
      ocr_error: err?.message || 'OCR okunamadı',
    };
  }
}

export async function scanIdDocuments(fileList, onProgress) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (files.length === 0) return null;
  let merged = {
    first_name: '',
    last_name: '',
    id_type: 'TC_KIMLIK',
    id_number: '',
    birth_date: '',
    age: null,
    gender: 'belirtilmedi',
    nationality: 'TÜRKİYE',
    face_url: '',
    doc_url: '',
    id_document_path: '',
  };
  for (let i = 0; i < files.length; i += 1) {
    const prefix = files.length > 1 ? `(${i + 1}/${files.length}) ` : '';
    const res = await scanIdDocument(files[i], (msg) => onProgress && onProgress(`${prefix}${msg}`));
    merged = {
      first_name: res.first_name || merged.first_name,
      last_name: res.last_name || merged.last_name,
      id_type: res.id_type !== 'TC_KIMLIK' ? res.id_type : (merged.id_type || res.id_type),
      id_number: res.id_number || merged.id_number,
      birth_date: res.birth_date || merged.birth_date,
      age: res.age ?? merged.age,
      gender: res.gender !== 'belirtilmedi' ? res.gender : merged.gender,
      nationality: res.nationality && res.nationality !== 'TÜRKİYE' ? res.nationality : (merged.nationality || res.nationality),
      // İlk ön yüzün kırpılmış portresini koru (arka yüz portreyi ezmesin!)
      face_url: merged.face_url || res.face_url,
      doc_url: merged.doc_url || res.doc_url,
      id_document_path: '',
    };
  }
  merged.id_document_path = serializeGuestImages(merged.face_url || merged.doc_url, merged.doc_url || merged.face_url);
  return merged;
}
