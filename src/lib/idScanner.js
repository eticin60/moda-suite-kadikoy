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

  // 6) Etiket tabanlı ek okuma: kamera fotoğrafında OCR etiket satırlarını bozsa da
  //    değerler genellikle etiketin altındaki satırda büyük harfli tek kelime olarak durur.
  const capsToken = (line) => {
    const toks = String(line || '').split(/[^A-ZÇĞİÖŞÜa-zçğıöşü]+/).filter((t) => t.length >= 2 && t === t.toLocaleUpperCase('tr-TR'));
    return toks.sort((a, b) => b.length - a.length)[0] || '';
  };
  const valueAfter = (labelRx, skipRx) => {
    const idx = upperLines.findIndex((l) => labelRx.test(l));
    if (idx === -1) return '';
    for (let k = idx + 1; k < Math.min(lines.length, idx + 3); k++) {
      if (skipRx && skipRx.test(upperLines[k])) continue;
      const tok = capsToken(lines[k]);
      if (tok.length >= 2) return tok;
    }
    return '';
  };
  const looksBroken = (v) => !v || /SOYAD|SURNAM|SUMAM|GIVEN|ADI\b|NAME/i.test(v) || v.split(/\s+/).some((t) => t.length === 1);
  if (looksBroken(last_name)) last_name = valueAfter(/SOYAD|SURNAME|SUMAM/, /SOYAD|SURNAME|SUMAM/) || '';
  if (looksBroken(first_name)) first_name = valueAfter(/\bADI\b|GIVEN\s*NAME/, /\bADI\b|GIVEN\s*NAME/) || '';

  // Pasaport (MRZ okunamasa da): "PASSPORT" kelimesi + 9 haneli numara
  const isPassportText = /PASSPORT|PASAPORT|PASSEPORT|PASAPORTE/i.test(text);
  if (isPassportText && id_type !== 'PASAPORT' && !isValidTcKimlik(id_number)) {
    id_type = 'PASAPORT';
    const pn = text.match(/\b([A-Z]{0,2}\d{7,9})\b/);
    if (pn) id_number = pn[1];
    const nat = valueAfter(/NATIONALIT|UYRU/);
    const natLine = upperLines[upperLines.findIndex((l) => /NATIONALIT|UYRU/.test(l)) + 1] || '';
    const natFull = (natLine.match(/[A-ZÇĞİÖŞÜ]{2,}(?:\s+[A-ZÇĞİÖŞÜ]{2,})*/g) || []).sort((a, b) => b.length - a.length)[0] || nat;
    // baştaki OCR kırıntılarını ("OY FAN …") at: 2-3 harfli öndeki parçaları sil
    const natClean = String(natFull || '').trim().replace(/^(?:[A-ZÇĞİÖŞÜ]{1,3}\s+)+(?=[A-ZÇĞİÖŞÜ]{4,})/, '');
    if (/UNITED\s*STATES/.test(natClean)) nationality = 'AMERİKA BİRLEŞİK DEVLETLERİ';
    else if (natClean) nationality = natClean;
    // Soyad etiketi okunamadıysa: "Given Names" satırının hemen üstündeki büyük harfli kelime
    if (!last_name) {
      const gIdx = upperLines.findIndex((l) => /GIVEN\s*NAME|PR[ÉE]NOMS/.test(l));
      if (gIdx > 0) last_name = capsToken(lines[gIdx - 1]);
    }
  }

  // Tarihler: 11.07.1997 ve 28 Sep 1969 / 22May2027 biçimleri
  const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12, OCA: 1, ŞUB: 2, NIS: 4, HAZ: 6, TEM: 7, AĞU: 8, EYL: 9, EKI: 10, KAS: 11, ARA: 12 };
  const allDates = [];
  for (const m of text.matchAll(/\b(\d{2})[./-](\d{2})[./-](\d{4})\b/g)) allDates.push(`${m[3]}-${m[2]}-${m[1]}`);
  for (const m of text.toUpperCase().matchAll(/\b(\d{1,2})\s*([A-ZĞŞİ]{3})[A-Z]*\s*(\d{4})\b/g)) {
    const mo = MONTHS[m[2]];
    if (mo) allDates.push(`${m[3]}-${String(mo).padStart(2, '0')}-${m[1].padStart(2, '0')}`);
  }
  const nowYear = new Date().getFullYear();
  const sortedDates = [...new Set(allDates)].sort();
  if (!birth_date && sortedDates.length) birth_date = sortedDates.find((d) => Number(d.slice(0, 4)) <= nowYear - 1) || '';
  const doc_expiry = sortedDates.filter((d) => Number(d.slice(0, 4)) >= nowYear).pop() || '';
  const doc_issue_date = sortedDates.find((d) => d > birth_date && d < (doc_expiry || '9999') && Number(d.slice(0, 4)) <= nowYear) || '';

  // T.C. kimlik seri no (ör. A03J21559): OCR'da J/I sık sık ] | 1 olarak okunur
  let doc_serial = '';
  const serialM = text.toUpperCase().match(/\b([A-Z]\d{2}[A-Z\]|1[]\d{5})\b/);
  if (serialM) doc_serial = serialM[1].replace(/[\]|[]/g, 'J');

  // Doğum yeri (pasaport)
  const birth_place = isPassportText ? valueAfter(/PLACE\s*OF\s*BIRTH|DO[ĞG]UM\s*YER|LIEU|LUGAR/) : '';
  const doc_authority = /DEPARTMENT\s*OF\s*STATE/i.test(text) ? 'United States Department of State' : '';

  if (id_number.startsWith('99') && nationality === 'TÜRKİYE') {
    nationality = 'YABANCI UYRUKLU';
  }

  const age = calcAgeFromIso(birth_date);

  return { first_name, last_name, id_type, id_number, birth_date, age, gender, nationality, isMrzBack, doc_serial, doc_expiry, doc_issue_date, birth_place, doc_authority };
}

// Gemini (sunucu: /api/id-scan) ile okuma. Başarısız olursa null döner, yerel OCR sonucu kullanılır.
const AI_SCAN_URL = 'https://moda-suite-kadikoy.vercel.app/api/ai-parse';
async function aiReadId(dataUrl, aiAuth) {
  if (!aiAuth) return null;
  try {
    const { headers, creds } = await aiAuth();
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 25000) : null;
    const resp = await fetch(AI_SCAN_URL, { method: 'POST', headers, body: JSON.stringify({ mode: 'id_scan', image: dataUrl, ...(creds || {}) }), signal: ctrl?.signal });
    if (timer) clearTimeout(timer);
    if (!resp.ok) return null;
    const j = await resp.json();
    return j?.parsed || null;
  } catch {
    return null;
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
function mergeAiResult(local, ai) {
  if (!ai) return { ...local, read_by: 'ocr' };
  const kind = String(ai.doc_kind || '').toUpperCase();
  const id_type = kind === 'TC_KIMLIK' ? 'TC_KIMLIK' : kind === 'EHLIYET' ? 'EHLIYET' : kind ? 'PASAPORT' : local.id_type;
  const iso3 = String(ai.nationality_iso3 || '').toUpperCase();
  const nationality = iso3 === 'TUR' ? 'TÜRKİYE' : (COUNTRY_MAP[iso3] || String(ai.nationality_name || '').toLocaleUpperCase('tr-TR') || local.nationality);
  const pick = (a, b) => (String(a || '').trim() ? String(a).trim() : b || '');
  const date = (a, b) => (ISO_DATE.test(String(a || '')) ? a : b || '');
  const idNum = String(ai.id_number || '').replace(/\s+/g, '').toUpperCase();
  const out = {
    ...local,
    first_name: pick(String(ai.first_name || '').toLocaleUpperCase('tr-TR'), local.first_name),
    last_name: pick(String(ai.last_name || '').toLocaleUpperCase('tr-TR'), local.last_name),
    id_type,
    id_number: idNum || local.id_number,
    doc_serial: pick(String(ai.doc_serial || '').toUpperCase(), local.doc_serial),
    nationality,
    country_code: iso3 || (id_type === 'TC_KIMLIK' ? 'TUR' : ''),
    birth_date: date(ai.birth_date, local.birth_date),
    birth_place: pick(ai.birth_place, local.birth_place),
    gender: ai.gender === 'erkek' || ai.gender === 'kadin' ? ai.gender : local.gender,
    doc_issue_date: date(ai.doc_issue_date, local.doc_issue_date),
    doc_expiry: date(ai.doc_expiry, local.doc_expiry),
    doc_authority: pick(ai.doc_authority, local.doc_authority),
    isMrzBack: ai.side === 'back' ? true : local.isMrzBack,
    read_by: 'ai',
  };
  // T.C. kimlik no algoritması tutmuyorsa veya iki okuma çelişiyorsa personel kontrol etsin
  const tcBad = id_type === 'TC_KIMLIK' && out.id_number && !isValidTcKimlik(out.id_number);
  const disagree = local.id_number && out.id_number && local.id_number !== out.id_number;
  out.needs_check = Boolean(tcBad || ai.confidence === 'low' || (disagree && id_type !== 'TC_KIMLIK'));
  out.age = calcAgeFromIso(out.birth_date);
  return out;
}

export async function scanIdDocument(file, onProgress, opts = {}) {
  const { ocrDataUrl, thumbDataUrl, faceDataUrl } = await compressIdImage(file);
  if (opts.aiAuth) {
    if (onProgress) onProgress('Gemini kimliği okuyor...');
    const ai = await aiReadId(ocrDataUrl, opts.aiAuth);
    if (ai && (ai.id_number || ai.first_name)) {
      const merged = mergeAiResult({ first_name: '', last_name: '', id_type: 'TC_KIMLIK', id_number: '', birth_date: '', gender: 'belirtilmedi', nationality: 'TÜRKİYE', isMrzBack: false, doc_serial: '', doc_expiry: '', doc_issue_date: '', birth_place: '', doc_authority: '' }, ai);
      const finalFace = merged.isMrzBack ? '' : faceDataUrl;
      return { ...merged, face_url: finalFace, doc_url: thumbDataUrl, id_document_path: serializeGuestImages(finalFace || thumbDataUrl, thumbDataUrl), raw_text: '', ocr_ok: true };
    }
    if (onProgress) onProgress('Gemini okuyamadı, cihazda okunuyor...');
  }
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

export async function scanIdDocuments(fileList, onProgress, opts = {}) {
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
    const res = await scanIdDocument(files[i], (msg) => onProgress && onProgress(`${prefix}${msg}`), opts);
    merged = {
      first_name: res.first_name || merged.first_name,
      last_name: res.last_name || merged.last_name,
      id_type: res.id_type !== 'TC_KIMLIK' ? res.id_type : (merged.id_type || res.id_type),
      id_number: res.id_number || merged.id_number,
      birth_date: res.birth_date || merged.birth_date,
      age: res.age ?? merged.age,
      gender: res.gender !== 'belirtilmedi' ? res.gender : merged.gender,
      nationality: res.nationality && res.nationality !== 'TÜRKİYE' ? res.nationality : (merged.nationality || res.nationality),
      doc_serial: res.doc_serial || merged.doc_serial || '',
      doc_expiry: res.doc_expiry || merged.doc_expiry || '',
      doc_issue_date: res.doc_issue_date || merged.doc_issue_date || '',
      birth_place: res.birth_place || merged.birth_place || '',
      doc_authority: res.doc_authority || merged.doc_authority || '',
      country_code: res.country_code || merged.country_code || '',
      read_by: res.read_by || merged.read_by || 'ocr',
      needs_check: Boolean(res.needs_check || merged.needs_check),
      // İlk ön yüzün kırpılmış portresini koru (arka yüz portreyi ezmesin!)
      face_url: merged.face_url || res.face_url,
      doc_url: merged.doc_url || res.doc_url,
      id_document_path: '',
    };
  }
  merged.id_document_path = serializeGuestImages(merged.face_url || merged.doc_url, merged.doc_url || merged.face_url);
  return merged;
}
