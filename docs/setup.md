# Setup & Google Maps API Configuration

Routempo runs as a **Next.js App Router** application deployed on Vercel. All external provider requests happen server-side inside `/api/places`, `/api/routes`, and `/api/status` so keys never reach the browser.

## 1. Local Development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Visit `http://localhost:3000`. Without `GOOGLE_MAPS_API_KEY`, Routempo runs cleanly in **free hybrid fallback mode** (Istanbul Hubs + Photon + Transitous + OSRM + İBB Open Data + Istanbul backbone).

## 2. Enabling Live Google Routes API v2 & Places API (New)

Google provides **10,000 free Essentials requests/month** per SKU (billing account required on Google Cloud). Routempo keeps every call in the Essentials tier via strict `X-Goog-FieldMask` headers, in-memory TTL caching (5 min routes / 10 min places), and a hard daily circuit breaker.

1. Open [Google Cloud Console](https://console.cloud.google.com/apis/library) and select or create a project.
2. Enable:
   - **Routes API** (`routes.googleapis.com`)
   - **Places API (New)** (`places.googleapis.com`)
3. Go to **APIs & Services → Credentials → Create Credentials → API Key**.
4. Restrict the key under **API restrictions** to **Routes API** and **Places API (New)** only (do not add HTTP referrer restrictions since calls originate from Vercel serverless functions).
5. In **Vercel Dashboard → routempo → Settings → Environment Variables**, add:
   - `GOOGLE_MAPS_API_KEY`: `<your-api-key>`
   - `ROUTEMPO_DAILY_GOOGLE_LIMIT`: `250` (default: `250`/day ≈ `7,500`/month, safely below the `10,000`/month free cap; automatically falls back to free providers when reached).
6. Trigger a redeploy (or push to `main`). Open the `(i)` dialog in the app header to confirm `Google Routes v2 aktif` and monitor daily usage.

## 3. Data Attributions

- **Google Routes API v2 & Places API (New)** (when `GOOGLE_MAPS_API_KEY` is configured)
- **İBB Open Data** — Hourly Traffic Density & Hourly Public Transport Boardings (`data.ibb.gov.tr/license`)
- **Transitous / MOTIS**, **Photon (Komoot)**, **FOSSGIS OSRM**, **OpenStreetMap**
