# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Moda Suite Hotel & Arka Bahçe (Kadıköy, İstanbul): the public hotel website plus the hotel's own PMS (reservations, folio/finance, KBS police reporting, kitchen/KDS, housekeeping, cameras) and a guest/café portal. UI text, comments, commit-adjacent docs and DB names are mostly Turkish. See `AGENTS.md` for agent roles, `ROADMAP.md` for feature status and pending manual setup steps, and `docs/PROJE-HARITASI.md` for the current system map, open security/KVKK findings and the phased plan (keep it updated when items are fixed).

Never push to `main` without the owner's explicit OK — it is a production deploy. Never print values from `.env.local`; refer to variables by name.

## Commands

```bash
npm install
npm run dev       # Vite dev server (all four HTML entry points)
npm run build     # outputs to dist/, then postbuild runs scripts/build-seo-pages.mjs
npm run preview
```

`postbuild` (`scripts/build-seo-pages.mjs`) writes static SEO pages into `dist/` (`/odalar/oda-N/`, `/kadikoy-otel/`, `/moda-otel/`, `/en/` `/ru/` `/de/` etc.), the `404.html` old-URL redirects and `sitemap.xml` (there is no `public/sitemap.xml`). Room data for both the React site and these pages comes from `src/data/suites.js`; hotel contact/legal facts are hard-coded in the script's `H` object, so keep them in sync with `index.html`/`App.jsx`. Head tags added to `index.html` (e.g. Ads conversion listener) must also be added to the script's page head.

There is no test suite, linter or formatter configured. `api/` functions only run on Vercel (`vercel dev` locally); they are not served by Vite.

Other scripts (run with Node directly, need env vars from `.env.local`):
- `node scripts/sync-ical.mjs` — pulls OTA iCal feeds into Supabase. Run every 10 min by the WhatsApp bot on the hotel PC (which also WhatsApps new OTA bookings to the owner numbers); `.github/workflows/sync-ical.yml` is only a backup (GitHub cron fires every few hours).
- `node scripts/whatsapp-bot.mjs` — local whatsapp-web.js bot (welcome messages, nightly 23:55 Z-Report JPEG); runs on the hotel PC via `scripts/start_whatsapp_bot.ps1` / `install_whatsapp_autostart.ps1`. Bot changes reach the hotel PC only after someone runs `scripts/update-bot.ps1` there (git pull + npm install + restart, keeping the `.wwebjs_auth` session). `--health-now` triggers the weekly health report immediately.
- `node --env-file=.env.local scripts/health-check.mjs` — read-only data health check (logic in `scripts/lib/healthCheck.mjs`, also sent weekly by the bot); exit code 2 means a check failed.
- `scripts/start_camera_bridge.ps1` + `go2rtc.yaml` + `cam-auth-proxy.mjs` — local NVR camera bridge (optionally tunneled via cloudflared).
- `python scripts/migrate_excel_to_supabase.py` — one-off import from `modasuitkadiköy-data.xlsx`.

## Architecture

**Multi-page Vite + React 18 app** (`vite.config.js` `rollupOptions.input`). Each root HTML file is a separate app with its own entry:

| HTML (root) | Entry | Page component | Purpose |
|---|---|---|---|
| `index.html` | `src/main.jsx` | `src/App.jsx` | Public marketing site (Three.js scrollytelling, booking, i18n via `src/i18n/translations.js`, SEO/JSON-LD in `index.html`) |
| `musteri.html` | `src/musteri-main.jsx` | `src/pages/MusteriApp.jsx` | Guest portal: hotel guest login, café customer login, QR menu, self check-in with in-browser MRZ/ID OCR (`src/lib/idScanner.js`, tesseract.js) |
| `yonetim.html` | `src/yonetim-main.jsx` | `src/pages/YonetimApp.jsx` | Staff PMS (~14.5k lines, single component). `?portal=resepsiyon|mutfak|hizmetli|teknik` gives isolated staff views with employee ID/PIN login |
| `kameralar.html` | `src/kameralar-main.jsx` | `src/pages/KameralarApp.jsx` | Camera wall |

`App.jsx` and `YonetimApp.jsx` are very large single files — use Grep to locate sections rather than reading whole files. The `*.html` files in `public/` (`yonetim.html`, `musteri.html`, `musteri-yonetim.html`) and root `musteri-yonetim.html` are standalone legacy pages (Tailwind CDN), not the Vite apps; edit the `src/` React code for the real portals. `public/kvkk-aydinlatma-metni.html` is the live static KVKK legal page.

**Backend is Supabase** (Postgres + Auth + Storage). Client in `src/lib/supabaseClient.js` uses only the publishable key, with sessions in `sessionStorage`. Most business logic lives in Postgres: RLS policies and `SECURITY DEFINER` RPCs (e.g. `staff_pin_login`, `portal_get_workspace_data`, `portal_perform_action`, `log_staff_action`, `submit_self_checkin`, `hotel_guest_login`, `cafe_customer_*`, `get_public_occupied_dates`, `get_room_availability`). Staff/PIN portals go through these RPCs rather than direct table queries. Schema changes go in a new numbered file in `supabase/migrations/` (applied manually in the Supabase SQL Editor; `run_004_to_00X_combined.sql` are convenience bundles). Note two files share the `012_` prefix. `prisma/schema.prisma` mirrors the schema for reference only — Prisma is not a dependency.

Key domain rules enforced in the DB: `reservations` uses a `btree_gist` exclusion constraint against double booking; folio/inventory triggers (`005`); KBS (Emniyet police guest reporting) exact column format (`009`, `src/lib/kbsCountryMap.js`, CSV/XML export in `src/lib/exportUtils.js`); KVKK-compliant ID storage (`006`).

**Serverless API** (`api/`, Vercel functions, Node, use `SUPABASE_SECRET_KEY`/service role server-side): iCal export per room (`api/ical/[room].js`), OTA sync and nightly backup crons (`api/cron/*`, scheduled in `vercel.json`, guarded by `CRONJOB_SECRET`), Gemini/AI Gateway text parsing (`ai-parse.js`), Resend email, web push (VAPID), coupons, Gmail reservation import, WhatsApp webhook, camera tokens, site tracking.

**Public availability** on the marketing site comes from `src/utils/bookingSync.js` calling the public occupied-dates RPC.

## Deployment

- `.github/workflows/deploy.yml`: every push to `main` builds and deploys `dist/` to GitHub Pages (custom domain `www.modasuitehotel.com` via `public/CNAME`). Pushing to `main` is a production deploy.
- `api/` + crons are deployed on Vercel (`.vercel/`, `vercel.json`).
- `public/sw.js` is the service worker (PWA manifests per portal in `public/*.webmanifest`); bump/update it when caching behavior matters.
- Env var names are in `.env.local` (git-ignored); `VITE_*` vars are exposed to the browser, everything else must stay server-side.

## Conventions

- Commit messages use Conventional Commits with scopes, e.g. `feat(compliance): ...`, `fix(mobile-pms): ...`, `chore(wa-bot): ...`.
- Legal/compliance details shown on the site (Turizm Belge no., license, tax-inclusive pricing, KVKK, Consent Mode v2, 18+/KBS notice) are intentional and must be kept consistent across `index.html`, `App.jsx` and the KVKK page.
