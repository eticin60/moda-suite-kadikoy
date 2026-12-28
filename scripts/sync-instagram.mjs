// Instagram gönderilerini siteye kopyalar (sitedeki dijital tablet için).
// Instagram'ın verdiği adresler birkaç günde ölür; bu yüzden dosyalar repoya kopyalanır.
//
//   node scripts/sync-instagram.mjs          son 36 fotoğraf + son 4 reel + açık hikâyeler
//
// Gerekenler: Composio CLI (@modasuitehotel bağlı) ve ffmpeg.
// Çıktı: public/assets/instagram/* ve src/data/instagramFeed.json. Yayına çıkması için commit + push gerekir.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PHOTOS = 36; // 3'lü ızgarada 4 sayfa
const REELS = 4;
const OUT_DIR = 'public/assets/instagram';
const FEED = 'src/data/instagramFeed.json';
// Eski otel adını taşıyan reeller (görselin içinde "MODA SUIT" yazıyor) siteye alınmaz
const SKIP = new Set(['DhRhprtK__a']);

const composio = [
  path.join(os.homedir(), '.composio', 'composio.exe'),
  path.join(os.homedir(), '.composio', 'composio'),
].find((p) => fs.existsSync(p)) || 'composio';

const call = (tool, args) => {
  const raw = execFileSync(composio, ['execute', tool, '-d', JSON.stringify(args)], { encoding: 'utf8', maxBuffer: 5e7 });
  let res = JSON.parse(raw.slice(raw.indexOf('{')));
  if (res.outputFilePath) res = JSON.parse(fs.readFileSync(res.outputFilePath, 'utf8'));
  if (res.successful === false) throw new Error(`${tool}: ${res.error}`);
  return res.data;
};

const codeOf = (permalink) => String(permalink || '').split('/').filter(Boolean).pop();
// Ekranda yalnız ilk paragraf görünür; adres ve telefon satırları sitede zaten var
const captionOf = (text) => {
  const line = String(text || '').split('\n').map((s) => s.trim()).find(Boolean)?.replace(/Moda Suit(?=\s)/g, 'Moda Suite') || '';
  if (line.length <= 140) return line;
  const firstSentence = line.match(/^.{20,140}?[.!?](?=\s)/)?.[0];
  return firstSentence || `${line.slice(0, 137).trimEnd()}…`;
};

const media = [];
let after;
while (media.filter((m) => m.media_type !== 'VIDEO').length < PHOTOS) {
  const page = call('INSTAGRAM_GET_IG_USER_MEDIA', {
    ig_user_id: 'me',
    limit: 25,
    fields: 'id,caption,media_type,media_product_type,media_url,permalink,thumbnail_url,timestamp',
    ...(after ? { after } : {}),
  });
  media.push(...(page.data || []));
  after = page.paging?.cursors?.after;
  if (!page.data?.length || !page.paging?.next) break;
}
const usable = media.filter((m) => m.media_url && !SKIP.has(codeOf(m.permalink)));
const photos = usable.filter((m) => m.media_type !== 'VIDEO').slice(0, PHOTOS);
const reels = usable.filter((m) => m.media_type === 'VIDEO').slice(0, REELS);
const stories = (call('INSTAGRAM_GET_IG_USER_STORIES', { ig_user_id: 'me' })?.data || []).filter((m) => m.media_url);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-'));
const keep = new Set();
const ff = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
const download = async (url, name) => {
  const file = path.join(tmp, name);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`indirilemedi (${res.status}): ${name}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const save = async (m) => {
  const code = codeOf(m.permalink) || m.id;
  const video = m.media_type === 'VIDEO';
  const image = `${OUT_DIR}/${code}.webp`;
  const clip = `${OUT_DIR}/${code}.mp4`;
  keep.add(path.basename(image));
  if (!fs.existsSync(image)) {
    const src = await download(video ? m.thumbnail_url || m.media_url : m.media_url, `${code}.img`);
    ff('-i', src, '-vf', "scale='min(720,iw)':-2", '-frames:v', '1', '-c:v', 'libwebp', '-quality', '74', image);
  }
  if (video) {
    keep.add(path.basename(clip));
    if (!fs.existsSync(clip)) {
      const src = await download(m.media_url, `${code}.mp4`);
      ff('-i', src, '-vf', "scale='min(540,iw)':-2", '-c:v', 'libx264', '-crf', '29', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '80k', '-movflags', '+faststart', clip);
    }
  }
  return { code, link: m.permalink, date: String(m.timestamp).slice(0, 10), caption: captionOf(m.caption), ...(video ? { video: true } : {}) };
};

const feed = { posts: [], reels: [], stories: [] };
for (const m of photos) feed.posts.push(await save(m));
for (const m of reels) feed.reels.push(await save(m));
// Hikâye 24 saat yaşar; site bitiş anını geçen hikâyeyi göstermez
for (const m of stories) feed.stories.push({ ...(await save(m)), ends: new Date(new Date(m.timestamp).getTime() + 864e5).toISOString() });

// Artık listede olmayan kopyalar temizlenir (bu klasöre yalnız bu betik yazar)
for (const f of fs.readdirSync(OUT_DIR)) if (!keep.has(f)) fs.unlinkSync(`${OUT_DIR}/${f}`);
fs.rmSync(tmp, { recursive: true, force: true });
fs.writeFileSync(FEED, `${JSON.stringify(feed, null, 1)}\n`);
const kb = fs.readdirSync(OUT_DIR).reduce((s, f) => s + fs.statSync(`${OUT_DIR}/${f}`).size, 0) / 1024;
console.log(`${feed.posts.length} gönderi, ${feed.reels.length} reel, ${feed.stories.length} hikâye • ${Math.round(kb)} KB`);
