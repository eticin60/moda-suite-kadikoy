// Resmi Emniyet KBS Ülke Kodları (1 - 244)
const KBS_COUNTRIES = [
  [1, 'TÜRKİYE', 'TR,TC,TUR,TURKEY,TURKIYE'],
  [2, 'KUZEY KIBRIS TURK CUMHURİYETİ', 'KKTC,TRNC,CYPRUS NORTH'],
  [3, 'AFGHANISTAN', 'AFG,AFGANİSTAN'],
  [4, 'ALBANIA', 'ALB,ARNAVUTLUK'],
  [5, 'ALGERIA', 'DZA,CEZAYİR'],
  [15, 'AUSTRALIA', 'AUS,AVUSTRALYA'],
  [16, 'AUSTRIA', 'AUT,AVUSTURYA,OSTERREICH,ÖSTERREICH'],
  [17, 'AZERBAIJAN', 'AZE,AZERBAYCAN'],
  [19, 'BAHRAIN', 'BHR,BAHREYN'],
  [22, 'BELARUS', 'BLR,BEYAZ RUSYA'],
  [23, 'BELGIUM', 'BEL,BELÇİKA'],
  [29, 'BOSNIA AND HERZEGOVINA', 'BIH,BOSNA'],
  [32, 'BRAZIL', 'BRA,BREZİLYA'],
  [35, 'BULGARIA', 'BGR,BULGARİSTAN'],
  [40, 'CANADA', 'CAN,KANADA'],
  [46, 'CHINA', 'CHN,ÇİN'],
  [56, 'CROATIA', 'HRV,HIRVATİSTAN'],
  [59, 'CZECH REPUBLIC', 'CZE,ÇEKYA'],
  [60, 'DENMARK', 'DNK,DANİMARKA'],
  [65, 'EGYPT', 'EGY,MISIR'],
  [74, 'FINLAND', 'FIN,FİNLANDİYA'],
  [75, 'FRANCE', 'FRA,FRANSA'],
  [81, 'GEORGIA', 'GEO,GÜRCİSTAN'],
  [82, 'GERMANY', 'DEU,D,ALMANYA,DEUTSCHLAND,DEUTSCH,ALMAN'],
  [85, 'GREECE', 'GRC,YUNANİSTAN'],
  [99, 'HUNGARY', 'HUN,MACARİSTAN'],
  [101, 'INDIA', 'IND,HİNDİSTAN'],
  [102, 'INDONESIA', 'IDN,ENDONEZYA'],
  [103, 'IRAN', 'IRN,İRAN'],
  [104, 'IRAQ', 'IRQ,IRAK'],
  [105, 'IRELAND', 'IRL,İRLANDA'],
  [106, 'ISRAEL', 'ISR,İSRAİL'],
  [107, 'ITALY', 'ITA,İTALYA'],
  [109, 'JAPAN', 'JPN,JAPONYA'],
  [111, 'JORDAN', 'JOR,ÜRDÜN'],
  [112, 'KAZAKHSTAN', 'KAZ,KAZAKİSTAN'],
  [116, 'KOREA (REPUBLIC OF)', 'KOR,GÜNEY KORE'],
  [117, 'KUWAIT', 'KWT,KUVEYT'],
  [118, 'KYRGYZSTAN', 'KGZ,KIRGIZİSTAN'],
  [121, 'LEBANON', 'LBN,LÜBNAN'],
  [124, 'LIBYA', 'LBY,LİBYA'],
  [129, 'MACEDONIA', 'MKD,MAKEDONYA'],
  [132, 'MALAYSIA', 'MYS,MALEZYA'],
  [139, 'MAURITIUS', 'MUS'],
  [141, 'MEXICO', 'MEX,MEKSİKA'],
  [143, 'MOLDOVA', 'MDA'],
  [147, 'MOROCCO', 'MAR,FAS'],
  [153, 'NETHERLANDS', 'NLD,HOLLANDA'],
  [156, 'NEW ZEALAND', 'NZL,YENİ ZELANDA'],
  [163, 'NORWAY', 'NOR,NORVEÇ'],
  [164, 'OMAN', 'OMN,UMMAN'],
  [165, 'PAKISTAN', 'PAK,PAKİSTAN'],
  [167, 'PALESTINIAN TERRITORIES', 'PSE,FİLİSTİN'],
  [174, 'POLAND', 'POL,POLONYA'],
  [175, 'PORTUGAL', 'PRT,PORTEKİZ'],
  [177, 'QATAR', 'QAT,KATAR'],
  [179, 'ROMANIA', 'ROU,ROMANYA'],
  [180, 'RUSSIAN FEDERATION', 'RUS,RUSSIA,RUSYA'],
  [190, 'SAUDI ARABIA', 'SAU,SA,SUUDİ ARABİSTAN,SUUDI'],
  [192, 'SERBIA AND MONTENEGRO', 'SRB,SIRBİSTAN'],
  [195, 'SINGAPORE', 'SGP,SİNGAPUR'],
  [203, 'SPAIN', 'ESP,İSPANYA'],
  [209, 'SWEDEN', 'SWE,İSVEÇ'],
  [210, 'SWITZERLAND', 'CHE,İSVİÇRE'],
  [211, 'SYRIAN ARAB REPUBLIC', 'SYR,SURİYE'],
  [215, 'THAILAND', 'THA,TAYLAND'],
  [221, 'TUNISIA', 'TUN,TUNUS'],
  [222, 'TURKMENISTAN', 'TKM,TÜRKMENİSTAN'],
  [226, 'UKRAINE', 'UKR,UKRAYNA'],
  [227, 'UNITED ARAB EMIRATES', 'ARE,UAE,AE,BAE'],
  [228, 'UNITED KINGDOM', 'GBR,UK,GB,İNGİLTERE,ENGLAND'],
  [229, 'UNITED STATES', 'USA,US,ABD,AMERICA'],
  [232, 'UZBEKISTAN', 'UZB,ÖZBEKİSTAN'],
  [241, 'YEMEN', 'YEM'],
  [244, 'KOSOVA CUMHURİYETİ', 'RKS,XKX,KOSOVA,KOSOVO'],
];

export function getKbsCountryCode(rawNat = '') {
  const raw = String(rawNat || '').trim();
  const normTr = raw.toLocaleUpperCase('tr-TR');
  const normEn = raw.toUpperCase();
  if (!normTr) return 1;
  if (/^\d+$/.test(normTr)) return Number(normTr);
  const tokensTr = normTr.split(/[^A-ZÇĞİÖŞÜ0-9]+/).filter(Boolean);
  const tokensEn = normEn.split(/[^A-Z0-9]+/).filter(Boolean);
  for (const [code, name, aliases] of KBS_COUNTRIES) {
    if (normTr === name || normEn === name || normTr.includes(name) || normEn.includes(name)) return code;
    const aliasList = aliases.split(',').map((a) => a.trim()).filter(Boolean);
    for (const a of aliasList) {
      if (normTr === a || normEn === a || tokensTr.includes(a) || tokensEn.includes(a)) return code;
      if (a.length >= 4 && (normTr.includes(a) || normEn.includes(a))) return code;
    }
  }
  return 1;
}
