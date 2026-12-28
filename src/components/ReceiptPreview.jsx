import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

// Dekontu panel içinde gösterir (resim ya da PDF). Dosyayı misafir yüklediği için türü uzantıdan
// biz belirleriz; listede olmayan tür (ör. html, svg) panelin içinde hiç açılmaz.
const TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const isPhone = () => typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

export default function ReceiptPreview({ path, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const [state, setState] = useState({ loading: false, blobUrl: '', link: '', error: '' });
  const type = TYPES[String(path || '').split('.').pop().toLowerCase()];
  const isPdf = type === 'application/pdf';
  // Telefon tarayıcıları PDF'i sayfa içinde göstermez; orada yalnızca büyük "aç" düğmesi çıkar.
  const inline = Boolean(type) && !(isPdf && isPhone());

  useEffect(() => {
    if (!open || !path) return undefined;
    let alive = true;
    let made = '';
    setState({ loading: true, blobUrl: '', link: '', error: '' });
    (async () => {
      const bucket = supabase.storage.from('payment_receipts');
      const [signed, file] = await Promise.all([bucket.createSignedUrl(path, 3600), inline ? bucket.download(path) : null]);
      if (!alive) return;
      if (file?.data) made = URL.createObjectURL(new Blob([file.data], { type }));
      const link = signed.data?.signedUrl || '';
      setState({ loading: false, blobUrl: made, link, error: made || link ? '' : 'Dekont açılamadı. Sayfayı yenileyip tekrar deneyin.' });
    })().catch(() => { if (alive) setState({ loading: false, blobUrl: '', link: '', error: 'Dekont açılamadı. Bağlantınızı kontrol edin.' }); });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [open, path, inline, type]);

  if (!path) return <div className="text-gray-500">Dekont dosyası yok.</div>;
  return (
    <div className="space-y-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold">
        {open ? 'Önizlemeyi kapat' : 'Dekontu önizle'}
      </button>
      {open && (
        <div className="rounded-xl bg-black/30 border border-white/10 p-2 space-y-2">
          {state.loading && <div className="text-gray-400">Dekont yükleniyor…</div>}
          {state.error && <div className="text-rose-300">{state.error}</div>}
          {state.blobUrl && (isPdf
            ? <iframe title="Dekont önizleme" src={state.blobUrl} className="w-full h-[420px] rounded-lg bg-white" />
            : <img alt="Misafirin yüklediği dekont" src={state.blobUrl} className="w-full max-h-[420px] object-contain rounded-lg bg-white/5" />)}
          {state.link && (
            <a href={state.link} target="_blank" rel="noopener noreferrer" className="block text-center px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold">
              {state.blobUrl ? 'Büyük aç' : 'Dekontu aç'}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
