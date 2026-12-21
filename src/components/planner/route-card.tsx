'use client'

import {
  ArrowRightLeft,
  ChevronRight,
  Clock,
  Footprints,
  Gauge,
  ShieldCheck,
} from 'lucide-react'
import { ElevationSparkline } from './elevation-sparkline'
import { CrowdingSignal, EnergyPill, TransitPill, VehicleIcon } from './transit-badge'
import { COPY, type Lang } from '@/lib/i18n'
import { durationMs } from '@/lib/routing/engine'
import { formatDuration, istanbulClock } from '@/lib/routing/time'
import type { TripCandidate } from '@/lib/routing/types'
import { cn } from '@/lib/utils'

interface RouteCardProps {
  trip: TripCandidate
  selected: boolean
  highlight?: 'best' | 'fastest' | 'flattest' | 'calm' | null
  lang: Lang
  onClick: () => void
}

export function RouteCard({ trip, selected, highlight, lang, onClick }: RouteCardProps) {
  const t = COPY[lang]
  const dur = durationMs(trip)
  const departClock = istanbulClock(trip.depart)
  const arriveClock = istanbulClock(trip.arrive)
  const km = trip.distanceMeters ? `${(trip.distanceMeters / 1000).toFixed(1)} km` : null

  const crowdingLabel =
    trip.crowdingScore == null
      ? undefined
      : trip.crowdingScore >= 74
        ? t.demandHigh
        : trip.crowdingScore >= 44
          ? t.demandMid
          : t.demandLow

  const isTrafficFreeRail =
    trip.mode === 'transit' && (trip.trafficDelayMin ?? 0) === 0 && (trip.trafficFactor ?? 1) <= 1.02

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'w-full text-left rounded-2xl border p-3 transition-colors cursor-pointer space-y-2',
        selected
          ? 'border-primary bg-primary/[0.045] dark:bg-primary/[0.11] shadow-xs ring-1 ring-primary/30'
          : 'border-border bg-card hover:border-primary/40 hover:bg-muted/30',
      )}
    >
      {/* Row 1: Bold duration + clock range + highlight & Time+Energy score */}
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
              {t.badges[highlight]}
            </span>
          )}
          <EnergyPill score={trip.timeEnergyScore} title={t.energyTitle} />
        </div>
      </div>

      {/* Row 2: Visual colored transit chain OR clean active mode badge */}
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

      {/* Optional compact elevation sparkline for cycling & walking */}
      {(trip.mode === 'bike' || trip.mode === 'foot') && trip.elevation && (
        <ElevationSparkline elevation={trip.elevation} lang={lang} compact />
      )}

      {/* Row 3: Compact icon metrics (walk, transfers, traffic delay/immunity, crowding) */}
      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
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
              {(trip.trafficDelayMin ?? 0) >= 2 ? (
                <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-semibold">
                  <Gauge className="size-3" />+{trip.trafficDelayMin} dk {t.trafficDelay}
                </span>
              ) : isTrafficFreeRail ? (
                <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                  <ShieldCheck className="size-3" />
                  {t.badges.trafficFree}
                </span>
              ) : null}
            </>
          )}
          {trip.mode === 'car' && (trip.trafficFactor ?? 1) > 1.05 && (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
              <Gauge className="size-3" />×{(trip.trafficFactor ?? 1).toFixed(2)}
              {(trip.trafficDelayMin ?? 0) > 0 ? ` (+${trip.trafficDelayMin} dk)` : ''}
            </span>
          )}
        </div>

        {trip.mode === 'transit' && (
          <CrowdingSignal score={trip.crowdingScore} label={crowdingLabel} />
        )}
      </div>
    </button>
  )
}
