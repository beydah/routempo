'use client'

import * as React from 'react'
import { durationMs } from '@/lib/routing/engine'
import { formatDuration, istanbulClock } from '@/lib/routing/time'
import type { TripCandidate } from '@/lib/routing/types'
import { COPY, type Lang } from '@/lib/i18n'
import { cn } from '@/lib/utils'

interface DepartureChartProps {
  trips: TripCandidate[]
  selected: TripCandidate | null
  onSelect: (trip: TripCandidate) => void
  lang: Lang
}

export function DepartureChart({ trips, selected, onSelect, lang }: DepartureChartProps) {
  const t = COPY[lang]

  // Pick the fastest candidate per departure clock bucket (up to 10 evenly spaced bars)
  const slots = React.useMemo(() => {
    const byClock = new Map<string, TripCandidate>()
    for (const trip of trips) {
      const key = istanbulClock(trip.depart)
      const prev = byClock.get(key)
      if (!prev || durationMs(trip) < durationMs(prev)) {
        byClock.set(key, trip)
      }
    }
    const sorted = [...byClock.entries()]
      .sort((a, b) => a[1].depart - b[1].depart)
      .map(([clock, trip]) => ({ clock, trip, dur: durationMs(trip) }))

    if (sorted.length <= 10) return sorted
    const step = (sorted.length - 1) / 9
    return Array.from({ length: 10 }, (_, i) => sorted[Math.round(i * step)])
  }, [trips])

  if (slots.length < 2) return null

  const minDur = Math.min(...slots.map((s) => s.dur))
  const maxDur = Math.max(...slots.map((s) => s.dur))
  const range = Math.max(60_000, maxDur - minDur)

  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t.chartTitle}
        </span>
        <span className="text-[11px] font-mono font-semibold text-primary tabular-nums">
          {formatDuration(minDur, lang)} – {formatDuration(maxDur, lang)}
        </span>
      </div>
      <div className="flex items-end gap-1.5 h-20">
        {slots.map(({ clock, trip, dur }) => {
          const isSelected =
            selected &&
            selected.depart === trip.depart &&
            selected.arrive === trip.arrive &&
            selected.detail === trip.detail
          const isBest = dur === minDur
          const heightPct = 34 + Math.round(((dur - minDur) / range) * 62)

          return (
            <button
              key={`${clock}-${trip.detail}`}
              type="button"
              onClick={() => onSelect(trip)}
              title={`${clock} · ${formatDuration(dur, lang)}`}
              className="group flex-1 flex flex-col items-center justify-end gap-1 h-full cursor-pointer min-w-0"
            >
              <span
                className={cn(
                  'text-[10px] font-mono tabular-nums leading-none transition-colors',
                  isSelected
                    ? 'font-bold text-foreground'
                    : 'text-muted-foreground group-hover:text-foreground',
                )}
              >
                {Math.round(dur / 60_000)}
              </span>
              <div className="w-full flex-1 flex items-end">
                <div
                  style={{ height: `${heightPct}%` }}
                  className={cn(
                    'w-full rounded-t-md transition-colors',
                    isSelected
                      ? 'bg-primary ring-2 ring-accent/90'
                      : isBest
                        ? 'bg-primary/70 group-hover:bg-primary'
                        : 'bg-muted-foreground/25 group-hover:bg-muted-foreground/45',
                  )}
                />
              </div>
              <span
                className={cn(
                  'text-[10px] font-mono tabular-nums leading-none truncate',
                  isSelected ? 'font-bold text-primary' : 'text-muted-foreground',
                )}
              >
                {clock}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
