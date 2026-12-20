import { MINUTE_MS } from './time'
import { getLineVisual } from './line-colors'
import { tripPeakDemand } from './demand'
import type { JourneyLeg, Place, TransitStopLeg, TransitVehicleKind, TripCandidate } from './types'

interface Station {
  name: string
  lat: number
  lon: number
}

const STATIONS: Record<string, Station> = {
  // Anatolian side
  kadikoy: { name: 'Kadıköy', lat: 40.9909, lon: 29.0234 },
  ayrilik: { name: 'Ayrılık Çeşmesi', lat: 41.0001, lon: 29.0299 },
  sogutlucesme: { name: 'Söğütlüçeşme', lat: 40.9905, lon: 29.0375 },
  uzuncayir: { name: 'Uzunçayır / Ünalan', lat: 40.9982, lon: 29.0558 },
  goztepe: { name: 'Göztepe', lat: 40.9922, lon: 29.0725 },
  kozyatagi: { name: 'Kozyatağı', lat: 40.9759, lon: 29.0977 },
  bostanci: { name: 'Bostancı', lat: 40.9532, lon: 29.0956 },
  maltepe: { name: 'Maltepe', lat: 40.9248, lon: 29.1333 },
  kartal: { name: 'Kartal', lat: 40.9062, lon: 29.2116 },
  pendik: { name: 'Pendik', lat: 40.8805, lon: 29.2377 },
  sabiha: { name: 'Sabiha Gökçen Havalimanı', lat: 40.9062, lon: 29.3106 },
  uskudar: { name: 'Üsküdar', lat: 41.0257, lon: 29.0153 },
  altunizade: { name: 'Altunizade', lat: 41.0221, lon: 29.0478 },
  umraniye: { name: 'Ümraniye', lat: 41.0249, lon: 29.0992 },
  cekmekoy: { name: 'Çekmeköy', lat: 41.0149, lon: 29.1778 },
  atasehir: { name: 'Ataşehir (Yenisahra)', lat: 40.9852, lon: 29.0897 },
  kavacik: { name: 'Kavacık', lat: 41.0928, lon: 29.0912 },

  // European core & Beyoğlu / Şişli / Beşiktaş
  sirkeci: { name: 'Sirkeci', lat: 41.0147, lon: 28.9769 },
  eminonu: { name: 'Eminönü', lat: 41.0176, lon: 28.9708 },
  unkapani: { name: 'Unkapanı / İMÇ', lat: 41.0212, lon: 28.9602 },
  karakoy: { name: 'Karaköy', lat: 41.0222, lon: 28.9749 },
  kabatas: { name: 'Kabataş', lat: 41.0342, lon: 28.9929 },
  gumussuyu: { name: 'Gümüşsuyu / Taksim', lat: 41.0355, lon: 28.9896 },
  besiktas: { name: 'Beşiktaş', lat: 41.0422, lon: 29.0074 },
  taksim: { name: 'Taksim', lat: 41.0369, lon: 28.9851 },
  taksim_tunel: { name: 'Taksim Tünel', lat: 41.0358, lon: 28.9825 },
  sishane: { name: 'Şişhane', lat: 41.0285, lon: 28.9729 },
  osmanbey: { name: 'Osmanbey', lat: 41.0531, lon: 28.9877 },
  mecidiyekoy: { name: 'Şişli-Mecidiyeköy', lat: 41.0664, lon: 28.9949 },
  gayrettepe: { name: 'Gayrettepe / Zincirlikuyu', lat: 41.0669, lon: 29.0124 },
  levent: { name: 'Levent', lat: 41.0766, lon: 29.0126 },
  levent4: { name: '4. Levent', lat: 41.0846, lon: 29.0071 },
  maslak: { name: 'İTÜ-Ayazağa / Maslak', lat: 41.1066, lon: 29.0209 },
  haciosman: { name: 'Hacıosman', lat: 41.1404, lon: 29.0339 },

  // Gaziosmanpaşa / Eyüpsultan / Alibeyköy / Fatih / Bayrampaşa
  gaziosmanpasa: { name: 'Gaziosmanpaşa Meydan', lat: 41.0574, lon: 28.9154 },
  gop_dortyol: { name: 'GOP Dörtyol', lat: 41.0631, lon: 28.9102 },
  kucukkoy: { name: 'Küçükköy', lat: 41.0715, lon: 28.9025 },
  rami: { name: 'Rami', lat: 41.0459, lon: 28.9182 },
  eyupsultan: { name: 'Eyüpsultan', lat: 41.0479, lon: 28.9336 },
  edirnekapi: { name: 'Edirnekapı', lat: 41.0309, lon: 28.9389 },
  balat: { name: 'Balat / Fener', lat: 41.0315, lon: 28.9498 },
  kagithane: { name: 'Kağıthane', lat: 41.0789, lon: 28.9721 },
  alibeykoy: { name: 'Alibeyköy (M7)', lat: 41.0748, lon: 28.9489 },
  yesilpinar: { name: 'Yeşilpınar / Kazım Karabekir', lat: 41.0772, lon: 28.9261 },
  yenikapi: { name: 'Yenikapı', lat: 41.0052, lon: 28.9519 },
  aksaray: { name: 'Aksaray', lat: 41.0119, lon: 28.9482 },
  topkapi: { name: 'Topkapı', lat: 41.0189, lon: 28.9209 },
  cevizlibag: { name: 'Cevizlibağ', lat: 41.0156, lon: 28.9135 },
  zeytinburnu: { name: 'Zeytinburnu', lat: 40.9946, lon: 28.8907 },
  bakirkoy: { name: 'Bakırköy / İncirli', lat: 40.9964, lon: 28.8744 },
  bakirkoy_mar: { name: 'Bakırköy (Marmaray)', lat: 40.9803, lon: 28.8726 },
  avcilar: { name: 'Avcılar', lat: 40.9801, lon: 28.7219 },
  beylikduzu: { name: 'Beylikdüzü', lat: 41.0063, lon: 28.6412 },
  halkali: { name: 'Halkalı', lat: 41.0172, lon: 28.7675 },
  bagcilar: { name: 'Bağcılar', lat: 41.0343, lon: 28.8562 },
  mahmutbey: { name: 'Mahmutbey', lat: 41.0539, lon: 28.8266 },
  ist_airport: { name: 'İstanbul Havalimanı', lat: 41.2608, lon: 28.7418 },
}

export interface HubEntry extends Place {
  id: string
  short: string
}

const HUB_LIST: HubEntry[] = [
  ...Object.entries(STATIONS).map(([id, s]) => ({
    id,
    name: `${s.name}, İstanbul`,
    short: s.name,
    subtitle: 'İstanbul',
    lat: s.lat,
    lon: s.lon,
    hub: true,
    source: 'hub' as const,
  })),
  {
    id: 'sultanahmet',
    name: 'Sultanahmet, Fatih, İstanbul',
    short: 'Sultanahmet',
    subtitle: 'Fatih, İstanbul',
    lat: 41.0054,
    lon: 28.9768,
    hub: true,
    source: 'hub',
  },
  {
    id: 'bebek',
    name: 'Bebek, Beşiktaş, İstanbul',
    short: 'Bebek',
    subtitle: 'Beşiktaş, İstanbul',
    lat: 41.077,
    lon: 29.0434,
    hub: true,
    source: 'hub',
  },
  {
    id: 'nisantasi',
    name: 'Nişantaşı, Şişli, İstanbul',
    short: 'Nişantaşı',
    subtitle: 'Şişli, İstanbul',
    lat: 41.049,
    lon: 28.9942,
    hub: true,
    source: 'hub',
  },
  {
    id: 'moda',
    name: 'Moda, Kadıköy, İstanbul',
    short: 'Moda',
    subtitle: 'Kadıköy, İstanbul',
    lat: 40.9838,
    lon: 29.0258,
    hub: true,
    source: 'hub',
  },
]

export const PRESET_CORRIDORS = [
  { from: 'gaziosmanpasa', to: 'taksim', label: 'GOP → Taksim' },
  { from: 'kadikoy', to: 'taksim', label: 'Kadıköy → Taksim' },
  { from: 'mecidiyekoy', to: 'bakirkoy', label: 'Mecidiyeköy → Bakırköy' },
  { from: 'uskudar', to: 'besiktas', label: 'Üsküdar → Beşiktaş' },
] as const

export function getHub(id: string): HubEntry | null {
  return HUB_LIST.find((h) => h.id === id) ?? null
}

export function foldTR(text: string): string {
  return String(text || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .replace(/Ğ/g, 'g')
    .replace(/ğ/g, 'g')
    .replace(/Ü/g, 'u')
    .replace(/ü/g, 'u')
    .replace(/Ş/g, 's')
    .replace(/ş/g, 's')
    .replace(/Ö/g, 'o')
    .replace(/ö/g, 'o')
    .replace(/Ç/g, 'c')
    .replace(/ç/g, 'c')
    .toLowerCase()
    .trim()
}

export function searchHubs(query: string): Place[] {
  const q = foldTR(query)
  if (q.length < 2) return []
  const scored: [number, HubEntry][] = []
  for (const h of HUB_LIST) {
    const f = foldTR(h.name)
    const s = foldTR(h.short)
    if (s === q) scored.push([0, h])
    else if (s.startsWith(q)) scored.push([1, h])
    else if (f.includes(q)) scored.push([2, h])
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].short.length - b[1].short.length)
  return scored.slice(0, 6).map(([, h]) => ({
    name: h.name,
    short: h.short,
    subtitle: h.subtitle,
    lat: h.lat,
    lon: h.lon,
    hub: true,
    source: 'hub',
  }))
}

interface BackboneLine {
  id: string
  mode: TransitVehicleKind
  headwayPeak: number
  headwayOff: number
  night24: boolean
  stops: [string, number][]
}

const LINES: BackboneLine[] = [
  // Rail & Metro
  {
    id: 'Marmaray',
    mode: 'RAIL',
    headwayPeak: 8,
    headwayOff: 12,
    night24: false,
    stops: [
      ['halkali', 0],
      ['bakirkoy_mar', 14],
      ['yenikapi', 12],
      ['sirkeci', 4],
      ['uskudar', 4],
      ['ayrilik', 4],
      ['sogutlucesme', 3],
      ['bostanci', 10],
      ['maltepe', 7],
      ['kartal', 11],
      ['pendik', 7],
    ],
  },
  {
    id: 'Metrobüs 34',
    mode: 'BUS',
    headwayPeak: 2,
    headwayOff: 4,
    night24: true,
    stops: [
      ['beylikduzu', 0],
      ['avcilar', 14],
      ['bakirkoy', 18],
      ['cevizlibag', 8],
      ['topkapi', 3],
      ['edirnekapi', 4],
      ['mecidiyekoy', 13],
      ['gayrettepe', 4],
      ['altunizade', 9],
      ['uzuncayir', 5],
      ['sogutlucesme', 5],
    ],
  },
  {
    id: 'M2',
    mode: 'SUBWAY',
    headwayPeak: 4,
    headwayOff: 7,
    night24: false,
    stops: [
      ['yenikapi', 0],
      ['sishane', 5],
      ['taksim', 3],
      ['osmanbey', 3],
      ['mecidiyekoy', 3],
      ['gayrettepe', 3],
      ['levent', 3],
      ['levent4', 3],
      ['maslak', 6],
      ['haciosman', 8],
    ],
  },
  {
    id: 'M1A',
    mode: 'SUBWAY',
    headwayPeak: 5,
    headwayOff: 8,
    night24: false,
    stops: [
      ['yenikapi', 0],
      ['aksaray', 2],
      ['zeytinburnu', 12],
      ['bakirkoy', 4],
    ],
  },
  {
    id: 'M4',
    mode: 'SUBWAY',
    headwayPeak: 4,
    headwayOff: 8,
    night24: false,
    stops: [
      ['kadikoy', 0],
      ['ayrilik', 3],
      ['uzuncayir', 5],
      ['goztepe', 3],
      ['atasehir', 3],
      ['kozyatagi', 3],
      ['bostanci', 4],
      ['maltepe', 7],
      ['kartal', 10],
      ['pendik', 6],
      ['sabiha', 14],
    ],
  },
  {
    id: 'M5',
    mode: 'SUBWAY',
    headwayPeak: 5,
    headwayOff: 8,
    night24: false,
    stops: [
      ['uskudar', 0],
      ['altunizade', 7],
      ['umraniye', 9],
      ['cekmekoy', 14],
    ],
  },
  {
    id: 'M7',
    mode: 'SUBWAY',
    headwayPeak: 5,
    headwayOff: 8,
    night24: false,
    stops: [
      ['besiktas', 0],
      ['mecidiyekoy', 7],
      ['kagithane', 5],
      ['alibeykoy', 6],
      ['yesilpinar', 5],
      ['mahmutbey', 14],
    ],
  },
  {
    id: 'M11',
    mode: 'SUBWAY',
    headwayPeak: 12,
    headwayOff: 20,
    night24: false,
    stops: [
      ['gayrettepe', 0],
      ['kagithane', 4],
      ['ist_airport', 28],
    ],
  },
  {
    id: 'T1',
    mode: 'TRAM',
    headwayPeak: 4,
    headwayOff: 7,
    night24: false,
    stops: [
      ['kabatas', 0],
      ['karakoy', 5],
      ['eminonu', 4],
      ['sirkeci', 2],
      ['aksaray', 9],
      ['topkapi', 11],
      ['cevizlibag', 4],
      ['zeytinburnu', 9],
      ['bagcilar', 14],
    ],
  },
  {
    id: 'T4',
    mode: 'TRAM',
    headwayPeak: 5,
    headwayOff: 8,
    night24: false,
    stops: [
      ['topkapi', 0],
      ['edirnekapi', 6],
      ['rami', 5],
      ['gop_dortyol', 7],
      ['kucukkoy', 6],
    ],
  },
  {
    id: 'T5',
    mode: 'TRAM',
    headwayPeak: 7,
    headwayOff: 10,
    night24: false,
    stops: [
      ['eminonu', 0],
      ['unkapani', 4],
      ['balat', 6],
      ['eyupsultan', 7],
      ['alibeykoy', 10],
    ],
  },
  {
    id: 'F1',
    mode: 'FUNICULAR',
    headwayPeak: 4,
    headwayOff: 6,
    night24: false,
    stops: [
      ['taksim', 0],
      ['kabatas', 3],
    ],
  },

  // Real IETT Trunk Bus Corridors (incl. Gaziosmanpaşa ↔ Taksim 55T, 38T, TM13, 36T, 500T, 129T)
  {
    id: '55T',
    mode: 'BUS',
    headwayPeak: 6,
    headwayOff: 10,
    night24: false,
    stops: [
      ['gaziosmanpasa', 0],
      ['rami', 6],
      ['eyupsultan', 6],
      ['balat', 6],
      ['unkapani', 6],
      ['sishane', 6],
      ['taksim_tunel', 5],
      ['taksim', 2],
    ],
  },
  {
    id: '38T',
    mode: 'BUS',
    headwayPeak: 10,
    headwayOff: 15,
    night24: false,
    stops: [
      ['kucukkoy', 0],
      ['gop_dortyol', 6],
      ['gaziosmanpasa', 5],
      ['edirnekapi', 9],
      ['unkapani', 8],
      ['taksim_tunel', 9],
      ['taksim', 2],
    ],
  },
  {
    id: 'TM13',
    mode: 'BUS',
    headwayPeak: 8,
    headwayOff: 12,
    night24: false,
    stops: [
      ['gaziosmanpasa', 0],
      ['gop_dortyol', 5],
      ['yesilpinar', 7],
      ['alibeykoy', 6],
    ],
  },
  {
    id: '36T',
    mode: 'BUS',
    headwayPeak: 9,
    headwayOff: 14,
    night24: false,
    stops: [
      ['kucukkoy', 0],
      ['rami', 10],
      ['edirnekapi', 7],
      ['aksaray', 9],
      ['unkapani', 6],
      ['taksim', 9],
    ],
  },
  {
    id: '500T',
    mode: 'BUS',
    headwayPeak: 6,
    headwayOff: 10,
    night24: false,
    stops: [
      ['cevizlibag', 0],
      ['topkapi', 5],
      ['edirnekapi', 6],
      ['levent4', 18],
      ['kavacik', 14],
      ['kozyatagi', 22],
      ['kartal', 20],
    ],
  },
  {
    id: '129T',
    mode: 'BUS',
    headwayPeak: 12,
    headwayOff: 18,
    night24: false,
    stops: [
      ['bostanci', 0],
      ['kozyatagi', 10],
      ['altunizade', 16],
      ['besiktas', 15],
      ['taksim', 12],
    ],
  },

  // Ferries
  {
    id: 'Vapur Kadıköy–Karaköy',
    mode: 'FERRY',
    headwayPeak: 15,
    headwayOff: 20,
    night24: false,
    stops: [
      ['kadikoy', 0],
      ['karakoy', 20],
    ],
  },
  {
    id: 'Vapur Kadıköy–Eminönü',
    mode: 'FERRY',
    headwayPeak: 15,
    headwayOff: 20,
    night24: false,
    stops: [
      ['kadikoy', 0],
      ['eminonu', 20],
    ],
  },
  {
    id: 'Vapur Kadıköy–Beşiktaş',
    mode: 'FERRY',
    headwayPeak: 20,
    headwayOff: 30,
    night24: false,
    stops: [
      ['kadikoy', 0],
      ['besiktas', 25],
    ],
  },
  {
    id: 'Vapur Üsküdar–Beşiktaş',
    mode: 'FERRY',
    headwayPeak: 12,
    headwayOff: 20,
    night24: false,
    stops: [
      ['uskudar', 0],
      ['besiktas', 10],
    ],
  },
  {
    id: 'Vapur Üsküdar–Eminönü',
    mode: 'FERRY',
    headwayPeak: 15,
    headwayOff: 20,
    night24: false,
    stops: [
      ['uskudar', 0],
      ['eminonu', 15],
    ],
  },
]

const TRANSFERS: [string, string, number][] = [
  ['kadikoy', 'sogutlucesme', 11],
  ['bakirkoy', 'bakirkoy_mar', 10],
  ['eminonu', 'sirkeci', 6],
  ['yenikapi', 'aksaray', 7],
  ['kabatas', 'besiktas', 11],
  ['taksim', 'gumussuyu', 4],
  ['taksim', 'taksim_tunel', 3],
  ['gaziosmanpasa', 'gop_dortyol', 9],
  ['eyupsultan', 'rami', 11],
]

const istanbulHour = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul',
  hour: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
})

interface TimeCtx {
  hour: number
  weekend: boolean
  peak: boolean
  night: boolean
}

function timeContext(ms: number): TimeCtx {
  const parts = Object.fromEntries(
    istanbulHour.formatToParts(ms).map((p) => [p.type, p.value]),
  )
  const hour = Number(parts.hour)
  const weekend = parts.weekday === 'Sat' || parts.weekday === 'Sun'
  const peak = !weekend && ((hour >= 7 && hour <= 9) || (hour >= 17 && hour <= 19))
  const night = hour >= 0 && hour < 6
  return { hour, weekend, peak, night }
}

export function haversineMeters(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const dLat = (a.lat - b.lat) * 111_320
  const dLon = (a.lon - b.lon) * 111_320 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180)
  return Math.hypot(dLat, dLon)
}

function walkMinutes(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  return Math.max(1, Math.round((haversineMeters(a, b) * 1.28) / 75))
}

function lineHeadway(line: BackboneLine, ctx: TimeCtx): number | null {
  if (ctx.night) return line.night24 ? 10 : null
  return ctx.peak ? line.headwayPeak : line.headwayOff
}

type EdgeMeta =
  | { kind: 'walk_start'; to: string; mins: number }
  | { kind: 'walk_end'; from: string; mins: number }
  | { kind: 'board'; line: BackboneLine; station: string; waitMin: number }
  | { kind: 'alight'; line: BackboneLine; station: string }
  | { kind: 'ride'; line: BackboneLine; from: string; to: string; mins: number }
  | { kind: 'transfer'; from: string; to: string; mins: number }

interface GraphEdge {
  to: string
  cost: number
  meta: EdgeMeta
}

function shortestPath(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  ctx: TimeCtx,
  excludeLines = new Set<string>(),
): EdgeMeta[] | null {
  const startKey = '__start__'
  const endKey = '__end__'
  const adj = new Map<string, GraphEdge[]>()
  const addEdge = (u: string, v: string, cost: number, meta: EdgeMeta) => {
    const arr = adj.get(u)
    if (arr) arr.push({ to: v, cost, meta })
    else adj.set(u, [{ to: v, cost, meta }])
  }

  for (const line of LINES) {
    if (excludeLines.has(line.id)) continue
    const hw = lineHeadway(line, ctx)
    if (!hw) continue
    const rushScale = ctx.peak && line.mode === 'BUS' ? 1.28 : ctx.peak ? 1.06 : 1.0
    const waitMin = Math.max(1, Math.round(hw * 0.5))
    for (let i = 0; i < line.stops.length; i++) {
      const [sid] = line.stops[i]
      const hubNode = `hub|${sid}`
      const lineNode = `${line.id}|${sid}`
      addEdge(hubNode, lineNode, waitMin + 1.5, { kind: 'board', line, station: sid, waitMin })
      addEdge(lineNode, hubNode, 1, { kind: 'alight', line, station: sid })
      if (i > 0) {
        const [prevId] = line.stops[i - 1]
        const segMin = Math.max(1, Math.round(line.stops[i][1] * rushScale))
        addEdge(`${line.id}|${prevId}`, lineNode, segMin, {
          kind: 'ride',
          line,
          from: prevId,
          to: sid,
          mins: segMin,
        })
        addEdge(lineNode, `${line.id}|${prevId}`, segMin, {
          kind: 'ride',
          line,
          from: sid,
          to: prevId,
          mins: segMin,
        })
      }
    }
  }

  for (const [a, b, mins] of TRANSFERS) {
    addEdge(`hub|${a}`, `hub|${b}`, mins, { kind: 'transfer', from: a, to: b, mins })
    addEdge(`hub|${b}`, `hub|${a}`, mins, { kind: 'transfer', from: b, to: a, mins })
  }

  const allIds = Object.keys(STATIONS)
  const nearFrom = allIds
    .map((id) => [id, haversineMeters(from, STATIONS[id])] as const)
    .filter(([, d]) => d <= 5000)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 6)
  const nearTo = allIds
    .map((id) => [id, haversineMeters(to, STATIONS[id])] as const)
    .filter(([, d]) => d <= 5000)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 6)
  if (!nearFrom.length || !nearTo.length) return null

  for (const [id] of nearFrom) {
    const mins = walkMinutes(from, STATIONS[id])
    addEdge(startKey, `hub|${id}`, mins, { kind: 'walk_start', to: id, mins })
  }
  for (const [id] of nearTo) {
    const mins = walkMinutes(STATIONS[id], to)
    addEdge(`hub|${id}`, endKey, mins, { kind: 'walk_end', from: id, mins })
  }

  const dist = new Map<string, number>([[startKey, 0]])
  const prev = new Map<string, { from: string; edge: EdgeMeta }>()
  const visited = new Set<string>()
  const queue: [number, string][] = [[0, startKey]]

  while (queue.length) {
    queue.sort((a, b) => a[0] - b[0])
    const item = queue.shift()
    if (!item) break
    const [d, u] = item
    if (visited.has(u)) continue
    visited.add(u)
    if (u === endKey) break
    for (const edge of adj.get(u) ?? []) {
      const nd = d + edge.cost
      if (nd < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, nd)
        prev.set(edge.to, { from: u, edge: edge.meta })
        queue.push([nd, edge.to])
      }
    }
  }
  if (!prev.has(endKey)) return null

  const edges: EdgeMeta[] = []
  let cur = endKey
  while (cur !== startKey) {
    const step = prev.get(cur)
    if (!step) return null
    edges.unshift(step.edge)
    cur = step.from
  }
  return edges
}

function buildTrip(
  edges: EdgeMeta[],
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  departMs: number,
): TripCandidate | null {
  const legs: JourneyLeg[] = []
  const stops: TransitStopLeg[] = []
  const path: [number, number][] = [[from.lat, from.lon]]
  let cursor = departMs
  let walkMinTotal = 0
  let waitMinTotal = 0

  let currentRide: {
    line: BackboneLine
    from: string
    to: string
    mins: number
    stopCount: number
    segPath: [number, number][]
  } | null = null

  const flushRide = () => {
    if (!currentRide) return
    const durSec = currentRide.mins * 60
    const legStart = cursor
    const legEnd = cursor + durSec * 1000
    const visual = getLineVisual(currentRide.line.id, currentRide.line.mode)
    const fromName = STATIONS[currentRide.from].name
    const toName = STATIONS[currentRide.to].name
    legs.push({
      mode: currentRide.line.mode,
      line: currentRide.line.id,
      color: visual.bg,
      textColor: visual.fg,
      headsign: toName,
      from: fromName,
      to: toName,
      start: legStart,
      end: legEnd,
      duration: durSec,
      stopCount: currentRide.stopCount,
      realTime: false,
      path: currentRide.segPath,
    })
    stops.push({
      mode: currentRide.line.mode,
      line: currentRide.line.id,
      color: visual.bg,
      textColor: visual.fg,
      headsign: toName,
      from: fromName,
      to: toName,
      time: legStart,
      arrival: legEnd,
      stopCount: currentRide.stopCount,
      realTime: false,
    })
    cursor = legEnd
    currentRide = null
  }

  for (const m of edges) {
    if (m.kind === 'walk_start') {
      const durSec = m.mins * 60
      const st = STATIONS[m.to]
      const seg: [number, number][] = [
        [from.lat, from.lon],
        [st.lat, st.lon],
      ]
      legs.push({
        mode: 'WALK',
        line: 'WALK',
        from: 'START',
        to: st.name,
        start: cursor,
        end: cursor + durSec * 1000,
        duration: durSec,
        distanceMeters: Math.round(haversineMeters(from, st) * 1.25),
        realTime: false,
        path: seg,
      })
      path.push([st.lat, st.lon])
      walkMinTotal += m.mins
      cursor += durSec * 1000
    } else if (m.kind === 'board') {
      waitMinTotal += m.waitMin
      cursor += m.waitMin * MINUTE_MS
    } else if (m.kind === 'ride') {
      const stTo = STATIONS[m.to]
      const stFrom = STATIONS[m.from]
      if (currentRide && currentRide.line.id === m.line.id) {
        currentRide.to = m.to
        currentRide.mins += m.mins
        currentRide.stopCount += 1
        currentRide.segPath.push([stTo.lat, stTo.lon])
      } else {
        flushRide()
        currentRide = {
          line: m.line,
          from: m.from,
          to: m.to,
          mins: m.mins,
          stopCount: 1,
          segPath: [
            [stFrom.lat, stFrom.lon],
            [stTo.lat, stTo.lon],
          ],
        }
      }
      path.push([stTo.lat, stTo.lon])
    } else if (m.kind === 'alight') {
      flushRide()
    } else if (m.kind === 'transfer') {
      flushRide()
      const durSec = m.mins * 60
      const stA = STATIONS[m.from]
      const stB = STATIONS[m.to]
      legs.push({
        mode: 'TRANSFER',
        line: 'TRANSFER',
        from: stA.name,
        to: stB.name,
        start: cursor,
        end: cursor + durSec * 1000,
        duration: durSec,
        distanceMeters: Math.round(haversineMeters(stA, stB) * 1.2),
        realTime: false,
        path: [
          [stA.lat, stA.lon],
          [stB.lat, stB.lon],
        ],
      })
      path.push([stB.lat, stB.lon])
      walkMinTotal += m.mins
      cursor += durSec * 1000
    } else if (m.kind === 'walk_end') {
      flushRide()
      const durSec = m.mins * 60
      const st = STATIONS[m.from]
      legs.push({
        mode: 'WALK',
        line: 'WALK',
        from: st.name,
        to: 'END',
        start: cursor,
        end: cursor + durSec * 1000,
        duration: durSec,
        distanceMeters: Math.round(haversineMeters(st, to) * 1.25),
        realTime: false,
        path: [
          [st.lat, st.lon],
          [to.lat, to.lon],
        ],
      })
      path.push([to.lat, to.lon])
      walkMinTotal += m.mins
      cursor += durSec * 1000
    }
  }
  flushRide()
  if (!stops.length) return null

  return {
    mode: 'transit',
    source: 'backbone',
    estimated: true,
    realTime: false,
    depart: departMs,
    arrive: cursor,
    path,
    legs,
    stops,
    transfers: Math.max(0, stops.length - 1),
    walk: walkMinTotal,
    wait: waitMinTotal,
    detail: stops.map((s) => s.line).join(' → '),
    demandRank: tripPeakDemand(stops),
  }
}

export function planBackbone(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  start: number,
  end: number,
  { vehicles = Infinity, walk = Infinity }: { vehicles?: number; walk?: number } = {},
): TripCandidate[] {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return []
  if (haversineMeters(from, to) < 350) return []

  const spanMin = Math.max(0, Math.round((end - start) / MINUTE_MS))
  const stepMin = spanMin <= 60 ? 15 : spanMin <= 180 ? 20 : 30
  const departTimes: number[] = []
  for (let m = 0; m <= spanMin; m += stepMin) departTimes.push(start + m * MINUTE_MS)
  if ((departTimes.at(-1) ?? start) < end) departTimes.push(end)

  const trips: TripCandidate[] = []
  for (const dep of departTimes) {
    const ctx = timeContext(dep)
    const primary = shortestPath(from, to, ctx)
    if (!primary) continue
    const t1 = buildTrip(primary, from, to, dep)
    if (t1 && (t1.stops?.length ?? 0) <= vehicles && (t1.walk ?? Infinity) <= walk) {
      trips.push(t1)
    }

    // Also explore an alternative corridor (e.g. 55T vs 38T vs TM13→M7→M2)
    if (dep === departTimes[0] || dep === departTimes[Math.floor(departTimes.length / 2)]) {
      const firstLine = t1?.stops?.[0]?.line
      if (firstLine) {
        const alt = shortestPath(from, to, ctx, new Set([firstLine]))
        if (alt) {
          const t2 = buildTrip(alt, from, to, dep)
          if (
            t2 &&
            t2.detail !== t1?.detail &&
            (t2.stops?.length ?? 0) <= vehicles &&
            (t2.walk ?? Infinity) <= walk
          ) {
            trips.push(t2)
          }
        }
      }
    }
  }
  return trips
}
