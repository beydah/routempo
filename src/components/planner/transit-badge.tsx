'use client'

import {
  Bike,
  Bus,
  BusFront,
  CableCar,
  Car,
  Footprints,
  Ship,
  TrainFront,
  TramFront,
  Zap,
} from 'lucide-react'
import { getLineVisual } from '@/lib/routing/line-colors'
import type { TransitVehicleKind, TravelMode } from '@/lib/routing/types'
import { cn } from '@/lib/utils'

export function VehicleIcon({
  kind,
  className = 'size-3.5',
}: {
  kind: TransitVehicleKind | TravelMode
  className?: string
}) {
  switch (kind) {
    case 'SUBWAY':
    case 'RAIL':
      return <TrainFront className={className} />
    case 'TRAM':
      return <TramFront className={className} />
    case 'FUNICULAR':
      return <CableCar className={className} />
    case 'FERRY':
      return <Ship className={className} />
    case 'MINIBUS':
      return <BusFront className={className} />
    case 'METROBUS':
    case 'BUS':
    case 'transit':
      return <Bus className={className} />
    case 'car':
      return <Car className={className} />
    case 'bike':
      return <Bike className={className} />
    default:
      return <Footprints className={className} />
  }
}

export function TransitPill({
  line,
  mode,
  color,
  textColor,
  size = 'sm',
  className,
}: {
  line: string
  mode?: TransitVehicleKind
  color?: string
  textColor?: string
  size?: 'xs' | 'sm'
  className?: string
}) {
  const visual = getLineVisual(line, mode, color, textColor)
  return (
    <span
      style={{ backgroundColor: visual.bg, color: visual.fg }}
      className={cn(
        'inline-flex items-center gap-1 rounded-md font-bold tracking-tight whitespace-nowrap shadow-2xs',
        size === 'xs' ? 'px-1.5 py-0.5 text-[11px] leading-none' : 'px-2 py-0.5 text-xs leading-tight',
        className,
      )}
    >
      <VehicleIcon kind={visual.kind} className={size === 'xs' ? 'size-3' : 'size-3.5'} />
      <span>{visual.shortLabel}</span>
    </span>
  )
}

/** 3-bar visual crowding / occupancy indicator (0..100). */
export function CrowdingSignal({
  score,
  label,
}: {
  score: number | null | undefined
  label?: string
}) {
  if (score === null || score === undefined) return null
  const level = score >= 74 ? 3 : score >= 44 ? 2 : 1
  const tone =
    level === 3
      ? 'bg-rose-500 dark:bg-rose-400'
      : level === 2
        ? 'bg-amber-500 dark:bg-amber-400'
        : 'bg-emerald-500 dark:bg-emerald-400'

  return (
    <span
      title={label ? `${label} (${score}%)` : `${score}%`}
      aria-label={label ?? `${score}%`}
      className="inline-flex items-center gap-1"
    >
      <span className="inline-flex items-end gap-0.5 h-3">
        <span className={cn('w-1 rounded-xs h-1.5', tone)} />
        <span className={cn('w-1 rounded-xs h-2', level >= 2 ? tone : 'bg-border')} />
        <span className={cn('w-1 rounded-xs h-3', level >= 3 ? tone : 'bg-border')} />
      </span>
      {label && <span className="text-[10px] font-medium text-muted-foreground">{label}</span>}
    </span>
  )
}

/** Compact Time + Energy score badge (0..100). */
export function EnergyPill({
  score,
  title,
}: {
  score: number | undefined
  title?: string
}) {
  if (score === undefined) return null
  const tone =
    score >= 76
      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
      : score >= 52
        ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
        : 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25'
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[10px] font-mono font-bold tabular-nums',
        tone,
      )}
    >
      <Zap className="size-2.5 shrink-0" />
      <span>{score}</span>
    </span>
  )
}
