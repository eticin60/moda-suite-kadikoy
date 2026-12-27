import React, { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

// Odaya / Arka Bahçe'ye işlenen ekstralar: kalem kalem (ürün, adet, birim fiyat, açıklama), düzenlenebilir.
// Kayıtlar public.reservation_extras tablosunda. DB tetiği her ekleme/düzenleme/silmede
// reservations.folio_extras_total'a (tahsil edilmemiş ekstra) farkı yansıtır; burada ayrıca toplam yazılmaz.
// PIN portalı (resepsiyon) için tüm işlemler portal_perform_action üzerinden gider (extra_list/add_extra/extra_update/extra_delete).

export const EXTRA_CATEGORIES = [
  { value: 'oda_ekstra', label: '🛎️ Oda Ekstra' },
  { value: 'bahce', label: '🌿 Arka Bahçe' },
  { value: 'minibar', label: '🧊 Minibar' },
  { value: 'hizmet', label: '🧺 Hizmet' },
  { value: 'diger', label: '📦 Diğer' },
];
const catLabel = (v) => EXTRA_CATEGORIES.find((c) => c.value === v)?.label || v;

const QUICK_ITEMS = [
  { name: 'Kahvaltı', price: 400 },
  { name: 'Çay', price: 50 },
  { name: 'Kahve', price: 100 },
  { name: 'Soda', price: 45 },
];

const TR_NUM = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }); // her çağrıda yeniden kurulması yazarken yavaşlatıyordu
const money = (n) => `₺${TR_NUM.format(Number(n || 0))}`;
const emptyForm = { item_name: '', quantity: '1', unit_price: '', description: '', category: 'oda_ekstra' };

export default function RoomExtrasPanel({
  reservation,
  roomNumber,
  isPortal,
  portalExec,
  recordStaffAction,
  setStatusMsg,
  setConfirmAction,
  onChanged,
}) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editId, setEditId] = useState(null);
  const [editForm, setEditForm] = useState(emptyForm);
  // Arka Bahçe menüsü (QR menü ile aynı liste): fiyat menüden gelir, menüde değişince burada da değişir.
  const [menu, setMenu] = useState([]);
  useEffect(() => {
    let alive = true;
    supabase.from('cafe_menu_items').select('id,name,price,category').eq('active', true).order('category').order('name')
      .then(({ data }) => { if (alive && Array.isArray(data)) setMenu(data); });
    return () => { alive = false; };
  }, []);
  const resId = reservation?.id;
  // portalExec / setStatusMsg her render'da yeniden oluşuyor; listeyi sonsuz döngüde yüklememek için ref'te tut.
  const fnRef = useRef({ portalExec, setStatusMsg });
  fnRef.current = { portalExec, setStatusMsg };

  const loadItems = useCallback(async () => {
    if (!resId) return;
    const { portalExec: pExec, setStatusMsg: say } = fnRef.current;
    if (isPortal) {
      const res = await pExec('extra_list', { reservation_id: resId });
      if (res?.error) { say(`Ekstra listesi alınamadı: ${res.error.message}`); setLoading(false); return; }
      setItems(Array.isArray(res?.data?.items) ? res.data.items : []);
    } else {
      const { data, error } = await supabase.from('reservation_extras').select('*').eq('reservation_id', resId).order('created_at');
      if (error) { say(`Ekstra listesi alınamadı: ${error.message}`); setLoading(false); return; }
      setItems(data || []);
    }
    setLoading(false);
  }, [resId, isPortal]);

  // Başka cihazdan eklenen kalemler de görünsün: oda toplamı değişince listeyi yenile.
  useEffect(() => { setLoading(true); setEditId(null); }, [resId]);
  useEffect(() => { loadItems(); }, [loadItems, reservation?.folio_extras_total]);

  const afterChange = async (msg) => {
    if (msg) setStatusMsg(msg);
    await loadItems();
    onChanged?.();
  };

  const addItem = async ({ item_name, quantity, unit_price, description, category }) => {
    const name = String(item_name || '').trim();
    const qty = Number(quantity) || 0;
    const price = Number(unit_price);
    if (!name) { setStatusMsg('Ürün adını yazın.'); return false; }
    if (qty <= 0) { setStatusMsg('Adet 0’dan büyük olmalı.'); return false; }
    if (!(price >= 0) || unit_price === '' || unit_price == null) { setStatusMsg('Birim fiyatı yazın.'); return false; }
    if (busy) return false;
    setBusy(true);
    try {
      // Aynı ürün + aynı fiyat + aynı kategori zaten varsa (ve açıklama yoksa) yeni satır açma, adedi artır.
      const same = !description && items.find((it) => it.item_name.toLowerCase() === name.toLowerCase()
        && Number(it.unit_price) === price && it.category === category && !it.description);
      if (same) {
        const ok = await updateItem(same.id, { item_name: same.item_name, quantity: Number(same.quantity) + qty, unit_price: price }, true);
        if (!ok) return false;
        await afterChange(`Oda ${roomNumber}: ${name} adedi ${Number(same.quantity) + qty} oldu.`);
        return true;
      }
      const payload = { reservation_id: resId, item_name: name, quantity: qty, unit_price: price, description: description?.trim() || '', category };
      if (isPortal) {
        const res = await portalExec('add_extra', payload);
        if (res?.error) { setStatusMsg(`Ekstra eklenemedi: ${res.error.message}`); return false; }
      } else {
        const { error } = await supabase.from('reservation_extras').insert({ ...payload, description: payload.description || null });
        if (error) { setStatusMsg(`Ekstra eklenemedi: ${error.message}`); return false; }
        await recordStaffAction('ODA_EKSTRA', reservation.reservation_code, `${qty} × ${name} (${money(price)})${category === 'bahce' ? ' • Arka Bahçe' : ''}`);
      }
      await afterChange(`Oda ${roomNumber}: ${qty} × ${name} = ${money(qty * price)} eklendi.`);
      return true;
    } finally {
      setBusy(false);
    }
  };

  // silent=true: çağıran mesajı ve yenilemeyi kendisi yapar
  async function updateItem(id, patch, silent = false) {
    if (isPortal) {
      const res = await portalExec('extra_update', { id, ...patch });
      if (res?.error) { setStatusMsg(`Ekstra güncellenemedi: ${res.error.message}`); return false; }
    } else {
      const { error } = await supabase.from('reservation_extras').update(patch).eq('id', id);
      if (error) { setStatusMsg(`Ekstra güncellenemedi: ${error.message}`); return false; }
      await recordStaffAction('EKSTRA_DUZENLE', reservation.reservation_code, `${patch.item_name || 'Kalem'}: ${patch.quantity ?? ''} × ${patch.unit_price != null ? money(patch.unit_price) : ''}`.trim());
    }
    if (!silent) await afterChange('Ekstra kalemi güncellendi.');
    return true;
  }

  const saveEdit = async () => {
    const name = String(editForm.item_name || '').trim();
    const qty = Number(editForm.quantity) || 0;
    const price = Number(editForm.unit_price);
    if (!name || qty <= 0 || !(price >= 0) || editForm.unit_price === '') { setStatusMsg('Ürün adı, adet ve birim fiyat dolu olmalı.'); return; }
    setBusy(true);
    try {
      const ok = await updateItem(editId, { item_name: name, quantity: qty, unit_price: price, description: editForm.description?.trim() || '', category: editForm.category });
      if (ok) setEditId(null);
    } finally {
      setBusy(false);
    }
  };

  const deleteItem = (it) => {
    setConfirmAction({
      title: `Ekstra Sil — Oda ${roomNumber}`,
      message: `"${Number(it.quantity)} × ${it.item_name}" (${money(it.line_total)}) silinsin mi? Tutar odanın ekstra hesabından düşülür.`,
      confirmLabel: 'Evet, Sil',
      tone: 'rose',
      onConfirm: async () => {
        if (isPortal) {
          const res = await portalExec('extra_delete', { id: it.id });
          if (res?.error) { setStatusMsg(`Ekstra silinemedi: ${res.error.message}`); return; }
        } else {
          const { error } = await supabase.from('reservation_extras').delete().eq('id', it.id);
          if (error) { setStatusMsg(`Ekstra silinemedi: ${error.message}`); return; }
          await recordStaffAction('EKSTRA_SIL', reservation.reservation_code, `${Number(it.quantity)} × ${it.item_name} (${money(it.line_total)})`);
        }
        await afterChange(`${it.item_name} silindi.`);
      },
    });
  };

  const itemsTotal = items.reduce((s, it) => s + Number(it.line_total || 0), 0);
  // folio_extras_total = odaya işlenen ekstraların toplamı (tahsilat paid_amount'a yazılır).
  // Gerçek kalan borç remaining_balance'tır (oda + ekstra − ödenen).
  const outstanding = Number(reservation?.folio_extras_total || 0);
  const remainingDebt = Math.max(0, Number(reservation?.remaining_balance || 0));
  // Kalem sistemi öncesi eklenen ya da QR/mutfak siparişinden gelen tutarlar (kalemi yok)
  const legacy = Math.max(0, Number((outstanding - itemsTotal).toFixed(2)));
  const formTotal = (Number(form.quantity) || 0) * (Number(form.unit_price) || 0);
  const inputCls = 'min-w-0 rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white';

  return (
    <div className="min-w-0 rounded-2xl bg-white/[0.06] border border-amber-400/25 p-3 sm:p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-bold text-amber-300">🧾 Oda / Arka Bahçe Harcamaları</div>
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/30 text-amber-200 font-bold" title="Odaya işlenen ekstraların toplamı">
            Ekstra toplamı: {money(outstanding)}
          </span>
          <span className={`px-2 py-0.5 rounded border font-bold ${remainingDebt > 0 ? 'bg-rose-500/15 border-rose-400/30 text-rose-200' : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'}`} title="Oda + ekstra − ödenen">
            {remainingDebt > 0 ? `Kalan borç: ${money(remainingDebt)}` : 'Borç yok'}
          </span>
          {outstanding > 0 && (
            <button
              type="button"
              onClick={() => setConfirmAction({
                title: `Ekstra Toplamını Sıfırla — Oda ${roomNumber}`,
                message: `${money(outstanding)} ekstra toplamı 0₺ yapılsın mı? Kalemler listede kalır ama misafirden istenmez (ör. ikram edildi). DİKKAT: Ekstra zaten tahsil edildiyse SIFIRLAMAYIN — ödeme "Tahsilat" ile alınır, sıfırlarsanız kayıt fazla ödenmiş görünür.`,
                confirmLabel: 'Evet, 0₺ Yap',
                tone: 'rose',
                onConfirm: async () => {
                  const pRes = await portalExec('update_res_details', { reservation_id: resId, folio_extras_total: 0 });
                  if (pRes?.error) { setStatusMsg(`Sıfırlanamadı: ${pRes.error.message}`); return; }
                  if (!pRes) {
                    const { error } = await supabase.from('reservations').update({ folio_extras_total: 0 }).eq('id', resId);
                    if (error) { setStatusMsg(`Sıfırlanamadı: ${error.message}`); return; }
                    await recordStaffAction('EKSTRA_SIFIRLA', reservation.reservation_code, `${money(outstanding)} → 0₺`);
                  }
                  setStatusMsg(`Oda ${roomNumber} ekstra borcu 0₺ yapıldı.`);
                  onChanged?.();
                },
              })}
              className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 font-bold"
              title="Ödenecek ekstrayı sıfırla"
            >
              🗑️ 0₺
            </button>
          )}
        </div>
      </div>

      {/* Hızlı ekle */}
      <div className="space-y-1">
        {[{ cat: 'oda_ekstra', title: '🛎️ Odaya hızlı ekle', cls: 'bg-amber-400/15 hover:bg-amber-400/25 border-amber-400/30 text-amber-200' },
          { cat: 'bahce', title: '🌿 Arka Bahçe → odaya', cls: 'bg-emerald-500/15 hover:bg-emerald-500/30 border-emerald-400/30 text-emerald-200' }].map((row) => (
          <div key={row.cat} className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold text-gray-300 w-full sm:w-auto">{row.title}:</span>
            {QUICK_ITEMS.map((q) => (
              <button
                key={`${row.cat}-${q.name}`}
                type="button"
                disabled={busy}
                onClick={() => addItem({ item_name: q.name, quantity: 1, unit_price: q.price, description: '', category: row.cat })}
                className={`px-2 py-1 rounded-lg border font-semibold text-[11px] disabled:opacity-50 ${row.cls}`}
              >
                +{money(q.price)} {q.name}
              </button>
            ))}
          </div>
        ))}
      </div>

      {/* Kalem listesi */}
      <div className="rounded-xl border border-white/10 overflow-hidden">
        {loading ? (
          <div className="px-3 py-2 text-[11px] text-gray-400">Yükleniyor…</div>
        ) : items.length === 0 && legacy === 0 ? (
          <div className="px-3 py-2 text-[11px] text-gray-400">Henüz harcama yok. Hızlı ekle düğmeleri veya aşağıdaki form ile ekleyin.</div>
        ) : (
          <ul className="divide-y divide-white/10">
            {items.map((it) => (
              <li key={it.id} className="px-2.5 py-2 text-[11px]">
                {editId === it.id ? (
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5">
                    <input aria-label="Ürün adı" className={`${inputCls} col-span-2`} value={editForm.item_name} onChange={(e) => setEditForm({ ...editForm, item_name: e.target.value })} placeholder="Ürün adı" />
                    <input aria-label="Adet" type="number" step="1" min="1" className={inputCls} value={editForm.quantity} onChange={(e) => setEditForm({ ...editForm, quantity: e.target.value })} placeholder="Adet" />
                    <input aria-label="Birim fiyat" type="number" step="0.01" min="0" className={inputCls} value={editForm.unit_price} onChange={(e) => setEditForm({ ...editForm, unit_price: e.target.value })} placeholder="Birim ₺" />
                    <select aria-label="Kategori" className={`${inputCls} bg-[#101c36] col-span-2`} value={editForm.category} onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}>
                      {EXTRA_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                    <input aria-label="Açıklama" className={`${inputCls} col-span-2 sm:col-span-4`} value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} placeholder="Açıklama (isteğe bağlı)" />
                    <button type="button" disabled={busy} onClick={saveEdit} className="px-2 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-bold disabled:opacity-50">Kaydet</button>
                    <button type="button" onClick={() => setEditId(null)} className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold">Vazgeç</button>
                  </div>
                ) : (
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-white font-semibold truncate">
                        {Number(it.quantity)} × {it.item_name}
                        <span className="ml-1.5 text-[10px] text-gray-400 font-normal">{catLabel(it.category)}</span>
                      </div>
                      <div className="text-[10px] text-gray-400 truncate">
                        {money(it.unit_price)} / adet
                        {it.description ? ` • ${it.description}` : ''}
                        {it.created_by ? ` • ${it.created_by}` : ''}
                        {` • ${new Date(it.created_at).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`}
                      </div>
                    </div>
                    <div className="shrink-0 font-bold text-amber-200">{money(it.line_total)}</div>
                    <button
                      type="button"
                      onClick={() => { setEditId(it.id); setEditForm({ item_name: it.item_name, quantity: String(Number(it.quantity)), unit_price: String(Number(it.unit_price)), description: it.description || '', category: it.category }); }}
                      className="shrink-0 px-1.5 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 font-bold"
                      title="Kalemi düzenle"
                      aria-label={`${it.item_name} düzenle`}
                    >
                      ✏️
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteItem(it)}
                      className="shrink-0 px-1.5 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 font-bold"
                      title="Kalemi sil"
                      aria-label={`${it.item_name} sil`}
                    >
                      🗑️
                    </button>
                  </div>
                )}
              </li>
            ))}
            {legacy > 0 && (
              <li className="px-2.5 py-2 text-[11px] flex items-center gap-2">
                <div className="min-w-0 flex-1 text-gray-300">
                  Kalemsiz ekstra
                  <div className="text-[10px] text-gray-500">Kalem sisteminden önce eklenen veya QR/mutfak siparişinden gelen tutar</div>
                </div>
                <div className="shrink-0 font-bold text-amber-200">{money(legacy)}</div>
              </li>
            )}
          </ul>
        )}
        {items.length > 0 && (
          <div className="px-2.5 py-1.5 bg-black/25 flex justify-between text-[11px] font-bold">
            <span className="text-gray-300">Kalemler toplamı ({items.length})</span>
            <span className="text-amber-200">{money(itemsTotal)}</span>
          </div>
        )}
      </div>

      {menu.length > 0 && (
        <select
          aria-label="Arka Bahçe menüsünden ürün seç"
          value=""
          onChange={(e) => {
            const m = menu.find((x) => x.id === e.target.value);
            if (m) setForm({ ...form, item_name: m.name, unit_price: String(Number(m.price)), category: 'bahce', quantity: form.quantity || '1' });
          }}
          className={`w-full ${inputCls} bg-[#101c36] text-emerald-200`}
        >
          <option value="">🌿 Arka Bahçe menüsünden seç (fiyat otomatik gelir)…</option>
          {Object.entries(menu.reduce((acc, m) => { (acc[m.category || 'Diğer'] ||= []).push(m); return acc; }, {})).map(([cat, list]) => (
            <optgroup key={cat} label={cat}>
              {list.map((m) => <option key={m.id} value={m.id}>{m.name} — {money(m.price)}</option>)}
            </optgroup>
          ))}
        </select>
      )}

      {/* Yeni kalem */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await addItem(form);
          if (ok) setForm((f) => ({ ...emptyForm, category: f.category }));
        }}
        className="grid grid-cols-2 sm:grid-cols-6 gap-1.5"
      >
        <input aria-label="Ürün adı" className={`${inputCls} col-span-2`} value={form.item_name} onChange={(e) => setForm({ ...form, item_name: e.target.value })} placeholder="Ürün adı (ör. Şarap)" />
        <input aria-label="Adet" type="number" step="1" min="1" className={inputCls} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} placeholder="Adet" />
        <input aria-label="Birim fiyat" type="number" step="0.01" min="0" className={inputCls} value={form.unit_price} onChange={(e) => setForm({ ...form, unit_price: e.target.value })} placeholder="Birim ₺" />
        <select aria-label="Kategori" className={`${inputCls} bg-[#101c36] col-span-2`} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
          {EXTRA_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        <input aria-label="Açıklama" className={`${inputCls} col-span-2 sm:col-span-4`} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Açıklama (isteğe bağlı)" />
        <button type="submit" disabled={busy} className="col-span-2 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-bold disabled:opacity-50">
          Ekle{formTotal > 0 ? ` (${money(formTotal)})` : ''}
        </button>
      </form>
    </div>
  );
}
