# Routempo verification · 16 December 2026

## Production baseline before redesign

Playwright with Chrome, no login, custom domain over HTTPS. Browser emulation does not validate physical phones. Before images are stored locally under 05_Temp/routempo in the owner's workspace.

| ID | Severity | Reproduction and observation | Cause / verification target |
|---|---|---|---|
| UX01 | High | Open planner at 390×844. Primary action starts at y=1082. At 1440×900 it starts at y=822. | Stacked map and expanded controls. Check initial visibility after compacting. |
| UX02 | High | Type Kadıköy and Levent, press analyze. Address selection required, no routes. | Text does not set coordinates. Enter and select a suggestion in each field succeeds. Verify autocomplete and actionable feedback. |
| UX03 | Medium | Switch language after analysis. Origin emptied. | Full page navigation loses in-memory selections. Verify retention after switching. |
| NET01 | Critical | Direct production visit and lookup succeeded, both Photon calls and both routing calls returned 200. No page exceptions observed. | Persistent DNS failure not reproduced here. Check independently from a crawler. |
| NET02 | High | Run provider in Node with default user agent. Transitous returned 403. | CLI identifies app and contact per Transitous terms. Repeat passed. Browser sends origin referrer. |
| DATA01 | High | Search Mecidiyeköy → Bakırköy in the morning below. No transit itinerary. | Sparse provider response. Never claim transport is unavailable citywide. Test alternatives and external handoff. |

Existing browser result Kadıköy → Levent: 07:09–08:03 via 1, 11A and 122D. Earliest permitted start 07:00 yielded the same arrival with 9 additional minutes of waiting. This confirms that a blanket analysis outage did not occur during this run.

## Live provider integration

Run node check-routes.js manually and infrequently. The script uses the next Istanbul calendar date and public district points checked against [Photon](https://github.com/komoot/photon) / [OpenStreetMap](https://www.openstreetmap.org/copyright). No private locations. Snapshot below is from 17 December 2026 schedules queried on 16 December, using local 07:00–09:00 and 17:00–19:00. Entries are counts excluding the extra start-wait baseline and the first returned transit itinerary, not guaranteed best journeys.

| Pair | Morning | Evening | Static road distance |
|---|---|---|---|
| Kadıköy → Levent | 9 · 07:09–08:03 | 9 · 17:02–18:08 | 13.4 km |
| Levent → Kadıköy | 17 · 07:00–08:13 | 9 · 17:04–17:59 | 14.6 km |
| Üsküdar → Beşiktaş | 3 · 07:11–07:35 | 2 · 17:21–17:50 | 9.2 km |
| Mecidiyeköy → Bakırköy | 0 | 3 · 18:15–21:45 | 17.0 km |
| Kartal → Taksim | 2 · 07:34–09:18 | 4 · 17:29–19:18 | 33.5 km |

10/10 [OSRM](https://routing.openstreetmap.de/about.html) and 9/10 [Transitous](https://transitous.org/sources/) windows produced candidates. Script checks endpoint proximity, time order, segment names and boarding times. Successful response is not proof of comprehensive service. Mecidiyeköy → Bakırköy evening first itinerary (122C → 13Y → 81031) takes 210 minutes and merits independent confirmation. Üsküdar → Beşiktaş first trips used 11Y and 129T rather than a ferry. Road durations were identical across the two windows for each pair. No live traffic inference is possible.

## 19 December production follow-up
UX01–03 passed Chrome checks for action visibility, keyboard selection and language retention. NET01 passed DNS and HTTPS in Chrome, crawler access remains open. NET02 passed with identification during the provider check. DATA01 remains partially mitigated by alternate modes and external navigation. See [release evidence](status.md).
