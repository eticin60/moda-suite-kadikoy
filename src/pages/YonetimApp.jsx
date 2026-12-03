import React, { useEffect, useState } from 'react';
import {
  BedDouble,
  Users,
  Utensils,
  Sparkles,
  Wallet,
  Upload,
  Download,
  LogOut,
  Lock,
  CheckCircle2,
  Plus,
  RefreshCw,
  FileSpreadsheet,
  Calendar,
  Share2,
  Camera,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

function parseWhatsAppQuickNote(text, rooms) {
  const roomMatch = text.match(/(?:oda\s*#?|room\s*)(\d{1,2})/i) || text.match(/\b([2-9]|10)\s*(?:nolu|numara|numaralı)/i);
  const roomNum = roomMatch ? roomMatch[1] : '6';
  const room = rooms.find((r) => String(r.room_number) === String(roomNum)) || rooms[0];
  const priceMatch = text.match(/(\d{1,3}(?:[.,]\d{3})+|\d{3,6})\s*(?:tl|₺|try|eur|€)?/i);
  const amount = priceMatch ? Number(priceMatch[1].replace(/[.,]/g, '')) : Number(room?.weekday_price || 4000);
  const guestsMatch = text.match(/(\d+)\s*(?:kişi|kisi|yetişkin)/i);
  const guests = guestsMatch ? Number(guestsMatch[1]) : 2;
  const nightsMatch = text.match(/(\d+)\s*gece/i);
  const nights = nightsMatch ? Number(nightsMatch[1]) : 1;
  const isoMatch = text.match(/(\d{4}-\d{2}-\d{2})/);
  const checkIn = isoMatch ? isoMatch[1] : new Date().toISOString().slice(0, 10);
  const outDt = new Date(`${checkIn}T12:00:00`);
  outDt.setDate(outDt.getDate() + nights);
  const checkOut = outDt.toISOString().slice(0, 10);
  const low = text.toLowerCase();
  const channel = low.includes('airbnb') ? 'airbnb' : low.includes('expedia') ? 'expedia' : low.includes('booking') ? 'booking' : 'whatsapp';
  const collector = low.includes('iban') ? 'hotel_iban' : low.includes('kart') || low.includes('pos') ? 'hotel_pos' : low.includes('nakit') ? 'hotel_cash' : 'unpaid';
  const name = text.replace(/(\+?\d[\d\s\-]{8,14}\d)/g, '').replace(/\d+\s*(gece|kişi|kisi|tl|₺|oda)/gi, '').trim().split(/\s+/).slice(0, 3).join(' ') || 'WhatsApp Misafiri';
  return { roomId: room?.id, roomNum, name, checkIn, checkOut, guests, amount, channel, collector };
}

export default function YonetimApp() {
  const [session, setSession] = useState(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [authError, setAuthError] = useState('');

  const [activeTab, setActiveTab] = useState('pms');
  const [rooms, setRooms] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [guests, setGuests] = useState([]);
  const [orders, setOrders] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [statusMsg, setStatusMsg] = useState('');

  // Yeni Rezervasyon Formu
  const [newRes, setNewRes] = useState({
    room_id: 6,
    check_in: new Date().toISOString().slice(0, 10),
    check_out: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    channel: 'direct',
    guest_name: '',
    phone: '',
    guest_count: 2,
    guest_paid_total: 4000,
    platform_commission: 0,
    paid_amount: 0,
    payment_collector: 'hotel_cash',
    notes: '',
  });

  // Akıllı Import & Pazarlama
  const [waRaw, setWaRaw] = useState('');
  const [waPreview, setWaPreview] = useState(null);
  const [waOffer, setWaOffer] = useState({ phone: '', roomNum: '6', checkIn: new Date().toISOString().slice(0, 10), price: '4000', lang: 'tr', code: '' });
  const [socialPost, setSocialPost] = useState({ platform: 'instagram', title: '', caption_tr: '', hashtags: '#Kadıköy #ModaSuite #ArkaBahçeModa' });
  const [socialQueue, setSocialQueue] = useState([]);
  const [icalFeeds, setIcalFeeds] = useState([]);
  const [autoLogs, setAutoLogs] = useState([]);
  const [digitalAccounts, setDigitalAccounts] = useState([]);
  const [newAcc, setNewAcc] = useState({ service_name: 'Xiaomi Mi Stick', account_email: '', account_secret: '', share_with_checked_in: false, notes: '' });
  const [newFeed, setNewFeed] = useState({ room_id: 6, channel: 'airbnb', feed_url: '' });
  const [csvPreview, setCsvPreview] = useState([]);
  const [reviewInput, setReviewInput] = useState('');
  const [reviewReply, setReviewReply] = useState('');
  const [cameras, setCameras] = useState([]);
  const [camNonce, setCamNonce] = useState(0);
  const [camBridgeBase, setCamBridgeBase] = useState(() => localStorage.getItem('ms_cam_bridge') || '');
  const [filterYear, setFilterYear] = useState(2026);
  const [filterMonth, setFilterMonth] = useState(12);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_ev, s) => setSession(s));
    return () => listener.subscription.unsubscribe();
  }, []);

  const loadAll = async () => {
    const monthStr = `${filterYear}-${String(filterMonth).padStart(2, '0')}`;
    const monthStart = `${monthStr}-01`;
    const nextM = filterMonth === 12 ? `${filterYear + 1}-01-01` : `${filterYear}-${String(filterMonth + 1).padStart(2, '0')}-01`;

    const [r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, r11] = await Promise.all([
      supabase.from('rooms').select('*').order('id'),
      supabase
        .from('reservations')
        .select('*, rooms(room_number, name)')
        .gte('check_out', monthStart)
        .lt('check_in', nextM)
        .order('check_in', { ascending: true })
        .limit(400),
      supabase
        .from('reservation_guests')
        .select('*, reservations(reservation_code, check_in, check_out, room_id)')
        .order('created_at', { ascending: false })
        .limit(120),
      supabase.from('folio_orders').select('*, folio_order_items(*)').order('created_at', { ascending: false }).limit(40),
      supabase.from('cafe_inventory').select('*').order('name'),
      supabase.from('finance_ledger').select('*').order('entry_date', { ascending: false }).limit(80),
      supabase.from('social_posts_queue').select('*').order('created_at', { ascending: false }).limit(20),
      supabase.from('cameras').select('*').eq('active', true).order('channel_num'),
      supabase.from('ical_feeds').select('*, rooms(room_number, name)').order('room_id'),
      supabase.from('automation_logs').select('*').order('created_at', { ascending: false }).limit(20),
      supabase.from('hotel_digital_accounts').select('*').order('service_name'),
    ]);
    if (r1.data) setRooms(r1.data);
    if (r2.data) setReservations(r2.data);
    if (r3.data) setGuests(r3.data);
    if (r4.data) setOrders(r4.data);
    if (r5.data) setInventory(r5.data);
    if (r6.data) setLedger(r6.data);
    if (r7.data) setSocialQueue(r7.data);
    if (r8.data) setCameras(r8.data);
    if (r9.data) setIcalFeeds(r9.data);
    if (r10.data) setAutoLogs(r10.data);
    if (r11?.data) setDigitalAccounts(r11.data);
  };

  useEffect(() => {
    if (session) loadAll();
  }, [session, filterYear, filterMonth]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    const { error } = await supabase.auth.signInWithPassword({ email: authEmail, password: authPass });
    if (error) setAuthError(error.message);
  };

  const handleCreateReservation = async (e) => {
    e.preventDefault();
    const total = Number(newRes.guest_paid_total || 0);
    const comm = Number(newRes.platform_commission || 0);
    const paid = Number(newRes.paid_amount || 0);
    const code = `MS-${newRes.check_in.replace(/-/g, '')}-R${newRes.room_id}-${Math.floor(100 + Math.random() * 899)}`;
    const { data, error } = await supabase
      .from('reservations')
      .insert({
        reservation_code: code,
        room_id: Number(newRes.room_id),
        check_in: newRes.check_in,
        check_out: newRes.check_out,
        channel: newRes.channel,
        guest_count: Number(newRes.guest_count),
        guest_paid_total: total,
        platform_commission: comm,
        net_payout_to_hotel: Math.max(0, total - comm),
        paid_amount: paid,
        payment_status: paid >= total && total > 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
        payment_collector: newRes.payment_collector,
        notes: newRes.notes,
      })
      .select()
      .single();

    if (error) {
      setStatusMsg(`Hata (Tarih çakışması veya yetki): ${error.message}`);
      return;
    }
    if (data && newRes.guest_name) {
      await supabase.from('reservation_guests').insert({
        reservation_id: data.id,
        is_primary_guest: true,
        first_name: newRes.guest_name.split(' ')[0],
        last_name: newRes.guest_name.split(' ').slice(1).join(' ') || null,
        full_name: newRes.guest_name,
        phone: newRes.phone || null,
      });
    }
    setStatusMsg(`Rezervasyon kaydedildi: ${code}`);
    loadAll();
  };

  const updateHkStatus = async (roomId, status) => {
    await supabase
      .from('rooms')
      .update({ housekeeping_status: status, last_cleaned_at: status === 'clean' ? new Date().toISOString() : undefined })
      .eq('id', roomId);
    await supabase.from('housekeeping_logs').insert({ room_id: roomId, status });
    loadAll();
  };

  const advanceOrder = async (orderId, nextStatus) => {
    await supabase.from('folio_orders').update({ status: nextStatus }).eq('id', orderId);
    loadAll();
  };

  const updateReservationStatus = async (resRow, nextStatus) => {
    await supabase.from('reservations').update({ status: nextStatus }).eq('id', resRow.id);
    setStatusMsg(`Oda ${resRow.rooms?.room_number} (${resRow.reservation_code}) durumu: ${nextStatus}`);
    loadAll();
  };

  const collectReservationBalance = async (resRow) => {
    const due = Number(resRow.remaining_balance || 0);
    if (due <= 0) return;
    const newPaid = Number(resRow.paid_amount || 0) + due;
    await supabase
      .from('reservations')
      .update({ paid_amount: newPaid, payment_status: 'paid' })
      .eq('id', resRow.id);
    await supabase.from('finance_ledger').insert({
      entry_date: new Date().toISOString().slice(0, 10),
      entry_type: 'gelir',
      payment_method: resRow.payment_collector === 'hotel_pos' ? 'POS' : resRow.payment_collector === 'hotel_iban' ? 'Havale/IBAN' : 'Nakit',
      amount: due,
      description: `Oda ${resRow.rooms?.room_number} Kalan Tahsilat (${resRow.reservation_code})`,
      reservation_id: resRow.id,
    });
    setStatusMsg(`₺${due} tahsil edildi ve Kasa Defteri'ne işlendi.`);
    loadAll();
  };

  const exportKbsCsv = () => {
    const header = ['RezervasyonKodu', 'AdSoyad', 'Uyruk', 'KimlikTipi', 'KimlikNo', 'Cinsiyet', 'Yas', 'Telefon', 'Giris', 'Cikis'].join(';');
    const rows = guests.map((g) =>
      [
        g.reservations?.reservation_code || '',
        g.full_name,
        g.nationality,
        g.id_type,
        g.id_number || '',
        g.gender,
        g.age || '',
        g.phone || '',
        g.reservations?.check_in || '',
        g.reservations?.check_out || '',
      ].join(';')
    );
    const blob = new Blob(['\uFEFF' + [header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `modasuite-emniyet-kbs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const exportKbsXml = () => {
    const esc = (v) => String(v ?? '').replace(/[<>&'"]/g, '');
    const items = guests
      .map(
        (g) =>
          `  <Misafir>\n    <RezervasyonKodu>${esc(g.reservations?.reservation_code)}</RezervasyonKodu>\n    <AdSoyad>${esc(g.full_name)}</AdSoyad>\n    <Uyruk>${esc(g.nationality)}</Uyruk>\n    <BelgeTipi>${esc(g.id_type)}</BelgeTipi>\n    <BelgeNo>${esc(g.id_number)}</BelgeNo>\n    <Giris>${esc(g.reservations?.check_in)}</Giris>\n    <Cikis>${esc(g.reservations?.check_out)}</Cikis>\n  </Misafir>`
      )
      .join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<KBSBildirim>\n${items}\n</KBSBildirim>`;
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `modasuite-emniyet-kbs-${new Date().toISOString().slice(0, 10)}.xml`;
    a.click();
  };

  const markKbsReported = async (guestId, nextVal) => {
    await supabase.from('reservation_guests').update({ kbs_reported: nextVal }).eq('id', guestId);
    loadAll();
  };

  const handleAddIcalFeed = async (e) => {
    e.preventDefault();
    if (!newFeed.feed_url.trim()) return;
    const { error } = await supabase.from('ical_feeds').insert({
      room_id: Number(newFeed.room_id),
      channel: newFeed.channel,
      feed_url: newFeed.feed_url.trim(),
      active: true,
    });
    if (error) {
      setStatusMsg(`iCal ekleme hatası: ${error.message}`);
      return;
    }
    setNewFeed({ ...newFeed, feed_url: '' });
    setStatusMsg('Airbnb / Expedia iCal bağlantısı kaydedildi.');
    loadAll();
  };

  const toggleIcalFeed = async (id, active) => {
    await supabase.from('ical_feeds').update({ active: !active }).eq('id', id);
    loadAll();
  };

  const deleteIcalFeed = async (id) => {
    await supabase.from('ical_feeds').delete().eq('id', id);
    loadAll();
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return;
    const sep = lines[0].includes(';') ? ';' : ',';
    const headers = lines[0].split(sep).map((h) => h.trim().toLowerCase());
    const parsed = lines.slice(1, 51).map((line, idx) => {
      const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
      const row = Object.fromEntries(headers.map((h, i) => [h, cols[i] || '']));
      const roomNum = Number(String(row.oda || row.room || row.room_number || '6').replace(/\D/g, '')) || 6;
      const room = rooms.find((r) => r.room_number === roomNum) || rooms[0];
      const checkIn = (row.giris || row.check_in || row.checkin || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const checkOut = (row.cikis || row.check_out || row.checkout || checkIn).slice(0, 10);
      const amount = Number(String(row.tutar || row.fiyat || row.total || row.amount || '4000').replace(/[^\d.]/g, '')) || 4000;
      const channel = (row.kanal || row.channel || 'excel_import').toLowerCase();
      return {
        room_id: room?.id || 6,
        roomNum,
        check_in: checkIn,
        check_out: checkOut > checkIn ? checkOut : new Date(new Date(checkIn).getTime() + 86400000).toISOString().slice(0, 10),
        guest_name: row.misafir || row.ad || row.guest || row.name || `İçe Aktarılan #${idx + 1}`,
        guest_paid_total: amount,
        channel: ['direct', 'airbnb', 'expedia', 'booking', 'whatsapp'].includes(channel) ? channel : 'excel_import',
        external_uid: `import-${file.name}-${roomNum}-${checkIn}-${idx}`,
      };
    });
    setCsvPreview(parsed);
    setStatusMsg(`${parsed.length} satır önizlemeye alındı.`);
  };

  const commitCsvImport = async () => {
    if (!csvPreview.length) return;
    let okCount = 0;
    for (const item of csvPreview) {
      const { error } = await supabase.from('reservations').upsert(
        {
          reservation_code: `IMP-${item.check_in.replace(/-/g, '')}-R${item.roomNum}-${Math.floor(100 + Math.random() * 899)}`,
          room_id: item.room_id,
          check_in: item.check_in,
          check_out: item.check_out,
          channel: item.channel,
          guest_paid_total: item.guest_paid_total,
          net_payout_to_hotel: item.guest_paid_total,
          notes: `CSV Aktarım: ${item.guest_name}`,
          external_uid: item.external_uid,
        },
        { onConflict: 'external_uid', ignoreDuplicates: true }
      );
      if (!error) okCount++;
    }
    setCsvPreview([]);
    setStatusMsg(`${okCount} rezervasyon mükerrer korumalı olarak Supabase'e işlendi.`);
    loadAll();
  };

  const generateLuxuryCaption = () => {
    const base = socialPost.title || 'Moda Suite & Arka Bahçe';
    setSocialPost((prev) => ({
      ...prev,
      caption_tr: `✨ ${base}\nKadıköy Moda'nın kalbinde, avlunun huzuru ve butik süit konforu bir arada. Sabah 09:30–11:30 Arka Bahçe kahvaltımızla güne keyifle başlayın.\n\n🇬🇧 Boutique comfort in the heart of Kadıköy Moda — reserve your suite directly at modasuitehotel.com.`,
      hashtags: '#Kadıköy #Moda #ModaSuite #KadıköyButikOtel #ArkaBahçeModa #IstanbulBoutiqueHotel',
    }));
  };

  const generateReviewReply = () => {
    const snippet = reviewInput.trim() ? `"${reviewInput.trim().slice(0, 60)}..."` : 'nazik değerlendirmeniz';
    setReviewReply(
      `Değerli Misafirimiz, ${snippet} için Moda Suite Hotel & Arka Bahçe ailesi olarak çok teşekkür ederiz. Kadıköy Moda'daki evinizde sizi yeniden ağırlamaktan mutluluk duyarız.`
    );
  };

  if (!session) {
    return (
      <div className="min-h-screen bg-[#0c1427] flex items-center justify-center p-4">
        <form
          onSubmit={handleLogin}
          className="max-w-md w-full rounded-3xl bg-white/[0.08] backdrop-blur-2xl border border-amber-400/35 p-7 space-y-4 shadow-2xl"
        >
          <div className="flex items-center gap-3">
            <img src="assets/main-logo.jpg" alt="Moda Suite" className="w-12 h-12 rounded-full border-2 border-amber-400/70 object-cover" />
            <div>
              <span className="text-[10px] uppercase tracking-widest text-amber-400 font-bold">YÖNETİM &amp; PMS PORTALI</span>
              <h1 className="font-serif text-xl font-bold text-white">Moda Suite Yetkili Girişi</h1>
            </div>
          </div>
          {authError && <div className="rounded-xl bg-rose-500/20 border border-rose-400/40 p-3 text-xs text-rose-200">{authError}</div>}
          <input
            type="email"
            required
            placeholder="Yönetici E-posta (Supabase Auth)"
            value={authEmail}
            onChange={(e) => setAuthEmail(e.target.value)}
            className="w-full rounded-xl bg-white/5 border border-white/15 px-4 py-3 text-sm text-white"
          />
          <input
            type="password"
            required
            placeholder="Şifre"
            value={authPass}
            onChange={(e) => setAuthPass(e.target.value)}
            className="w-full rounded-xl bg-white/5 border border-white/15 px-4 py-3 text-sm text-white"
          />
          <button type="submit" className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-bold text-sm flex items-center justify-center gap-2">
            <Lock className="w-4 h-4" /> Güvenli Giriş Yap
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0c1427] text-stone-100 pb-16">
      <header className="sticky top-0 z-40 bg-[#0c1427]/90 backdrop-blur-xl border-b border-white/10 px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="assets/main-logo.jpg" alt="Moda Suite" className="w-10 h-10 rounded-full border border-amber-400/70 object-cover" />
            <div>
              <h1 className="font-serif text-lg font-bold text-white">Moda Suite &amp; Arka Bahçe PMS</h1>
              <p className="text-[11px] text-amber-300">{session.user.email} • Canlı Supabase Bağlı</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={loadAll} className="px-3 py-1.5 rounded-xl bg-white/10 text-xs flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" /> Yenile
            </button>
            <button
              type="button"
              onClick={() => supabase.auth.signOut()}
              className="px-3 py-1.5 rounded-xl bg-rose-500/20 border border-rose-400/30 text-rose-200 text-xs flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" /> Çıkış
            </button>
          </div>
        </div>

        <nav className="max-w-7xl mx-auto flex gap-1.5 overflow-x-auto no-scrollbar pt-3">
          {[
            { id: 'pms', label: 'Oda 1–10 & Rezervasyonlar', icon: BedDouble },
            { id: 'kbs', label: 'Misafirler & Emniyet KBS', icon: Users },
            { id: 'kds', label: 'Arka Bahçe KDS & Stok', icon: Utensils },
            { id: 'hk', label: 'Housekeeping (Temizlik)', icon: Sparkles },
            { id: 'finans', label: 'Kasa & Kâr Defteri', icon: Wallet },
            { id: 'import', label: 'Akıllı Aktarım & iCal', icon: Upload },
            { id: 'marketing', label: 'Pazarlama & Sosyal', icon: Share2 },
            { id: 'cameras', label: 'Kameralar (192.168.1.31)', icon: Camera },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 ${
                  activeTab === t.id ? 'bg-amber-400 text-stone-950' : 'bg-white/[0.06] text-stone-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-7xl mx-auto px-4 pt-6 space-y-6">
        {statusMsg && (
          <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-3.5 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {statusMsg}
          </div>
        )}

        {/* TAB 1: PMS & REZERVASYONLAR */}
        {activeTab === 'pms' && (
          <div className="grid lg:grid-cols-12 gap-6">
            <form onSubmit={handleCreateReservation} className="lg:col-span-4 rounded-3xl bg-white/[0.06] border border-white/15 p-5 space-y-3 text-xs h-fit">
              <h2 className="font-serif text-lg font-bold text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-amber-400" /> Yeni Rezervasyon (Çakışma Kilitli)
              </h2>
              <select
                value={newRes.room_id}
                onChange={(e) => setNewRes({ ...newRes, room_id: Number(e.target.value) })}
                className="w-full rounded-xl bg-[#10192e] border border-white/15 px-3 py-2 text-white"
              >
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} (₺{r.weekday_price})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input type="date" value={newRes.check_in} onChange={(e) => setNewRes({ ...newRes, check_in: e.target.value })} className="rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-white" />
                <input type="date" value={newRes.check_out} onChange={(e) => setNewRes({ ...newRes, check_out: e.target.value })} className="rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-white" />
              </div>
              <input required placeholder="Misafir Adı Soyadı" value={newRes.guest_name} onChange={(e) => setNewRes({ ...newRes, guest_name: e.target.value })} className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-white" />
              <div className="grid grid-cols-2 gap-2">
                <select value={newRes.channel} onChange={(e) => setNewRes({ ...newRes, channel: e.target.value })} className="rounded-xl bg-[#10192e] border border-white/15 px-3 py-2 text-white">
                  {['direct', 'airbnb', 'expedia', 'booking', 'whatsapp', 'corporate'].map((ch) => (
                    <option key={ch} value={ch}>{ch.toUpperCase()}</option>
                  ))}
                </select>
                <select value={newRes.payment_collector} onChange={(e) => setNewRes({ ...newRes, payment_collector: e.target.value })} className="rounded-xl bg-[#10192e] border border-white/15 px-3 py-2 text-white">
                  <option value="hotel_cash">Nakit</option>
                  <option value="hotel_pos">POS Kart</option>
                  <option value="hotel_iban">İBAN Havale</option>
                  <option value="airbnb_payout">Airbnb Tahsilat</option>
                  <option value="expedia_payout">Expedia Tahsilat</option>
                  <option value="unpaid">Ödeme Alınacak</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input type="number" placeholder="Müşteri Ödemesi" value={newRes.guest_paid_total} onChange={(e) => setNewRes({ ...newRes, guest_paid_total: e.target.value })} className="rounded-xl bg-white/5 border border-white/15 px-2.5 py-2 text-white" />
                <input type="number" placeholder="Komisyon" value={newRes.platform_commission} onChange={(e) => setNewRes({ ...newRes, platform_commission: e.target.value })} className="rounded-xl bg-white/5 border border-white/15 px-2.5 py-2 text-white" />
                <input type="number" placeholder="Alınan" value={newRes.paid_amount} onChange={(e) => setNewRes({ ...newRes, paid_amount: e.target.value })} className="rounded-xl bg-white/5 border border-white/15 px-2.5 py-2 text-white" />
              </div>
              <button type="submit" className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-bold">
                Veritabanına Kaydet
              </button>
            </form>

            <div className="lg:col-span-8 rounded-3xl bg-white/[0.06] border border-white/15 p-5 overflow-x-auto space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-bold text-white flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-emerald-400" /> {filterYear} / {String(filterMonth).padStart(2, '0')} Rezervasyonları ({reservations.length})
                </h2>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <select value={filterYear} onChange={(e) => setFilterYear(Number(e.target.value))} className="rounded-lg bg-[#10192e] border border-white/15 px-2.5 py-1.5 text-white">
                    {[2024, 2025, 2026, 2027].map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                  <select value={filterMonth} onChange={(e) => setFilterMonth(Number(e.target.value))} className="rounded-lg bg-[#10192e] border border-white/15 px-2.5 py-1.5 text-white">
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>{m}. Ay</option>
                    ))}
                  </select>
                  <input
                    placeholder="İsim / Oda / Kanal ara..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-white w-40"
                  />
                </div>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="text-stone-400 border-b border-white/10">
                  <tr>
                    <th className="py-2 pr-2">Oda</th>
                    <th className="py-2 pr-2">Tarih</th>
                    <th className="py-2 pr-2">Kanal</th>
                    <th className="py-2 pr-2">Ödeme / Kalan</th>
                    <th className="py-2 pr-2">Not / Kod</th>
                    <th className="py-2">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {reservations
                    .filter((r) => {
                      if (!searchQuery.trim()) return true;
                      const q = searchQuery.toLowerCase();
                      return (
                        String(r.rooms?.room_number).includes(q) ||
                        (r.raw_excel_text || '').toLowerCase().includes(q) ||
                        (r.notes || '').toLowerCase().includes(q) ||
                        (r.channel || '').toLowerCase().includes(q)
                      );
                    })
                    .map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-2 font-semibold text-amber-300">Oda {r.rooms?.room_number}</td>
                      <td className="py-2 pr-2 whitespace-nowrap">{r.check_in} → {r.check_out}</td>
                      <td className="py-2 pr-2 uppercase">{r.channel}</td>
                      <td className="py-2 pr-2 whitespace-nowrap">
                        ₺{r.guest_paid_total} <span className="text-stone-400">(Kalan: ₺{r.remaining_balance})</span>
                      </td>
                      <td className="py-2 pr-2 text-stone-300 truncate max-w-[180px]">{r.raw_excel_text || r.notes || r.reservation_code}</td>
                      <td className="py-2 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          {Number(r.remaining_balance || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => collectReservationBalance(r)}
                              className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                            >
                              Tahsil Et
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => updateReservationStatus(r, r.status === 'checked_in' ? 'checked_out' : 'checked_in')}
                            className="px-2 py-1 rounded bg-amber-400/20 text-amber-200 hover:bg-amber-400/30"
                          >
                            {r.status === 'checked_in' ? 'Çıkış' : 'Giriş'}
                          </button>
                          {r.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => updateReservationStatus(r, 'cancelled')}
                              className="px-2 py-1 rounded bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                            >
                              İptal
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: MİSAFİRLER & KBS */}
        {activeTab === 'kbs' && (
          <div className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-serif text-xl font-bold text-white">Misafir Kimlik &amp; Emniyet KBS Kayıtları</h2>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={exportKbsCsv}
                  className="px-4 py-2 rounded-xl bg-emerald-500 text-stone-950 font-bold text-xs flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" /> KBS CSV/Excel İndir
                </button>
                <button
                  type="button"
                  onClick={exportKbsXml}
                  className="px-4 py-2 rounded-xl bg-amber-400 text-stone-950 font-bold text-xs flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" /> KBS XML İndir
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-stone-400 border-b border-white/10">
                  <tr>
                    <th className="py-2 pr-2">Ad Soyad</th>
                    <th className="py-2 pr-2">Uyruk / Kimlik</th>
                    <th className="py-2 pr-2">Cinsiyet / Yaş</th>
                    <th className="py-2 pr-2">Telefon</th>
                    <th className="py-2 pr-2">Rezervasyon</th>
                    <th className="py-2">KBS Durum</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {guests.map((g) => (
                    <tr key={g.id}>
                      <td className="py-2 pr-2 font-semibold text-white">{g.full_name}</td>
                      <td className="py-2 pr-2">{g.nationality} • {g.id_type} {g.id_number || '—'}</td>
                      <td className="py-2 pr-2">{g.gender} / {g.age || '—'}</td>
                      <td className="py-2 pr-2">{g.phone || '—'}</td>
                      <td className="py-2 pr-2 text-amber-300">{g.reservations?.reservation_code}</td>
                      <td className="py-2">
                        <button
                          type="button"
                          onClick={() => markKbsReported(g.id, !g.kbs_reported)}
                          className={`px-2.5 py-1 rounded-lg font-semibold ${
                            g.kbs_reported
                              ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                              : 'bg-amber-400/20 border border-amber-400/40 text-amber-200'
                          }`}
                        >
                          {g.kbs_reported ? 'Bildirildi ✓' : 'Bildir'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: MUTFAK KDS & STOK */}
        {activeTab === 'kds' && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 space-y-3">
              <h2 className="font-serif text-xl font-bold text-white">Canlı Mutfak &amp; Oda Servisi Siparişleri</h2>
              {orders.map((o) => (
                <div key={o.id} className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold text-white">
                      {o.order_code} • {o.source_type === 'oda' ? `Oda ${o.room_id}` : `Masa ${o.table_number || '01'}`}
                    </div>
                    <div className="text-amber-300">₺{o.total_amount} ({o.payment_method})</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => advanceOrder(o.id, o.status === 'preparing' ? 'ready' : 'delivered')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-semibold"
                  >
                    {o.status === 'preparing' ? 'Hazır İşaretle' : o.status === 'ready' ? 'Teslim Edildi' : 'Tamamlandı'}
                  </button>
                </div>
              ))}
            </div>
            <div className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 space-y-3">
              <h2 className="font-serif text-xl font-bold text-white">Arka Bahçe Kafe Stokları</h2>
              {inventory.map((inv) => (
                <div key={inv.id} className="rounded-xl bg-white/[0.04] border border-white/10 p-3 flex items-center justify-between text-xs">
                  <span>{inv.name}</span>
                  <span className="font-bold text-amber-300">{inv.quantity} {inv.unit}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: HOUSEKEEPİNG */}
        {activeTab === 'hk' && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {rooms.map((r) => (
              <div key={r.id} className="rounded-2xl bg-white/[0.06] border border-white/15 p-4 space-y-2 text-xs">
                <div className="font-bold text-white">Oda {r.room_number}</div>
                <div className="text-amber-300 uppercase font-mono">{r.housekeeping_status || 'clean'}</div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {['clean', 'dirty', 'inspecting'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => updateHkStatus(r.id, st)}
                      className="px-2 py-1 rounded bg-white/10 hover:bg-amber-400 hover:text-stone-950 font-semibold"
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 5: KASA & FİNANS */}
        {activeTab === 'finans' && (
          <div className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 space-y-3">
            <h2 className="font-serif text-xl font-bold text-white">Kasa Gelir / Gider / Avans Defteri</h2>
            <div className="space-y-2 max-h-[500px] overflow-y-auto">
              {ledger.map((l) => (
                <div key={l.id} className="rounded-xl bg-white/[0.04] border border-white/10 p-3 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-bold text-white">{l.entry_date}</span> • {l.entry_type.toUpperCase()} ({l.payment_method})
                    <div className="text-stone-400">{l.description}</div>
                  </div>
                  <span className={`font-bold ${l.entry_type === 'gelir' ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {l.entry_type === 'gelir' ? '+' : '-'}₺{l.amount}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 6: AKILLI VERİ AKTARIM SİHİRBAZI */}
        {activeTab === 'import' && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 sm:p-7 space-y-4">
              <h2 className="font-serif text-xl font-bold text-white flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-amber-400" /> WhatsApp / Metin Notundan Akıllı Aktarım
              </h2>
              <textarea
                rows={4}
                placeholder="Örnek: Oda 6 İlyas Bey 4 kişi 2026-12-07 1 gece 3500 TL nakit"
                value={waRaw}
                onChange={(e) => setWaRaw(e.target.value)}
                className="w-full rounded-2xl bg-white/5 border border-white/15 p-4 text-sm text-white"
              />
              <button
                type="button"
                onClick={() => setWaPreview(parseWhatsAppQuickNote(waRaw, rooms))}
                className="px-5 py-2.5 rounded-xl bg-amber-400 text-stone-950 font-bold text-xs"
              >
                Önizleme Oluştur
              </button>
              {waPreview && (
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 p-4 text-xs space-y-2">
                  <div>Oda #{waPreview.roomNum} • {waPreview.name} • {waPreview.checkIn} → {waPreview.checkOut} • ₺{waPreview.amount} ({waPreview.channel})</div>
                  <button
                    type="button"
                    onClick={() => {
                      setNewRes({
                        ...newRes,
                        room_id: waPreview.roomId,
                        check_in: waPreview.checkIn,
                        check_out: waPreview.checkOut,
                        guest_name: waPreview.name,
                        guest_count: waPreview.guests,
                        guest_paid_total: waPreview.amount,
                        channel: waPreview.channel,
                        payment_collector: waPreview.collector,
                      });
                      setActiveTab('pms');
                    }}
                    className="px-4 py-2 rounded-lg bg-emerald-500 text-stone-950 font-bold"
                  >
                    PMS Formuna Aktar &amp; Onayla
                  </button>
                </div>
              )}

              <div className="pt-4 border-t border-white/10 space-y-2.5 text-xs">
                <div className="font-bold text-white">0 TL WhatsApp Business Hızlı Yanıt &amp; Self Check-in Gönderici</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input placeholder="Tel (90535...)" value={waOffer.phone} onChange={(e) => setWaOffer({ ...waOffer, phone: e.target.value })} className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-white" />
                  <input placeholder="Oda No" value={waOffer.roomNum} onChange={(e) => setWaOffer({ ...waOffer, roomNum: e.target.value })} className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-white" />
                  <input placeholder="Fiyat (TL)" value={waOffer.price} onChange={(e) => setWaOffer({ ...waOffer, price: e.target.value })} className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-white" />
                  <select value={waOffer.lang} onChange={(e) => setWaOffer({ ...waOffer, lang: e.target.value })} className="rounded-lg bg-[#10192e] border border-white/15 px-2.5 py-1.5 text-white">
                    <option value="tr">Türkçe</option>
                    <option value="en">English</option>
                    <option value="ru">Русский</option>
                    <option value="ar">العربية</option>
                  </select>
                </div>
                <input placeholder="Rezervasyon Kodu (Opsiyonel: MS-...)" value={waOffer.code} onChange={(e) => setWaOffer({ ...waOffer, code: e.target.value })} className="w-full rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-white" />
                {(() => {
                  const link = waOffer.code
                    ? `https://www.modasuitehotel.com/musteri.html?checkin=${encodeURIComponent(waOffer.code)}`
                    : `https://www.modasuitehotel.com/musteri.html?oda=${waOffer.roomNum}`;
                  const msgs = {
                    tr: `Merhaba, Moda Suite Hotel (Kadıköy Moda)'ya hoş geldiniz! Oda ${waOffer.roomNum} (${waOffer.checkIn}) gecelik ₺${waOffer.price} olarak müsaittir. Check-in: 12:00 / Check-out: 11:00. Online check-in & menü linkiniz: ${link}`,
                    en: `Welcome to Moda Suite Hotel (Kadıköy Moda)! Suite ${waOffer.roomNum} (${waOffer.checkIn}) is available at ₺${waOffer.price}/night. Check-in: 12:00 / Check-out: 11:00. Self check-in & menu: ${link}`,
                    ru: `Добро пожаловать в Moda Suite Hotel! Люкс ${waOffer.roomNum} (${waOffer.checkIn}) доступен за ₺${waOffer.price}/ночь. Регистрация: ${link}`,
                    ar: `أهلاً بكم في فندق Moda Suite! الجناح ${waOffer.roomNum} (${waOffer.checkIn}) متاح بسعر ₺${waOffer.price}/الليلة. رابط تسجيل الوصول: ${link}`,
                  };
                  const cleanPhone = waOffer.phone.replace(/\D/g, '');
                  const waUrl = `https://wa.me/${cleanPhone || '905350209063'}?text=${encodeURIComponent(msgs[waOffer.lang])}`;
                  return (
                    <div className="flex flex-wrap gap-2">
                      <a href={waUrl} target="_blank" rel="noreferrer" className="px-4 py-2 rounded-lg bg-emerald-500 text-stone-950 font-bold">
                        WhatsApp Business ile Gönder
                      </a>
                      <button
                        type="button"
                        onClick={() => { navigator.clipboard?.writeText(msgs[waOffer.lang]); setStatusMsg('WhatsApp yanıt metni kopyalandı.'); }}
                        className="px-3 py-2 rounded-lg bg-white/10 text-white"
                      >
                        Metni Kopyala
                      </button>
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 sm:p-7 space-y-4 text-xs">
              <h2 className="font-serif text-xl font-bold text-white flex items-center gap-2">
                <Upload className="w-5 h-5 text-emerald-400" /> Airbnb / Expedia / Excel CSV Yükleyici
              </h2>
              <p className="text-stone-400">
                CSV dosyanızı seçin (`oda`, `giris`, `cikis`, `misafir`, `tutar`, `kanal` sütunları otomatik eşleşir, mükerrer kayıt engellenir).
              </p>
              <label className="block rounded-2xl border-2 border-dashed border-amber-400/40 bg-white/[0.03] p-6 text-center cursor-pointer hover:bg-white/[0.06]">
                <span className="font-bold text-amber-300">CSV Dosyası Seç / Sürükle-Bırak</span>
                <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleImportFile} />
              </label>
              {csvPreview.length > 0 && (
                <div className="space-y-2">
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {csvPreview.map((r, i) => (
                      <div key={i} className="rounded-lg bg-white/[0.04] p-2 flex justify-between">
                        <span>Oda {r.roomNum} • {r.guest_name}</span>
                        <span className="text-emerald-300">{r.check_in} → {r.check_out} (₺{r.guest_paid_total})</span>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={commitCsvImport}
                    className="w-full py-2.5 rounded-xl bg-emerald-500 text-stone-950 font-bold"
                  >
                    {csvPreview.length} Kaydı Supabase'e Aktar &amp; Kilitle
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 7: PAZARLAMA, SOSYAL MEDYA & İCAL */}
        {activeTab === 'marketing' && (
          <div className="grid lg:grid-cols-2 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await supabase.from('social_posts_queue').insert({
                  platform: socialPost.platform,
                  title: socialPost.title,
                  caption_tr: socialPost.caption_tr,
                  hashtags: socialPost.hashtags,
                  status: 'scheduled',
                });
                setSocialPost({ platform: 'instagram', title: '', caption_tr: '', hashtags: '#Kadıköy #ModaSuite #ArkaBahçeModa' });
                setStatusMsg('Paylaşım kuyruğuna eklendi.');
                loadAll();
              }}
              className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 space-y-3 text-xs"
            >
              <h2 className="font-serif text-xl font-bold text-white">Instagram (@moda.suit34) &amp; TikTok Planlayıcı</h2>
              <select value={socialPost.platform} onChange={(e) => setSocialPost({ ...socialPost, platform: e.target.value })} className="w-full rounded-xl bg-[#10192e] border border-white/15 px-3 py-2 text-white">
                <option value="instagram">Instagram</option>
                <option value="tiktok">TikTok</option>
                <option value="both">Instagram + TikTok</option>
              </select>
              <input required placeholder="Başlık (Örn: Oda 10 Jakuzili Teras Gün Batımı)" value={socialPost.title} onChange={(e) => setSocialPost({ ...socialPost, title: e.target.value })} className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-white" />
              <textarea required rows={3} placeholder="Gönderi Açıklaması..." value={socialPost.caption_tr} onChange={(e) => setSocialPost({ ...socialPost, caption_tr: e.target.value })} className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-white" />
              <input value={socialPost.hashtags} onChange={(e) => setSocialPost({ ...socialPost, hashtags: e.target.value })} className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-white" />
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={generateLuxuryCaption} className="py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-amber-200 font-bold">
                  ✨ TR/EN Açıklama Üret
                </button>
                <button type="submit" className="py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-bold">
                  Kuyruğa Ekle
                </button>
              </div>
              <div className="pt-3 border-t border-white/10 space-y-2">
                <div className="font-bold text-white">Google İşletme Yorumu AI Yanıt Taslağı</div>
                <input
                  placeholder="Müşteri yorumunu yapıştırın..."
                  value={reviewInput}
                  onChange={(e) => setReviewInput(e.target.value)}
                  className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-white"
                />
                <button type="button" onClick={generateReviewReply} className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-200 font-semibold">
                  Yanıt Taslağı Oluştur
                </button>
                {reviewReply && <div className="rounded-xl bg-black/30 p-2.5 text-stone-200">{reviewReply}</div>}
              </div>
              <div className="space-y-1.5 pt-2">
                {socialQueue.map((q) => (
                  <div key={q.id} className="rounded-lg bg-white/[0.04] border border-white/10 p-2.5 flex justify-between">
                    <span className="text-white font-semibold">{q.title}</span>
                    <span className="text-amber-300 uppercase">{q.platform}</span>
                  </div>
                ))}
              </div>
            </form>

            <div className="rounded-3xl bg-white/[0.06] border border-white/15 p-5 space-y-4 text-xs">
              <h2 className="font-serif text-xl font-bold text-white">Airbnb / Expedia Çift Yönlü iCal Kanal Yöneticisi</h2>
              <form onSubmit={handleAddIcalFeed} className="grid sm:grid-cols-4 gap-2">
                <select
                  value={newFeed.room_id}
                  onChange={(e) => setNewFeed({ ...newFeed, room_id: e.target.value })}
                  className="rounded-xl bg-[#10192e] border border-white/15 px-3 py-2 text-white"
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>Oda {r.room_number}</option>
                  ))}
                </select>
                <select
                  value={newFeed.channel}
                  onChange={(e) => setNewFeed({ ...newFeed, channel: e.target.value })}
                  className="rounded-xl bg-[#10192e] border border-white/15 px-3 py-2 text-white"
                >
                  <option value="airbnb">Airbnb</option>
                  <option value="expedia">Expedia</option>
                  <option value="booking">Booking.com</option>
                </select>
                <input
                  required
                  type="url"
                  placeholder="Airbnb/Expedia .ics içe aktarma linki..."
                  value={newFeed.feed_url}
                  onChange={(e) => setNewFeed({ ...newFeed, feed_url: e.target.value })}
                  className="sm:col-span-2 rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-white"
                />
                <button type="submit" className="sm:col-span-4 py-2 rounded-xl bg-emerald-500 text-stone-950 font-bold">
                  + Dış Kanal Takvimini Bağla
                </button>
              </form>

              {icalFeeds.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {icalFeeds.map((f) => (
                    <div key={f.id} className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-bold text-white">Oda {f.rooms?.room_number || f.room_id} • {f.channel.toUpperCase()}</span>
                        <div className="text-[11px] text-stone-400 truncate">{f.feed_url}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleIcalFeed(f.id, f.active)}
                          className={`px-2 py-1 rounded-lg font-semibold ${f.active ? 'bg-emerald-500/20 text-emerald-200' : 'bg-stone-500/20 text-stone-300'}`}
                        >
                          {f.active ? 'Aktif' : 'Duraklatıldı'}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteIcalFeed(f.id)}
                          className="px-2 py-1 rounded-lg bg-rose-500/20 text-rose-200"
                        >
                          Sil
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-white/10 space-y-1.5 max-h-56 overflow-y-auto">
                <p className="text-stone-400">Dışa Aktarım (Airbnb / Expedia'ya yapıştırılacak oda linkleri):</p>
                {rooms.map((r) => {
                  const exportPath = `https://moda-suite-kadikoy.vercel.app/api/ical/${r.room_number}.ics`;
                  return (
                    <div key={r.id} className="rounded-xl bg-white/[0.04] border border-white/10 p-2 flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">Oda {r.room_number}</span>
                      <code className="text-[11px] text-emerald-300 truncate">{exportPath}</code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(exportPath);
                          setStatusMsg(`Oda ${r.room_number} iCal yolu kopyalandı.`);
                        }}
                        className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                      >
                        Kopyala
                      </button>
                    </div>
                  );
                })}
              </div>

              {autoLogs.length > 0 && (
                <div className="pt-3 border-t border-white/10 space-y-1 max-h-36 overflow-y-auto">
                  <div className="font-bold text-white">Son Otomasyon &amp; Hata Logları</div>
                  {autoLogs.map((al) => (
                    <div key={al.id} className="rounded-lg bg-black/30 p-2 flex justify-between gap-2">
                      <span className="text-stone-300 truncate">{al.source}: {al.message}</span>
                      <span className={al.status === 'error' ? 'text-rose-300' : 'text-emerald-300'}>{al.status}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-3 border-t border-white/10 space-y-2">
                <div className="font-bold text-white">TV / Mi Stick &amp; Dijital Hesap Kasası (Netflix, Prime)</div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await supabase.from('hotel_digital_accounts').insert(newAcc);
                    setNewAcc({ service_name: 'Netflix', account_email: '', account_secret: '', share_with_checked_in: true, notes: '' });
                    setStatusMsg('Dijital hesap kasaya eklendi.');
                    loadAll();
                  }}
                  className="grid grid-cols-2 gap-1.5"
                >
                  <input required placeholder="Platform (Mi Stick / Netflix / Prime)" value={newAcc.service_name} onChange={(e) => setNewAcc({ ...newAcc, service_name: e.target.value })} className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-white" />
                  <input required placeholder="E-posta / Kullanıcı" value={newAcc.account_email} onChange={(e) => setNewAcc({ ...newAcc, account_email: e.target.value })} className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-white" />
                  <input required placeholder="Şifre / PIN" value={newAcc.account_secret} onChange={(e) => setNewAcc({ ...newAcc, account_secret: e.target.value })} className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-white" />
                  <label className="flex items-center gap-1.5 text-stone-300 px-2">
                    <input type="checkbox" checked={newAcc.share_with_checked_in} onChange={(e) => setNewAcc({ ...newAcc, share_with_checked_in: e.target.checked })} />
                    Check-in yapana göster
                  </label>
                  <button type="submit" className="col-span-2 py-1.5 rounded-lg bg-amber-400 text-stone-950 font-bold">
                    Kasaya Kaydet
                  </button>
                </form>
                {digitalAccounts.map((acc) => (
                  <div key={acc.id} className="rounded-lg bg-black/30 p-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-bold text-amber-300">{acc.service_name}</span> • {acc.account_email} / <span className="font-mono text-white">{acc.account_secret}</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await supabase.from('hotel_digital_accounts').update({ share_with_checked_in: !acc.share_with_checked_in }).eq('id', acc.id);
                        loadAll();
                      }}
                      className={`px-2 py-1 rounded text-[10px] font-bold ${acc.share_with_checked_in ? 'bg-emerald-500/20 text-emerald-200' : 'bg-stone-500/20 text-stone-300'}`}
                    >
                      {acc.share_with_checked_in ? 'Misafire Açık' : 'Gizli (Yönetim)'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 8: GÜVENLİK KAMERALARI (192.168.1.31) */}
        {activeTab === 'cameras' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-white/[0.06] border border-white/15 p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <h2 className="font-serif text-lg font-bold text-white">Ağ Güvenlik Kameraları (192.168.1.31 — Şifresiz Yönetim Akışı)</h2>
                <p className="text-stone-400">
                  NVR RTSP girişi yerel <code className="text-amber-300">scripts/go2rtc.yaml</code> köprüsünde saklanır; tarayıcıda kullanıcı adı/şifre sormaz. Başlatmak için: <code className="text-emerald-300">scripts\start_camera_bridge.ps1</code>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  placeholder="Dış Ağ / Mobil Tünel URL (Opsiyonel: https://...)"
                  value={camBridgeBase}
                  onChange={(e) => {
                    setCamBridgeBase(e.target.value);
                    localStorage.setItem('ms_cam_bridge', e.target.value);
                  }}
                  className="rounded-full bg-white/5 border border-white/15 px-3 py-1.5 text-white w-64"
                />
                <button
                  type="button"
                  onClick={() => setCamNonce((n) => n + 1)}
                  className="px-3 py-1.5 rounded-full bg-amber-400 text-stone-950 font-bold flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Yeniden Bağlan
                </button>
                <span className="px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 font-mono">
                  {cameras.length} Kamera Kayıtlı
                </span>
              </div>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              {cameras.map((cam) => {
                const base = camBridgeBase.trim().replace(/\/$/, '');
                const srcUrl = base ? `${base}/stream.html?src=cam${cam.channel_num}` : cam.stream_url;
                return (
                <div key={cam.id} className="rounded-3xl overflow-hidden bg-white/[0.06] border border-white/15">
                  <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between text-xs">
                    <span className="font-bold text-white">{cam.name}</span>
                    <span className="text-amber-300 font-mono">{cam.ip_address} • CH {cam.channel_num}</span>
                  </div>
                  <div className="aspect-video bg-black/70 relative flex items-center justify-center">
                    {srcUrl ? (
                      <iframe
                        key={`${cam.id}-${camNonce}-${base}`}
                        title={cam.name}
                        src={srcUrl}
                        className="w-full h-full border-0"
                        allow="autoplay; fullscreen"
                      />
                    ) : (
                      <span className="text-xs text-stone-400">{cam.rtsp_url}</span>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
