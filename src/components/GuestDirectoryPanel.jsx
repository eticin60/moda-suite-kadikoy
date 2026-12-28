// 👤 Misafir Rehberi: konaklama değil KİŞİ bazlı arşiv.
// Aynı kişinin tüm konaklamaları (oda, tarih, kanal, ödeme, yanındakiler), kimlik / KBS durumu,
// iletişim, plaka ve toplam harcaması tek kartta. Türkçe karakter duyarsız anında arama.
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { formatPhoneDisplay } from '../utils/phone';

const TAKEOVER = '2026-12-01';

const norm = (v) => String(v || '')
  .toLocaleLowerCase('tr-TR')
  .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\s+/g, ' ')
  .trim();
const digits = (v) => String(v || '').replace(/\D/g, '');
const fmtTry = (n) => `₺${Math.round(Number(n) || 0).toLocaleString('tr-TR')}`;
const fmtD = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const maskId = (v) => {
  const s = String(v || '');
  return s.length <= 4 ? s : `${'•'.repeat(Math.max(0, s.length - 4))}${s.slice(-4)}`;
};
const isTurkish = (nat) => !nat || /^(tr|tur|turkey|türkiye|turkiye|tc|t\.c\.)$/i.test(String(nat).trim());
const CH = { airbnb: 'Airbnb', expedia: 'Expedia', booking: 'Booking', direct: 'Direkt', phone: 'Telefon', whatsapp: 'WhatsApp', walk_in: 'Kapıdan' };

function personKey(g) {
  const idn = digits(g.id_number).length >= 6 ? String(g.id_number).toUpperCase().replace(/\s/g, '') : '';
  if (idn) return `id:${idn}`;
  const name = norm(g.full_name || `${g.first_name || ''} ${g.last_name || ''}`);
  const ph = digits(g.phone).slice(-10);
  if (name && ph) return `np:${name}|${ph}`;
  return name ? `n:${name}` : '';
}

export default function GuestDirectoryPanel({ rooms = [], fallbackReservations = [], fxRates = {}, onOpenRes, canQueryDb = true, onRevealId }) {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('last');
  const [openKey, setOpenKey] = useState(null);
  const [revealed, setRevealed] = useState({});
  const [limit, setLimit] = useState(30);

  useEffect(() => {
    if (!canQueryDb) return undefined;
    let alive = true;
    setLoading(true);
    supabase
      .from('reservations')
      .select('id,reservation_code,room_id,check_in,check_out,nights,channel,status,guest_count,guest_paid_total,paid_amount,folio_extras_total,currency,notes,raw_excel_text,payment_breakdown,external_reservation_id,rooms(room_number,name),reservation_guests(*)')
      .or(`check_in.gte.${TAKEOVER},check_out.gte.${TAKEOVER}`)
      .neq('status', 'blocked')
      .order('check_in', { ascending: false })
      .limit(3000)
      .then(({ data, error }) => {
        if (!alive) return;
        setLoading(false);
        if (!error && Array.isArray(data)) setRows(data);
      });
    return () => { alive = false; };
  }, [canQueryDb]);

  const source = rows || fallbackReservations || [];
  const roomNo = (r) => r.rooms?.room_number || rooms.find((x) => x.id === r.room_id)?.room_number || r.room_id;
  const fx = (cur) => (cur === 'EUR' ? Number(fxRates.EUR || 0) || 1 : cur === 'USD' ? Number(fxRates.USD || 0) || 1 : 1);
  const today = new Date().toISOString().slice(0, 10);

  const people = useMemo(() => {
    const map = new Map();
    for (const r of source) {
      if (!r || r.status === 'blocked') continue;
      const guests = r.reservation_guests || [];
      const stayVal = (Number(r.guest_paid_total || 0) + Number(r.folio_extras_total || 0)) * fx(r.currency);
      guests.forEach((g, idx) => {
        const key = personKey(g);
        if (!key) return;
        let p = map.get(key);
        if (!p) {
          p = { key, name: '', ids: new Set(), idType: '', nationality: '', phones: new Set(), emails: new Set(), plates: new Set(), birth: '', gender: '', stays: [], hasDoc: false, kbsMissing: 0, idMissing: 0, photo: '' };
          map.set(key, p);
        }
        const nm = g.full_name || `${g.first_name || ''} ${g.last_name || ''}`.trim();
        if (nm.length > p.name.length) p.name = nm;
        if (g.id_number) p.ids.add(String(g.id_number).toUpperCase());
        if (g.id_type) p.idType = g.id_type;
        if (g.nationality) p.nationality = g.nationality;
        if (g.phone) p.phones.add(g.phone);
        if (g.email) p.emails.add(g.email);
        if (g.vehicle_plate) p.plates.add(String(g.vehicle_plate).toUpperCase());
        if (g.birth_date) p.birth = g.birth_date;
        if (g.gender) p.gender = g.gender;
        if (g.id_document_path) p.hasDoc = true;
        const cancelled = ['cancelled', 'no_show'].includes(r.status);
        if (!cancelled && r.check_in <= today && !g.kbs_reported) p.kbsMissing += 1;
        if (!cancelled && !g.id_number) p.idMissing += 1;
        p.stays.push({
          r,
          primary: g.is_primary_guest || idx === 0,
          companions: guests.filter((x) => x !== g).map((x) => x.full_name).filter(Boolean),
          value: cancelled ? 0 : (g.is_primary_guest || idx === 0 ? stayVal : 0),
          kbs: !!g.kbs_reported,
          cancelled,
        });
      });
    }
    const list = [...map.values()].map((p) => {
      const valid = p.stays.filter((s) => !s.cancelled);
      const sorted = [...p.stays].sort((a, b) => String(b.r.check_in).localeCompare(String(a.r.check_in)));
      const roomsSet = [...new Set(valid.map((s) => String(roomNo(s.r))))].sort((a, b) => Number(a) - Number(b));
      const channels = [...new Set(valid.map((s) => s.r.channel || 'direct'))];
      const nights = valid.reduce((n, s) => n + Math.max(1, Number(s.r.nights || 0) || Math.round((new Date(s.r.check_out) - new Date(s.r.check_in)) / 86400000) || 1), 0);
      const spend = valid.reduce((n, s) => n + s.value, 0);
      const inHouse = valid.some((s) => s.r.status === 'checked_in');
      const upcoming = valid.some((s) => s.r.check_in > today && s.r.status !== 'checked_out');
      const hay = norm([
        p.name, ...p.ids, ...p.phones, ...[...p.phones].map(digits), ...p.emails, ...p.plates, p.nationality,
        ...roomsSet.map((x) => `oda ${x}`), ...channels.map((c) => CH[c] || c),
        ...p.stays.flatMap((s) => [s.r.reservation_code, s.r.external_reservation_id, s.r.payment_breakdown?.confirmation_code, s.r.check_in, s.r.notes, ...s.companions]),
      ].filter(Boolean).join(' '));
      return { ...p, stays: sorted, visits: valid.length, roomsSet, channels, nights, spend, inHouse, upcoming, first: valid.map((s) => s.r.check_in).sort()[0], last: sorted[0]?.r.check_in, hay, foreign: !isTurkish(p.nationality) };
    });
    return list;
  }, [source, rooms, fxRates]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => ({
    total: people.length,
    repeat: people.filter((p) => p.visits >= 2).length,
    inHouse: people.filter((p) => p.inHouse).length,
    idMissing: people.filter((p) => p.idMissing > 0).length,
    kbsMissing: people.filter((p) => p.kbsMissing > 0).length,
    foreign: people.filter((p) => p.foreign).length,
  }), [people]);

  const filtered = useMemo(() => {
    const terms = norm(q).split(' ').filter(Boolean);
    let list = people.filter((p) => terms.every((t) => p.hay.includes(t)));
    if (filter === 'repeat') list = list.filter((p) => p.visits >= 2);
    if (filter === 'inhouse') list = list.filter((p) => p.inHouse);
    if (filter === 'upcoming') list = list.filter((p) => p.upcoming);
    if (filter === 'idmissing') list = list.filter((p) => p.idMissing > 0);
    if (filter === 'kbs') list = list.filter((p) => p.kbsMissing > 0);
    if (filter === 'foreign') list = list.filter((p) => p.foreign);
    const cmp = {
      last: (a, b) => String(b.last || '').localeCompare(String(a.last || '')),
      visits: (a, b) => b.visits - a.visits || b.nights - a.nights,
      spend: (a, b) => b.spend - a.spend,
      name: (a, b) => a.name.localeCompare(b.name, 'tr'),
    }[sort];
    return [...list].sort(cmp);
  }, [people, q, filter, sort]);

  const exportCsv = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['Ad Soyad', 'Uyruk', 'Kimlik Türü', 'Kimlik No', 'Telefon', 'E-posta', 'Plaka', 'Konaklama', 'Gece', 'Harcama TL', 'Odalar', 'Kanallar', 'İlk', 'Son', 'KBS Eksik', 'Kimlik Eksik'];
    const lines = filtered.map((p) => [p.name, p.nationality, p.idType, [...p.ids].join(' / '), [...p.phones].join(' / '), [...p.emails].join(' / '), [...p.plates].join(' / '), p.visits, p.nights, Math.round(p.spend), p.roomsSet.join(','), p.channels.map((c) => CH[c] || c).join(','), p.first, p.last, p.kbsMissing, p.idMissing].map(esc).join(','));
    const blob = new Blob([`﻿${head.map(esc).join(',')}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `misafir-rehberi-${today}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const chips = [
    { id: 'all', label: `Tümü (${stats.total})` },
    { id: 'inhouse', label: `🛏️ Şu an otelde (${stats.inHouse})` },
    { id: 'upcoming', label: '📅 Gelecek' },
    { id: 'repeat', label: `🔁 Tekrar gelen (${stats.repeat})` },
    { id: 'idmissing', label: `🪪 Kimlik eksik (${stats.idMissing})` },
    { id: 'kbs', label: `🚔 KBS bildirilmemiş (${stats.kbsMissing})` },
    { id: 'foreign', label: `🌍 Yabancı (${stats.foreign})` },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-[#13234a]/95 border border-sky-400/25 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-lg font-bold text-white">👤 Misafir Rehberi (kişi bazlı)</h3>
            <p className="text-[11px] text-gray-400">Her misafir tek kart: kaldığı tüm odalar, tarihler, yanındakiler, kimlik, KBS, iletişim, plaka, toplam harcama. 1 Aralık 2026 sonrası.</p>
          </div>
          <div className="flex gap-2">
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="px-2.5 py-2 rounded-xl bg-[#101c36] border border-white/15 text-xs text-white">
              <option value="last">Sırala: Son gelen</option>
              <option value="visits">Sırala: En çok gelen</option>
              <option value="spend">Sırala: En çok harcayan</option>
              <option value="name">Sırala: İsim (A-Z)</option>
            </select>
            <button type="button" onClick={exportCsv} className="px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-100 text-xs font-bold">⬇️ Excel (CSV)</button>
          </div>
        </div>
        <input
          type="search"
          value={q}
          onChange={(e) => { setQ(e.target.value); setLimit(30); }}
          placeholder="İsim, telefon, oda, kod ara" aria-label="Ara: isim, TC/pasaport, telefon, e-posta, plaka, oda 4, airbnb, rezervasyon kodu, tarih (2026-12-12)"
          className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-sky-400/60"
        />
        <div className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button key={c.id} type="button" onClick={() => { setFilter(c.id); setLimit(30); }}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border ${filter === c.id ? 'bg-sky-400 text-slate-950 border-sky-300' : 'bg-white/[0.04] border-white/10 text-gray-300 hover:bg-white/10'}`}>
              {c.label}
            </button>
          ))}
        </div>
        {loading && <div className="text-[11px] text-gray-400">Arşiv yükleniyor…</div>}
        {!canQueryDb && <div className="text-[11px] text-amber-300">Personel girişinde yalnız panele yüklenen son kayıtlar görünür. Tam arşiv yönetici girişinde.</div>}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-3xl bg-[#182a50]/80 border border-white/10 p-8 text-center text-sm text-gray-400">Aramaya uyan misafir yok.</div>
      ) : (
        <div className="space-y-2">
          {filtered.slice(0, limit).map((p) => {
            const open = openKey === p.key;
            const idShown = revealed[p.key];
            return (
              <div key={p.key} className={`rounded-2xl border ${p.inHouse ? 'border-rose-400/40 bg-rose-950/20' : 'border-white/10 bg-[#152547]/90'} p-3`}>
                <button type="button" onClick={() => setOpenKey(open ? null : p.key)} className="w-full text-left flex flex-wrap items-center gap-x-4 gap-y-1">
                  <div className="min-w-[180px] flex-1">
                    <div className="font-bold text-white text-sm">
                      {p.name || 'İsimsiz'}
                      {p.visits >= 2 && <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 text-[10px]">🔁 {p.visits}. ziyaret</span>}
                      {p.inHouse && <span className="ml-1 inline-block whitespace-nowrap px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-200 text-[10px]">Otelde</span>}
                    </div>
                    <div className="text-[11px] text-gray-400">
                      {p.nationality || 'Uyruk ?'} • {p.idType || 'kimlik'} {p.ids.size ? maskId([...p.ids][0]) : <span className="text-amber-300">yok</span>}
                      {p.phones.size > 0 && <> • 📞 {formatPhoneDisplay([...p.phones][0])}</>}
                    </div>
                  </div>
                  <div className="text-[11px] text-gray-300">Oda: <strong className="text-white">{p.roomsSet.join(', ') || '—'}</strong></div>
                  <div className="text-[11px] text-gray-300">{p.nights} gece</div>
                  <div className="text-[11px] text-emerald-300 font-bold">{fmtTry(p.spend)}</div>
                  <div className="text-[11px] text-gray-400">Son: {fmtD(p.last)}</div>
                  <div className="flex gap-1">
                    {p.idMissing > 0 && <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px]">🪪 eksik</span>}
                    {p.kbsMissing > 0 && <span className="px-1.5 py-0.5 rounded bg-red-500/25 text-red-200 text-[10px]">🚔 KBS</span>}
                    {p.hasDoc && <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 text-[10px]">📷 belge</span>}
                  </div>
                  <span className="text-gray-400 text-xs">{open ? '▲' : '▼'}</span>
                </button>

                {open && (
                  <div className="mt-3 pt-3 border-t border-white/10 grid lg:grid-cols-3 gap-3 text-[11px]">
                    <div className="space-y-1 text-gray-300">
                      <div className="font-bold text-white mb-1">Kimlik & İletişim</div>
                      <div>Kimlik: {p.idType || '—'}{' '}
                        {p.ids.size ? (
                          <>
                            <span className="font-mono text-white">{idShown ? [...p.ids].join(' / ') : maskId([...p.ids][0])}</span>{' '}
                            {!idShown && (
                              <button type="button" className="underline text-sky-300" onClick={() => { setRevealed((m) => ({ ...m, [p.key]: true })); onRevealId?.(p); }}>göster</button>
                            )}
                          </>
                        ) : <span className="text-amber-300">kayıtlı değil</span>}
                      </div>
                      <div>Uyruk: {p.nationality || '—'}{p.birth && <> • Doğum: {fmtD(p.birth)}</>}{p.gender && <> • {p.gender}</>}</div>
                      <div>Telefon: {p.phones.size ? [...p.phones].map((ph) => (
                        <a key={ph} href={`https://wa.me/${digits(ph)}`} target="_blank" rel="noreferrer" className="text-emerald-300 underline mr-2">{ph}</a>
                      )) : '—'}</div>
                      <div>E-posta: {p.emails.size ? [...p.emails].join(', ') : '—'}</div>
                      <div>Plaka: {p.plates.size ? [...p.plates].join(', ') : '—'}</div>
                      <div>Kanallar: {p.channels.map((c) => CH[c] || c).join(', ') || '—'}</div>
                      <div>İlk geliş: {fmtD(p.first)} • Toplam {p.visits} konaklama, {p.nights} gece, {fmtTry(p.spend)}</div>
                    </div>
                    <div className="lg:col-span-2 space-y-1.5">
                      <div className="font-bold text-white">Konaklama geçmişi</div>
                      {p.stays.map((s) => (
                        <div key={s.r.id} className={`rounded-xl border px-2.5 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 ${s.cancelled ? 'border-white/5 opacity-50' : 'border-white/10 bg-black/20'}`}>
                          <span className="font-bold text-amber-200">Oda {roomNo(s.r)}</span>
                          <span className="text-white">{fmtD(s.r.check_in)} → {fmtD(s.r.check_out)}</span>
                          <span className="text-gray-400">{CH[s.r.channel] || s.r.channel || 'Direkt'}</span>
                          <span className="text-gray-400 font-mono">{s.r.reservation_code}</span>
                          <span className="text-gray-300">{s.cancelled ? (s.r.status === 'no_show' ? 'Gelmedi' : 'İptal') : s.r.status === 'checked_in' ? 'Odada' : s.r.status === 'checked_out' ? 'Çıktı' : 'Bekleniyor'}</span>
                          {s.primary && !s.cancelled && <span className="text-emerald-300">{s.r.currency === 'EUR' ? `€${Number(s.r.guest_paid_total || 0).toLocaleString('tr-TR')}` : fmtTry(s.r.guest_paid_total)}</span>}
                          {!s.cancelled && (s.kbs ? <span className="text-emerald-400">KBS ✓</span> : s.r.check_in <= today ? <span className="text-red-300">KBS ✗</span> : null)}
                          {s.companions.length > 0 && <span className="text-gray-400">👥 {s.companions.join(', ')}</span>}
                          {onOpenRes && <button type="button" onClick={() => onOpenRes(s.r)} className="ml-auto px-2 py-0.5 rounded-lg bg-sky-500/20 border border-sky-400/40 text-sky-100 font-bold">Aç</button>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {filtered.length > limit && (
            <button type="button" onClick={() => setLimit((n) => n + 30)} className="w-full py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-gray-200 font-bold">
              Daha fazla göster ({filtered.length - limit} kaldı)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
