import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

// Dekontu panel içinde gösterir (resim ya da PDF). Dosyayı misafir yüklediği için türü uzantıdan
// biz belirleriz; listede olmayan tür (ör. html, svg) panelin içinde hiç açılmaz.
const TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const MAX_PAGES = 3;

// PDF okuyucu (public/pdfjs) yalnız PDF dekont açılınca iner
let pdfLib = null;
const loadPdf = () => {
  if (!pdfLib) {
    const base = `${window.location.origin}/pdfjs/`;
    pdfLib = import(/* @vite-ignore */ `${base}pdf.min.mjs`).then((m) => { m.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`; return m; });
    pdfLib.catch(() => { pdfLib = null; });
  }
  return pdfLib;
};

// Telefon tarayıcıları PDF'i sayfa içinde açmaz; sayfaları resim gibi çizeriz (her cihazda aynı görünür).
function PdfPages({ data, onFail }) {
  const box = useRef(null);
  const [state, setState] = useState({ busy: true, pages: 0 });
  useEffect(() => {
    let alive = true;
    let task = null;
    (async () => {
      const lib = await loadPdf();
      if (!alive) return;
      task = lib.getDocument({ data: data.slice(0), isEvalSupported: false, enableXfa: false });
      const doc = await task.promise;
      const width = Math.min(1600, Math.max(320, box.current?.clientWidth || 600) * Math.min(3, window.devicePixelRatio || 1));
      for (let n = 1; n <= Math.min(MAX_PAGES, doc.numPages) && alive; n += 1) {
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
        canvas.className = 'block w-full rounded-lg bg-white';
        canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `Misafirin yüklediği dekont, sayfa ${n}`);
        await page.render({ canvas, viewport }).promise;
        if (alive) box.current?.appendChild(canvas);
      }
      if (alive) setState({ busy: false, pages: doc.numPages });
    })().catch(() => { if (alive) onFail(); });
    const host = box.current;
    return () => { alive = false; void task?.destroy?.(); host?.replaceChildren(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  return (
    <>
      <div ref={box} className="max-h-[70vh] space-y-2 overflow-y-auto rounded-lg" />
      {state.busy && <p role="status" className="text-gray-300">Dekont hazırlanıyor…</p>}
      {state.pages > MAX_PAGES && <p className="text-gray-300">Dekont {state.pages} sayfa, ilk {MAX_PAGES} sayfası gösteriliyor.</p>}
    </>
  );
}

export default function ReceiptPreview({ path, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const [state, setState] = useState({ loading: false, blobUrl: '', pdf: null, link: '', error: '' });
  const type = TYPES[String(path || '').split('.').pop().toLowerCase()];

  useEffect(() => {
    if (!open || !path) return undefined;
    let alive = true;
    let made = '';
    const sign = async () => (await supabase.storage.from('payment_receipts').createSignedUrl(path, 300)).data?.signedUrl || '';
    setState({ loading: true, blobUrl: '', pdf: null, link: '', error: '' });
    (async () => {
      const link = await sign();
      // Dosya imzalı bağlantıdan alınır: PIN ile giren resepsiyonun depoya doğrudan erişimi yoktur
      const file = link && type ? await fetch(link).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null) : null;
      if (!alive) return;
      const isPdf = type === 'application/pdf';
      if (file && !isPdf) made = URL.createObjectURL(new Blob([file], { type }));
      setState({ loading: false, blobUrl: made, pdf: file && isPdf ? file : null, link, error: link ? (file ? '' : 'Ön izleme açılamadı, aşağıdaki düğmeyle açın.') : 'Dekont açılamadı. Sayfayı yenileyip tekrar deneyin.' });
    })().catch(() => { if (alive) setState({ loading: false, blobUrl: '', pdf: null, link: '', error: 'Dekont açılamadı. Bağlantınızı kontrol edin.' }); });
    // Bağlantı 5 dakika geçerli; ekran açık kaldıkça yenilenir
    const timer = setInterval(() => { void sign().then((link) => { if (alive && link) setState((s) => ({ ...s, link })); }).catch(() => {}); }, 240000);
    return () => { alive = false; clearInterval(timer); if (made) URL.revokeObjectURL(made); };
  }, [open, path, type]);

  if (!path) return <div className="text-gray-400">Dekont dosyası yok.</div>;
  return (
    <div className="space-y-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="min-h-[44px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold">
        {open ? 'Ön izlemeyi kapat' : 'Dekontu ön izle'}
      </button>
      {open && (
        <div className="rounded-xl bg-black/30 border border-white/10 p-2 space-y-2">
          {state.loading && <div role="status" className="text-gray-300">Dekont yükleniyor…</div>}
          {state.error && <div role="alert" className="text-rose-300">{state.error}</div>}
          {state.pdf && <PdfPages data={state.pdf} onFail={() => setState((s) => ({ ...s, pdf: null, error: 'Ön izleme açılamadı, aşağıdaki düğmeyle açın.' }))} />}
          {state.blobUrl && <img alt="Misafirin yüklediği dekont" src={state.blobUrl} className="w-full max-h-[70vh] object-contain rounded-lg bg-white/5" />}
          {state.link && (
            <a href={state.link} target="_blank" rel="noopener noreferrer" className="block text-center px-3 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold">
              {state.blobUrl || state.pdf ? 'Büyük aç' : 'Dekontu aç'}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
