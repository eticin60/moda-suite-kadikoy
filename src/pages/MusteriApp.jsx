import React, { useEffect, useState } from 'react';
import {
  Coffee,
  BedDouble,
  CreditCard,
  ScanLine,
  Star,
  Calendar,
  ShoppingBag,
  Plus,
  Minus,
  CheckCircle2,
  Wifi,
  Clock,
  Copy,
  Sparkles,
  ExternalLink,
  Users,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const REVIEW_TEMPLATES = {
  tr: [
    'Moda’nın kalbinde saklı bir cennet! Arka Bahçe’nin serpme kahvaltısı ve kahveleri harikaydı, Moda Suite ekibine çok teşekkürler.',
    'Hem Moda Suite’te konakladık hem de Arka Bahçe avlusunda keyif yaptık. Temizlik, konum ve ilgi kusursuzdu!',
  ],
  en: [
    'A hidden botanical courtyard in the heart of Moda, Kadikoy! Loved the Turkish breakfast at Arka Bahce and warm hospitality at Moda Suite.',
  ],
  ru: [
    'Настоящий зеленый дворик в самом сердце Моды (Кадыкёй)! Потрясающий завтрак в Arka Bahce и очень уютные номера в Moda Suites.',
  ],
};

// Basit Pasaport / T.C. Kimlik MRZ 2-3 satır ayrıştırıcı (0 TL tarayıcı içi)
function parseMrzText(raw) {
  const lines = raw
    .toUpperCase()
    .split(/\r?\n/)
    .map((l) => l.replace(/[^A-Z0-9<]/g, '').trim())
    .filter((l) => l.length >= 25);
  if (lines.length < 2) return null;
  const last = lines[lines.length - 1];
  const prev = lines[lines.length - 2];
  let fullName = '';
  if (last.includes('<<')) {
    const [sur, giv] = last.split('<<');
    fullName = `${(giv || '').replace(/</g, ' ').trim()} ${(sur || '').replace(/</g, ' ').trim()}`.trim();
  }
  const idMatch = raw.match(/\b[1-9]\d{10}\b/) || prev.match(/[A-Z0-9]{7,11}/);
  return {
    fullName,
    idNumber: idMatch ? idMatch[0] : '',
  };
}

export default function MusteriApp() {
  const params = new URLSearchParams(window.location.search);
  const urlTable = params.get('masa');
  const urlRoom = params.get('oda');
  const urlCheckin = params.get('checkin');

  const isHotelGuest = Boolean(urlRoom);
  const unitLabel = urlRoom
    ? `Oda ${urlRoom} (Moda Suite • %10 İndirim)`
    : urlTable
    ? `Bahçe Masa ${urlTable.padStart(2, '0')}`
    : 'Arka Bahçe & Moda Suite';

  const [activeTab, setActiveTab] = useState(urlCheckin ? 'checkin' : 'menu');
  const [menuItems, setMenuItems] = useState([]);
  const [selectedCat, setSelectedCat] = useState('Tümü');
  const [cart, setCart] = useState([]);
  const [tipPercent, setTipPercent] = useState(10);
  const [splitPeople, setSplitPeople] = useState(1);
  const [payMethod, setPayMethod] = useState(isHotelGuest ? 'oda_folyo' : 'pos_kart');
  const [orderNotice, setOrderNotice] = useState('');

  // Bahçe Masa & Oda Müsaitlik
  const [checkInDate, setCheckInDate] = useState(new Date().toISOString().slice(0, 10));
  const [checkOutDate, setCheckOutDate] = useState(
    new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  );
  const [availableRooms, setAvailableRooms] = useState([]);
  const [tableForm, setTableForm] = useState({
    guest_name: '',
    phone: '',
    guest_count: 2,
    reserved_date: new Date().toISOString().slice(0, 10),
    reserved_time: '10:30',
    zone_preference: 'Avlu Sedir Köşesi',
  });
  const [tableBookedCode, setTableBookedCode] = useState('');

  // Self Check-in (Browser OCR / MRZ)
  const [checkinForm, setCheckinForm] = useState({
    reservationCode: urlCheckin || '',
    fullName: '',
    idType: 'TC_KIMLIK',
    idNumber: '',
    nationality: 'TR',
    phone: '',
    birthDate: '',
  });
  const [ocrStatus, setOcrStatus] = useState('');
  const [scannedIdFile, setScannedIdFile] = useState(null);
  const [checkinDone, setCheckinDone] = useState(false);
  const [checkinResult, setCheckinResult] = useState(null);
  const [checkinErr, setCheckinErr] = useState('');
  const [guestAmenities, setGuestAmenities] = useState([]);

  const handleCheckinSubmit = async (e) => {
    e.preventDefault();
    setCheckinErr('');
    if (scannedIdFile && window.crypto?.subtle) {
      try {
        const buf = await scannedIdFile.arrayBuffer();
        const key = await window.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt']);
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        const enc = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buf);
        const path = `${(checkinForm.reservationCode || 'walkin').replace(/[^a-zA-Z0-9_-]/g, '')}/${Date.now()}.enc`;
        await supabase.storage.from('id_documents').upload(path, new Blob([iv, new Uint8Array(enc)]), { upsert: true });
      } catch {
        // Storage bucket henuz acilmadiysa check-in islemi yine de devam eder
      }
    }
    const { data, error } = await supabase.rpc('submit_self_checkin', {
      p_reservation_code: checkinForm.reservationCode || null,
      p_room_number: urlRoom ? Number(urlRoom) : null,
      p_full_name: checkinForm.fullName,
      p_id_type: checkinForm.idType,
      p_id_number: checkinForm.idNumber,
      p_nationality: checkinForm.nationality || 'TR',
      p_phone: checkinForm.phone || null,
      p_birth_date: checkinForm.birthDate || null,
      p_gender: 'belirtilmedi',
    });
    if (error) {
      setCheckinErr(error.message);
      return;
    }
    setCheckinResult(data);
    setCheckinDone(true);
    if (data?.reservation_code) {
      const { data: am } = await supabase.rpc('get_guest_digital_amenities', {
        p_reservation_code: data.reservation_code,
      });
      if (am) setGuestAmenities(am);
    }
  };

  // Google Yorum
  const [reviewLang, setReviewLang] = useState('tr');
  const [copiedMsg, setCopiedMsg] = useState('');

  useEffect(() => {
    supabase
      .from('cafe_menu_items')
      .select('*')
      .eq('active', true)
      .order('code')
      .then(({ data }) => {
        if (data) setMenuItems(data);
      });
  }, []);

  const checkLiveRooms = async () => {
    const { data } = await supabase.rpc('get_room_availability', {
      p_check_in: checkInDate,
      p_check_out: checkOutDate,
    });
    if (data) setAvailableRooms(data);
  };

  useEffect(() => {
    if (activeTab === 'rezervasyon') checkLiveRooms();
  }, [activeTab, checkInDate, checkOutDate]);

  const categories = ['Tümü', ...Array.from(new Set(menuItems.map((i) => i.category)))];
  const visibleMenu =
    selectedCat === 'Tümü' ? menuItems : menuItems.filter((i) => i.category === selectedCat);

  const addToCart = (item) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.id === item.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, { ...item, qty: 1 }];
    });
  };

  const updateQty = (id, delta) => {
    setCart((prev) =>
      prev
        .map((c) => (c.id === id ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    );
  };

  const subtotal = cart.reduce((s, c) => s + Number(c.price) * c.qty, 0);
  const discount = isHotelGuest ? Math.round(subtotal * 0.1) : 0;
  const afterDisc = subtotal - discount;
  const tipAmt = Math.round(afterDisc * (tipPercent / 100));
  const grandTotal = afterDisc + tipAmt;

  const submitOrder = async () => {
    if (!cart.length) return;
    const orderCode = `AB-${Date.now().toString().slice(-6)}`;
    const { data: order, error } = await supabase
      .from('folio_orders')
      .insert({
        order_code: orderCode,
        source_type: urlRoom ? 'oda' : 'masa',
        table_number: urlTable || null,
        room_id: urlRoom ? Number(urlRoom) : null,
        status: 'preparing',
        subtotal,
        discount_rate: isHotelGuest ? 10 : 0,
        tip_amount: tipAmt,
        total_amount: grandTotal,
        payment_method: payMethod,
        posted_to_folio: payMethod === 'oda_folyo',
      })
      .select()
      .single();

    if (!error && order) {
      await supabase.from('folio_order_items').insert(
        cart.map((c) => ({
          order_id: order.id,
          menu_item_id: c.id,
          item_name: c.name,
          quantity: c.qty,
          unit_price: Number(c.price),
          line_total: Number(c.price) * c.qty,
        }))
      );
      setCart([]);
      setOrderNotice(`Siparişiniz alındı (${orderCode}) — Mutfağa & Resepsiyona anlık iletildi.`);
    } else {
      setOrderNotice('Sipariş gönderilemedi; lütfen garsona / resepsiyona bilgi veriniz.');
    }
  };

  const submitTableBooking = async (e) => {
    e.preventDefault();
    const code = `TBL-${Math.floor(1000 + Math.random() * 9000)}`;
    const { error } = await supabase.from('table_reservations').insert({
      booking_code: code,
      guest_name: tableForm.guest_name,
      phone: tableForm.phone,
      guest_count: Number(tableForm.guest_count),
      reserved_date: tableForm.reserved_date,
      reserved_time: tableForm.reserved_time,
      zone_preference: tableForm.zone_preference,
      guest_type: isHotelGuest ? 'Otel Misafiri' : 'Dis Misafir',
    });
    if (!error) setTableBookedCode(code);
  };

  // Tarayıcı içi ücretsiz Tesseract.js + MRZ okuyucu
  const handleIdScan = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScannedIdFile(file);
    setOcrStatus('Kimlik / Pasaport taranıyor (tarayıcı içinde, 0 TL)...');
    try {
      const { createWorker } = await import(
        'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.esm.min.js'
      );
      const worker = await createWorker('eng+tur');
      const {
        data: { text },
      } = await worker.recognize(file);
      await worker.terminate();
      const parsed = parseMrzText(text);
      if (parsed) {
        setCheckinForm((prev) => ({
          ...prev,
          fullName: parsed.fullName || prev.fullName,
          idNumber: parsed.idNumber || prev.idNumber,
        }));
        setOcrStatus('Kimlik verisi okundu! Lütfen bilgileri kontrol edip onaylayın.');
      } else {
        setOcrStatus('Fotoğraf okundu; eksik alanları elle tamamlayabilirsiniz.');
      }
    } catch {
      setOcrStatus('Otomatik tarama yüklenemedi; bilgileri elle girebilirsiniz.');
    }
  };

  return (
    <div className="min-h-screen bg-[#0c1427] text-stone-100 pb-24">
      {/* Üst Müşteri Başlığı */}
      <header className="sticky top-0 z-40 bg-[#0c1427]/85 backdrop-blur-xl border-b border-white/10 px-4 py-3">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="assets/main-logo.jpg"
              alt="Moda Suite & Arka Bahçe"
              className="w-10 h-10 rounded-full object-cover border-2 border-amber-400/70"
            />
            <div>
              <h1 className="font-serif text-lg sm:text-xl font-bold text-white">
                Arka Bahçe &amp; Moda Suite
              </h1>
              <p className="text-[11px] text-emerald-300 font-medium">{unitLabel}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isHotelGuest && (
              <span className="px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[11px] font-semibold">
                ✨ Otel Misafiri %10 İndirim
              </span>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('odeme')}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold text-xs flex items-center gap-1.5"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Sepet ({cart.reduce((s, c) => s + c.qty, 0)})</span>
            </button>
          </div>
        </div>

        <nav className="max-w-5xl mx-auto flex gap-1.5 overflow-x-auto no-scrollbar pt-3">
          {[
            { id: 'menu', label: 'QR Menü & Oda Servisi', icon: Coffee },
            { id: 'odeme', label: 'Adisyon & Hesap Bölüşme', icon: CreditCard },
            { id: 'rezervasyon', label: 'Bahçe Masa & Oda Müsaitlik', icon: Calendar },
            { id: 'checkin', label: 'Self Check-in & Kimlik', icon: ScanLine },
            { id: 'yorum', label: 'Google Yorum & Ödül', icon: Star },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition ${
                  active
                    ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 shadow'
                    : 'bg-white/[0.06] text-stone-300 hover:bg-white/[0.12]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-6 space-y-6">
        {orderNotice && (
          <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-4 text-xs sm:text-sm text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{orderNotice}</span>
          </div>
        )}

        {/* TAB 1: QR MENÜ */}
        {activeTab === 'menu' && (
          <section className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCat(cat)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                    selectedCat === cat
                      ? 'bg-emerald-500 text-stone-950'
                      : 'bg-white/[0.06] border border-white/10 text-stone-300'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              {visibleMenu.map((item) => {
                const price = isHotelGuest
                  ? Math.round(Number(item.price) * 0.9)
                  : Number(item.price);
                return (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-white/[0.06] border border-white/15 p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-serif text-base font-bold text-white">{item.name}</h3>
                        {item.tag && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300 text-[10px] font-semibold shrink-0">
                            {item.tag}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-stone-300 mt-1.5 leading-relaxed">
                        {item.description}
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-white/10">
                      <div>
                        {isHotelGuest && (
                          <span className="text-xs text-stone-400 line-through mr-1.5">
                            ₺{Number(item.price)}
                          </span>
                        )}
                        <span className="text-base font-bold text-amber-300">₺{price}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => addToCart(item)}
                        className="px-3.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-semibold flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" /> Sepete Ekle
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* TAB 2: ÖDEME & HESAP BÖLÜŞME */}
        {activeTab === 'odeme' && (
          <section className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 sm:p-7 space-y-5">
            <h2 className="font-serif text-2xl font-bold text-white">Adisyon &amp; Hesap Bölüşme</h2>
            {cart.length === 0 ? (
              <p className="text-sm text-stone-400">Sepetiniz şu an boş. QR Menüden ürün ekleyebilirsiniz.</p>
            ) : (
              <>
                <div className="space-y-2.5">
                  {cart.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.04] border border-white/10 p-3"
                    >
                      <div>
                        <div className="text-sm font-semibold text-white">{c.name}</div>
                        <div className="text-xs text-amber-300">₺{Number(c.price)} × {c.qty}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => updateQty(c.id, -1)}
                          className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-sm font-bold w-5 text-center">{c.qty}</span>
                        <button
                          type="button"
                          onClick={() => updateQty(c.id, 1)}
                          className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-stone-400 mb-1">Hesap Bölüş (Kişi)</label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={splitPeople}
                      onChange={(e) => setSplitPeople(Math.max(1, Number(e.target.value)))}
                      className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-stone-400 mb-1">Servis Bahşiş (%)</label>
                    <select
                      value={tipPercent}
                      onChange={(e) => setTipPercent(Number(e.target.value))}
                      className="w-full rounded-xl bg-[#10192e] border border-white/15 px-3 py-2 text-sm text-white"
                    >
                      {[0, 5, 10, 15].map((p) => (
                        <option key={p} value={p}>%{p}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-stone-400 mb-1">Ödeme Yöntemi</label>
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value)}
                      className="w-full rounded-xl bg-[#10192e] border border-white/15 px-3 py-2 text-sm text-white"
                    >
                      {isHotelGuest && <option value="oda_folyo">Oda Folyosuna Yaz (Çıkışta Öde)</option>}
                      <option value="pos_kart">Masa/Odada Kredi Kartı (POS)</option>
                      <option value="nakit">Nakit</option>
                      <option value="iban_havale">İBAN / Havale</option>
                    </select>
                  </div>
                </div>

                <div className="rounded-2xl bg-black/30 border border-white/10 p-4 space-y-1.5 text-sm">
                  <div className="flex justify-between text-stone-300">
                    <span>Ara Toplam</span>
                    <span>₺{subtotal}</span>
                  </div>
                  {discount > 0 && (
                    <div className="flex justify-between text-emerald-300">
                      <span>Otel Misafiri %10 İndirim</span>
                      <span>-₺{discount}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-white font-bold text-lg pt-1 border-t border-white/10">
                    <span>Toplam {splitPeople > 1 ? `(Kişi Başı ₺${Math.ceil(grandTotal / splitPeople)})` : ''}</span>
                    <span className="text-amber-300">₺{grandTotal}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={submitOrder}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-bold text-sm"
                >
                  Siparişi Onayla &amp; Mutfağa Gönder
                </button>
              </>
            )}
          </section>
        )}

        {/* TAB 3: BAHÇE MASA & CANLI ODA MÜSAİTLİK */}
        {activeTab === 'rezervasyon' && (
          <section className="grid lg:grid-cols-2 gap-6">
            <div className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 sm:p-6 space-y-4">
              <h2 className="font-serif text-xl font-bold text-white flex items-center gap-2">
                <Coffee className="w-5 h-5 text-emerald-400" /> Arka Bahçe Masa Ayırt
              </h2>
              {tableBookedCode ? (
                <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-4 text-sm text-emerald-200">
                  Masa rezervasyonunuz oluşturuldu! Kodunuz: <strong>{tableBookedCode}</strong>
                </div>
              ) : (
                <form onSubmit={submitTableBooking} className="space-y-3 text-sm">
                  <input
                    required
                    placeholder="Adınız Soyadınız"
                    value={tableForm.guest_name}
                    onChange={(e) => setTableForm({ ...tableForm, guest_name: e.target.value })}
                    className="w-full rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      placeholder="Telefon"
                      value={tableForm.phone}
                      onChange={(e) => setTableForm({ ...tableForm, phone: e.target.value })}
                      className="rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-white"
                    />
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={tableForm.guest_count}
                      onChange={(e) => setTableForm({ ...tableForm, guest_count: e.target.value })}
                      className="rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={tableForm.reserved_date}
                      onChange={(e) => setTableForm({ ...tableForm, reserved_date: e.target.value })}
                      className="rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-white"
                    />
                    <input
                      type="time"
                      value={tableForm.reserved_time}
                      onChange={(e) => setTableForm({ ...tableForm, reserved_time: e.target.value })}
                      className="rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold"
                  >
                    Bahçe Masası Ayırt
                  </button>
                </form>
              )}
            </div>

            <div className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 sm:p-6 space-y-4">
              <h2 className="font-serif text-xl font-bold text-white flex items-center gap-2">
                <BedDouble className="w-5 h-5 text-amber-400" /> Canlı Süit Müsaitlik (Supabase)
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={checkInDate}
                  onChange={(e) => setCheckInDate(e.target.value)}
                  className="rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
                <input
                  type="date"
                  value={checkOutDate}
                  onChange={(e) => setCheckOutDate(e.target.value)}
                  className="rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {availableRooms.map((rm) => (
                  <div
                    key={rm.room_id}
                    className="rounded-xl bg-white/[0.04] border border-white/10 p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-white">{rm.room_name}</div>
                      <div className="text-stone-400">
                        Hafta İçi ₺{rm.weekday_price} • Hafta Sonu ₺{rm.weekend_price}
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full font-bold shrink-0 ${
                        rm.is_available
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                      }`}
                    >
                      {rm.is_available ? 'Müsait' : 'Dolu'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* TAB 4: SELF CHECK-IN & MRZ / KİMLİK TARAYICI */}
        {activeTab === 'checkin' && (
          <section className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[11px] uppercase tracking-widest text-amber-400 font-semibold">
                  0 TL TARAYICI İÇİ OCR • KVKK UYUMLU
                </span>
                <h2 className="font-serif text-2xl font-bold text-white mt-0.5">
                  Online Self Check-in &amp; Kimlik Tarama
                </h2>
              </div>
              <label className="px-4 py-2.5 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 text-xs font-bold cursor-pointer flex items-center gap-2">
                <ScanLine className="w-4 h-4" />
                <span>Kimlik / Pasaport Tara</span>
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handleIdScan} />
              </label>
            </div>

            {ocrStatus && (
              <div className="rounded-xl bg-sky-500/15 border border-sky-400/30 p-3 text-xs text-sky-200">
                {ocrStatus}
              </div>
            )}

            {checkinDone ? (
              <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-5 space-y-3 text-sm">
                <div className="font-bold text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5" /> Self Check-in Kaydınız Emniyet KBS Sistemine Alındı!
                </div>
                {checkinResult && (
                  <div className="text-xs text-stone-200">
                    Rezervasyon: <strong className="text-amber-300">{checkinResult.reservation_code}</strong> • Oda{' '}
                    <strong>{checkinResult.room_number}</strong> ({checkinResult.check_in} → {checkinResult.check_out})
                  </div>
                )}
                <div className="grid sm:grid-cols-2 gap-3 text-xs text-stone-200">
                  <div className="rounded-xl bg-black/30 p-3 flex items-center gap-2">
                    <Wifi className="w-4 h-4 text-amber-400" />
                    <span>Wi-Fi: <strong>ModaSuite_5G</strong> • Şifre resepsiyon kartınızdadır.</span>
                  </div>
                  <div className="rounded-xl bg-black/30 p-3 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-emerald-400" />
                    <span>Arka Bahçe Kahvaltı: <strong>09:30 – 11:30</strong> (Check-out: 11:00)</span>
                  </div>
                  {guestAmenities.map((am, idx) => (
                    <div key={idx} className="rounded-xl bg-black/30 p-3 sm:col-span-2 flex flex-wrap justify-between gap-2">
                      <span className="font-bold text-amber-300">📺 {am.service_name}</span>
                      <span className="font-mono text-white">{am.account_email} • Şifre: {am.account_secret}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <form onSubmit={handleCheckinSubmit} className="grid sm:grid-cols-2 gap-3 text-sm">
                {checkinErr && (
                  <div className="sm:col-span-2 rounded-xl bg-rose-500/15 border border-rose-400/40 p-3 text-xs text-rose-200">
                    {checkinErr}
                  </div>
                )}
                <input
                  placeholder="Rezervasyon Kodu (Örn: MS-20261207-R6-ILYAS)"
                  value={checkinForm.reservationCode}
                  onChange={(e) => setCheckinForm({ ...checkinForm, reservationCode: e.target.value })}
                  className="rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-white"
                />
                <input
                  required
                  placeholder="Ad Soyad"
                  value={checkinForm.fullName}
                  onChange={(e) => setCheckinForm({ ...checkinForm, fullName: e.target.value })}
                  className="rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-white"
                />
                <select
                  value={checkinForm.idType}
                  onChange={(e) => setCheckinForm({ ...checkinForm, idType: e.target.value })}
                  className="rounded-xl bg-[#10192e] border border-white/15 px-3.5 py-2.5 text-white"
                >
                  <option value="TC_KIMLIK">T.C. Kimlik Kartı</option>
                  <option value="PASAPORT">Pasaport</option>
                  <option value="EHLIYET">Ehliyet</option>
                </select>
                <input
                  required
                  placeholder="T.C. Kimlik / Pasaport No"
                  value={checkinForm.idNumber}
                  onChange={(e) => setCheckinForm({ ...checkinForm, idNumber: e.target.value })}
                  className="rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-white"
                />
                <input
                  placeholder="Uyruk (Örn: TR, DE, RU)"
                  value={checkinForm.nationality}
                  onChange={(e) => setCheckinForm({ ...checkinForm, nationality: e.target.value })}
                  className="rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-white"
                />
                <input
                  placeholder="Telefon (Örn: 05xx...)"
                  value={checkinForm.phone}
                  onChange={(e) => setCheckinForm({ ...checkinForm, phone: e.target.value })}
                  className="rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-white"
                />
                <button
                  type="submit"
                  className="sm:col-span-2 py-3 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-bold"
                >
                  Kimliği Doğrula &amp; Giriş Bilgilerini Al
                </button>
              </form>
            )}
          </section>
        )}

        {/* TAB 5: GOOGLE YORUM & ÖDÜL */}
        {activeTab === 'yorum' && (
          <section className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 sm:p-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-serif text-2xl font-bold text-white">Google Yorum &amp; İkram</h2>
              <div className="flex gap-1.5">
                {['tr', 'en', 'ru'].map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setReviewLang(l)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold uppercase ${
                      reviewLang === l ? 'bg-amber-400 text-stone-950' : 'bg-white/10 text-stone-300'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
            {copiedMsg && (
              <div className="text-xs text-emerald-300 font-semibold">{copiedMsg}</div>
            )}
            <div className="space-y-2.5">
              {(REVIEW_TEMPLATES[reviewLang] || REVIEW_TEMPLATES.tr).map((txt, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <p className="text-xs sm:text-sm text-stone-200">{txt}</p>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(txt);
                      setCopiedMsg('Yorum kopyalandı! Google’a yapıştırabilirsiniz.');
                    }}
                    className="px-3 py-2 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-200 text-xs font-semibold shrink-0 flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" /> Kopyala
                  </button>
                </div>
              ))}
            </div>
            <a
              href="https://share.google/1x5O0dVjI0omEJDDd"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-500 text-stone-950 font-bold text-xs"
            >
              <Sparkles className="w-4 h-4" /> Google İşletme Profiline Git &amp; Değerlendir{' '}
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </section>
        )}
      </main>
    </div>
  );
}
