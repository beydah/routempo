'use client'

import * as React from 'react'
import { ChevronDown, ChevronUp, Map as MapIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export type SheetSnap = 'peek' | 'half' | 'full'

interface MobileSheetProps {
  snap: SheetSnap
  onSnapChange: (snap: SheetSnap) => void
  showMapLabel: string
  hideMapLabel: string
  summaryText?: string
  children: React.ReactNode
}

const SNAP_HEIGHTS: Record<SheetSnap, string> = {
  peek: 'h-[16dvh]',
  half: 'h-[56dvh]',
  full: 'h-[calc(100dvh-3.25rem)]',
}

export function MobileSheet({
  snap,
  onSnapChange,
  showMapLabel,
  hideMapLabel,
  summaryText,
  children,
}: MobileSheetProps) {
  const dragStartY = React.useRef<number | null>(null)

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    dragStartY.current = e.clientY
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) return
    const dy = e.clientY - dragStartY.current
    dragStartY.current = null
    if (Math.abs(dy) < 24) return
    if (dy < 0) {
      onSnapChange(snap === 'peek' ? 'half' : 'full')
    } else {
      onSnapChange(snap === 'full' ? 'half' : 'peek')
    }
  }

  const toggleMapVisibility = () => {
    onSnapChange(snap === 'peek' ? 'half' : snap === 'full' ? 'half' : 'peek')
  }

  const toggleLabel = snap === 'peek' ? hideMapLabel : showMapLabel

  return (
    <div
      className={cn(
        'lg:hidden fixed inset-x-0 bottom-0 z-30 flex flex-col rounded-t-2xl border-t border-border bg-background/97 shadow-[0_-10px_32px_rgba(0,0,0,0.14)] backdrop-blur-md transition-[height] duration-250 ease-out',
        SNAP_HEIGHTS[snap],
      )}
    >
      {/* Tactile drag handle + Show/Hide Map pill */}
      <div
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        className="flex items-center justify-between gap-2 px-3.5 pt-2 pb-2 shrink-0 touch-none select-none cursor-grab active:cursor-grabbing border-b border-border/60"
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            aria-label={toggleLabel}
            onClick={toggleMapVisibility}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground shadow-2xs hover:bg-muted transition-colors cursor-pointer"
          >
            <MapIcon className="size-3.5 text-primary" />
            <span>{toggleLabel}</span>
          </button>
          {summaryText && snap === 'peek' && (
            <span className="truncate text-xs font-semibold text-muted-foreground">
              {summaryText}
            </span>
          )}
        </div>

        {/* Center Apple-Maps drag bar */}
        <span
          aria-hidden="true"
          className="absolute left-1/2 top-1.5 -translate-x-1/2 h-1 w-10 rounded-full bg-muted-foreground/35"
        />

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-label="Yukarı çek"
            disabled={snap === 'full'}
            onClick={() => onSnapChange(snap === 'peek' ? 'half' : 'full')}
            className="inline-flex size-7 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
          >
            <ChevronUp className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Aşağı indir"
            disabled={snap === 'peek'}
            onClick={() => onSnapChange(snap === 'full' ? 'half' : 'peek')}
            className="inline-flex size-7 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
          >
            <ChevronDown className="size-4" />
          </button>
        </div>
      </div>

      <div className="routempo-scroll flex-1 overflow-y-auto px-3.5 pb-5 pt-2.5">
        {children}
      </div>
    </div>
  )
}
