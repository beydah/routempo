# Routempo

An open-source multimodal commute optimizer for Istanbul. Compare when to leave, how long each trip takes and which options meet your arrival window. No sign-in required.

[Release report in Turkish](status.md) · [Setup](docs/setup.md) · [Field tests](audit.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

[Open planner](https://routempo.beydahsaglam.com/) · [Türkçe](#türkçe)

![Planner with a route across Istanbul](preview.png)

Try Kadıköy → Taksim. Search each address with Enter, select the correct result and choose a future date. Use arrival limits if needed. A single Transitous query retrieves multiple journeys. Check the itinerary with the operator before leaving.

### Local use
Node 24 and Python 3. Run `npm ci`, `npm test`, `npm run build`, then `npm start`. Visit http://127.0.0.1:3190/. No credentials or paid services. The optional live smoke test uses Python Playwright and installed Chrome (`python smoke.py`). GitHub Pages builds dist from main. Do not serve the repository root.

### How it works
Instant Istanbul hub search pairs with Photon/Transitous geocoding (typing a district or hub auto-resolves on compare). Transitous provides live timetable options where available; when Transitous returns no itinerary or a severe detour, Routempo falls back transparently to a built-in Istanbul rail/metrobus/tram/ferry backbone scheduler (`backbone.js`) covering M1A, M2, M4, M5, M7, M11, Marmaray, Metrobüs 34, T1, F1, and Şehir Hatları ferries. For cars, a single FOSSGIS OSRM call is expanded across the departure window using İBB's 48 hourly historical speed profiles (`history.js`) so peak vs off-peak departure sweet spots are surfaced without extra API traffic. The balanced score gives equal weight to normalized trip duration and arrival time. Arrival misses are listed separately. Estimates are not operator guarantees — verify timetables before leaving.

[Transitous sources](https://transitous.org/sources/) · [OSM contributors](https://www.openstreetmap.org/copyright) · [FOSSGIS policy](https://routing.openstreetmap.de/about.html) · [İBB data](https://data.ibb.gov.tr/dataset/hourly-traffic-density-data-set) · [İBB license](https://data.ibb.gov.tr/license)

Use only at low volume and non-commercially with these endpoints. Browser counters are local, not a shared quota. Coordinate with providers before scaling. MIT applies to our code only. Leaflet is BSD licensed. Historical context uses 12 sampled cells from February 2024 through January 2025, not live vehicle load. Regenerate with Python requests and build-history.py.

### Interpreting demand
[İBB validations](https://data.ibb.gov.tr/dataset/hourly-public-transport-data-set), 1–18 October 2024. Weekday median boardings by line and hour are ranked against other hours on that same line, with at least three observed days per hour. A high rank suggests more boardings than usual for the line. It cannot establish vehicle capacity, stop-level load, direction, delays or likelihood of boarding. Use build-demand.py to reproduce.

### Türkçe
İki noktayı arayıp listeden seçin. Kalkış aralığı ve isteğe bağlı varış saatlerini girin. Saatler İstanbul yerel saatidir. Toplu taşıma kapsamı eksik olabilir. Araç sayısı ve yürüyüş sınırı yalnızca toplu taşımaya uygulanır. Google Maps bağlantısı rotayı yeniden hesaplar.

### Architecture and releases
The browser runs `app.js` for interaction, `time.js` for Istanbul local times, `engine.js` for Pareto/balanced ranking, `backbone.js` for instant Istanbul hub search and multimodal spine fallback routing, and `history.js` for İBB hourly departure-window scaling. `transit.js` and `road.js` isolate network adapters with pre-dispatch rate limiting. `connections.js` holds a supplementary directed İETT stop index. Build with `npm run build` and deploy only `dist` with the headers in `vercel.json`. No environment variables are required.

### Roadmap
Validate broader scheduled coverage, add shared request controls and verify account isolation before enabling sync.
