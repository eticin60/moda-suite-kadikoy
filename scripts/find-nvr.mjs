// Kamera kayit cihazini (NVR) otel aginda bulur ve yalniz IP adresini yazar. Bulamazsa hicbir sey yazmaz, cikis kodu 1.
// Modem yeniden baslayinca cihazin adresi degisebiliyor (28.12.2026: 192.168.1.31 -> .33), o yuzden sabit adrese guvenilmez.
// Kullanim: node scripts/find-nvr.mjs [once denenecek adres] [--only]   (--only: agi tarama, yalniz verilen adresi dene)
import net from 'node:net';
import os from 'node:os';

const PORTS = [34567, 554]; // ikisi de acik olmali: kayit cihazinin kendi portu + RTSP
const open = (host, port, ms = 2000) => new Promise((resolve) => {
  const s = net.connect({ host, port });
  const end = (v) => { s.destroy(); resolve(v); };
  s.setTimeout(ms, () => end(false));
  s.on('connect', () => end(true));
  s.on('error', () => end(false));
});
const isNvr = async (host) => { for (const p of PORTS) if (!(await open(host, p))) return false; return true; };

const [hint, flag] = process.argv.slice(2);
if (net.isIPv4(hint || '') && (await isNvr(hint))) { console.log(hint); process.exit(0); }
if (flag === '--only') process.exit(1);

const own = Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(i.address)).map((i) => i.address);
const bases = [...new Set(own.map((a) => a.split('.').slice(0, 3).join('.')))];
const hosts = bases.flatMap((b) => Array.from({ length: 254 }, (_, i) => `${b}.${i + 1}`)).filter((h) => !own.includes(h));
const found = (await Promise.all(hosts.map(async (h) => ((await isNvr(h)) ? h : null)))).filter(Boolean);
// Birden fazla aday varsa tahmin edilmez: kamera sifresi yanlis cihaza gitmesin.
if (found.length === 1) { console.log(found[0]); process.exit(0); }
if (found.length > 1) console.error(`Birden fazla aday: ${found.join(', ')} -> .env.local icine NVR_HOST yazin.`);
process.exit(1);
