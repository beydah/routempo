'use client'

import * as React from 'react'
import dynamic from 'next/dynamic'
import { useTheme } from 'next-themes'
import {
  Bike,
  Bus,
  Car,
  Footprints,
  Loader2,
  Moon,
  RefreshCw,
  Search,
  SlidersHorizontal,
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
import { DateTimePicker } from './date-time-picker'
import { DepartureChart } from './departure-chart'
import { InfoDialog } from './info-dialog'
import { JourneyTimeline } from './journey-timeline'
import { PlaceCard } from './place-combobox'
import { RouteCard } from './route-card'
import { SavedTripsDialog, type SavedCommute } from './saved-trips-dialog'
import { COPY, type Lang } from '@/lib/i18n'
import { getHub, PRESET_CORRIDORS, searchHubs } from '@/lib/routing/backbone'
import { optimize } from '@/lib/routing/engine'
import { istanbulClock, istanbulDay, MINUTE_MS, nextSlot, windowFor } from '@/lib/routing/time'
import type {
  Place,
  ProviderStatus,
  RouteResponsePayload,
  TravelMode,
  TripCandidate,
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

const ALL_MODES: { id: TravelMode; icon: typeof Bus }[] = [
  { id: 'transit', icon: Bus },
  { id: 'car', icon: Car },
  { id: 'bike', icon: Bike },
  { id: 'foot', icon: Footprints },
]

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
  const [modes, setModes] = React.useState<TravelMode[]>(['transit', 'car'])
  const [maxVehicles, setMaxVehicles] = React.useState<string>('any')
  const [maxWalk, setMaxWalk] = React.useState<string>('any')
  const [arriveBy, setArriveBy] = React.useState<string>('any')

  const [loading, setLoading] = React.useState(false)
  const [response, setResponse] = React.useState<RouteResponsePayload | null>(null)
  const [activeModeTab, setActiveModeTab] = React.useState<'all' | TravelMode>('all')
  const [selectedTrip, setSelectedTrip] = React.useState<TripCandidate | null>(null)
  const [status, setStatus] = React.useState<ProviderStatus | null>(null)
  const [savedTrips, setSavedTrips] = React.useState<SavedCommute[]>([])

  const t = COPY[lang]

  React.useEffect(() => {
    setMounted(true)
    try {
      const raw = localStorage.getItem(SAVED_KEY)
      if (raw) setSavedTrips(JSON.parse(raw))
    } catch {
      // Ignore storage error
    }
    fetch('/api/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ProviderStatus | null) => d && setStatus(d))
      .catch(() => {})
  }, [])

  const persistSaved = (next: SavedCommute[]) => {
    setSavedTrips(next)
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(next))
    } catch {
      // Ignore storage quota
    }
  }

  const toggleMode = (id: TravelMode) => {
    setModes((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((m) => m !== id) : prev
      }
      return [...prev, id]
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
    setFromText(resolvedFrom.short || resolvedFrom.name.split(',')[0])
    setToText(resolvedTo.short || resolvedTo.name.split(',')[0])
    setPickingTarget(null)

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
      // Auto-advance window to now + 90m cleanly instead of nagging with an error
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
          vehicles: maxVehicles === 'any' ? null : Number(maxVehicles),
          walk: maxWalk === 'any' ? null : Number(maxWalk),
          lang,
        }),
      })

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`)
      }
      const data = (await res.json()) as RouteResponsePayload
      setResponse(data)
      setStatus(data.quota)
      setActiveModeTab('all')

      const pool = data.matches.length ? data.matches : data.near
      if (pool.length) {
        // Prefer best transit route first when transit results exist so bus/metro lines & stops are visible immediately
        const transitPool = pool.filter((tr) => tr.mode === 'transit')
        const targetPool = transitPool.length ? transitPool : pool
        const opt = optimize(targetPool, resolvedWin.start)
        setSelectedTrip(opt.balanced ?? opt.shortest ?? targetPool[0])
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
          short: t.gps,
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          source: 'gps',
        }
        setFromPlace(p)
        setFromText(p.short!)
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

  const handlePreset = (fromId: string, toId: string) => {
    const f = getHub(fromId)
    const dest = getHub(toId)
    if (!f || !dest) return
    setFromPlace(f)
    setToPlace(dest)
    setFromText(f.short)
    setToText(dest.short)
    void runCompare(f, dest)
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

  // Visible trip list filtered by mode tab
  const allTrips = React.useMemo(() => {
    if (!response) return []
    return response.matches.length ? response.matches : response.near
  }, [response])

  const visibleTrips = React.useMemo(() => {
    if (activeModeTab === 'all') return allTrips
    return allTrips.filter((tr) => tr.mode === activeModeTab)
  }, [allTrips, activeModeTab])

  const optSummary = React.useMemo(() => {
    if (!visibleTrips.length) return null
    const earliestDepart = Math.min(...visibleTrips.map((tr) => tr.depart))
    return optimize(visibleTrips, earliestDepart)
  }, [visibleTrips])

  // Show distinct best itineraries (lead with transit & selected trip, dedupe identical lines)
  const displayCards = React.useMemo(() => {
    const out: TripCandidate[] = []
    const add = (tr: TripCandidate | null | undefined) => {
      if (!tr) return
      if (!out.some((o) => o.depart === tr.depart && o.arrive === tr.arrive && o.detail === tr.detail && o.mode === tr.mode)) {
        out.push(tr)
      }
    }
    if (selectedTrip && (activeModeTab === 'all' || selectedTrip.mode === activeModeTab)) {
      add(selectedTrip)
    }
    add(optSummary?.balanced)
    add(optSummary?.shortest)
    add(optSummary?.earliest)
    for (const tr of visibleTrips) {
      if (out.length >= 10) break
      add(tr)
    }
    return out
  }, [visibleTrips, optSummary, selectedTrip, activeModeTab])

  // Keep departure chart apples-to-apples (same mode as currently selected trip)
  const chartTrips = React.useMemo(() => {
    if (!selectedTrip) return visibleTrips
    const sameMode = visibleTrips.filter((tr) => tr.mode === selectedTrip.mode)
    return sameMode.length >= 2 ? sameMode : visibleTrips
  }, [visibleTrips, selectedTrip])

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

  return (
    <div className="flex h-dvh w-full flex-col bg-background text-foreground">
      {/* Compact minimal header */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-border bg-card/90 px-3.5 backdrop-blur-sm">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex size-7 items-center justify-center rounded-lg bg-primary text-accent font-black text-sm tracking-tighter shadow-2xs">
            R
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-bold tracking-tight text-foreground">Routempo</span>
            <span className="text-[11px] font-medium text-muted-foreground">{t.city}</span>
          </div>
          {status && (
            <span
              title={
                status.activeProvider === 'google'
                  ? t.googleActive
                  : status.activeProvider === 'here'
                    ? 'HERE v8'
                    : 'İBB Resmi GTFS'
              }
              className="hidden sm:inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground"
            >
              <span className="size-1.5 rounded-full bg-emerald-500" />
              {status.activeProvider === 'google'
                ? 'Google'
                : status.activeProvider === 'here'
                  ? 'HERE'
                  : 'İBB GTFS'}
            </span>
          )}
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

          <InfoDialog status={status} lang={lang} />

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

      {/* Main split workspace: 420px sleek sidebar + full-bleed Carto map */}
      <main className="flex flex-1 min-h-0 flex-col lg:flex-row">
        <aside className="flex w-full lg:w-[420px] xl:w-[440px] shrink-0 flex-col border-b lg:border-b-0 lg:border-r border-border bg-background min-h-0 max-h-[60dvh] lg:max-h-none">
          <div className="routempo-scroll flex-1 overflow-y-auto p-3.5 space-y-3">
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
              onPickMap={(target) =>
                setPickingTarget((cur) => (cur === target ? null : target))
              }
              onUseGps={handleUseGps}
              onEnterSubmit={() => void runCompare()}
            />

            {/* Date & Departure Window Picker (shadcn/ui Popover + Calendar + Select) */}
            <DateTimePicker
              date={win.date}
              startTime={win.startTime}
              endTime={win.endTime}
              lang={lang}
              onChange={setWin}
            />

            {/* Mode Icon Bar + Optional Filter Popover + Compare CTA */}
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
                        {['08:00', '08:30', '09:00', '09:30', '10:00', '18:00', '19:00', '20:00'].map(
                          (slot) => (
                            <SelectItem key={slot} value={slot}>
                              {slot}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                </PopoverContent>
              </Popover>
            </div>

            {/* Primary Compare Action */}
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

            {/* 1-Tap Istanbul Corridors (visible before first search) */}
            {!response && !loading && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {PRESET_CORRIDORS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handlePreset(preset.from, preset.to)}
                    className="rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground/90 transition-colors hover:border-primary/50 hover:bg-muted cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            {/* Results Section */}
            {response && (
              <div className="space-y-3 pt-1">
                {/* Mode filter tabs when multiple modes returned */}
                {allTrips.length > 0 && (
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
                            const first = allTrips.find((tr) => tr.mode === id)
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

                {/* Interactive Departure Time Comparison Chart */}
                {chartTrips.length >= 2 && (
                  <DepartureChart
                    trips={chartTrips}
                    selected={selectedTrip}
                    onSelect={setSelectedTrip}
                    lang={lang}
                  />
                )}

                {/* Selected Route Vertical Stop-by-Stop Timeline */}
                {selectedTrip && (
                  <JourneyTimeline
                    trip={selectedTrip}
                    from={fromPlace}
                    to={toPlace}
                    lang={lang}
                    onSaveTrip={handleSaveCurrent}
                  />
                )}

                {/* Compact Icon-First Route Cards */}
                {displayCards.length > 0 ? (
                  <div className="space-y-2">
                    {displayCards.map((trip, i) => {
                      const isSelected =
                        selectedTrip?.depart === trip.depart &&
                        selectedTrip?.arrive === trip.arrive &&
                        selectedTrip?.detail === trip.detail
                      let highlight: 'best' | 'fastest' | 'earliest' | null = null
                      if (optSummary?.balanced === trip) highlight = 'best'
                      else if (optSummary?.shortest === trip) highlight = 'fastest'
                      else if (optSummary?.earliest === trip) highlight = 'earliest'

                      return (
                        <RouteCard
                          key={`${trip.mode}-${trip.depart}-${trip.arrive}-${i}`}
                          trip={trip}
                          selected={isSelected}
                          highlight={highlight}
                          lang={lang}
                          onClick={() => setSelectedTrip(trip)}
                        />
                      )
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-border bg-card p-5 text-center space-y-2.5">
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
        </aside>

        {/* Full-bleed Map Workspace */}
        <section className="relative flex-1 min-h-[260px] lg:min-h-0">
          <IstanbulMap
            from={fromPlace}
            to={toPlace}
            selectedTrip={selectedTrip}
            pickingTarget={pickingTarget}
            onMapPick={handleMapPick}
            pickBanner={pickBanner}
          />
        </section>
      </main>
    </div>
  )
}
