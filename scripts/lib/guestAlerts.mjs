// Misafir oda isteği hatırlatıcısı (Fikret adına ekibe WhatsApp).
//
// Ne yapar: Müşteri numarasından "havlu", "sıcak su yok", "klima çalışmıyor", "wifi şifresi" gibi oda içi bir istek
// gelirse nöbetçi ekibe hemen haber verir. 10 dakika içinde o sohbete bir İNSAN cevap yazmazsa bir kez daha hatırlatır
// ve Onurcan'ı da ekler.
// Nöbet: 09:00–18:00 Özlem (resepsiyon); diğer saatler ve Özlem'in izin günü Onurcan + Nurcan Abla (staffShift.mjs).
// Bot/asistan mesajları (markBotSent) "cevaplandı" sayılmaz; yalnızca personelin kendi yazdığı mesaj sayılır.

const REMIND_AFTER_MS = 10 * 60000;
const COOLDOWN_MS = 30 * 60000; // aynı sohbet için 30 dk içinde ikinci ilk-bildirim yok

const REQUEST_RE = new RegExp(
  [
    'havlu', 'çarşaf', 'nevresim', 'battaniye', 'yastık', 'yorgan', 'temizl', 'süpür',
    'sıcak su', 'su gelmiyor', 'su akmıyor', 'klima', 'ısıtma', 'kalorifer', 'kombi', 'petek', 'üşü', 'soğuk',
    'wi-?fi', 'wifi', 'şifre', 'internet', 'televizyon', '\\btv\\b', 'kumanda', 'ampul', 'ışık yanmıyor', 'elektrik', 'priz',
    'tuvalet', 'klozet', 'duş', 'lavabo', 'tıkan', 'akıtıyor', 'sızdır', 'bozuk', 'çalışmıyor', 'arıza', 'kırıl',
    'anahtar', 'kapı açılmıyor', 'kart çalışmıyor', 'terlik', 'şampuan', 'sabun', 'tuvalet kağıdı', 'peçete', 'ütü',
    'fön', 'saç kurutma', 'jakuzi', 'buzdolab', 'çay', 'kahve', 'kettle', 'su (ısıtıcı|getir|lazım|istiyorum)',
    'odaya .*(getir|gönder|lazım)', 'odamız', 'odamda', 'odadan', 'oda \\d+', '\\d+ numara',
    'towel', 'sheet', 'blanket', 'pillow', 'clean', 'hot water', 'heating', 'air ?con', 'broken', 'not working',
    'password', 'remote', 'shower', 'toilet', 'key', 'our room', 'my room',
    'warm water', 'no water', 'cold', 'leak', 'heater', 'electric', 'light', 'smell', 'noise', 'noisy', 'issue', 'problem', "doesn.?t work", 'room \\d+',
    'handtuch', 'handtücher', 'warmes wasser', 'heizung', 'kaputt', 'funktioniert nicht', 'passwort', 'im zimmer',
    'полотен', 'горяч\\S* вод', 'нет воды', 'холодно', 'не работает', 'сломан', 'пароль', 'в номере',
    'منشف', 'ماء ساخن', 'الماء', 'لا يعمل', 'كلمة المرور', 'التكييف', 'التدفئة',
  ].join('|'),
  'i',
);

export function createGuestAlerts(ctx) {
  const { client, safeSendMessage, teamPhones, onurcanPhone, nurcanPhone, receptionPhone, isBotSent, logAutomation, shift } = ctx;
  const pending = new Map(); // chatId → { timer, at }
  const lastAlert = new Map(); // chatId → ms

  const onDuty = () => {
    return shift.receptionOnDuty() ? [receptionPhone] : [onurcanPhone, nurcanPhone];
  };
  const send = (phone, text) => safeSendMessage(client, `${phone}@c.us`, text).catch((e) => console.error('⚠️ Misafir uyarısı gönderilemedi:', e?.message || e));

  async function label(m, digits) {
    let name = '';
    try { const ct = await m.getContact(); name = ct?.pushname || ct?.name || ''; } catch {}
    return `${name ? `${name} ` : ''}(+${digits})`;
  }

  // Müşteri mesajı geldi (ekip değil).
  async function onCustomerMessage(m, digits) {
    if (!digits || teamPhones.has(digits)) return;
    const body = String(m.body || '').trim();
    if (!body || !REQUEST_RE.test(body.toLocaleLowerCase('tr-TR'))) return;
    const chatId = m.from;
    if (Date.now() - (lastAlert.get(chatId) || 0) < COOLDOWN_MS && pending.has(chatId)) return;
    lastAlert.set(chatId, Date.now());
    const who = await label(m, digits);
    const quote = body.slice(0, 300);
    await shift.refresh();
    const duty = onDuty();
    for (const p of duty) await send(p, `🔔 *Misafir isteği* — Fikret\n${who}:\n“${quote}”\n\nBakabilir misin? 10 dk içinde cevap yazılmazsa tekrar hatırlatırım.`);
    clearTimeout(pending.get(chatId)?.timer);
    const timer = setTimeout(async () => {
      pending.delete(chatId);
      const to = [...new Set([...duty, onurcanPhone])];
      for (const p of to) await send(p, `⏰ *Hatırlatma* — Fikret\n${who} hâlâ cevap bekliyor:\n“${quote}”`);
      logAutomation?.('guest_request_reminder', 'sent', { to: to.length }).catch(() => {});
    }, REMIND_AFTER_MS);
    pending.set(chatId, { timer, at: Date.now() });
    logAutomation?.('guest_request_alert', 'sent', { to: duty.length }).catch(() => {});
  }

  // Bizden giden mesaj (message_create, fromMe). İnsan yazdıysa hatırlatmayı iptal et.
  function onOutgoing(m) {
    if (!m?.fromMe) return;
    if (isBotSent(m.id?._serialized)) return;
    if (!String(m.body || '').trim() && !m.hasMedia) return; // Meta AI'nin okunamayan mesajı insan cevabı sayılmaz
    const chatId = m.to;
    const p = pending.get(chatId);
    if (p) { clearTimeout(p.timer); pending.delete(chatId); }
  }

  return { onCustomerMessage, onOutgoing, _test: { REQUEST_RE, onDuty } };
}
