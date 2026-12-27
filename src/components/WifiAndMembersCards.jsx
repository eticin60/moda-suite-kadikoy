import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';

// Panel → Wi-Fi sekmesi. Şifreler yalnız veritabanında durur; misafir bunları ancak odaya girişi yapılınca görür.
// Satır adı "Wi-Fi • Bölge" biçimindedir (misafir sayfası, hoş geldin mesajı ve bot bu önekle bulur).
const NETWORKS = [
  { area: '1. Kat & Lobi', ssid: 'MODASUITKAT1' },
  { area: '1. Kat Hızlı', ssid: 'MODASUITKAT1 5ghz' },
  { area: '2. Kat', ssid: 'MODASUITKAT2' },
  { area: 'Arka Bahçe', ssid: 'MODA SUİT BAHÇE' },
];
const input = 'min-w-0 w-full rounded-xl bg-[#0e1933] border border-white/15 px-3 py-2 text-white text-sm';

export function WifiNetworksCard({ accounts, onSaved, notify }) {
  const saved = (accounts || []).filter((a) => /^wi-?fi/i.test(a.service_name || ''));
  const names = [...NETWORKS.map((n) => n.area), ...saved.map((a) => a.service_name.replace(/^wi-?fi\s*•?\s*/i, '')).filter((a) => a && !NETWORKS.some((n) => n.area === a))];
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState('');
  const rowFor = (area) => saved.find((a) => a.service_name === `Wi-Fi • ${area}`);
  const save = async (area) => {
    const row = rowFor(area);
    const d = draft[area] || {};
    const ssid = (d.ssid ?? row?.account_email ?? NETWORKS.find((n) => n.area === area)?.ssid ?? '').trim();
    const pass = (d.pass ?? row?.account_secret ?? '').trim();
    if (!ssid || pass.length < 8) { notify('⚠️ Ağ adını yazın; Wi-Fi şifresi en az 8 karakter olmalı.'); return; }
    setBusy(area);
    const body = { service_name: `Wi-Fi • ${area}`, account_email: ssid, account_secret: pass, share_with_checked_in: true };
    const { error } = row
      ? await supabase.from('hotel_digital_accounts').update(body).eq('id', row.id)
      : await supabase.from('hotel_digital_accounts').insert(body);
    setBusy('');
    if (error) { notify(`⚠️ Wi-Fi kaydedilemedi: ${error.message}`); return; }
    setDraft((p) => ({ ...p, [area]: undefined }));
    notify(`📶 ${ssid} kaydedildi. Odaya girişi yapılan misafir şifreyi kendi sayfasında görür.`);
    onSaved();
  };
  return (
    <div className="rounded-2xl bg-black/35 border border-white/10 p-3 space-y-2">
      <div className="font-bold text-white text-sm">Misafire gösterilen Wi-Fi ağları</div>
      <p className="text-xs text-gray-300">Şifreyi yazıp kaydedin. Yalnız odaya girişi yapılmış misafir görür; çıkış yapınca kapanır.</p>
      {names.map((area) => {
        const row = rowFor(area);
        const d = draft[area] || {};
        const set = (k) => (e) => setDraft((p) => ({ ...p, [area]: { ...p[area], [k]: e.target.value } }));
        return (
          <div key={area} className="grid grid-cols-1 sm:grid-cols-[8rem_1fr_1fr_auto] gap-2 sm:items-center rounded-xl bg-white/[0.05] p-2">
            <span className="text-sm font-semibold text-sky-200">{area}{row ? '' : <span className="block text-[11px] font-normal text-amber-300">Şifre girilmedi</span>}</span>
            <input aria-label={`${area} ağ adı`} value={d.ssid ?? row?.account_email ?? NETWORKS.find((n) => n.area === area)?.ssid ?? ''} onChange={set('ssid')} className={input} placeholder="Ağ adı" />
            <input aria-label={`${area} şifresi`} value={d.pass ?? row?.account_secret ?? ''} onChange={set('pass')} className={`${input} font-mono text-amber-200`} placeholder="Şifre" autoComplete="off" />
            <button type="button" disabled={busy === area} onClick={() => save(area)} className="min-h-10 px-4 rounded-xl bg-amber-400 text-black font-bold text-sm disabled:opacity-60">{busy === area ? 'Kaydediliyor' : 'Kaydet'}</button>
          </div>
        );
      })}
    </div>
  );
}

export function CafeMembersCard({ notify }) {
  const [members, setMembers] = useState(null);
  const [failed, setFailed] = useState('');
  const [asking, setAsking] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('cafe_customers').select('id,full_name,phone,created_at').order('created_at', { ascending: false }).limit(200);
    setFailed(error ? error.message : '');
    setMembers(data || []);
  }, []);
  useEffect(() => { load(); }, [load]);
  const reset = async (m) => {
    setAsking('');
    const { error } = await supabase.from('cafe_customers').update({ password_hash: null }).eq('id', m.id);
    notify(error ? `⚠️ Şifre sıfırlanamadı: ${error.message}` : `🌿 ${m.full_name} şifresi sıfırlandı. Aynı telefonla yeniden kayıt olup yeni şifre belirler.`);
  };
  return (
    <div className="rounded-3xl bg-[#142344]/90 border border-white/10 p-4 space-y-2.5">
      <h3 className="font-bold text-white text-sm">🌿 Arka Bahçe üyeleri{members?.length ? ` (${members.length})` : ''}</h3>
      {failed && <p className="text-sm text-rose-300">Üyeler okunamadı: {failed}</p>}
      {members && !members.length && !failed && <p className="text-sm text-gray-300">Henüz üye yok. Misafir, bahçe sayfasındaki “Kayıt ol” ile üye olur.</p>}
      <div className="space-y-1.5 max-h-72 overflow-y-auto">
        {(members || []).map((m) => (
          <div key={m.id} className="rounded-xl bg-white/[0.06] p-2 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="min-w-0"><strong className="text-white">{m.full_name}</strong> <span className="text-gray-300">{m.phone}</span></span>
            {asking === m.id
              ? <span className="flex gap-1.5"><button type="button" onClick={() => reset(m)} className="min-h-9 px-3 rounded-lg bg-rose-500 text-white font-bold">Evet, sıfırla</button><button type="button" onClick={() => setAsking('')} className="min-h-9 px-3 rounded-lg bg-white/10 text-white">Vazgeç</button></span>
              : <button type="button" onClick={() => setAsking(m.id)} className="min-h-9 px-3 rounded-lg bg-white/10 text-white font-semibold">Şifreyi sıfırla</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
