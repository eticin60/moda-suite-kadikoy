import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { attributeReservations } from '../lib/leadSource';

const lira = (n) => `₺${Math.round(n).toLocaleString('tr-TR')}`;
const day = (s) => String(s || '').slice(0, 10).split('-').reverse().slice(0, 2).join('.');
const isAd = (s) => /Reklam$/.test(s);

// Reklamdan veya sosyal medyadan gelen misafirler: rezervasyonlar + WhatsApp'tan yazanlar (son 90 gün)
export default function LeadSourcesCard() {
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const since = new Date(Date.now() - 90 * 864e5).toISOString();
      const [res, leads] = await Promise.all([
        supabase.from('reservations')
          .select('id,reservation_code,status,created_at,check_in,check_out,guest_paid_total,currency,notes,rooms(room_number),reservation_guests(full_name,phone)')
          .gte('created_at', since).not('channel', 'in', '(airbnb,expedia,booking,hotels_com)').order('created_at', { ascending: false }).limit(1000),
        supabase.from('automation_logs').select('status,created_at,details').eq('job_name', 'lead_source')
          .gte('created_at', since).order('created_at', { ascending: false }).limit(1000),
      ]);
      if (!alive) return;
      if (res.error || leads.error) { setData({ error: (res.error || leads.error).message }); return; }
      setData({ rows: attributeReservations(res.data || [], leads.data || []), leads: leads.data || [] });
    })();
    return () => { alive = false; };
  }, []);

  if (!data) return null;
  if (data.error) return <div className="rounded-2xl border border-rose-400/40 bg-black/40 p-4 text-rose-200">Reklam kaynakları okunamadı: {data.error}</div>;

  const live = data.rows.filter((x) => !['cancelled', 'no_show'].includes(x.r.status));
  const totals = {};
  const slot = (s) => (totals[s] ??= { rez: 0, tl: 0, wa: 0 });
  live.forEach((x) => { const t = slot(x.source); t.rez += 1; if ((x.r.currency || 'TRY') === 'TRY') t.tl += Number(x.r.guest_paid_total || 0); });
  data.leads.forEach((x) => { slot(x.details?.source || '?').wa += 1; });
  const list = Object.entries(totals).sort((a, b) => isAd(b[0]) - isAd(a[0]) || b[1].rez - a[1].rez || b[1].wa - a[1].wa);

  return (
    <div className="space-y-3 rounded-2xl border border-fuchsia-400/40 bg-black/40 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-bold text-fuchsia-200">📣 Reklamdan gelen rezervasyonlar</div>
        <div className="text-[11px] text-gray-400">Son 90 gün. Kaynağı bilinmeyen rezervasyon burada görünmez.</div>
      </div>
      {list.length === 0 ? (
        <p className="text-gray-300">Henüz kaynağı bilinen rezervasyon veya WhatsApp mesajı yok.</p>
      ) : (
        <table className="w-full text-left text-[12px]">
          <thead className="text-gray-400"><tr><th className="py-1 font-semibold">Kaynak</th><th className="text-right font-semibold">WhatsApp</th><th className="text-right font-semibold">Rezervasyon</th><th className="text-right font-semibold">Tutar</th></tr></thead>
          <tbody>
            {list.map(([s, t]) => (
              <tr key={s} className="border-t border-white/10">
                <td className={`py-1.5 ${isAd(s) ? 'font-bold text-fuchsia-200' : 'text-gray-200'}`}>{s}</td>
                <td className="text-right tabular-nums text-gray-200">{t.wa}</td>
                <td className="text-right font-bold tabular-nums text-white">{t.rez}</td>
                <td className="text-right font-bold tabular-nums text-emerald-300">{t.tl ? lira(t.tl) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data.rows.slice(0, 12).map((x) => (
        <div key={x.r.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-t border-white/10 pt-2 text-[12px]">
          <span className="text-white">
            Oda {x.r.rooms?.room_number ?? '?'} • {x.r.reservation_guests?.[0]?.full_name || x.r.reservation_code} • {day(x.r.check_in)}–{day(x.r.check_out)}
            {['cancelled', 'no_show'].includes(x.r.status) && <b className="text-rose-300"> • iptal</b>}
          </span>
          <span className="text-fuchsia-200">{x.source}{x.campaign ? ` • kampanya ${x.campaign}` : ''} ({x.via})</span>
        </div>
      ))}
    </div>
  );
}
