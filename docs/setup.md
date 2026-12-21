# Setup & Optional API Configuration

Routempo runs as a **Next.js App Router** application deployed on Vercel. Out of the box, **zero API keys and zero credit cards are needed**: the built-in official **İBB GTFS RAPTOR router** covers **917 Istanbul transit lines** (all İETT buses, Metrobüs, Metro İstanbul, Marmaray, Trams, Funiculars, and Şehir Hatları / İDO / Turyol / Dentur ferries) and **14,082 real stops**.

## 1. Local Development

```bash
npm install
npm run dev
```

Visit `http://localhost:3000`. To refresh the built-in Istanbul GTFS data from İBB Open Data Portal (`data.ibb.gov.tr`):

```bash
python build-gtfs.py
```

## 2. Optional: HERE Limited Plan (No Credit Card, 1,000 Free Req/Day)

Want live traffic routing & HERE autosuggest without enabling Google Cloud billing?

1. Sign up at [developer.here.com](https://developer.here.com) and select the **Limited Plan** (no credit card required, 1,000 daily free requests).
2. Open **Access Manager → Apps → Register new app → API Keys → Create API key**.
3. In **Vercel Dashboard → routempo → Settings → Environment Variables**, add:
   - `HERE_API_KEY`: `<your-here-api-key>`
   - `ROUTEMPO_DAILY_HERE_LIMIT`: `800` *(optional hard daily circuit breaker)*
4. Redeploy — the header pill automatically switches to **`HERE`**.

## 3. Optional: Google Maps Routes API v2 & Places API (New)

If you have a Google Cloud billing account (10,000 free Essentials req/month):

1. Enable **Routes API** (`routes.googleapis.com`) and **Places API (New)** (`places.googleapis.com`).
2. Create an API key restricted to those two APIs (Application restrictions: **None**, since calls are server-side from Vercel).
3. Add `GOOGLE_MAPS_API_KEY` and optional `ROUTEMPO_DAILY_GOOGLE_LIMIT=250` in Vercel Environment Variables and redeploy.

## 4. Provider Priority Order

1. **Google Routes API v2** (if `GOOGLE_MAPS_API_KEY` is set and under daily limit)
2. **HERE Transit / Routing v8** (if `HERE_API_KEY` is set and under daily limit)
3. **Built-in Official İBB GTFS RAPTOR Engine** (917 lines, 14,082 stops — unlimited, zero key) + **OSRM + İBB 48-hour speed curve**
4. **Transitous & Spine fallback** (extra safety net)

## 5. Data Attributions

- **İBB Open Data** — İETT GTFS (`iett-gtfs-verisi`), Public Transport GTFS (`public-transport-gtfs-data`), Hourly Traffic Density & Hourly Public Transport Boardings (`data.ibb.gov.tr/license`)
- **HERE Platform** (optional, when `HERE_API_KEY` configured)
- **Google Routes & Places API** (optional, when `GOOGLE_MAPS_API_KEY` configured)
- **Transitous / MOTIS**, **Photon (Komoot)**, **FOSSGIS OSRM**, **OpenStreetMap**
