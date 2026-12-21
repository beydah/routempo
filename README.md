# Routempo — Istanbul Commute & Departure Planner

Compare **when to leave** across Istanbul public transit (all İETT buses, Metrobüs, Metro İstanbul, Marmaray, Tram, Funicular, Ferries), driving, cycling, and walking on a clean, icon-first interface powered by **Next.js App Router + Tailwind CSS v4 + shadcn/ui**.

[Live App](https://routempo.beydahsaglam.com/) · [Setup & API Guide](docs/setup.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## Key Features

- **Built-in Official İBB GTFS Engine (Zero Key, Zero Card, Unlimited)**: Compiles official İBB Open Data (`iett-gtfs-verisi` + `public-transport-gtfs-data`) into a 530 KB gzipped index (`src/lib/routing/data/istanbul-gtfs.json.gz`) covering **917 routes & 14,082 real Istanbul stops** with a fast multi-round RAPTOR router — direct & transfer routes with exact boarding/alighting stop names, real stop counts, street-following stop paths, and weekday/weekend schedules.
- **Optional Zero-Card HERE v8 Proxy (`HERE_API_KEY`)**: Supports HERE Public Transit v8, Routing v8 (live traffic), and Autosuggest v1 under HERE's no-credit-card **Limited Plan** (1,000 req/day free) with a hard daily circuit breaker (`ROUTEMPO_DAILY_HERE_LIMIT=800`).
- **Optional Google Routes API v2 Proxy (`GOOGLE_MAPS_API_KEY`)**: Ready for Google Routes API v2 & Places API (New) with minimal Essentials `X-Goog-FieldMask` and daily circuit breaker (`ROUTEMPO_DAILY_GOOGLE_LIMIT=250`).
- **Icon-First Minimal UI (`shadcn/ui`)**: Popover Calendar date picker (`react-day-picker`), Radix Select 15-minute departure pickers, official colored Istanbul transit pills, interactive departure-time bar chart, vertical stop-by-stop timeline, and Light / Dark muted OpenStreetMap map themes (`next-themes`).

## Quick Start

```bash
npm install
npm run dev
```

No API keys or credit cards required — the full 917-route, 14,082-stop Istanbul İBB GTFS engine runs immediately out of the box!

Rebuild the official İBB GTFS index anytime with:

```bash
python build-gtfs.py
```

Run checks locally:

```bash
npm run typecheck
npm test
npm run build
```

See [docs/setup.md](docs/setup.md) for optional HERE Limited Plan (no credit card) or Google Cloud setup on Vercel.
