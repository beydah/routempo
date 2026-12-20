# Routempo — Istanbul Commute & Departure Planner

Compare **when to leave** across Istanbul public transit (İETT buses, Metro, Marmaray, Metrobüs, Tram, Ferry), driving, cycling, and walking on a clean, icon-first interface powered by **Next.js App Router + Tailwind CSS v4 + shadcn/ui**.

[Live App](https://routempo.beydahsaglam.com/) · [Setup & Google API Guide](docs/setup.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Key Features

- **Google Maps Routes API v2 + Places Proxy (`/api/routes`, `/api/places`)**: Full Istanbul İETT bus lines (`55T`, `38T`, `500T`, `129T`, etc.), exact boarding/alighting stop names, stop counts, live schedules, and `TRAFFIC_AWARE` drive predictions — strictly server-side with minimal `X-Goog-FieldMask` and a daily circuit-breaker quota (`ROUTEMPO_DAILY_GOOGLE_LIMIT=250` ≈ 7,500 req/mo, staying within Google's 10,000/mo free Essentials tier).
- **Zero-Key Hybrid Fallback**: Works immediately out of the box without any API key using Photon + Transitous + OSRM + İBB 48-bucket historical speed profiles + built-in Istanbul multimodal spine (Metro, Marmaray, Metrobüs, Tram, Ferry & key İETT trunk corridors).
- **Icon-First Minimal UI (`shadcn/ui`)**: Popover Calendar date picker (`react-day-picker`), Radix Select time-window pickers, official colored Istanbul transit pills, interactive departure-time bar chart, vertical stop-by-stop timeline, and Light / Dark muted OpenStreetMap map themes (`next-themes`).

## Quick Start

```bash
npm install
cp .env.example .env.local
# Optional: add GOOGLE_MAPS_API_KEY in .env.local
npm run dev
```

Run checks locally:

```bash
npm run typecheck
npm test
npm run build
```

## Vercel Deployment (Google API Setup)

1. Enable **Routes API** and **Places API (New)** in Google Cloud Console.
2. Create an API key restricted to those two APIs.
3. In Vercel → **Project Settings → Environment Variables**, add:
   - `GOOGLE_MAPS_API_KEY` = your Google Cloud API key
   - `ROUTEMPO_DAILY_GOOGLE_LIMIT` = `250` (optional hard daily circuit breaker)
4. Redeploy — the header status pill automatically switches from `İBB+OSM` to `Google`.

See [docs/setup.md](docs/setup.md) for full details and data attributions.
