// Kadıköy Moda Suite Hotel & Arka Bahçe — Kayıtlı Resmi Marka, Mail & QR Kart Şablonları

export const MODA_SUITE_BRAND = {
  name: 'Kadıköy Moda Suite Hotel & Arka Bahçe',
  shortName: 'KADIKÖY MODA SUITE HOTEL',
  address: 'Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy / İstanbul',
  website: 'https://www.modasuitehotel.com',
  websiteLabel: 'www.modasuitehotel.com',
  phone: '+90 544 715 82 00',
  whatsapp: '+90 535 020 90 63',
  email: 'iletisim@modasuitehotel.com',
  logoUrl: 'https://www.modasuitehotel.com/assets/logo-badge.png',
  heroPhotoUrl: 'https://www.modasuitehotel.com/assets/69258.jpg',
  ogPreviewUrl: 'https://www.modasuitehotel.com/og-preview.jpg',
  highlightsTr: '1+1 & Jakuzili Teras Süitler • Evcil Hayvan Dostu • Tramvay Kapıda • Arka Bahçe Kafe',
  highlightsEn: '1+1 & Jacuzzi Terrace Suites • Pet-Friendly • Tram at Doorstep • Arka Bahce Cafe',
};

export function buildPatronCelebrationEmailHtml({
  patronName = 'Nurcan Fırıldak Çağlayan',
  code = 'MODA-VIP-PATRON',
  rewardTitle = '%5 Direkt Konaklama İndirimi + Arka Bahçe VIP İkramı',
  rewardUrl = 'https://www.modasuitehotel.com/musteri.html?odul=MODA-VIP-PATRON',
} = {}) {
  const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&color=0c1427&bgcolor=ffffff&data=${encodeURIComponent(rewardUrl)}`;
  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <meta name="color-scheme" content="dark">
</head>
<body style="margin:0;padding:0;background-color:#070d1a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#f5f5f4;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#070d1a" style="background-color:#070d1a;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#0e1930;border:1px solid rgba(251,191,36,0.35);border-radius:26px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.6);">
          <tr>
            <td style="padding:0;background-color:#132140;">
              <img src="${MODA_SUITE_BRAND.heroPhotoUrl}" alt="${MODA_SUITE_BRAND.name}" width="600" style="width:100%;max-width:600px;height:150px;object-fit:cover;display:block;opacity:0.9;" />
            </td>
          </tr>
          <tr>
            <td style="padding:26px 24px 18px;text-align:center;border-bottom:1px solid rgba(255,255,255,0.12);">
              <div style="display:inline-block;background-color:rgba(251,191,36,0.14);border:1px solid rgba(251,191,36,0.65);border-radius:999px;padding:6px 16px;font-size:11px;letter-spacing:2px;color:#fcd34d;font-weight:700;text-transform:uppercase;">✨ YENİ DÖNEM • YAPAY ZEKA KUTLAMA MESAJI</div>
              <div style="margin-top:16px;">
                <img src="${MODA_SUITE_BRAND.logoUrl}" alt="Moda Suite Logo" width="92" height="92" style="border-radius:22px;border:2px solid #fbbf24;background:#0b1426;object-fit:contain;display:inline-block;" />
              </div>
              <h1 style="margin:14px 0 8px;font-size:25px;line-height:1.3;color:#ffffff;font-family:Georgia,serif;">Hoş Geldiniz Sayın Patronumuz,<br/>${patronName}</h1>
              <p style="margin:0;font-size:14px;color:#cbd5e1;line-height:1.65;">${MODA_SUITE_BRAND.name}’yi devraldığınız bu yeni dönemi, otelinizin <strong style="color:#fcd34d;">Yapay Zeka &amp; Dijital Operasyon Sistemi</strong> olarak büyük bir heyecanla kutluyoruz! 🎉</p>
            </td>
          </tr>
          <tr>
            <td style="padding:22px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.14);border-radius:18px;">
                <tr>
                  <td style="padding:18px 20px;font-size:13.5px;line-height:1.7;color:#e2e8f0;">
                    <div style="color:#fbbf24;font-weight:800;font-size:14px;margin-bottom:8px;">🤖 Sisteminiz 7/24 Sizin İçin Çalışıyor:</div>
                    <div>• <strong>Her Gece 00:00 Z-Raporu:</strong> Nakit, POS, Şirket/Şahıs IBAN, Gider, Arka Bahçe ve Doluluk özetiniz otomatik olarak WhatsApp'ınıza gelir.</div>
                    <div>• <strong>Otomatik WhatsApp Misafir Asistanı:</strong> Hoş geldiniz mesajı, check-out ikramları ve VIP QR ödül kartları misafirlere kendiliğinden iletilir.</div>
                    <div>• <strong>Anlık Yönetim &amp; Kasa Takibi:</strong> Tüm odalar, folyolar, rezervasyonlar ve canlı bildirimler cebinizde.</div>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:18px;background-color:rgba(251,191,36,0.08);border:1px solid rgba(251,191,36,0.35);border-radius:18px;">
                <tr>
                  <td style="padding:20px;text-align:center;">
                    <div style="font-size:11px;letter-spacing:2px;color:#fcd34d;font-weight:700;margin-bottom:10px;">PATRON ÖZEL VIP DİJİTAL KARTINIZ</div>
                    <div style="display:inline-block;background-color:#ffffff;padding:10px;border-radius:16px;border:2px solid #fbbf24;">
                      <img src="${qrImgUrl}" alt="${code}" width="150" height="150" style="display:block;border-radius:8px;" />
                    </div>
                    <div style="margin-top:12px;font-size:20px;font-weight:800;color:#fcd34d;font-family:monospace;">${code}</div>
                    <div style="margin-top:6px;font-size:12.5px;color:#a7f3d0;font-weight:700;">✓ ${rewardTitle}</div>
                  </td>
                </tr>
              </table>

              <div style="margin-top:20px;text-align:center;">
                <a href="${MODA_SUITE_BRAND.website}/yonetim.html" style="display:inline-block;background-color:#fbbf24;color:#091020;font-weight:800;font-size:14px;text-decoration:none;padding:13px 24px;border-radius:14px;margin:4px;">🏨 Yönetim Panelini Aç</a>
                <a href="${rewardUrl}" style="display:inline-block;background-color:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.28);color:#ffffff;font-weight:700;font-size:13px;text-decoration:none;padding:12px 20px;border-radius:14px;margin:4px;">🎁 VIP Kartı Görüntüle</a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="background-color:#081020;padding:20px 24px;border-top:1px solid rgba(255,255,255,0.12);text-align:center;font-size:12px;color:#94a3b8;line-height:1.7;">
              <div style="color:#fcd34d;font-family:Georgia,serif;font-weight:700;font-size:14px;">${MODA_SUITE_BRAND.name}</div>
              <div>Yeni döneminizde bol kazançlar, yüksek doluluk ve keyifli başarılar dileriz. ✨</div>
              <div>📍 ${MODA_SUITE_BRAND.address} • 🌐 ${MODA_SUITE_BRAND.websiteLabel}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
