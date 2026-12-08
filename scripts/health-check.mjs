// Elle sağlık kontrolü: node --env-file=.env.local scripts/health-check.mjs
// Yalnızca okur ve ekrana yazar; hiçbir mesaj göndermez, kayıt değiştirmez.
import { runHealthCheck, formatHealthMessage } from './lib/healthCheck.mjs';

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error('VITE_SUPABASE_URL / SUPABASE_SECRET_KEY eksik (.env.local ile çalıştırın).');
  process.exit(1);
}
const sbGet = async (q) => (await fetch(`${url}/rest/v1/${q}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })).json();

const result = await runHealthCheck({ sbGet });
console.log(formatHealthMessage(result));
process.exitCode = result.fail.length ? 2 : 0;
