'use client'

import { ArrowDownRight, ArrowUpRight, Mountain } from 'lucide-react'
import { COPY, type Lang } from '@/lib/i18n'
import type { ElevationSummary } from '@/lib/routing/types'
import { cn } from '@/lib/utils'

interface ElevationSparklineProps {
  elevation: ElevationSummary
  lang: Lang
  compact?: boolean
}

export function ElevationSparkline({ elevation, lang, compact = false }: ElevationSparklineProps) {
  const t = COPY[lang]
  const pts = elevation.profile
  if (pts.length < 2) return null

  const minH = Math.min(...pts)
  const maxH = Math.max(...pts)
  const span = Math.max(8, maxH - minH)
  const w = 160
  const h = compact ? 26 : 40
  const padY = 4

  const coords = pts.map((val, i) => {
    const x = (i / (pts.length - 1)) * w
    const y = h - padY - ((val - minH) / span) * (h - padY * 2)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })

  const lineD = `M ${coords.join(' L ')}`
  const areaD = `${lineD} L ${w},${h} L 0,${h} Z`

  const hillColor =
    elevation.hilliness === 'flat'
      ? 'text-emerald-600 dark:text-emerald-400'
      : elevation.hilliness === 'moderate'
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-rose-600 dark:text-rose-400'

  const strokeColor =
    elevation.hilliness === 'flat'
      ? '#10b981'
      : elevation.hilliness === 'moderate'
        ? '#f59e0b'
        : '#f43f5e'

  return (
    <div className={cn('rounded-lg border border-border/80 bg-muted/35', compact ? 'p-2' : 'p-2.5')}>
      <div className="flex items-center justify-between gap-2 text-[11px] font-medium tabular-nums mb-1.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-0.5 text-foreground font-semibold">
            <ArrowUpRight className="size-3 text-amber-500" />+{elevation.ascentMeters} m
          </span>
          <span className="inline-flex items-center gap-0.5 text-muted-foreground">
            <ArrowDownRight className="size-3 text-emerald-500" />-{elevation.descentMeters} m
          </span>
          {elevation.maxGradePct > 0 && (
            <span className="font-mono text-[10px] text-muted-foreground">
              %{elevation.maxGradePct}
            </span>
          )}
        </div>
        <span className={cn('inline-flex items-center gap-1 text-[10px] font-bold', hillColor)}>
          <Mountain className="size-3" />
          {t.hilliness[elevation.hilliness]}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full overflow-visible"
        style={{ height: `${h}px` }}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d={areaD} fill={strokeColor} fillOpacity="0.14" />
        <path
          d={lineD}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  )
}
