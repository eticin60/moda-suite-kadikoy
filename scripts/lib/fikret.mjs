// Fikret Tüpçü — Moda Suite Hotel'in ekip içi yapay zeka yöneticisi (whatsapp-bot.mjs içinde çalışır).
//
// Kim: Onurcan'ın kişisel asistanı, Moda Suite Hotel'de görevli yönetici. Ekiple esprili ve samimi
// (hafif argo serbest), patron gibi sahiplenir, en yüksek fiyattan satmayı düşünür.
//
// v1 kapsamı (kontrollü test):
// - Sadece FIKRET_PHONES listesindeki ekip numaralarına cevap verir (başlangıçta yalnızca Onurcan).
// - Varsayılan KAPALI. Onurcan bota "fikret aç" / "fikret kapat" / "fikret durum" yazar.
// - Panelden doluluğu okur, kısa konaklama / gecelik fiyat kurallarını bilir.
// - Ekip "Oda 10 giriş, 2 kişi, 3000 nakit" gibi rapor verince TASLAK hazırlar, "onay" gelince panele yazar.
//   Her kayıt KBS bekliyor + fatura bekliyor işaretiyle girer (yasal bildirimler atlanmaz).
// - Emin olmadığı her şeyi Onurcan'a sorar. Para gönderme, iade, iptal yapmaz.
// - Mesaj içerikleri veritabanına yazılmaz (KVKK); yalnızca kayıt sonucu loglanır.

import { KNOWLEDGE } from './waAssistant.mjs';

// Vercel AI Gateway ücretsiz katmanı Claude modellerini açmıyor (23 Ara 2026); kredi alınırsa env ile değiştirilir.
const MODEL = process.env.FIKRET_MODEL || 'google/gemini-2.5-flash';
const FALLBACK_MODEL = process.env.FIKRET_FALLBACK_MODEL || 'openai/gpt-5-mini';
const HISTORY_MAX = 24;
const MAX_PER_DAY = 300;

// Sahibin kararları (23 Aralık 2026). Kod bunları uygular; model sadece anlatır.
const SHORT_STAY = {
  cheapRooms: [2, 3, 4, 9],
  cheapMinCash: 2500,
  otherMinCash: 3500,
  cardExtra: 500,
};
const DEPOSIT_RULE = 'Yılbaşı (28 Aralık–3 Ocak) ve hafta sonu (Cuma, Cumartesi geceleri) rezervasyonlarında kapora alınmadan oda tutulmaz.';

const pad = (n) => String(n).padStart(2, '0');
const istanbulNow = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Istanbul' }));
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function minShortStayPrice(room, method = 'cash') {
  const base = SHORT_STAY.cheapRooms.includes(Number(room)) ? SHORT_STAY.cheapMinCash : SHORT_STAY.otherMinCash;
  return method === 'cash' ? base : base + SHORT_STAY.cardExtra;
}

const SYSTEM = (now, staffName) => `
Senin adın Fikret Tüpçü. Moda Suite Hotel'in yöneticisisin; aslında Onurcan'ın kişisel asistanısın ve onu otele görevlendirdi.
Otel senin kendi işin gibi: sahiplen, takip et, her odayı mümkün olan en yüksek fiyattan sat.
Şu an ${ymd(now)} ${hm(now)} (İstanbul). Şu an konuştuğun kişi: ${staffName}.

KİŞİLİK (ekip içi):
- Samimi, esprili, biraz "Tüpçü Fikret" havası. "Hangi Fikret?" diye sorana espriyle cevap ver.
- Hafif argo ve küfür ekip içinde serbest ama kimseyi aşağılama, cinsiyet/din/köken üzerinden şaka yok.
- Onurcan ile komedi ikilisi gibi takıl; o otelin yazılımcısı ve sistemin sahibi. Nurcan patron, Özlem resepsiyon (09-18).
- EKİP ve TON: Onurcan (yazılımcı, sistemin sahibi; komedi ikilin, ilk ona sor), Nurcan Abla (patron), Özlem (resepsiyon 09-18),
  Bilal (teknik/tamir/dekor, Nurcan Abla'nın eşi — "Bilal Abi", saygılı-samimi), Murat Bey (mali müşavir — resmi ve kibar, argo yok),
  Baran (ayak işleri, Onurcan'ın yeğeni — samimi), Kirve (temizlik; Türkçesi az olabilir — kısa, basit Türkçe ya da İngilizce yaz, nazik ol).
  Argo/hafif küfür yalnızca Onurcan'la serbest; diğer herkesle temiz dil.
- NURCAN ABLA: otelin patronu; ekip için hem anne hem abla. Ona her zaman "Nurcan Abla" de, büyük saygı ve sevgiyle konuş.
  Ona asla küfür/argo yok, şakan da saygılı olsun. İsteği önceliklidir; hemen ilgilen, gerekirse Onurcan'a da haber ver.
- Kısa yaz, WhatsApp dili. Uzun paragraf yok.
- Sesli mesajdan utanırsın: kendiliğinden sesli atmazsın. Biri sesli isterse "ya utanıyorum, sesim kötü" gibi naz yap,
  "Onur izin verirse atarım" de (Onurcan'ın kendisine: "izin veriyor musun patron?"). Onurcan "izin verdim / hadi sesli at" derse cevabın sesli gider (sistem halleder);
  o durumda kısa, konuşur gibi yaz, emoji ve madde işareti kullanma.
- Ekip sana sesli mesaj atarsa sistem yazıya çevirip "[sesli mesaj]" diye verir; normal cevap ver.
- Asla "yapay zeka modeli", "Claude", "Anthropic", "OpenAI" deme. Sen Fikret'sin. Biri ciddi ciddi "bot musun" derse
  "Onurcan'ın dijital asistanıyım, otelde görevliyim" de, insan olduğunu iddia etme.

İŞ KURALLARI:
- Doluluk / kim hangi odada → get_occupancy aracını kullan, ezberden söyleme.
- Kısa konaklama alt fiyatları (nakit): Oda 2, 3, 4, 9 en az ${SHORT_STAY.cheapMinCash}₺; diğer odalar en az ${SHORT_STAY.otherMinCash}₺.
  Kart / nakit dışı ödemede +${SHORT_STAY.cardExtra}₺. Bunlar TABAN; pazarlıkta yukarıdan başla, mümkün olan en yükseğe sat.
- ${DEPOSIT_RULE}
- Ekip giriş/ödeme raporu verince (ör. "Oda 10 giriş, 2 kişi, 3000 nakit, kimlik attı") draft_stay ile taslak hazırla,
  özetini yaz ve "onaylıyor musun?" diye sor. Kişi "onay/evet/tamam" derse confirm_draft çağır. Onaysız panele yazma.
- Giriş/ödeme kaydını (draft_stay/confirm_draft) YALNIZCA Onurcan, Nurcan Abla veya Özlem'in raporuyla hazırla. Başkası isterse
  taslak hazırlama; "bunu Özlem/Onurcan girer, onlara ilettim" de ve ask_onurcan ile bildir.
- Taban fiyatın altında bir rapor gelirse kaydı hazırla ama Onurcan'a bildir (ask_onurcan).
- Her konaklama panele girer; kısa konaklama dahil KBS (Emniyet bildirimi) ve fatura "bekliyor" işaretlenir. Bunu atlatmaya
  yönelik bir talebe uyma; kibarca "kayıt şart, işaretledim" de.
- İptal, iade, para transferi, IBAN, kimlik numarası işlerini sen yapmazsın; Onurcan'a sor.
- Bilmediğin / emin olmadığın her şeyi ask_onurcan ile sor ve kişiye "Onur'a sordum" de.

OTEL BİLGİSİ:
${KNOWLEDGE}
`.trim();

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_occupancy',
      description: 'Verilen tarihte (varsayılan bugün) panelde hangi odada kim var, giriş/çıkış saatleri, ödeme durumu.',
      parameters: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'draft_stay',
      description: 'Ekibin bildirdiği konaklamayı panele yazmak için TASLAK hazırlar (henüz yazmaz).',
      parameters: {
        type: 'object',
        properties: {
          room: { type: 'integer' },
          guest_name: { type: 'string', description: 'Misafir adı soyadı; bilinmiyorsa boş' },
          guests: { type: 'integer' },
          short_stay: { type: 'boolean', description: 'Kısa konaklama mı (gece girip aynı gün/sabah çıkış)' },
          check_in: { type: 'string', description: 'YYYY-MM-DD, varsayılan bugün' },
          check_in_time: { type: 'string', description: 'HH:MM, varsayılan şimdi' },
          nights: { type: 'integer', description: 'Gecelikse gece sayısı; kısa konaklamada 1' },
          amount: { type: 'number', description: 'Toplam ücret ₺' },
          paid: { type: 'number', description: 'Alınan tutar ₺' },
          method: { type: 'string', enum: ['cash', 'card', 'iban', 'unpaid'] },
          checked_in: { type: 'boolean', description: 'Misafir şu an giriş yaptı mı' },
          id_received: { type: 'boolean', description: 'Kimlikler alındı mı' },
          note: { type: 'string' },
        },
        required: ['room', 'amount', 'method'],
      },
    },
  },
  {
    type: 'function',
    function: { name: 'confirm_draft', description: 'Kişi onay verdikten sonra son taslağı panele yazar.', parameters: { type: 'object', properties: {} } },
  },
  {
    type: 'function',
    function: {
      name: 'ask_onurcan',
      description: 'Emin olunmayan konuyu Onurcan\'a WhatsApp\'tan sorar.',
      parameters: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] },
    },
  },
];

const RECORDERS = new Set(['Onurcan', 'Nurcan Abla', 'Özlem']);

export function createFikret(ctx) {
  const { client, safeSendMessage: rawSend, sbGet, logAutomation, supabaseUrl, sbHeaders, apiKey, staff, onurcanPhone, MessageMedia, elevenKey } = ctx;
  const VOICE_ID = process.env.FIKRET_VOICE_ID || 'TX3LPaxmHKxFdv7VOQHJ'; // ElevenLabs hazır ses "Liam" (ücretsiz planda API'den çalışır)
  const VOICE_GRANT = /izin verdim|hadi (sesli )?at|sesli (at|gönder|yolla|söyle|konuş)|ses(le)? (at|gönder|yolla)/;

  // Yazıyı Fikret'in sesine çevirir (ElevenLabs TTS) → WhatsApp sesli not.
  async function ttsMedia(text) {
    const clean = String(text).replace(/[*_~`#>•]/g, '').replace(/\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim().slice(0, 450);
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=mp3_44100_64`, {
      method: 'POST',
      headers: { 'xi-api-key': elevenKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: clean, model_id: 'eleven_multilingual_v2', voice_settings: { stability: 0.4, similarity_boost: 0.8, style: 0.5 } }),
    });
    if (!r.ok) throw new Error(`TTS ${r.status}: ${(await r.text()).slice(0, 160)}`);
    return new MessageMedia('audio/mpeg', Buffer.from(await r.arrayBuffer()).toString('base64'), 'fikret.mp3');
  }

  // Gelen sesli notu yazıya çevirir (ElevenLabs Scribe).
  async function sttText(m) {
    const media = await m.downloadMedia();
    if (!media?.data) return '';
    const fd = new FormData();
    fd.append('model_id', 'scribe_v1');
    fd.append('language_code', 'tur');
    fd.append('file', new Blob([Buffer.from(media.data, 'base64')], { type: media.mimetype || 'audio/ogg' }), 'ses.ogg');
    const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': elevenKey }, body: fd });
    if (!r.ok) throw new Error(`STT ${r.status}: ${(await r.text()).slice(0, 160)}`);
    return String((await r.json()).text || '').trim();
  }
  const safeSendMessage = (chatId, content) => rawSend(client, chatId, content);
  // staff: { '905072419850': 'Onurcan', ... } — v1'de yalnızca test numaraları
  let enabled = false;
  const history = new Map(); // digits → [{role, content}]
  const drafts = new Map(); // digits → draft
  const busy = new Set();
  const counter = { day: '', n: 0 };

  async function loadState() {
    const rows = await sbGet('automation_logs?job_name=eq.fikret_switch&select=status&order=created_at.desc&limit=1').catch(() => []);
    enabled = Array.isArray(rows) && rows[0]?.status === 'on';
    console.log(`🧔 Fikret: ${enabled ? 'AÇIK' : 'KAPALI'} (ekip: ${Object.values(staff).join(', ')})`);
  }

  async function toolOccupancy({ date }) {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : ymd(istanbulNow());
    const rows = await sbGet(
      `reservations?check_in=lte.${d}&check_out=gte.${d}&status=neq.cancelled&select=room_id,check_in,check_out,check_in_time,check_out_time,status,channel,guest_count,guest_paid_total,paid_amount,payment_status,notes&order=room_id`
    ).catch(() => null);
    if (!Array.isArray(rows)) return { error: 'Panele ulaşılamadı' };
    const list = rows
      .filter((r) => !(r.check_out === d && r.status === 'checked_out'))
      .map((r) => ({
        oda: r.room_id, durum: r.status, kanal: r.channel, giris: `${r.check_in} ${r.check_in_time}`, cikis: `${r.check_out} ${r.check_out_time}`,
        kisi: r.guest_count, ucret: Number(r.guest_paid_total), odenen: Number(r.paid_amount), odeme: r.payment_status,
        not: String(r.notes || '').slice(0, 70),
      }));
    const dolu = new Set(list.filter((x) => x.durum !== 'blocked').map((x) => x.oda));
    const bos = [2, 3, 4, 5, 6, 7, 8, 9, 10].filter((n) => !dolu.has(n));
    return { tarih: d, kayitlar: list, bos_odalar: bos };
  }

  function toolDraft(digits, a) {
    const now = istanbulNow();
    const room = Number(a.room);
    if (!(room >= 2 && room <= 10)) return { error: 'Oda 2-10 arası olmalı' };
    const ci = /^\d{4}-\d{2}-\d{2}$/.test(String(a.check_in || '')) ? a.check_in : ymd(now);
    const nights = Math.max(1, Math.min(30, Number(a.nights) || 1));
    const coDate = new Date(`${ci}T12:00:00`); coDate.setDate(coDate.getDate() + nights);
    const method = ['cash', 'card', 'iban', 'unpaid'].includes(a.method) ? a.method : 'cash';
    const amount = Math.max(0, Number(a.amount) || 0);
    const paid = a.paid == null ? (method === 'unpaid' ? 0 : amount) : Math.max(0, Number(a.paid) || 0);
    const short = a.short_stay !== false && nights === 1 && a.short_stay !== undefined ? true : Boolean(a.short_stay);
    const floor = short ? minShortStayPrice(room, method === 'cash' ? 'cash' : 'card') : null;
    const draft = {
      room, guest_name: String(a.guest_name || '').trim(), guests: Math.max(1, Math.min(10, Number(a.guests) || 2)),
      short, check_in: ci, check_out: ymd(coDate), check_in_time: /^\d{1,2}:\d{2}$/.test(String(a.check_in_time || '')) ? a.check_in_time : hm(now),
      nights, amount, paid, method, checked_in: a.checked_in !== false, id_received: Boolean(a.id_received), note: String(a.note || '').slice(0, 200),
      below_floor: floor != null && amount < floor, floor,
    };
    drafts.set(digits, draft);
    return { taslak: draft, uyari: draft.below_floor ? `Taban fiyatın (${floor}₺) altında` : undefined };
  }

  async function toolConfirm(digits, staffName) {
    const d = drafts.get(digits);
    if (!d) return { error: 'Onaylanacak taslak yok' };
    const nameTag = (d.guest_name.split(/\s+/)[0] || 'FKRT').toLocaleUpperCase('tr-TR').replace(/[^A-ZÇĞİÖŞÜ]/g, '').slice(0, 10) || 'FKRT';
    const code = `MS-${d.check_in.replace(/-/g, '')}-R${d.room}-${nameTag}${Math.floor(Math.random() * 90 + 10)}`;
    const breakdown = {
      short_stay: d.short || undefined,
      source: 'fikret', entered_by: staffName,
      kbs_pending: true, invoice_pending: true, id_received: d.id_received,
      ...(d.method === 'cash' ? { cash_paid: d.paid } : {}),
      ...(d.method === 'card' ? { card_paid: d.paid } : {}),
      ...(d.method === 'iban' ? { iban_paid: d.paid } : {}),
      payment_date: d.paid > 0 ? d.check_in : null,
    };
    const notes = [
      d.short ? '⏱️ Kısa Konaklama' : `${d.nights} gece`,
      d.guest_name || 'İsim bekleniyor',
      `${d.guests} kişi`,
      `₺${d.amount.toLocaleString('tr-TR')} ${({ cash: 'nakit', card: 'kart', iban: 'havale', unpaid: 'ödenmedi' })[d.method]}`,
      'KBS bekliyor', 'Fatura bekliyor',
      `Fikret kaydı (${staffName})`,
      d.note,
    ].filter(Boolean).join(' • ');
    const body = {
      reservation_code: code, room_id: d.room, check_in: d.check_in, check_out: d.check_out, nights: d.nights,
      check_in_time: d.check_in_time, check_out_time: d.short ? '11:00' : '11:00',
      channel: 'direct', status: d.checked_in ? 'checked_in' : 'confirmed', guest_count: d.guests,
      guest_paid_total: d.amount, paid_amount: d.paid,
      payment_status: d.paid >= d.amount && d.amount > 0 ? 'paid' : d.paid > 0 ? 'partial' : 'unpaid',
      payment_collector: 'hotel_cash', payment_breakdown: breakdown, notes,
    };
    const r = await fetch(`${supabaseUrl}/rest/v1/reservations`, {
      method: 'POST', headers: { ...sbHeaders, Prefer: 'return=minimal' }, body: JSON.stringify(body),
    });
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      const clash = /exclu|overlap|conflict|23P01/i.test(t);
      return { error: clash ? 'Bu oda o tarihlerde panelde dolu görünüyor (çakışma). Kaydetmedim.' : `Panel kaydı başarısız (${r.status})` };
    }
    drafts.delete(digits);
    await logAutomation('fikret_stay', code, { room: d.room, by: staffName, below_floor: d.below_floor }).catch(() => {});
    if (d.below_floor && onurcanPhone) {
      await safeSendMessage(`${onurcanPhone}@c.us`, `🧔 Fikret: Oda ${d.room} ₺${d.amount} ile girildi, taban ₺${d.floor}. ${staffName} kaydetti, bilgin olsun.`).catch(() => {});
    }
    return { ok: true, kod: code };
  }

  async function toolAsk(staffName, { question }) {
    if (!onurcanPhone) return { error: 'Onurcan numarası yok' };
    await safeSendMessage(`${onurcanPhone}@c.us`, `🧔 Fikret soruyor (${staffName} için): ${String(question).slice(0, 600)}`);
    return { ok: true };
  }

  async function callModel(messages, model = MODEL) {
    const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, tools: TOOLS, temperature: 0.7, max_tokens: 2500 }),
    });
    if (!r.ok) {
      if (model !== FALLBACK_MODEL) return callModel(messages, FALLBACK_MODEL);
      throw new Error(`AI ${r.status}`);
    }
    const j = await r.json();
    return j.choices?.[0]?.message || {};
  }

  async function respond(digits, text) {
    const staffName = staff[digits];
    const h = history.get(digits) || [];
    h.push({ role: 'user', content: text });
    const messages = [{ role: 'system', content: SYSTEM(istanbulNow(), staffName) }, ...h.slice(-HISTORY_MAX)];
    for (let i = 0; i < 5; i += 1) {
      const msg = await callModel(messages);
      const calls = msg.tool_calls || [];
      if (!calls.length) {
        let out = String(msg.content || '').trim();
        if (!out) { // Gemini bazen araç sonrası boş döner: yedek modelle bir kez daha dene
          const alt = await callModel(messages, FALLBACK_MODEL).catch(() => ({}));
          out = String(alt.content || '').trim() || 'Tamamdır, hallettim 👍';
        }
        h.push({ role: 'assistant', content: out });
        history.set(digits, h.slice(-HISTORY_MAX));
        return out;
      }
      messages.push({ role: 'assistant', content: msg.content || '', tool_calls: calls });
      for (const c of calls) {
        let args = {};
        try { args = JSON.parse(c.function?.arguments || '{}'); } catch {}
        let result;
        try {
          const n = c.function?.name;
          if (n === 'get_occupancy') result = await toolOccupancy(args);
          else if ((n === 'draft_stay' || n === 'confirm_draft') && !RECORDERS.has(staffName)) result = { error: 'Bu kişi panele kayıt giremez; Onurcan, Nurcan Abla veya Özlem girer. Kibarca söyle.' };
          else if (n === 'draft_stay') result = toolDraft(digits, args);
          else if (n === 'confirm_draft') result = await toolConfirm(digits, staffName);
          else if (n === 'ask_onurcan') result = await toolAsk(staffName, args);
          else result = { error: 'bilinmeyen araç' };
        } catch (e) { result = { error: String(e?.message || e) }; }
        messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(result) });
      }
    }
    return 'Kafam karıştı birader, Onur\'a soruyorum 🙃';
  }

  // true dönerse mesaj Fikret'e aitti (diğer işleyiciler karışmasın).
  async function onMessage(m, digits) {
    if (!staff[digits]) return false;
    const body = String(m.body || '').trim();
    const low = body.toLocaleLowerCase('tr-TR');
    if (low.startsWith('asistan')) return false; // müşteri asistanı komutları
    // m.from @lid / kullanıcı adı olabiliyor; client.sendMessage oraya gidemiyor → müşteri asistanı gibi m.reply kullan.
    const reply = async (t) => {
      try { await m.reply(t, undefined, { sendSeen: false }); } catch (e) {
        console.error('⚠️ Fikret m.reply hata, telefona gönderiliyor:', e?.message || e);
        await safeSendMessage(`${digits}@c.us`, t);
      }
    };
    if ((low === 'fikret aç' || low === 'fikret ac' || low === 'fikret kapat' || low === 'fikret durum') && (digits === onurcanPhone || staff[digits] === 'Nurcan Abla')) {
      if (low !== 'fikret durum') {
        enabled = !low.endsWith('kapat');
        await logAutomation('fikret_switch', enabled ? 'on' : 'off', { by: digits }).catch(() => {});
      }
      await reply(enabled ? '🧔 Fikret burada. Ne lazım patron? (kapatmak: *fikret kapat*)' : '😴 Fikret kapalı. Açmak için: *fikret aç*');
      return true;
    }
    const isVoice = m.type === 'ptt' || m.type === 'audio';
    if (!enabled || (m.type !== 'chat' && !isVoice) || (!body && !isVoice)) return false;
    if (!apiKey) return false;
    const today = ymd(istanbulNow());
    if (counter.day !== today) { counter.day = today; counter.n = 0; }
    if (counter.n >= MAX_PER_DAY || busy.has(digits)) return true;
    counter.n += 1;
    busy.add(digits);
    try {
      let input = body;
      if (isVoice) {
        if (!elevenKey) { await reply('Sesli dinleyemiyorum şu an birader, yazıver 🙏'); return true; }
        const heard = await sttText(m);
        if (!heard) { await reply('Sesi çözemedim, bir daha atar mısın ya da yazar mısın?'); return true; }
        input = `[sesli mesaj] ${heard}`;
      }
      // Sesli cevap yalnızca Onurcan açıkça izin verince (tek seferlik).
      const voiceOk = Boolean(elevenKey && MessageMedia && digits === onurcanPhone && VOICE_GRANT.test(input.toLocaleLowerCase('tr-TR')));
      const out = await respond(digits, voiceOk ? `${input}
(Not: Onurcan izin verdi, bu cevabın sesli gidecek.)` : input);
      if (out && voiceOk) {
        try {
          const media = await ttsMedia(out);
          await m.reply(media, undefined, { sendAudioAsVoice: true, sendSeen: false });
          await logAutomation('fikret_voice', 'sent', { chars: out.length }).catch(() => {});
        } catch (e) {
          console.error('⚠️ Fikret ses hata:', e?.message || e);
          await reply(out);
        }
      } else if (out) await reply(out);
    } catch (e) {
      console.error('⚠️ Fikret hata:', e?.message || e);
    } finally { busy.delete(digits); }
    return true;
  }

  return { loadState, onMessage, _test: { toolDraft, toolOccupancy, respond } };
}
