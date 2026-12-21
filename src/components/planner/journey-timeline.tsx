'use client'

import * as React from 'react'
import {
  ArrowRightLeft,
  Bookmark,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Footprints,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ElevationSparkline } from './elevation-sparkline'
import { TransitPill, VehicleIcon } from './transit-badge'
import { TripTracker, type LiveProgressState } from './trip-tracker'
import { COPY, type Lang } from '@/lib/i18n'
import { getLineVisual } from '@/lib/routing/line-colors'
import { formatDuration, istanbulClock } from '@/lib/routing/time'
import type { Place, TripCandidate } from '@/lib/routing/types'

interface JourneyTimelineProps {
  trip: TripCandidate
  from: Place | null
  to: Place | null
  lang: Lang
  liveProgress: LiveProgressState
  onLiveProgressChange: (next: LiveProgressState) => void
  onSaveTrip?: () => void
}

function googleMapsUrl(from: Place | null, to: Place | null, trip: TripCandidate): string {
  const modeMap = {
    transit: 'transit',
    car: 'driving',
    bike: 'bicycling',
    foot: 'walking',
  } as const
  const params = new URLSearchParams({
    api: '1',
    travelmode: modeMap[trip.mode],
  })
  if (from) params.set('origin', `${from.lat.toFixed(5)},${from.lon.toFixed(5)}`)
  if (to) params.set('destination', `${to.lat.toFixed(5)},${to.lon.toFixed(5)}`)
  return `https://www.google.com/maps/dir/?${params.toString()}`
}

export function JourneyTimeline({
  trip,
  from,
  to,
  lang,
  liveProgress,
  onLiveProgressChange,
  onSaveTrip,
}: JourneyTimelineProps) {
  const [expandedLegs, setExpandedLegs] = React.useState<Record<number, boolean>>({})
  const t = COPY[lang]
  const legs = trip.legs ?? []

  React.useEffect(() => {
    setExpandedLegs({})
  }, [trip])

  return (
    <div className="rounded-2xl border border-border bg-card p-3.5 space-y-3 shadow-2xs">
      {/* Live GPS 1-stop-before alighting tracker for transit journeys */}
      <TripTracker
        trip={trip}
        lang={lang}
        progress={liveProgress}
        onProgressChange={onLiveProgressChange}
      />

      {trip.mode === 'transit' && legs.length > 0 ? (
        <ol className="space-y-0">
          {legs.map((leg, idx) => {
            const isWalk = leg.mode === 'WALK' || leg.mode === 'TRANSFER'
            const durMin = Math.max(1, Math.round(leg.duration / 60))
            const visual = getLineVisual(leg.line, leg.mode, leg.color, leg.textColor)
            const distText =
              leg.distanceMeters && leg.distanceMeters >= 50
                ? leg.distanceMeters >= 1000
                  ? `${(leg.distanceMeters / 1000).toFixed(1)} km`
                  : `${leg.distanceMeters} m`
                : null

            if (isWalk) {
              return (
                <li key={`walk-${idx}`} className="relative flex items-center gap-3 py-1.5 pl-2">
                  <div className="flex flex-col items-center w-4 shrink-0">
                    <span className="h-5 border-l-2 border-dotted border-muted-foreground/45" />
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    {leg.mode === 'TRANSFER' ? (
                      <ArrowRightLeft className="size-3.5 shrink-0" />
                    ) : (
                      <Footprints className="size-3.5 shrink-0" />
                    )}
                    <span className="font-medium text-foreground/85 tabular-nums">{durMin} dk</span>
                    {distText && <span className="font-mono text-[11px]">· {distText}</span>}
                  </div>
                </li>
              )
            }

            const intermediates = (leg.stopsList ?? []).slice(1, -1)
            const isOpen = Boolean(expandedLegs[idx])

            return (
              <li key={`ride-${idx}`} className="relative flex gap-3 py-1 pl-2">
                <div className="flex flex-col items-center w-4 shrink-0 py-0.5">
                  <span
                    className="size-3 rounded-full border-2 border-card shadow-2xs shrink-0"
                    style={{ backgroundColor: visual.bg }}
                  />
                  <span
                    className="w-1 flex-1 min-h-10 rounded-full my-0.5"
                    style={{ backgroundColor: visual.bg }}
                  />
                  <span
                    className="size-3 rounded-full border-2 shrink-0 bg-card"
                    style={{ borderColor: visual.bg }}
                  />
                </div>

                <div className="flex-1 min-w-0 flex flex-col justify-between gap-2 py-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground truncate">{leg.from}</span>
                    <span className="text-[11px] font-mono font-semibold text-foreground tabular-nums shrink-0">
                      {istanbulClock(leg.start)}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <TransitPill
                        line={leg.line}
                        mode={leg.mode}
                        color={leg.color}
                        textColor={leg.textColor}
                        size="xs"
                      />
                      {leg.headsign && leg.headsign !== leg.to && (
                        <span className="text-[11px] text-muted-foreground truncate max-w-[140px]">
                          → {leg.headsign}
                        </span>
                      )}
                      {intermediates.length > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLegs((prev) => ({ ...prev, [idx]: !prev[idx] }))
                          }
                          className="inline-flex items-center gap-0.5 rounded-md bg-muted/70 px-1.5 py-0.5 text-[11px] font-mono text-muted-foreground hover:text-foreground transition-colors cursor-pointer tabular-nums"
                        >
                          <span>
                            {durMin} dk · {leg.stopCount ?? intermediates.length + 1} {t.stopsLabel}
                          </span>
                          {isOpen ? (
                            <ChevronUp className="size-3" />
                          ) : (
                            <ChevronDown className="size-3" />
                          )}
                        </button>
                      ) : (
                        <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                          {durMin} dk
                          {leg.stopCount ? ` · ${leg.stopCount} ${t.stopsLabel}` : ''}
                        </span>
                      )}
                    </div>

                    {isOpen && intermediates.length > 0 && (
                      <ul className="ml-1 space-y-1 border-l border-border pl-2.5 py-0.5">
                        {intermediates.map((st, sIdx) => (
                          <li
                            key={`${st.name}-${sIdx}`}
                            className="text-[11px] text-muted-foreground truncate"
                          >
                            {st.name}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground truncate">{leg.to}</span>
                    <span className="text-[11px] font-mono text-muted-foreground tabular-nums shrink-0">
                      {istanbulClock(leg.end)}
                    </span>
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3 py-0.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="inline-flex size-9 items-center justify-center rounded-xl bg-secondary text-primary shrink-0">
                <VehicleIcon kind={trip.mode} className="size-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold tabular-nums text-foreground">
                  {formatDuration(trip.arrive - trip.depart, lang)}
                </div>
                <div className="text-xs text-muted-foreground font-mono tabular-nums truncate">
                  {istanbulClock(trip.depart)} → {istanbulClock(trip.arrive)}
                  {trip.distanceMeters
                    ? ` · ${(trip.distanceMeters / 1000).toFixed(1)} km`
                    : ''}
                </div>
              </div>
            </div>
          </div>

          {trip.elevation && <ElevationSparkline elevation={trip.elevation} lang={lang} />}
        </div>
      )}

      <div className="flex items-center gap-2 pt-2 border-t border-border/80">
        <Button asChild variant="outline" size="sm" className="flex-1 h-8 text-xs">
          <a href={googleMapsUrl(from, to, trip)} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-3.5" />
            <span>{t.openGoogle}</span>
          </a>
        </Button>
        {onSaveTrip && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onSaveTrip}
            className="h-8 text-xs px-3"
          >
            <Bookmark className="size-3.5" />
            <span>{t.saveTrip}</span>
          </Button>
        )}
      </div>
    </div>
  )
}
