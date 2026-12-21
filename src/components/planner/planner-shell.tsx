'use client'

import * as React from 'react'
import dynamic from 'next/dynamic'
import { useTheme } from 'next-themes'
import {
  ArrowDownUp,
  Bike,
  Bus,
  Car,
  Check,
  Footprints,
  Loader2,
  Moon,
  Mountain,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { buildArriveByOptions, DateTimePicker } from './date-time-picker'
import { DepartureChart } from './departure-chart'
import { JourneyTimeline } from './journey-timeline'
import { MobileSheet, type SheetSnap } from './mobile-sheet'
import { PlaceCard } from './place-combobox'
import { RouteCard } from './route-card'
import { SavedTripsDialog, type SavedCommute } from './saved-trips-dialog'
import { VehicleIcon } from './transit-badge'
import type { LiveProgressState } from './trip-tracker'
import { COPY, type Lang } from '@/lib/i18n'
import { searchHubs } from '@/lib/routing/backbone'
import { durationMs } from '@/lib/routing/engine'
import { sortTrips } from '@/lib/routing/scoring'
import { istanbulClock, istanbulDay, MINUTE_MS, nextSlot, windowFor } from '@/lib/routing/time'
import {
  ALL_TRANSIT_SUBMODES,
  type HillPreference,
  type Place,
  type RouteResponsePayload,
  type SortMode,
  type TransitSubMode,
  type TravelMode,
  type TripCandidate,
} from '@/lib/routing/types'
import { cn } from '@/lib/utils'

const IstanbulMap = dynamic(
  () => import('./istanbul-map').then((m) => m.IstanbulMap),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-muted/50">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    ),
  },
)

const SAVED_KEY = 'routempo:saved:v2'
const ANIM_KEY = 'routempo:map-anim:v1'

const ALL_MODES: { id: TravelMode; icon: typeof Bus }[] = [
  { id: 'transit', icon: Bus },
  { id: 'car', icon: Car },
  { id: 'bike', icon: Bike },
  { id: 'foot', icon: Footprints },
]

const RAIL_ONLY_SUBMODES: TransitSubMode[] = ['SUBWAY', 'TRAM', 'RAIL', 'METROBUS', 'FERRY', 'FUNICULAR']

const SORT_PILLS: SortMode[] = ['balanced', 'fastest', 'energy', 'calm', 'transfers']

const IDLE_LIVE_PROGRESS: LiveProgressState = {
  active: false,
  userPos: null,
  currentStopIndex: -1,
  totalStops: 0,
  currentStopName: null,
  nextAlightStop: null,
  alertFired: false,
}

function initialWindow() {
  const s = nextSlot(Date.now(), 15, 5)
  const e = s + 90 * MINUTE_MS
  return {
    date: istanbulDay(s),
    startTime: istanbulClock(s),
    endTime: istanbulClock(e),
  }
}

export function PlannerShell() {
  const [lang, setLang] = React.useState<Lang>('tr')
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = React.useState(false)

  const [fromText, setFromText] = React.useState('')
  const [toText, setToText] = React.useState('')
  const [fromPlace, setFromPlace] = React.useState<Place | null>(null)
  const [toPlace, setToPlace] = React.useState<Place | null>(null)
  const [pickingTarget, setPickingTarget] = React.useState<'from' | 'to' | null>(null)
  const [gpsLoading, setGpsLoading] = React.useState(false)

  const [win, setWin] = React.useState(initialWindow)
  // Default: ONLY Transit selected (no Car, no Walk by default!)
  const [modes, setModes] = React.useState<TravelMode[]>(['transit'])
  const [transitModes, setTransitModes] = React.useState<TransitSubMode[]>([
    ...ALL_TRANSIT_SUBMODES,
  ])
  const [hillPreference, setHillPreference] = React.useState<HillPreference>('flat')
  const [sortBy, setSortBy] = React.useState<SortMode>('balanced')
  const [mapAnimation, setMapAnimation] = React.useState(true)

  const [maxVehicles, setMaxVehicles] = React.useState<string>('any')
  const [maxWalk, setMaxWalk] = React.useState<string>('any')
  const [arriveBy, setArriveBy] = React.useState<string>('any')

  const [loading, setLoading] = React.useState(false)
  const [response, setResponse] = React.useState<RouteResponsePayload | null>(null)
  const [activeModeTab, setActiveModeTab] = React.useState<'all' | TravelMode>('all')
  const [selectedTrip, setSelectedTrip] = React.useState<TripCandidate | null>(null)
  const [savedTrips, setSavedTrips] = React.useState<SavedCommute[]>([])
  const [mobileSnap, setMobileSnap] = React.useState<SheetSnap>('half')
  const [liveProgress, setLiveProgress] = React.useState<LiveProgressState>(IDLE_LIVE_PROGRESS)
  const [isDesktop, setIsDesktop] = React.useState(true)

  const t = COPY[lang]

  React.useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const sync = () => setIsDesktop(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // Dynamic Arrive-By slots strictly AFTER the chosen departure window start!
  const arriveByOptions = React.useMemo(
    () => buildArriveByOptions(win.startTime, win.endTime),
    [win.startTime, win.endTime],
  )

  React.useEffect(() => {
    if (arriveBy !== 'any' && !arriveByOptions.includes(arriveBy)) {
      setArriveBy('any')
    }
  }, [arriveBy, arriveByOptions])

  // Fix GPS "Konumum" / "My location" text dynamically whenever language switches!
  React.useEffect(() => {
    if (fromPlace?.source === 'gps') {
      setFromText(COPY[lang].gps)
    }
    if (toPlace?.source === 'gps') {
      setToText(COPY[lang].gps)
    }
  }, [lang, fromPlace?.source, toPlace?.source])

  React.useEffect(() => {
    setMounted(true)
    try {
      const raw = localStorage.getItem(SAVED_KEY)
      if (raw) setSavedTrips(JSON.parse(raw))
      const anim = localStorage.getItem(ANIM_KEY)
      if (anim === 'false') setMapAnimation(false)
    } catch {
      // Ignore storage error
    }
  }, [])

  const persistSaved = (next: SavedCommute[]) => {
    setSavedTrips(next)
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(next))
    } catch {
      // Ignore storage quota
    }
  }

  const toggleMapAnimation = () => {
    setMapAnimation((prev) => {
      const next = !prev
      try {
        localStorage.setItem(ANIM_KEY, String(next))
      } catch {}
      return next
    })
  }

  const toggleMode = (id: TravelMode) => {
    setModes((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((m) => m !== id) : prev
      }
      return [...prev, id]
    })
  }

  const toggleTransitSubMode = (sub: TransitSubMode) => {
    setTransitModes((prev) => {
      if (prev.includes(sub)) {
        return prev.length > 1 ? prev.filter((m) => m !== sub) : prev
      }
      return [...prev, sub]
    })
  }

  const resolveInput = async (text: string, existing: Place | null): Promise<Place | null> => {
    if (existing) return existing
    const q = text.trim()
    if (q.length < 2) return null
    const instant = searchHubs(q)
    if (instant.length) return instant[0]
    try {
      const res = await fetch(`/api/places?q=${encodeURIComponent(q)}&lang=${lang}`)
      if (res.ok) {
        const data = (await res.json()) as { places?: Place[] }
        if (data.places?.length) return data.places[0]
      }
    } catch {
      // Ignore
    }
    return null
  }

  const runCompare = async (overrideFrom?: Place, overrideTo?: Place) => {
    const resolvedFrom = overrideFrom ?? (await resolveInput(fromText, fromPlace))
    const resolvedTo = overrideTo ?? (await resolveInput(toText, toPlace))

    if (!resolvedFrom || !resolvedTo) {
      toast.error(
        lang === 'tr'
          ? 'Başlangıç ve varış noktası seçin.'
          : 'Select both origin and destination.',
      )
      return
    }

    setFromPlace(resolvedFrom)
    setToPlace(resolvedTo)
    setFromText(
      resolvedFrom.source === 'gps'
        ? t.gps
        : resolvedFrom.short || resolvedFrom.name.split(',')[0],
    )
    setToText(
      resolvedTo.source === 'gps'
        ? t.gps
        : resolvedTo.short || resolvedTo.name.split(',')[0],
    )
    setPickingTarget(null)
    setLiveProgress(IDLE_LIVE_PROGRESS)

    let resolvedWin
    try {
      resolvedWin = windowFor(
        {
          date: win.date,
          start: win.startTime,
          end: win.endTime,
          hi: arriveBy === 'any' ? undefined : arriveBy,
        },
        Date.now() - 60_000,
      )
    } catch {
      const fresh = initialWindow()
      setWin(fresh)
      resolvedWin = windowFor(
        { date: fresh.date, start: fresh.startTime, end: fresh.endTime },
        Date.now() - 60_000,
      )
    }

    setLoading(true)
    try {
      const res = await fetch('/api/routes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: { lat: resolvedFrom.lat, lon: resolvedFrom.lon, name: resolvedFrom.name },
          to: { lat: resolvedTo.lat, lon: resolvedTo.lon, name: resolvedTo.name },
          start: resolvedWin.start,
          end: resolvedWin.end,
          lo: resolvedWin.lo,
          hi: Number.isFinite(resolvedWin.hi) ? resolvedWin.hi : null,
          modes,
          transitModes,
          hillPreference,
          vehicles: maxVehicles === 'any' ? null : Number(maxVehicles),
          walk: maxWalk === 'any' ? null : Number(maxWalk),
          lang,
        }),
      })

      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as RouteResponsePayload
      setResponse(data)
      setActiveModeTab('all')

      const pool = data.matches.length ? data.matches : data.near
      if (pool.length) {
        const ranked = sortTrips(pool, sortBy, hillPreference)
        const bestTransit = ranked.find((tr) => tr.mode === 'transit')
        setSelectedTrip(bestTransit ?? ranked[0])
      } else {
        setSelectedTrip(null)
      }
    } catch {
      toast.error(
        lang === 'tr' ? 'Rota hesaplanamadı, tekrar deneyin.' : 'Could not fetch routes.',
      )
    } finally {
      setLoading(false)
    }
  }

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      toast.error(lang === 'tr' ? 'Konum desteklenmiyor.' : 'Geolocation unavailable.')
      return
    }
    setGpsLoading(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p: Place = {
          name: `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`,
          short: COPY[lang].gps,
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          source: 'gps',
        }
        setFromPlace(p)
        setFromText(COPY[lang].gps)
        setGpsLoading(false)
      },
      () => {
        setGpsLoading(false)
        toast.error(lang === 'tr' ? 'Konum izni alınamadı.' : 'Location permission denied.')
      },
      { timeout: 8000 },
    )
  }

  const handleMapPick = (lat: number, lon: number) => {
    if (!pickingTarget) return
    const p: Place = {
      name: `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
      short: `${lat.toFixed(3)}, ${lon.toFixed(3)}`,
      lat,
      lon,
      source: 'map',
    }
    if (pickingTarget === 'from') {
      setFromPlace(p)
      setFromText(p.short!)
    } else {
      setToPlace(p)
      setToText(p.short!)
    }
    setPickingTarget(null)
  }

  const handleSaveCurrent = () => {
    if (!fromPlace || !toPlace) return
    const id = `${fromPlace.lat.toFixed(3)}:${fromPlace.lon.toFixed(3)}->${toPlace.lat.toFixed(3)}:${toPlace.lon.toFixed(3)}`
    if (savedTrips.some((s) => s.id === id)) {
      toast.info(lang === 'tr' ? 'Zaten kayıtlı.' : 'Already saved.')
      return
    }
    const next: SavedCommute[] = [
      { id, from: fromPlace, to: toPlace, savedAt: Date.now() },
      ...savedTrips,
    ].slice(0, 12)
    persistSaved(next)
    toast.success(lang === 'tr' ? 'Rota kaydedildi.' : 'Trip saved.')
  }

  const allTrips = React.useMemo(() => {
    if (!response) return []
    return response.matches.length ? response.matches : response.near
  }, [response])

  const visibleTrips = React.useMemo(() => {
    const filtered =
      activeModeTab === 'all' ? allTrips : allTrips.filter((tr) => tr.mode === activeModeTab)
    return sortTrips(filtered, sortBy, hillPreference)
  }, [allTrips, activeModeTab, sortBy, hillPreference])

  // Surface diverse corridors cleanly (distinct transit line combinations + top ranked departures)
  const displayCards = React.useMemo(() => {
    const out: TripCandidate[] = []
    const seenCorridor = new Set<string>()
    const add = (tr: TripCandidate | null | undefined, dedupeCorridor = false) => {
      if (!tr) return
      const key = `${tr.mode}:${tr.detail}`
      if (dedupeCorridor && seenCorridor.has(key)) return
      if (
        !out.some(
          (o) =>
            o.depart === tr.depart &&
            o.arrive === tr.arrive &&
            o.detail === tr.detail &&
            o.mode === tr.mode,
        )
      ) {
        out.push(tr)
        seenCorridor.add(key)
      }
    }

    // First pass: ensure distinct multimodal corridors (e.g. 55T, M2->99A, M2->T5->55T, M2->M7->TM16, Minibüs!) all show up!
    for (const tr of visibleTrips) {
      if (out.length >= 8) break
      add(tr, true)
    }
    // Second pass: fill up to 10 if fewer unique corridors
    for (const tr of visibleTrips) {
      if (out.length >= 10) break
      add(tr, false)
    }
    return out
  }, [visibleTrips])

  const chartTrips = React.useMemo(() => {
    if (!selectedTrip) return visibleTrips
    const sameCorridor = visibleTrips.filter(
      (tr) => tr.mode === selectedTrip.mode && tr.detail === selectedTrip.detail,
    )
    if (sameCorridor.length >= 2) return sameCorridor
    const sameMode = visibleTrips.filter((tr) => tr.mode === selectedTrip.mode)
    return sameMode.length >= 2 ? sameMode : visibleTrips
  }, [visibleTrips, selectedTrip])

  const fastestTrip = React.useMemo(() => {
    if (!displayCards.length) return null
    return [...displayCards].sort((a, b) => durationMs(a) - durationMs(b))[0]
  }, [displayCards])

  const calmestTrip = React.useMemo(() => {
    if (!displayCards.length) return null
    return [...displayCards].sort((a, b) => (a.crowdingScore ?? 50) - (b.crowdingScore ?? 50))[0]
  }, [displayCards])

  const activeFilterCount =
    (maxVehicles !== 'any' ? 1 : 0) +
    (maxWalk !== 'any' ? 1 : 0) +
    (arriveBy !== 'any' ? 1 : 0)

  const pickBanner =
    pickingTarget === 'from'
      ? t.pickHintFrom
      : pickingTarget === 'to'
        ? t.pickHintTo
        : null

  const showHillControls = modes.includes('bike') || modes.includes('foot')
  const showTransitSubModes = modes.includes('transit')

  const plannerContent = (
    <div className="space-y-3">
      {/* Origin / Destination Card */}
      <PlaceCard
        fromText={fromText}
        toText={toText}
        fromPlace={fromPlace}
        toPlace={toPlace}
        lang={lang}
        pickingTarget={pickingTarget}
        gpsLoading={gpsLoading}
        onFromText={(v) => {
          setFromText(v)
          setFromPlace(null)
        }}
        onToText={(v) => {
          setToText(v)
          setToPlace(null)
        }}
        onFromSelect={(p) => {
          setFromPlace(p)
          setFromText(p.short || p.name.split(',')[0])
        }}
        onToSelect={(p) => {
          setToPlace(p)
          setToText(p.short || p.name.split(',')[0])
        }}
        onSwap={() => {
          setFromText(toText)
          setToText(fromText)
          setFromPlace(toPlace)
          setToPlace(fromPlace)
        }}
        onPickMap={(target) => {
          setPickingTarget((cur) => (cur === target ? null : target))
          if (pickingTarget !== target) setMobileSnap('peek')
        }}
        onUseGps={handleUseGps}
        onEnterSubmit={() => void runCompare()}
      />

      {/* Date & Departure Window Picker (shadcn/ui Popover + Calendar + Select, NO quick time chips) */}
      <DateTimePicker
        date={win.date}
        startTime={win.startTime}
        endTime={win.endTime}
        lang={lang}
        onChange={setWin}
      />

      {/* Mode Icon Bar + Transit Sub-Mode Checkboxes + Options Popover */}
      <div className="flex items-center gap-1.5">
        <div className="flex flex-1 items-center gap-1 rounded-xl border border-border bg-card p-1">
          {ALL_MODES.map(({ id, icon: Icon }) => {
            const active = modes.includes(id)
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                title={t.modes[id]}
                onClick={() => toggleMode(id)}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer',
                  active
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="hidden sm:inline">{t.modes[id]}</span>
              </button>
            )
          })}
        </div>

        {/* Transit Sub-Mode Checkboxes Popover (Otobüs, Metrobüs, Metro, Tramvay, Marmaray, Vapur, Füniküler/Teleferik, Minibüs) */}
        {showTransitSubModes && (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                title={t.transitTypes}
                aria-label={t.transitTypes}
                className="h-9 px-2.5 text-xs font-semibold gap-1 shrink-0 tabular-nums"
              >
                <Bus className="size-3.5 text-primary" />
                <span>
                  {transitModes.length}/{ALL_TRANSIT_SUBMODES.length}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-60 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-1 pb-1.5 border-b border-border">
                <button
                  type="button"
                  onClick={() => setTransitModes([...ALL_TRANSIT_SUBMODES])}
                  className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                >
                  {t.selectAll}
                </button>
                <button
                  type="button"
                  onClick={() => setTransitModes([...RAIL_ONLY_SUBMODES])}
                  className="text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {t.railOnly}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-1">
                {ALL_TRANSIT_SUBMODES.map((sub) => {
                  const checked = transitModes.includes(sub)
                  return (
                    <button
                      key={sub}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => toggleTransitSubMode(sub)}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                        checked ? 'bg-primary/10 text-foreground' : 'text-muted-foreground hover:bg-muted',
                      )}
                    >
                      <span className="inline-flex items-center gap-2">
                        <VehicleIcon kind={sub} className="size-3.5 text-primary" />
                        <span>{t.subModes[sub]}</span>
                      </span>
                      <span
                        className={cn(
                          'inline-flex size-4 items-center justify-center rounded border transition-colors',
                          checked
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-card',
                        )}
                      >
                        {checked && <Check className="size-3" />}
                      </span>
                    </button>
                  )
                })}
              </div>
            </PopoverContent>
          </Popover>
        )}

        {/* Filters & Animation Settings Popover */}
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon"
              title={t.filters}
              aria-label={t.filters}
              className="relative shrink-0"
            >
              <SlidersHorizontal className="size-4" />
              {activeFilterCount > 0 && (
                <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
                  {activeFilterCount}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64 space-y-3">
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-muted-foreground">
                {t.arriveBy}
              </span>
              <Select value={arriveBy} onValueChange={setArriveBy}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">{t.any}</SelectItem>
                  {arriveByOptions.map((slot) => (
                    <SelectItem key={slot} value={slot}>
                      {slot}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-muted-foreground">
                {t.maxVehicles}
              </span>
              <Select value={maxVehicles} onValueChange={setMaxVehicles}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">{t.any}</SelectItem>
                  <SelectItem value="1">1</SelectItem>
                  <SelectItem value="2">2</SelectItem>
                  <SelectItem value="3">3</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-muted-foreground">
                {t.maxWalk}
              </span>
              <Select value={maxWalk} onValueChange={setMaxWalk}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">{t.any}</SelectItem>
                  <SelectItem value="10">10 dk</SelectItem>
                  <SelectItem value="15">15 dk</SelectItem>
                  <SelectItem value="25">25 dk</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="pt-2 border-t border-border">
              <button
                type="button"
                role="switch"
                aria-checked={mapAnimation}
                onClick={toggleMapAnimation}
                className="flex w-full items-center justify-between gap-2 text-xs font-medium text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-primary" />
                  <span>{t.mapAnimation}</span>
                </span>
                <span
                  className={cn(
                    'inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors',
                    mapAnimation ? 'bg-primary justify-end' : 'bg-muted justify-start',
                  )}
                >
                  <span className="size-4 rounded-full bg-card shadow-xs" />
                </span>
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {/* Bike / Walk Elevation & Hill Preference Selector (Düz / Dengeli / Hızlı) */}
      {showHillControls && (
        <div className="flex items-center gap-1.5 rounded-xl border border-border bg-card px-2 py-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground px-1 shrink-0">
            <Mountain className="size-3.5 text-primary" />
          </span>
          {(['flat', 'balanced', 'fast'] as const).map((pref) => (
            <button
              key={pref}
              type="button"
              aria-pressed={hillPreference === pref}
              onClick={() => setHillPreference(pref)}
              className={cn(
                'flex-1 rounded-lg py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                hillPreference === pref
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {t.hills[pref]}
            </button>
          ))}
        </div>
      )}

      {/* Primary Optimize CTA */}
      <Button
        type="button"
        size="lg"
        disabled={loading}
        onClick={() => void runCompare()}
        className="w-full h-10 rounded-xl font-semibold shadow-sm"
      >
        {loading ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            <span>{t.comparing}</span>
          </>
        ) : (
          <>
            <Search className="size-4" />
            <span>{t.compare}</span>
          </>
        )}
      </Button>

      {/* Results Section */}
      {response && (
        <div className="space-y-3 pt-1">
          {/* Mode Filter Tabs + Sort Pills */}
          {allTrips.length > 0 && (
            <div className="space-y-2">
              {modes.length > 1 && (
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setActiveModeTab('all')}
                    className={cn(
                      'rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer shrink-0 tabular-nums',
                      activeModeTab === 'all'
                        ? 'bg-foreground text-background'
                        : 'bg-muted text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {allTrips.length}
                  </button>
                  {ALL_MODES.map(({ id, icon: Icon }) => {
                    const count = allTrips.filter((tr) => tr.mode === id).length
                    if (!count) return null
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setActiveModeTab(id)
                          const first = sortTrips(
                            allTrips.filter((tr) => tr.mode === id),
                            sortBy,
                            hillPreference,
                          )[0]
                          if (first) setSelectedTrip(first)
                        }}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer shrink-0 tabular-nums',
                          activeModeTab === id
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <Icon className="size-3" />
                        <span>{count}</span>
                      </button>
                    )
                  })}
                </div>
              )}

              {/* Focus & Sort Pill Strip */}
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                <ArrowDownUp className="size-3.5 text-muted-foreground shrink-0 mr-0.5" />
                {SORT_PILLS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setSortBy(s)
                      const nextSorted = sortTrips(visibleTrips, s, hillPreference)
                      if (nextSorted[0]) setSelectedTrip(nextSorted[0])
                    }}
                    className={cn(
                      'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0',
                      sortBy === s
                        ? 'border-primary bg-primary/12 text-primary'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t.sortOptions[s]}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Departure Time Comparison Bar Chart */}
          {chartTrips.length >= 2 && (
            <DepartureChart
              trips={chartTrips}
              selected={selectedTrip}
              onSelect={(tr) => {
                setSelectedTrip(tr)
                setLiveProgress(IDLE_LIVE_PROGRESS)
              }}
              lang={lang}
            />
          )}

          {/* Selected Route Timeline + Live 1-Stop GPS Tracker */}
          {selectedTrip && (
            <JourneyTimeline
              trip={selectedTrip}
              from={fromPlace}
              to={toPlace}
              lang={lang}
              liveProgress={liveProgress}
              onLiveProgressChange={setLiveProgress}
              onSaveTrip={handleSaveCurrent}
            />
          )}

          {/* Ranked Route Cards */}
          {displayCards.length > 0 ? (
            <div className="space-y-2">
              {displayCards.map((trip, i) => {
                const isSelected =
                  selectedTrip?.depart === trip.depart &&
                  selectedTrip?.arrive === trip.arrive &&
                  selectedTrip?.detail === trip.detail &&
                  selectedTrip?.mode === trip.mode

                let highlight: 'best' | 'fastest' | 'flattest' | 'calm' | null = null
                if (i === 0 && sortBy === 'balanced') highlight = 'best'
                else if (trip.routeTag === 'flattest') highlight = 'flattest'
                else if (fastestTrip === trip) highlight = 'fastest'
                else if (calmestTrip === trip && (trip.crowdingScore ?? 99) < 45) highlight = 'calm'

                return (
                  <RouteCard
                    key={`${trip.mode}-${trip.depart}-${trip.arrive}-${trip.detail}-${i}`}
                    trip={trip}
                    selected={isSelected}
                    highlight={highlight}
                    lang={lang}
                    onClick={() => {
                      setSelectedTrip(trip)
                      setLiveProgress(IDLE_LIVE_PROGRESS)
                    }}
                  />
                )
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-border bg-card p-5 text-center space-y-2.5">
              <p className="text-xs font-medium text-muted-foreground">{t.noResults}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void runCompare()}
              >
                <RefreshCw className="size-3.5" />
                <span>{t.retry}</span>
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )

  return (
    <div className="flex h-dvh w-full flex-col bg-background text-foreground">
      {/* Ultra-clean header: Gemini Imagen Logo + Routempo (no Google/quota badge) */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-border bg-card/92 px-3.5 backdrop-blur-sm z-40">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt="Routempo"
            width={30}
            height={30}
            className="size-[30px] rounded-lg shadow-2xs shrink-0"
          />
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-bold tracking-tight text-foreground">Routempo</span>
            <span className="text-[11px] font-medium text-muted-foreground">{t.city}</span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <SavedTripsDialog
            trips={savedTrips}
            lang={lang}
            onLoad={(item) => {
              setFromPlace(item.from)
              setToPlace(item.to)
              setFromText(item.from.short || item.from.name.split(',')[0])
              setToText(item.to.short || item.to.name.split(',')[0])
              void runCompare(item.from, item.to)
            }}
            onDelete={(id) => persistSaved(savedTrips.filter((s) => s.id !== id))}
          />

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title={t.theme}
            aria-label={t.theme}
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          >
            {mounted && resolvedTheme === 'dark' ? (
              <Sun className="size-4" />
            ) : (
              <Moon className="size-4" />
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setLang((l) => (l === 'tr' ? 'en' : 'tr'))}
            className="h-8 px-2.5 text-xs font-mono font-semibold"
          >
            {lang === 'tr' ? 'EN' : 'TR'}
          </Button>
        </div>
      </header>

      {/* Main workspace: Desktop Split Sidebar + Full-Bleed Map | Mobile Full-Bleed Top Map + Draggable Bottom Sheet */}
      <main className="relative flex flex-1 min-h-0">
        {/* Desktop Sidebar (mounted only on lg+ to avoid duplicate DOM IDs) */}
        {isDesktop && (
          <aside className="flex w-[432px] xl:w-[452px] shrink-0 flex-col border-r border-border bg-background min-h-0">
            <div className="routempo-scroll flex-1 overflow-y-auto p-3.5">{plannerContent}</div>
          </aside>
        )}

        {/* Full-bleed Map (fills right side on desktop; fills TOP/background on mobile!) */}
        <section className="relative flex-1 min-h-0 h-full w-full">
          <IstanbulMap
            from={fromPlace}
            to={toPlace}
            selectedTrip={selectedTrip}
            pickingTarget={pickingTarget}
            isOptimizing={loading}
            mapAnimation={mapAnimation}
            liveProgress={liveProgress}
            onMapPick={handleMapPick}
            pickBanner={pickBanner}
          />
        </section>

        {/* Mobile Draggable Bottom Sheet (Apple Maps / Behance UX — mounted only on < lg) */}
        {!isDesktop && (
          <MobileSheet
            snap={mobileSnap}
            onSnapChange={setMobileSnap}
            showMapLabel={t.showMap}
            hideMapLabel={t.hideMap}
            summaryText={
              selectedTrip
                ? `${selectedTrip.detail} · ${Math.round(durationMs(selectedTrip) / 60_000)} dk`
                : undefined
            }
          >
            {plannerContent}
          </MobileSheet>
        )}
      </main>
    </div>
  )
}
