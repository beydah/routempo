#!/usr/bin/env python3
"""
Compile official IBB Open Data GTFS feeds (IETT buses/Metrobus + Metro Istanbul +
TCDD Marmaray + Sehir Hatlari/Turyol/Dentur/IDO ferries) into a compact gzipped
pattern index at src/lib/routing/data/istanbul-gtfs.json.gz.

Data sources (IBB Open Data License — https://data.ibb.gov.tr/license):
- https://data.ibb.gov.tr/dataset/iett-gtfs-verisi
- https://data.ibb.gov.tr/dataset/public-transport-gtfs-data
"""

from __future__ import annotations

import collections
import csv
import gzip
import json
import math
import os
import statistics
import sys
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
DEFAULT_CACHE = os.environ.get("IBB_GTFS_CACHE", r"D:\Self\05_Temp\ibb_gtfs")
OUT_PATH = os.path.join(ROOT, "src", "lib", "routing", "data", "istanbul-gtfs.json.gz")

# Mode integers matching src/lib/routing/istanbul-gtfs.ts
MODE_BUS = 0
MODE_SUBWAY = 1
MODE_RAIL = 2
MODE_TRAM = 3
MODE_FERRY = 4
MODE_FUNICULAR = 5

TR_LOWER_MAP = str.maketrans({"I": "ı", "İ": "i", "Ç": "ç", "Ğ": "ğ", "Ö": "ö", "Ş": "ş", "Ü": "ü"})
TR_UPPER_MAP = str.maketrans({"i": "İ", "ı": "I", "ç": "Ç", "ğ": "Ğ", "ö": "Ö", "ş": "Ş", "ü": "Ü"})


def fix_mojibake(text: str) -> str:
    if not text:
        return ""
    s = text.strip()
    if any(tok in s for tok in ("Ã", "Ä", "Å")):
        try:
            fixed = s.encode("latin-1").decode("utf-8")
            s = fixed
        except Exception:
            pass
    return " ".join(s.split())


def tr_title(text: str) -> str:
    s = fix_mojibake(text)
    if not s:
        return ""
    # Preserve short codes like M2, İETT, AVM, İTÜ, TCDD, OSB, İSKİ, İBB, GOP
    keep_upper = {"İETT", "IETT", "AVM", "İTÜ", "YTÜ", "İBB", "OSB", "TCDD", "İDO", "IDO", "İH", "ŞH", "GOP", "İMÇ", "SGK", "MH", "CD", "SK", "BLV"}
    words = []
    for raw in s.split(" "):
        if not raw:
            continue
        parts = []
        for sub in raw.split("-"):
            if not sub:
                parts.append(sub)
                continue
            up = sub.translate(TR_UPPER_MAP).upper()
            if up in keep_upper or (len(sub) <= 3 and any(c.isdigit() for c in sub)):
                parts.append(up)
            else:
                low = sub.translate(TR_LOWER_MAP).lower()
                parts.append(low[0].translate(TR_UPPER_MAP).upper() + low[1:])
        words.append("-".join(parts))
    return " ".join(words)


def parse_coord(raw: str, is_lat: bool) -> float | None:
    if not raw:
        return None
    s = raw.strip().replace(",", ".")
    try:
        v = float(s)
        if is_lat and 40.5 <= v <= 41.8:
            return v
        if not is_lat and 27.6 <= v <= 30.2:
            return v
    except ValueError:
        pass
    # Handle IETT Turkish thousands-grouped decimals like "410.191.700.005.564" -> 41.01917...
    digits = "".join(ch for ch in s if ch.isdigit())
    if len(digits) >= 5:
        v = float(digits[:2] + "." + digits[2:])
        if is_lat and 40.5 <= v <= 41.8:
            return v
        if not is_lat and 27.6 <= v <= 30.2:
            return v
    return None


def parse_hms_min(hms: str) -> float | None:
    if not hms:
        return None
    parts = hms.strip().split(":")
    if len(parts) < 2:
        return None
    try:
        h = int(parts[0])
        m = int(parts[1])
        sec = int(parts[2]) if len(parts) > 2 else 0
        return h * 60.0 + m + sec / 60.0
    except ValueError:
        return None


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    dlat = (lat1 - lat2) * 111320.0
    dlon = (lon1 - lon2) * 111320.0 * math.cos(math.radians((lat1 + lat2) * 0.5))
    return math.hypot(dlat, dlon)


def gtfs_route_type_to_mode(rt: str, agency_id: str, short_name: str) -> int:
    sn = short_name.upper()
    if agency_id == "4" or "MARMARAY" in sn:
        return MODE_RAIL
    if rt == "0":
        return MODE_TRAM
    if rt == "1":
        return MODE_SUBWAY
    if rt == "2":
        return MODE_RAIL
    if rt == "4":
        return MODE_FERRY
    if rt in ("6", "7"):
        return MODE_FUNICULAR
    if sn.startswith("M") and len(sn) <= 4 and any(c.isdigit() for c in sn):
        return MODE_SUBWAY
    if sn.startswith("T") and len(sn) <= 3 and any(c.isdigit() for c in sn):
        return MODE_TRAM
    if sn.startswith("F") and len(sn) <= 3 and any(c.isdigit() for c in sn):
        return MODE_FUNICULAR
    return MODE_BUS


def ensure_downloads(cache_dir: str) -> None:
    os.makedirs(cache_dir, exist_ok=True)
    for pkg_id in ("iett-gtfs-verisi", "public-transport-gtfs-data"):
        out_dir = os.path.join(cache_dir, pkg_id)
        os.makedirs(out_dir, exist_ok=True)
        needed = (
            ("calendar.csv", "routes.csv", "stops.csv", "trips.csv", "stop_times.zip")
            if pkg_id == "iett-gtfs-verisi"
            else ("calendar.csv", "routes.csv", "stops.csv", "trips.csv", "stop_times.csv", "frequencies.csv")
        )
        if all(os.path.exists(os.path.join(out_dir, n)) and os.path.getsize(os.path.join(out_dir, n)) > 0 for n in needed):
            continue
        req = urllib.request.Request(
            f"https://data.ibb.gov.tr/api/3/action/package_show?id={pkg_id}",
            headers={"User-Agent": "Routempo/2.0"},
        )
        with urllib.request.urlopen(req, timeout=25) as r:
            pkg = json.loads(r.read().decode("utf-8"))["result"]
        for res in pkg["resources"]:
            name = (res.get("name") or "").strip().lower()
            fmt = (res.get("format") or "").strip().upper()
            url = res.get("url")
            fname = f"{name}.zip" if fmt == "ZIP" else f"{name}.csv"
            if fname in needed:
                dst = os.path.join(out_dir, fname)
                if not os.path.exists(dst) or os.path.getsize(dst) == 0:
                    print(f"Downloading {pkg_id}/{fname} ...", flush=True)
                    rq = urllib.request.Request(url, headers={"User-Agent": "Routempo/2.0"})
                    with urllib.request.urlopen(rq, timeout=120) as resp, open(dst, "wb") as f:
                        while True:
                            ch = resp.read(1 << 18)
                            if not ch:
                                break
                            f.write(ch)


def interpolate_offsets(stop_coords: list[tuple[float, float]], timed: list[float | None], default_speed_m_per_min: float) -> list[int]:
    n = len(stop_coords)
    if n == 0:
        return []
    cum_dist = [0.0] * n
    for i in range(1, n):
        d = haversine_m(stop_coords[i - 1][0], stop_coords[i - 1][1], stop_coords[i][0], stop_coords[i][1])
        cum_dist[i] = cum_dist[i - 1] + max(40.0, d)

    # Known anchor points (index, minute_value)
    anchors = [(i, t) for i, t in enumerate(timed) if t is not None]
    if not anchors:
        return [int(round(d / default_speed_m_per_min)) for d in cum_dist]

    base_t = anchors[0][1]
    if len(anchors) == 1:
        # Estimate using physical speed when only stop 0 has a timestamp
        return [max(0, int(round(d / default_speed_m_per_min))) for d in cum_dist]

    # Interpolate between consecutive anchors by cumulative stop distance
    out = [0.0] * n
    # Before first anchor
    first_i, first_t = anchors[0]
    for i in range(first_i):
        out[i] = max(0.0, (first_t - base_t) - (cum_dist[first_i] - cum_dist[i]) / default_speed_m_per_min)

    for a_idx in range(len(anchors) - 1):
        i0, t0 = anchors[a_idx]
        i1, t1 = anchors[a_idx + 1]
        out[i0] = t0 - base_t
        out[i1] = t1 - base_t
        span_d = max(1.0, cum_dist[i1] - cum_dist[i0])
        span_t = max(0.5, t1 - t0)
        for i in range(i0 + 1, i1):
            frac = (cum_dist[i] - cum_dist[i0]) / span_d
            out[i] = (t0 - base_t) + frac * span_t

    last_i, last_t = anchors[-1]
    for i in range(last_i + 1, n):
        out[i] = (last_t - base_t) + (cum_dist[i] - cum_dist[last_i]) / default_speed_m_per_min

    # Sanity-clamp absurd durations (e.g. wrap-around artifacts)
    total_km = cum_dist[-1] / 1000.0
    if out[-1] > max(210.0, total_km * 12.0):
        scale = (total_km / (default_speed_m_per_min * 60.0 / 1000.0)) * 60.0 / max(1.0, out[-1])
        out = [x * scale for x in out]

    ints = [max(0, int(round(x))) for x in out]
    for i in range(1, n):
        if ints[i] < ints[i - 1]:
            ints[i] = ints[i - 1]
    return ints


def build() -> None:
    ensure_downloads(DEFAULT_CACHE)

    # Global registries
    stops_list: list[list] = []  # [name, latE5, lonE5]
    stop_key_to_idx: dict[tuple[str, int, int], int] = {}

    def register_stop(name: str, lat: float, lon: float) -> int:
        lat_e5 = int(round(lat * 1e5))
        lon_e5 = int(round(lon * 1e5))
        clean = tr_title(name) or "Durak"
        # Merge identical stop name within ~15m
        key = (clean, lat_e5 // 15, lon_e5 // 15)
        idx = stop_key_to_idx.get(key)
        if idx is None:
            idx = len(stops_list)
            stops_list.append([clean, lat_e5, lon_e5])
            stop_key_to_idx[key] = idx
        return idx

    routes_list: list[list] = []  # [shortCode, longName, modeInt]
    route_key_to_idx: dict[tuple[str, int], int] = {}

    def register_route(short_code: str, long_name: str, mode_int: int) -> int:
        code = fix_mojibake(short_code).strip().upper()
        if not code:
            code = "HAT"
        key = (code, mode_int)
        idx = route_key_to_idx.get(key)
        if idx is None:
            idx = len(routes_list)
            routes_list.append([code, tr_title(long_name)[:64], mode_int])
            route_key_to_idx[key] = idx
        return idx

    # Pattern accumulator: (route_idx, tuple(stop_idxs)) -> {headsign, durations_list, w:set, s:set, u:set, sample_offsets}
    patterns_acc: dict[tuple[int, tuple[int, ...]], dict] = {}

    def add_trip_to_pattern(
        route_idx: int,
        headsign: str,
        stop_idxs: list[int],
        offsets: list[int],
        dep_minutes: list[int],
        day_flags: tuple[bool, bool, bool],
    ) -> None:
        if len(stop_idxs) < 2 or not dep_minutes:
            return
        # Deduplicate consecutive identical stops
        clean_stops = [stop_idxs[0]]
        clean_offsets = [offsets[0]]
        for s_i, off in zip(stop_idxs[1:], offsets[1:]):
            if s_i != clean_stops[-1]:
                clean_stops.append(s_i)
                clean_offsets.append(off)
        if len(clean_stops) < 2:
            return

        pkey = (route_idx, tuple(clean_stops))
        rec = patterns_acc.get(pkey)
        if rec is None:
            rec = {
                "headsign": tr_title(headsign) or stops_list[clean_stops[-1]][0],
                "offsets_samples": [],
                "w": set(),
                "s": set(),
                "u": set(),
            }
            patterns_acc[pkey] = rec
        if len(rec["offsets_samples"]) < 9:
            rec["offsets_samples"].append(clean_offsets)
        has_w, has_s, has_u = day_flags
        for dm in dep_minutes:
            if 0 <= dm <= 1740:
                if has_w:
                    rec["w"].add(dm)
                if has_s:
                    rec["s"].add(dm)
                if has_u:
                    rec["u"].add(dm)

    # =========================================================================
    # 1. INGEST IETT GTFS (ALL ~800+ BUSES & METROBUS, 15,390 STOPS)
    # =========================================================================
    iett_dir = os.path.join(DEFAULT_CACHE, "iett-gtfs-verisi")
    print("Parsing IETT GTFS ...", flush=True)

    iett_cal: dict[str, tuple[bool, bool, bool]] = {}
    with open(os.path.join(iett_dir, "calendar.csv"), encoding="utf-8-sig") as f:
        for r in csv.DictReader(f, delimiter=";"):
            w = any(r.get(d) == "1" for d in ("monday", "tuesday", "wednesday", "thursday", "friday"))
            s = r.get("saturday") == "1"
            u = r.get("sunday") == "1"
            iett_cal[r["service_id"].strip()] = (w, s, u)

    iett_stops: dict[str, tuple[int, float, float]] = {}
    with open(os.path.join(iett_dir, "stops.csv"), encoding="utf-8-sig", errors="replace") as f:
        for r in csv.DictReader(f, delimiter=";"):
            lat = parse_coord(r.get("stop_lat", ""), True)
            lon = parse_coord(r.get("stop_lon", ""), False)
            if lat is None or lon is None:
                continue
            sid = r["stop_id"].strip()
            sidx = register_stop(r.get("stop_name", ""), lat, lon)
            iett_stops[sid] = (sidx, lat, lon)

    iett_routes: dict[str, int] = {}
    with open(os.path.join(iett_dir, "routes.csv"), encoding="utf-8-sig", errors="replace") as f:
        for r in csv.DictReader(f, delimiter=";"):
            sn = fix_mojibake(r.get("route_short_name", "")).strip()
            ln = fix_mojibake(r.get("route_long_name", "")).strip()
            if not sn:
                continue
            ridx = register_route(sn, ln, MODE_BUS)
            iett_routes[r["route_id"].strip()] = ridx

    iett_trips: dict[str, tuple[int, tuple[bool, bool, bool], str]] = {}
    with open(os.path.join(iett_dir, "trips.csv"), encoding="utf-8-sig", errors="replace") as f:
        for r in csv.DictReader(f, delimiter=";"):
            ridx = iett_routes.get(r["route_id"].strip())
            if ridx is None:
                continue
            flags = iett_cal.get(r["service_id"].strip(), (True, True, True))
            iett_trips[r["trip_id"].strip()] = (ridx, flags, r.get("trip_headsign", ""))

    # Stream stop_times.zip grouped sequentially by trip_id (fast O(N) streaming!)
    cur_tid = None
    cur_rows: list[tuple[int, str, float | None]] = []
    iett_trips_loaded = 0

    def flush_iett_trip(tid: str | None, rows: list[tuple[int, str, float | None]]) -> None:
        nonlocal iett_trips_loaded
        if not tid or len(rows) < 2:
            return
        meta = iett_trips.get(tid)
        if meta is None:
            return
        ridx, flags, headsign = meta
        rows.sort(key=lambda x: x[0])
        stop_idxs: list[int] = []
        coords: list[tuple[float, float]] = []
        timed: list[float | None] = []
        for _, sid, tm in rows:
            st = iett_stops.get(sid)
            if st is None:
                continue
            stop_idxs.append(st[0])
            coords.append((st[1], st[2]))
            timed.append(tm)
        if len(stop_idxs) < 2:
            return
        first_t = next((t for t in timed if t is not None), None)
        if first_t is None:
            return
        # Metrobus averages ~34 km/h (566 m/min), city bus ~18 km/h (300 m/min)
        code = routes_list[ridx][0]
        speed = 540.0 if code.startswith("34") else 300.0
        offsets = interpolate_offsets(coords, timed, speed)
        dep_min = int(round(first_t))
        if dep_min >= 1440:
            dep_min -= 1440  # Normalize post-midnight 24:xx -> 00:xx
        add_trip_to_pattern(ridx, headsign, stop_idxs, offsets, [dep_min], flags)
        iett_trips_loaded += 1

    with zipfile.ZipFile(os.path.join(iett_dir, "stop_times.zip")) as zf:
        with zf.open(zf.namelist()[0]) as raw:
            header = raw.readline().decode("utf-8-sig", errors="replace").strip().split(",")
            idx_tid = header.index("trip_id")
            idx_sid = header.index("stop_id")
            idx_seq = header.index("stop_sequence")
            idx_dep = header.index("departure_time")
            for b_line in raw:
                parts = b_line.decode("utf-8", errors="replace").rstrip("\r\n").split(",")
                if len(parts) <= idx_dep:
                    continue
                tid = parts[idx_tid]
                if tid != cur_tid:
                    flush_iett_trip(cur_tid, cur_rows)
                    cur_tid = tid
                    cur_rows = []
                try:
                    seq = int(parts[idx_seq])
                except ValueError:
                    continue
                tm = parse_hms_min(parts[idx_dep]) if parts[idx_dep] else None
                cur_rows.append((seq, parts[idx_sid], tm))
            flush_iett_trip(cur_tid, cur_rows)

    print(f"  IETT trips processed: {iett_trips_loaded}, patterns so far: {len(patterns_acc)}", flush=True)

    # =========================================================================
    # 2. INGEST PUBLIC TRANSPORT GTFS (METRO ISTANBUL, MARMARAY, FERRIES)
    # =========================================================================
    pt_dir = os.path.join(DEFAULT_CACHE, "public-transport-gtfs-data")
    print("Parsing Public Transport GTFS (Metro, Marmaray, Ferries) ...", flush=True)

    # Keep authoritative scheduled rail/tram/funicular/ferry agencies (skip unscheduled minibuses 37 & dolmus 19)
    KEEP_AGENCIES = {"4", "6", "11", "20", "33", "48"}

    pt_cal: dict[str, tuple[bool, bool, bool]] = {}
    with open(os.path.join(pt_dir, "calendar.csv"), encoding="cp1254", errors="replace") as f:
        for r in csv.DictReader(f):
            w = any(r.get(d) == "1" for d in ("monday", "tuesday", "wednesday", "thursday", "friday"))
            s = r.get("saturday") == "1"
            u = r.get("sunday") == "1"
            pt_cal[r["service_id"].strip()] = (w, s, u)

    pt_stops: dict[str, tuple[int, float, float]] = {}
    with open(os.path.join(pt_dir, "stops.csv"), encoding="cp1254", errors="replace") as f:
        for r in csv.DictReader(f):
            lat = parse_coord(r.get("stop_lat", ""), True)
            lon = parse_coord(r.get("stop_lon", ""), False)
            if lat is None or lon is None:
                continue
            sid = r["stop_id"].strip()
            sidx = register_stop(r.get("stop_name", ""), lat, lon)
            pt_stops[sid] = (sidx, lat, lon)

    pt_routes: dict[str, tuple[int, int]] = {}
    with open(os.path.join(pt_dir, "routes.csv"), encoding="cp1254", errors="replace") as f:
        for r in csv.DictReader(f):
            ag = (r.get("agency_id") or "").strip()
            if ag not in KEEP_AGENCIES:
                continue
            sn = (r.get("route_short_name") or "").strip()
            ln = (r.get("route_long_name") or "").strip()
            if not sn:
                continue
            # Normalize Marmaray1 -> Marmaray
            if ag == "4" and sn.lower().startswith("marmaray"):
                sn = "Marmaray"
            mode_int = gtfs_route_type_to_mode((r.get("route_type") or "").strip(), ag, sn)
            ridx = register_route(sn, ln, mode_int)
            pt_routes[r["route_id"].strip()] = (ridx, mode_int)

    pt_freqs: dict[str, list[tuple[int, int, int]]] = collections.defaultdict(list)
    with open(os.path.join(pt_dir, "frequencies.csv"), encoding="cp1254", errors="replace") as f:
        for r in csv.DictReader(f):
            st = parse_hms_min(r.get("start_time", ""))
            en = parse_hms_min(r.get("end_time", ""))
            try:
                hw = max(120, int(r.get("headway_secs", "600")))
            except ValueError:
                hw = 600
            if st is not None and en is not None and en >= st:
                pt_freqs[r["trip_id"].strip()].append((int(round(st)), int(round(en)), max(2, round(hw / 60))))

    pt_trips: dict[str, tuple[int, int, tuple[bool, bool, bool], str]] = {}
    with open(os.path.join(pt_dir, "trips.csv"), encoding="cp1254", errors="replace") as f:
        for r in csv.DictReader(f):
            rm = pt_routes.get(r["route_id"].strip())
            if rm is None:
                continue
            ridx, mode_int = rm
            flags = pt_cal.get(r["service_id"].strip(), (True, True, True))
            pt_trips[r["trip_id"].strip()] = (ridx, mode_int, flags, r.get("trip_headsign", ""))

    pt_stop_times: dict[str, list[tuple[int, str, float | None]]] = collections.defaultdict(list)
    with open(os.path.join(pt_dir, "stop_times.csv"), encoding="cp1254", errors="replace") as f:
        for r in csv.DictReader(f):
            tid = r["trip_id"].strip()
            if tid not in pt_trips:
                continue
            try:
                seq = int(r["stop_sequence"])
            except ValueError:
                continue
            tm = parse_hms_min(r.get("departure_time") or r.get("arrival_time") or "")
            pt_stop_times[tid].append((seq, r["stop_id"].strip(), tm))

    pt_trips_loaded = 0
    for tid, rows in pt_stop_times.items():
        if len(rows) < 2:
            continue
        ridx, mode_int, flags, headsign = pt_trips[tid]
        rows.sort(key=lambda x: x[0])
        stop_idxs = []
        coords = []
        timed = []
        for _, sid, tm in rows:
            st = pt_stops.get(sid)
            if st is None:
                continue
            stop_idxs.append(st[0])
            coords.append((st[1], st[2]))
            timed.append(tm)
        if len(stop_idxs) < 2:
            continue
        speed = 650.0 if mode_int in (MODE_SUBWAY, MODE_RAIL) else 350.0
        offsets = interpolate_offsets(coords, timed, speed)

        deps: list[int] = []
        if tid in pt_freqs:
            for st_m, en_m, hw_m in pt_freqs[tid]:
                t_cur = st_m
                while t_cur <= en_m:
                    deps.append(t_cur % 1440)
                    t_cur += hw_m
        else:
            first_t = next((t for t in timed if t is not None), None)
            if first_t is not None:
                deps.append(int(round(first_t)) % 1440)

        if deps:
            add_trip_to_pattern(ridx, headsign, stop_idxs, offsets, deps, flags)
            pt_trips_loaded += 1

    print(f"  Metro/Marmaray/Ferry trips processed: {pt_trips_loaded}", flush=True)

    # =========================================================================
    # 3. SUPPLEMENTAL MODERN LINES (M11 Istanbul Airport Metro & T5 Halic Tram)
    # =========================================================================
    def add_supplemental(code: str, long_name: str, mode_int: int, stations: list[tuple[str, float, float, int]], hw: int, start_m: int, end_m: int):
        ridx = register_route(code, long_name, mode_int)
        sidxs = [register_stop(nm, lat, lon) for nm, lat, lon, _ in stations]
        offs = [off for _, _, _, off in stations]
        deps = list(range(start_m, end_m + 1, hw))
        add_trip_to_pattern(ridx, stations[-1][0], sidxs, offs, deps, (True, True, True))
        rev_sidxs = list(reversed(sidxs))
        total = offs[-1]
        rev_offs = [total - o for o in reversed(offs)]
        add_trip_to_pattern(ridx, stations[0][0], rev_sidxs, rev_offs, deps, (True, True, True))

    add_supplemental(
        "M11",
        "Gayrettepe - İstanbul Havalimanı",
        MODE_SUBWAY,
        [
            ("Gayrettepe", 41.0669, 29.0124, 0),
            ("Kağıthane", 41.0789, 28.9721, 5),
            ("Hasdal", 41.1011, 28.9532, 10),
            ("Kemerburgaz", 41.1583, 28.9096, 16),
            ("Göktürk", 41.1812, 28.8878, 21),
            ("İhsaniye", 41.2278, 28.8087, 27),
            ("İstanbul Havalimanı", 41.2608, 28.7418, 33),
        ],
        hw=15,
        start_m=360,
        end_m=1430,
    )
    add_supplemental(
        "T5",
        "Eminönü - Alibeyköy Cep Otogarı",
        MODE_TRAM,
        [
            ("Eminönü", 41.0176, 28.9708, 0),
            ("Küçükpazar", 41.0199, 28.9635, 3),
            ("Cibali", 41.0258, 28.9562, 6),
            ("Fener", 41.0306, 28.9502, 9),
            ("Balat", 41.0338, 28.9469, 12),
            ("Ayvansaray", 41.0394, 28.9428, 15),
            ("Feshane", 41.0457, 28.9383, 18),
            ("Eyüpsultan Teleferik", 41.0488, 28.9367, 21),
            ("Eyüpsultan Devlet Hastanesi", 41.0545, 28.9382, 24),
            ("Silahtarağa Mahallesi", 41.0642, 28.9467, 28),
            ("Üniversite", 41.0688, 28.9482, 30),
            ("Alibeyköy Merkez", 41.0748, 28.9489, 33),
            ("Alibeyköy Metro", 41.0772, 28.9461, 35),
            ("Alibeyköy Cep Otogarı", 41.0879, 28.9445, 39),
        ],
        hw=9,
        start_m=360,
        end_m=1425,
    )

    # =========================================================================
    # 4. PRUNE UNUSED STOPS, FINALIZE PATTERNS, WRITE COMPACT GZIPPED JSON
    # =========================================================================
    used_stop_old_idxs = sorted({s for (_, stops_tup) in patterns_acc for s in stops_tup})
    old_to_new_stop = {old: new for new, old in enumerate(used_stop_old_idxs)}
    final_stops = [stops_list[old] for old in used_stop_old_idxs]

    used_route_old_idxs = sorted({ridx for (ridx, _) in patterns_acc})
    old_to_new_route = {old: new for new, old in enumerate(used_route_old_idxs)}
    final_routes = [routes_list[old] for old in used_route_old_idxs]

    final_patterns = []
    for (ridx, stops_tup), rec in patterns_acc.items():
        w = sorted(rec["w"])
        s = sorted(rec["s"])
        u = sorted(rec["u"])
        if not (w or s or u):
            continue
        # Median offset per stop position
        samples = rec["offsets_samples"]
        n_st = len(stops_tup)
        med_offsets = [int(round(statistics.median(sp[i] for sp in samples))) for i in range(n_st)]
        for i in range(1, n_st):
            if med_offsets[i] < med_offsets[i - 1]:
                med_offsets[i] = med_offsets[i - 1]
        if med_offsets[-1] < 1:
            med_offsets[-1] = max(2, n_st)

        # Compact day arrays: null means fallback to weekday (or Saturday)
        sat_val = None if s == w else s
        sun_val = None if u == s else u

        final_patterns.append([
            old_to_new_route[ridx],
            rec["headsign"],
            [old_to_new_stop[st] for st in stops_tup],
            med_offsets,
            w,
            sat_val,
            sun_val,
        ])

    # Sort patterns by route index then number of departures descending
    final_patterns.sort(key=lambda p: (p[0], -len(p[4])))

    payload = {
        "version": "ibb-gtfs-2026-04",
        "stops": final_stops,
        "routes": final_routes,
        "patterns": final_patterns,
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(OUT_PATH, "wb", compresslevel=9) as gz:
        gz.write(raw_bytes)

    gz_size = os.path.getsize(OUT_PATH)
    print(
        f"DONE -> {OUT_PATH}\n"
        f"  Stops:    {len(final_stops):,}\n"
        f"  Routes:   {len(final_routes):,}\n"
        f"  Patterns: {len(final_patterns):,}\n"
        f"  Raw JSON: {len(raw_bytes) / 1e6:.2f} MB\n"
        f"  Gzipped:  {gz_size / 1e6:.2f} MB",
        flush=True,
    )


if __name__ == "__main__":
    build()
