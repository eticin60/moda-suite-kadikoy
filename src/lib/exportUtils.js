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
  const nowStr = new Date().toLocaleString('tr-TR');
  const logoUrl = `${window.location.origin}/assets/main-logo.png`;
  const safeFile = title.toLowerCase().replace(/[^a-z0-9çğıöşü]+/gi, '-').replace(/^-|-$/g, '');
  const isMobileOrPwa =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator?.standalone === true ||
    /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');

  const styles = `
    @page { size: A4; margin: 5mm; }
    .ms-sheet * { box-sizing: border-box; }
    .ms-sheet { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111; width: 100%; margin: 0; background: #fff; padding: 14px 16px; border: 1px solid #e5e7eb; font-size: 12px; }
    .ms-sheet .hdr { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; border-bottom: 2px solid #065f46; padding-bottom: 12px; margin-bottom: 16px; gap: 14px; }
    .ms-sheet .brand { display: flex; align-items: center; gap: 12px; }
    .ms-sheet .brand img { width: 54px; height: 54px; border-radius: 12px; object-fit: cover; border: 2px solid #059669; }
    .ms-sheet .brand h1 { margin: 0; font-size: 18px; color: #065f46; letter-spacing: 0.3px; }
    .ms-sheet .brand .sub { margin: 2px 0 0; color: #6b7280; font-size: 10px; }
    .ms-sheet .brand .doc-title { margin: 4px 0 0; font-size: 13px; font-weight: 700; color: #111; }
    .ms-sheet .meta { text-align: right; font-size: 11px; color: #4b5563; }
    .ms-sheet table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    .ms-sheet th, .ms-sheet td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; vertical-align: top; word-break: break-word; overflow-wrap: anywhere; }
    .ms-sheet th { background: #ecfdf5; color: #065f46; font-weight: 700; }
    .ms-sheet .box { border: 1px solid #d1d5db; border-radius: 8px; padding: 10px 12px; margin-bottom: 12px; background: #f9fafb; }
    .ms-sheet .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; margin-bottom: 12px; }
    .ms-sheet .stat { border: 1px solid #d1d5db; border-radius: 6px; padding: 8px; background: #fafafa; }
    .ms-sheet .stat span { display: block; font-size: 10px; color: #666; }
    .ms-sheet .stat strong { font-size: 14px; color: #111; }
    .ms-sheet .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-top: 26px; padding-top: 14px; border-top: 1px dashed #9ca3af; }
    .ms-sheet .sig-box { text-align: center; font-size: 11px; color: #374151; }
    .ms-sheet .sig-line { margin-top: 34px; border-top: 1px solid #6b7280; padding-top: 4px; font-weight: 600; }
  `;

  const sheetInnerHtml = `
    <div id="report-sheet" class="ms-sheet">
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
  `;

  const openInlineOverlay = () => {
    document.getElementById('ms-print-overlay')?.remove();
    document.getElementById('ms-print-style')?.remove();

    const styleEl = document.createElement('style');
    styleEl.id = 'ms-print-style';
    styleEl.textContent = `
      ${styles}
      #ms-print-overlay { position: fixed; inset: 0; z-index: 99999; background: #0c1427; overflow-y: auto; padding: 12px; padding-top: max(12px, env(safe-area-inset-top)); padding-bottom: 32px; }
      #ms-print-overlay .ms-toolbar { position: sticky; top: 0; z-index: 10; background: #16274a; border: 1px solid rgba(255,255,255,0.15); border-radius: 14px; padding: 10px 12px; margin-bottom: 12px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); }
      #ms-print-overlay .ms-btn { padding: 9px 14px; border: none; border-radius: 10px; cursor: pointer; font-weight: 700; font-size: 12px; }
      #ms-print-overlay .ms-btn-back { background: #e11d48; color: #fff; }
      #ms-print-overlay .ms-btn-jpg { background: #d97706; color: #fff; }
      #ms-print-overlay .ms-btn-pdf { background: #059669; color: #fff; }
      @media print {
        body > *:not(#ms-print-overlay) { display: none !important; }
        #ms-print-overlay { position: static !important; background: #fff !important; padding: 0 !important; overflow: visible !important; }
        #ms-print-overlay .ms-toolbar { display: none !important; }
        .ms-sheet { border: none !important; padding: 4mm !important; }
      }
    `;
    document.head.appendChild(styleEl);

    const overlay = document.createElement('div');
    overlay.id = 'ms-print-overlay';
    overlay.innerHTML = `
      <div class="ms-toolbar">
        <button type="button" id="ms-print-back" class="ms-btn ms-btn-back">← Panele Dön</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="ms-print-jpg" class="ms-btn ms-btn-jpg">🖼️ JPG</button>
          <button type="button" id="ms-print-pdf" class="ms-btn ms-btn-pdf">🖨️ Yazdır / PDF</button>
        </div>
      </div>
      ${sheetInnerHtml}
    `;
    document.body.appendChild(overlay);

    const closeOverlay = () => {
      overlay.remove();
      styleEl.remove();
    };
    overlay.querySelector('#ms-print-back')?.addEventListener('click', closeOverlay);
    overlay.querySelector('#ms-print-pdf')?.addEventListener('click', () => window.print());
    overlay.querySelector('#ms-print-jpg')?.addEventListener('click', async () => {
      if (!window.html2canvas) {
        await new Promise((resolve) => {
          const s = document.createElement('script');
          s.src = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
          s.onload = resolve;
          s.onerror = resolve;
          document.head.appendChild(s);
        });
      }
      if (!window.html2canvas) {
        alert('JPG oluşturucu yüklenemedi, lütfen Yazdır / PDF seçeneğini kullanın.');
        return;
      }
      const canvas = await window.html2canvas(overlay.querySelector('#report-sheet'), { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
      const a = document.createElement('a');
      a.download = `${safeFile}.jpg`;
      a.href = canvas.toDataURL('image/jpeg', 0.94);
      a.click();
    });
  };

  if (isMobileOrPwa) {
    openInlineOverlay();
    return;
  }

  const w = window.open('', '_blank', 'width=1080,height=820');
  if (!w) {
    openInlineOverlay();
    return;
  }
  w.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — Moda Suites Kadıköy</title>
  <script src="https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js"></script>
  <style>
    ${styles}
    body { margin: 0; padding: 8px; background: #fff; }
    .toolbar { width: 100%; margin: 0 0 10px; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
    .btn { padding: 8px 14px; border: none; border-radius: 8px; cursor: pointer; font-weight: 700; font-size: 12px; }
    .btn-back { background: #e11d48; color: #fff; }
    .btn-pdf { background: #059669; color: #fff; }
    .btn-jpg { background: #d97706; color: #fff; }
    @media print { .no-print { display: none !important; } html, body { width: 100%; background: #fff; padding: 0; margin: 0; } .ms-sheet { width: 100%; border: none; box-shadow: none; padding: 4mm; } }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <button class="btn btn-back" onclick="window.close(); if(!window.closed) history.back();">← Kapat / Geri Dön</button>
    <div style="display:flex;gap:8px;">
      <button class="btn btn-jpg" onclick="downloadJpg()">🖼️ JPG Olarak İndir</button>
      <button class="btn btn-pdf" onclick="window.print()">🖨️ Yazdır / PDF Kaydet</button>
    </div>
  </div>
  ${sheetInnerHtml}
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
