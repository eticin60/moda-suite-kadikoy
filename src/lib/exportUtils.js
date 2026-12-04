export function downloadCsv(filename, headers, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

export function printHtmlReport(title, subtitle, bodyHtml) {
  const w = window.open('', '_blank', 'width=1080,height=820');
  if (!w) return;
  const nowStr = new Date().toLocaleString('tr-TR');
  const logoUrl = `${window.location.origin}/assets/main-logo.jpg`;
  const safeFile = title.toLowerCase().replace(/[^a-z0-9çğıöşü]+/gi, '-').replace(/^-|-$/g, '');
  w.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${title} — Moda Suites Kadıköy</title>
  <script src="https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js"></script>
  <style>
    @page { size: A4; margin: 5mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111; margin: 0; padding: 8px; background: #fff; font-size: 12px; }
    .toolbar { width: 100%; margin: 0 0 10px; display: flex; justify-content: flex-end; gap: 8px; }
    .btn { padding: 8px 14px; border: none; border-radius: 8px; cursor: pointer; font-weight: 700; font-size: 12px; }
    .btn-pdf { background: #059669; color: #fff; }
    .btn-jpg { background: #d97706; color: #fff; }
    .sheet { width: 100%; max-width: none; margin: 0; background: #fff; padding: 14px 16px; border: 1px solid #e5e7eb; }
    .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #065f46; padding-bottom: 12px; margin-bottom: 16px; gap: 14px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand img { width: 54px; height: 54px; border-radius: 12px; object-fit: cover; border: 2px solid #059669; }
    .brand h1 { margin: 0; font-size: 18px; color: #065f46; letter-spacing: 0.3px; }
    .brand .sub { margin: 2px 0 0; color: #6b7280; font-size: 10px; }
    .brand .doc-title { margin: 4px 0 0; font-size: 13px; font-weight: 700; color: #111; }
    .meta { text-align: right; font-size: 11px; color: #4b5563; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #ecfdf5; color: #065f46; font-weight: 700; }
    .box { border: 1px solid #d1d5db; border-radius: 8px; padding: 10px 12px; margin-bottom: 12px; background: #f9fafb; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
    .stat { border: 1px solid #d1d5db; border-radius: 6px; padding: 8px; background: #fafafa; }
    .stat span { display: block; font-size: 10px; color: #666; }
    .stat strong { font-size: 14px; color: #111; }
    .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 26px; padding-top: 14px; border-top: 1px dashed #9ca3af; }
    .sig-box { text-align: center; font-size: 11px; color: #374151; }
    .sig-line { margin-top: 34px; border-top: 1px solid #6b7280; padding-top: 4px; font-weight: 600; }
    @media print { .no-print { display: none !important; } html, body { width: 100%; background: #fff; padding: 0; margin: 0; } .sheet { width: 100%; border: none; box-shadow: none; padding: 4mm; } }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <button class="btn btn-jpg" onclick="downloadJpg()">🖼️ JPG Olarak İndir</button>
    <button class="btn btn-pdf" onclick="window.print()">🖨️ Yazdır / PDF Kaydet</button>
  </div>
  <div id="report-sheet" class="sheet">
    <div class="hdr">
      <div class="brand">
        <img src="${logoUrl}" alt="Moda Suites Kadıköy" crossorigin="anonymous" />
        <div>
          <h1>MODA SUITES KADIKÖY &amp; ARKA BAHÇE</h1>
          <div class="sub">Caferağa Mah. Kadıköy / İstanbul • www.modasuitehotel.com</div>
          <div class="doc-title">${title}${subtitle ? ` — ${subtitle}` : ''}</div>
        </div>
      </div>
      <div class="meta">
        <div><strong>Belge Tarihi:</strong> ${nowStr}</div>
        <div>Resmî İşletme Çıktısı</div>
      </div>
    </div>
    ${bodyHtml}
    <div class="sigs">
      <div class="sig-box"><div class="sig-line">Ön Büro / Resepsiyon İmza</div></div>
      <div class="sig-box"><div class="sig-line">Misafir / İlgili İmza</div></div>
      <div class="sig-box"><div class="sig-line">Yönetim Onay &amp; Kaşe</div></div>
    </div>
  </div>
  <script>
    async function downloadJpg() {
      if (!window.html2canvas) { alert('JPG motoru yükleniyor, lütfen 1 saniye sonra tekrar deneyin.'); return; }
      const canvas = await window.html2canvas(document.getElementById('report-sheet'), { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
      const a = document.createElement('a');
      a.download = '${safeFile}.jpg';
      a.href = canvas.toDataURL('image/jpeg', 0.94);
      a.click();
    }
  </script>
</body>
</html>`);
  w.document.close();
}
