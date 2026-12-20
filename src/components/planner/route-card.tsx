'use client'

import { ArrowRightLeft, ChevronRight, Clock, Footprints, Gauge } from 'lucide-react'
import { DemandSignal, TransitPill, VehicleIcon } from './transit-badge'
import { durationMs } from '@/lib/routing/engine'
import { formatDuration, istanbulClock } from '@/lib/routing/time'
import type { TripCandidate } from '@/lib/routing/types'
import { COPY, type Lang } from '@/lib/i18n'
import { cn } from '@/lib/utils'

interface RouteCardProps {
  trip: TripCandidate
  selected: boolean
  highlight?: 'best' | 'fastest' | 'earliest' | null
  lang: Lang
  onClick: () => void
}

export function RouteCard({ trip, selected, highlight, lang, onClick }: RouteCardProps) {
  const t = COPY[lang]
  const dur = durationMs(trip)
  const departClock = istanbulClock(trip.depart)
  const arriveClock = istanbulClock(trip.arrive)
  const km = trip.distanceMeters ? `${(trip.distanceMeters / 1000).toFixed(1)} km` : null

  const demandLabel =
    trip.demandRank == null
      ? undefined
      : trip.demandRank >= 75
        ? t.demandHigh
        : trip.demandRank >= 40
          ? t.demandMid
          : t.demandLow

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'w-full text-left rounded-xl border p-3 transition-colors cursor-pointer space-y-2',
        selected
          ? 'border-primary bg-primary/[0.04] dark:bg-primary/[0.1] shadow-xs ring-1 ring-primary/30'
          : 'border-border bg-card hover:border-primary/40 hover:bg-muted/30',
      )}
    >
      {/* Row 1: Big bold duration + clock range + optional crisp highlight pill */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="text-lg font-bold tracking-tight tabular-nums text-foreground">
            {formatDuration(dur, lang)}
          </span>
          <span className="text-xs font-mono font-medium tabular-nums text-muted-foreground">
            {departClock} → {arriveClock}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {highlight && (
            <span
              className={cn(
                'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold tracking-tight',
                highlight === 'best'
                  ? 'bg-accent text-accent-foreground'
                  : 'bg-secondary text-secondary-foreground',
              )}
            >
              {highlight === 'best'
                ? t.badges.best
                : highlight === 'fastest'
                  ? t.badges.fastest
                  : t.badges.earliest}
            </span>
          )}
          <span
            title={trip.realTime ? t.badges.live : t.badges.est}
            className={cn(
              'size-2 rounded-full shrink-0',
              trip.realTime ? 'bg-emerald-500' : 'bg-muted-foreground/35',
            )}
          />
        </div>
      </div>

      {/* Row 2: Visual line sequence (colored pills for transit, clean mode badge for road) */}
      <div className="flex flex-wrap items-center gap-1">
        {trip.mode === 'transit' && trip.stops?.length ? (
          trip.stops.map((stop, idx) => (
            <span key={`${stop.line}-${idx}`} className="inline-flex items-center gap-1">
              {idx > 0 && <ChevronRight className="size-3 text-muted-foreground/60" />}
              <TransitPill
                line={stop.line}
                mode={stop.mode}
                color={stop.color}
                textColor={stop.textColor}
                size="xs"
              />
            </span>
          ))
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">
            <VehicleIcon kind={trip.mode} className="size-3.5 text-primary" />
            <span>{t.modes[trip.mode]}</span>
            {km && <span className="text-muted-foreground font-mono text-[11px]">· {km}</span>}
          </span>
        )}
      </div>

      {/* Row 3: Compact icon-only metrics */}
      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
        <div className="flex items-center gap-3">
          {trip.mode === 'transit' && (
            <>
              <span className="inline-flex items-center gap-1" title={t.walkLabel}>
                <Footprints className="size-3" />
                {trip.walk ?? 0} dk
              </span>
              <span className="inline-flex items-center gap-1" title={t.transferLabel}>
                <ArrowRightLeft className="size-3" />
                {trip.transfers ?? 0}
              </span>
              {(trip.wait ?? 0) > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3" />
                  {trip.wait} dk
                </span>
              )}
            </>
          )}
          {trip.mode === 'car' && trip.trafficFactor && trip.trafficFactor > 1.05 && (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
              <Gauge className="size-3" />
              ×{trip.trafficFactor.toFixed(2)}
              {trip.historicalKmh ? ` · ${trip.historicalKmh} km/s` : ''}
            </span>
          )}
          {trip.mode === 'transit' && trip.stops?.[0]?.from && (
            <span className="truncate max-w-[140px] text-muted-foreground/80">
              {trip.stops[0].from}
            </span>
          )}
        </div>

        <DemandSignal rank={trip.demandRank} label={demandLabel} />
      </div>
    </button>
  )
}
