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

export function compressIdImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Görsel okunamadı'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Geçersiz görsel'));
      img.onload = () => {
        const makeDataUrl = (maxW, quality, enhanceOcr = false) => {
          const scale = img.width > maxW ? maxW / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          if (enhanceOcr && 'filter' in ctx) {
            ctx.filter = 'contrast(1.35) brightness(1.05) grayscale(1)';
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', quality);
        };
        resolve({
          ocrDataUrl: makeDataUrl(1400, 0.9, true),
          thumbDataUrl: makeDataUrl(640, 0.75, false),
        });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function parseMrzDate(yymmdd) {
  if (!/^\d{6}$/.test(yymmdd)) return '';
  const yy = Number(yymmdd.slice(0, 2));
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  const currentYY = new Date().getFullYear() % 100;
  const yyyy = yy > currentYY ? `19${String(yy).padStart(2, '0')}` : `20${String(yy).padStart(2, '0')}`;
  return `${yyyy}-${mm}-${dd}`;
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

  // 1) MRZ (Pasaport 2-satır veya T.C. Kimlik arka yüz 3-satır)
  const mrzLineIdx = upperLines.findIndex((l) => /^(P<|I<|ID|V<)[A-Z0-9<]{10,}/.test(l.replace(/\s+/g, '')));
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
    } else if (l1.startsWith('I<') || l1.startsWith('ID')) {
      const natCode = l1.slice(2, 5).replace(/</g, '');
      if (COUNTRY_MAP[natCode]) nationality = COUNTRY_MAP[natCode];
      if (natCode && natCode !== 'TUR') id_type = 'PASAPORT';
      const tcMatch = l1.match(/\b([1-9]\d{10})\b/);
      if (tcMatch) id_number = tcMatch[1];
      if (l2.length >= 16) {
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

  // 2) T.C. Kimlik / Yabancı Kimlik (11 hane)
  if (!id_number) {
    const tc11 = text.match(/\b([1-9]\d{10})\b/);
    if (tc11) {
      id_number = tc11[1];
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
      // İlk tarih genellikle doğum tarihidir (son geçerlilik 2025+ olur)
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

  // 6) Yabancı kimlik (99 ile başlayan 11 hane)
  if (id_number.startsWith('99') && nationality === 'TÜRKİYE') {
    nationality = 'YABANCI UYRUKLU';
  }

  return { first_name, last_name, id_type, id_number, birth_date, gender, nationality };
}

export async function scanIdDocument(file, onProgress) {
  const { ocrDataUrl, thumbDataUrl } = await compressIdImage(file);
  if (onProgress) onProgress('OCR motoru hazırlanıyor...');
  try {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('tur+eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text' && onProgress) {
          onProgress(`Kimlik taranıyor... %${Math.round((m.progress || 0) * 100)}`);
        }
      },
    });
    try {
      const { data } = await worker.recognize(ocrDataUrl);
      const parsed = parseIdText(data?.text || '');
      return {
        ...parsed,
        id_document_path: thumbDataUrl,
        raw_text: data?.text || '',
        ocr_ok: true,
      };
    } finally {
      await worker.terminate();
    }
  } catch (err) {
    return {
      first_name: '',
      last_name: '',
      id_type: 'TC_KIMLIK',
      id_number: '',
      birth_date: '',
      gender: 'belirtilmedi',
      nationality: 'TÜRKİYE',
      id_document_path: thumbDataUrl,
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
    gender: 'belirtilmedi',
    nationality: 'TÜRKİYE',
    id_document_path: '',
  };
  for (let i = 0; i < files.length; i += 1) {
    const prefix = files.length > 1 ? `(${i + 1}/${files.length} Ön/Arka) ` : '';
    const res = await scanIdDocument(files[i], (msg) => onProgress && onProgress(`${prefix}${msg}`));
    merged = {
      first_name: res.first_name || merged.first_name,
      last_name: res.last_name || merged.last_name,
      id_type: res.id_type !== 'TC_KIMLIK' ? res.id_type : (merged.id_type || res.id_type),
      id_number: res.id_number || merged.id_number,
      birth_date: res.birth_date || merged.birth_date,
      gender: res.gender !== 'belirtilmedi' ? res.gender : merged.gender,
      nationality: res.nationality && res.nationality !== 'TÜRKİYE' ? res.nationality : (merged.nationality || res.nationality),
      id_document_path: merged.id_document_path || res.id_document_path,
    };
  }
  return merged;
}
