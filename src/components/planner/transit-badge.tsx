'use client'

import {
  Bike,
  Bus,
  CableCar,
  Car,
  Footprints,
  Ship,
  TrainFront,
  TramFront,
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

/** 3-bar visual signal indicator for İBB hourly line demand (0..100). */
export function DemandSignal({
  rank,
  label,
}: {
  rank: number | null | undefined
  label?: string
}) {
  if (rank === null || rank === undefined) return null
  const level = rank >= 75 ? 3 : rank >= 40 ? 2 : 1
  const tone =
    level === 3
      ? 'bg-amber-500 dark:bg-amber-400'
      : level === 2
        ? 'bg-emerald-600 dark:bg-emerald-400'
        : 'bg-emerald-500/80 dark:bg-emerald-400/80'

  return (
    <span
      title={label ?? `${rank}/100`}
      aria-label={label ?? `${rank}/100`}
      className="inline-flex items-end gap-0.5 h-3.5 px-1"
    >
      <span className={cn('w-1 rounded-xs h-1.5', tone)} />
      <span className={cn('w-1 rounded-xs h-2.5', level >= 2 ? tone : 'bg-border')} />
      <span className={cn('w-1 rounded-xs h-3.5', level >= 3 ? tone : 'bg-border')} />
    </span>
  )
}
