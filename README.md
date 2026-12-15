# Routempo

Find a better time to leave. Compare scheduled public transport with road routes in Istanbul, without signing in.

[Open planner](https://routempo.beydahsaglam.com/) · [Türkçe](#türkçe)

![Planner with a route across Istanbul](preview.png)

Try Kadıköy → Taksim. Search each address with Enter, select the correct result and choose a future date. Use arrival limits if needed. A single Transitous query retrieves multiple journeys. Check the itinerary with the operator before leaving.

### Local use
Node 24 and Python 3. Run `npm ci`, `npm test`, `npm run build`, then `npm start`. Visit http://127.0.0.1:3190/. No credentials or paid services. The optional live smoke test uses Python Playwright and installed Chrome (`python smoke.py`). GitHub Pages builds dist from main. Do not serve the repository root.

### How it works
Photon resolves addresses. Transitous provides timetable options where available. FOSSGIS OSRM returns fixed road durations, with no live traffic or ferry wait predictions. The chart includes alternative modes. Recommendations prioritize transit, remove dominated options and minimize equally weighted normalized time in transit and arrival time. A departure at the beginning of the window may include waiting. Search is sampled, coverage is incomplete and estimates are not guarantees.

[Transitous sources](https://transitous.org/sources/) · [OSM contributors](https://www.openstreetmap.org/copyright) · [FOSSGIS policy](https://routing.openstreetmap.de/about.html) · [İBB data](https://data.ibb.gov.tr/dataset/hourly-traffic-density-data-set) · [İBB license](https://data.ibb.gov.tr/license)

Use only at low volume and non-commercially with these endpoints. Browser counters are local, not a shared quota. Coordinate with providers before scaling. MIT applies to our code only. Leaflet is BSD licensed. Historical context uses 12 sampled cells from February 2024 through January 2025, not live vehicle load. Regenerate with Python requests and build-history.py.

### Interpreting demand
[İBB validations](https://data.ibb.gov.tr/dataset/hourly-public-transport-data-set), 1–18 October 2024. Weekday median boardings by line and hour are ranked against other hours on that same line, with at least three observed days per hour. A high rank suggests more boardings than usual for the line. It cannot establish vehicle capacity, stop-level load, direction, delays or likelihood of boarding. Use build-demand.py to reproduce.

### Türkçe
İki noktayı arayıp listeden seçin. Kalkış aralığı ve isteğe bağlı varış saatlerini girin. Saatler İstanbul yerel saatidir. Toplu taşıma kapsamı eksik olabilir. Araç sayısı ve yürüyüş sınırı yalnızca toplu taşımaya uygulanır. Google Maps bağlantısı rotayı yeniden hesaplar.
