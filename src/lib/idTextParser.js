// Parse a pasted ID-document summary ("Belge Türü: … T.C. Kimlik No: … Adı: … Soyadı: …")
// into guest-form fields. Works whether the fields are on separate lines or run together on one line.
// A text holding several documents (e.g. a T.C. ID card and a passport) is split into one result per document.

const LABELS = [
  ['doc_kind', 'Belge Türü'],
  ['tc', 'T\\.?C\\.? Kimlik No'],
  ['doc_no', 'Belge No'],
  ['passport_no', 'Pasaport No'],
  ['serial', 'Seri No'],
  ['last_name', 'Soyadı'],
  ['first_name', '(?<!Soy)Adı'],
  ['nationality', 'Uyruk'],
  ['birth_date', 'Doğum Tarihi'],
  ['birth_place', 'Doğum Yeri'],
  ['gender', 'Cinsiyet'],
  ['expiry', '(?:Son )?Geçerlilik Tarihi'],
  ['issue', 'Veriliş Tarihi'],
  ['authority', 'Veren Makam'],
];

// Invisible characters that come with copy-paste (zero-width space etc.)
const INVISIBLE_RX = /[​-‍⁠﻿]/g;

const trUpper = (s) => String(s || '').replace(/i/g, 'İ').replace(/ı/g, 'I').toUpperCase();
const clean = (s) => String(s || '').replace(INVISIBLE_RX, '').replace(/\s+/g, ' ').trim();

function toIsoDate(s) {
  const m = String(s || '').match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

// Split a text into documents at each "Belge Türü:" label. A title line just above the label
// (e.g. "Pasaport (Amerika Birleşik Devletleri)") belongs to that document.
export function splitIdDocuments(text) {
  const src = String(text || '').replace(INVISIBLE_RX, '').replace(/\r/g, '');
  const starts = [];
  const re = /Belge Türü\s*:/gi;
  let m;
  while ((m = re.exec(src))) {
    const lineStart = src.lastIndexOf('\n', m.index - 1) + 1;
    const prevStart = lineStart > 0 ? src.lastIndexOf('\n', lineStart - 2) + 1 : 0;
    const prevLine = lineStart > 0 ? src.slice(prevStart, lineStart - 1) : '';
    starts.push(prevLine.trim() && !prevLine.includes(':') ? prevStart : lineStart);
  }
  if (starts.length <= 1) return [src];
  starts[0] = 0;
  return starts.map((st, i) => src.slice(st, i + 1 < starts.length ? starts[i + 1] : src.length));
}

function parseOneIdText(text) {
  const src = String(text || '').replace(INVISIBLE_RX, '').replace(/\r/g, ' ');
  // Labels may be glued to the previous value ("…307DAdı: …"); "Adı" is guarded against "Soyadı".
  const re = new RegExp(`()(${LABELS.map(([, l]) => l).join('|')})\\s*:`, 'g');
  const hits = [];
  let m;
  while ((m = re.exec(src))) {
    const label = m[2];
    const key = LABELS.find(([, l]) => new RegExp(`^${l.replace('(?<!Soy)', '')}$`, 'i').test(label))?.[0];
    if (key) hits.push({ key, start: m.index + m[1].length, valueStart: re.lastIndex });
  }
  const raw = {};
  hits.forEach((h, i) => {
    const end = i + 1 < hits.length ? hits[i + 1].start : src.length;
    // cut a trailing "2. Kimlik Kartı (…)" style heading that belongs to the next document
    const v = src.slice(h.valueStart, end).replace(/\s+\d+\.\s*(Kimlik Kartı|Pasaport|Sürücü Belgesi)[^:]*$/i, '');
    if (!(h.key in raw)) raw[h.key] = clean(v);
  });
  if (!hits.length) return null;

  const kind = (raw.doc_kind || '').toLowerCase();
  const isTc = !!raw.tc || /t\.?c\.? kimlik/i.test(kind);
  const isLicense = /sürücü|ehliyet|patente|driving/i.test(kind);
  // "Amerika Birleşik Devletleri (USA / UNITED STATES OF AMERICA)" -> name + ISO3 code
  const natParen = (raw.nationality || '').match(/\(([^)]*)\)/);
  const iso3 = ((natParen?.[1] || '').match(/\b([A-Z]{3})\b/) || [])[1] || '';
  let nationality = (raw.nationality || '').replace(/\(.*$/, '').trim();
  if (/türkiye/i.test(nationality)) nationality = 'TÜRKİYE';
  const g = (raw.gender || '').toLowerCase();
  return {
    first_name: trUpper(raw.first_name || '').trim(),
    last_name: trUpper(raw.last_name || '').trim(),
    id_type: isTc ? 'TC_KIMLIK' : isLicense ? 'EHLIYET' : 'PASAPORT',
    id_number: (raw.tc || raw.passport_no || raw.doc_no || '').replace(/\s+/g, '').toUpperCase(),
    doc_serial: (raw.serial || '').replace(/\s+/g, '').toUpperCase(),
    nationality: trUpper(nationality) || (isTc ? 'TÜRKİYE' : ''),
    birth_date: toIsoDate(raw.birth_date),
    birth_place: (raw.birth_place || '').trim(),
    gender: /kad[ıi]n|\bk\b|female|\bf\b/.test(g) ? 'kadin' : /erkek|\be\b|male|\bm\b/.test(g) ? 'erkek' : 'belirtilmedi',
    doc_expiry: toIsoDate(raw.expiry),
    doc_issue_date: toIsoDate(raw.issue),
    doc_authority: (raw.authority || '').trim(),
    country_code: isTc ? 'TUR' : iso3,
  };
}

// Every document in the text, one guest each.
export function parseIdTexts(text) {
  return splitIdDocuments(text).map(parseOneIdText).filter(Boolean);
}

// Backward compatible: the first document only.
export function parseIdText(text) {
  return parseIdTexts(text)[0] || null;
}
