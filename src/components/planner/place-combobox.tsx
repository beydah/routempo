'use client'

import * as React from 'react'
import { ArrowUpDown, Crosshair, Loader2, MapPin, Navigation, X } from 'lucide-react'
import { searchHubs } from '@/lib/routing/backbone'
import type { Place } from '@/lib/routing/types'
import { COPY, type Lang } from '@/lib/i18n'
import { cn } from '@/lib/utils'

interface PlaceFieldProps {
  id: string
  value: string
  selected: Place | null
  placeholder: string
  dotColor: string
  lang: Lang
  isPickingMap: boolean
  onTextChange: (text: string) => void
  onSelect: (place: Place) => void
  onClear: () => void
  onPickMap: () => void
  onUseGps?: () => void
  gpsLoading?: boolean
  onEnterSubmit?: () => void
}

function PlaceField({
  id,
  value,
  selected,
  placeholder,
  dotColor,
  lang,
  isPickingMap,
  onTextChange,
  onSelect,
  onClear,
  onPickMap,
  onUseGps,
  gpsLoading,
  onEnterSubmit,
}: PlaceFieldProps) {
  const [open, setOpen] = React.useState(false)
  const [items, setItems] = React.useState<Place[]>([])
  const [loading, setLoading] = React.useState(false)
  const [activeIndex, setActiveIndex] = React.useState(-1)
  const containerRef = React.useRef<HTMLDivElement>(null)
  const abortRef = React.useRef<AbortController | null>(null)
  const t = COPY[lang]

  React.useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  React.useEffect(() => {
    const q = value.trim()
    if (!open || q.length < 2) {
      setItems([])
      setLoading(false)
      return
    }
    // Instant local Istanbul hubs first — zero perceived latency
    const instant = searchHubs(q)
    setItems(instant)
    setActiveIndex(instant.length ? 0 : -1)

    const timer = setTimeout(async () => {
      abortRef.current?.abort()
      const ctrl = new AbortController()
      abortRef.current = ctrl
      setLoading(true)
      try {
        const res = await fetch(
          `/api/places?q=${encodeURIComponent(q)}&lang=${lang}`,
          { signal: ctrl.signal },
        )
        if (res.ok) {
          const data = (await res.json()) as { places?: Place[] }
          if (Array.isArray(data.places) && data.places.length) {
            setItems(data.places)
            setActiveIndex(0)
          }
        }
      } catch {
        // Keep instant hub suggestions silently
      } finally {
        if (!ctrl.signal.aborted) setLoading(false)
      }
    }, 220)

    return () => {
      clearTimeout(timer)
      abortRef.current?.abort()
    }
  }, [value, open, lang])

  const choose = (place: Place) => {
    onSelect(place)
    setOpen(false)
    setItems([])
  }

  return (
    <div ref={containerRef} className="relative flex items-center gap-2 px-3 py-2">
      <span
        aria-hidden="true"
        className="size-2.5 rounded-full shrink-0 ring-4 ring-card"
        style={{ backgroundColor: dotColor }}
      />
      <input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-autocomplete="list"
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onTextChange(e.target.value)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && items.length) {
            e.preventDefault()
            setActiveIndex((i) => (i + 1) % items.length)
          } else if (e.key === 'ArrowUp' && items.length) {
            e.preventDefault()
            setActiveIndex((i) => (i <= 0 ? items.length - 1 : i - 1))
          } else if (e.key === 'Enter') {
            if (open && activeIndex >= 0 && items[activeIndex]) {
              e.preventDefault()
              choose(items[activeIndex])
            } else if (onEnterSubmit) {
              e.preventDefault()
              onEnterSubmit()
            }
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
        className="w-full min-w-0 bg-transparent text-sm font-medium text-foreground placeholder:text-muted-foreground/80 focus:outline-none"
      />
      <div className="flex items-center gap-0.5 shrink-0">
        {loading && <Loader2 className="size-3.5 animate-spin text-muted-foreground mr-0.5" />}
        {value && (
          <button
            type="button"
            aria-label="Temizle"
            onClick={() => {
              onClear()
              setItems([])
            }}
            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        )}
        {onUseGps && (
          <button
            type="button"
            title={t.gps}
            aria-label={t.gps}
            disabled={gpsLoading}
            onClick={onUseGps}
            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-primary transition-colors cursor-pointer"
          >
            {gpsLoading ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Navigation className="size-3.5" />
            )}
          </button>
        )}
        <button
          type="button"
          title={t.pickMap}
          aria-label={t.pickMap}
          aria-pressed={isPickingMap}
          onClick={onPickMap}
          className={cn(
            'inline-flex size-6 items-center justify-center rounded-md transition-colors cursor-pointer',
            isPickingMap
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-muted hover:text-primary',
          )}
        >
          <Crosshair className="size-3.5" />
        </button>
      </div>

      {open && items.length > 0 && !selected && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 top-full z-40 mt-1 max-h-60 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-xl"
        >
          {items.map((place, idx) => (
            <li key={`${place.lat}-${place.lon}-${idx}`}>
              <button
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                onMouseDown={(e) => {
                  e.preventDefault()
                  choose(place)
                }}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer',
                  idx === activeIndex ? 'bg-muted text-foreground' : 'hover:bg-muted/70',
                )}
              >
                <MapPin className="size-3.5 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold text-foreground">
                    {place.short || place.name.split(',')[0]}
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {place.subtitle || place.name}
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

interface PlaceCardProps {
  fromText: string
  toText: string
  fromPlace: Place | null
  toPlace: Place | null
  lang: Lang
  pickingTarget: 'from' | 'to' | null
  gpsLoading: boolean
  onFromText: (v: string) => void
  onToText: (v: string) => void
  onFromSelect: (p: Place) => void
  onToSelect: (p: Place) => void
  onSwap: () => void
  onPickMap: (target: 'from' | 'to') => void
  onUseGps: () => void
  onEnterSubmit: () => void
}

export function PlaceCard({
  fromText,
  toText,
  fromPlace,
  toPlace,
  lang,
  pickingTarget,
  gpsLoading,
  onFromText,
  onToText,
  onFromSelect,
  onToSelect,
  onSwap,
  onPickMap,
  onUseGps,
  onEnterSubmit,
}: PlaceCardProps) {
  const t = COPY[lang]

  return (
    <div className="relative rounded-xl border border-border bg-card shadow-xs">
      {/* Subtle vertical connecting line between origin & destination dots */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-[16px] top-[28px] bottom-[28px] w-px border-l border-dashed border-border"
      />
      <PlaceField
        id="from-input"
        value={fromText}
        selected={fromPlace}
        placeholder={t.fromPlaceholder}
        dotColor="#134d40"
        lang={lang}
        isPickingMap={pickingTarget === 'from'}
        onTextChange={onFromText}
        onSelect={onFromSelect}
        onClear={() => onFromText('')}
        onPickMap={() => onPickMap('from')}
        onUseGps={onUseGps}
        gpsLoading={gpsLoading}
        onEnterSubmit={onEnterSubmit}
      />
      <div className="relative mx-3 border-t border-border/80">
        <button
          type="button"
          title={t.swap}
          aria-label={t.swap}
          onClick={onSwap}
          className="absolute right-[4.75rem] -top-3.5 z-10 inline-flex size-7 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-xs hover:border-primary/40 hover:text-primary transition-colors cursor-pointer"
        >
          <ArrowUpDown className="size-3.5" />
        </button>
      </div>
      <PlaceField
        id="to-input"
        value={toText}
        selected={toPlace}
        placeholder={t.toPlaceholder}
        dotColor="#e1523d"
        lang={lang}
        isPickingMap={pickingTarget === 'to'}
        onTextChange={onToText}
        onSelect={onToSelect}
        onClear={() => onToText('')}
        onPickMap={() => onPickMap('to')}
        onEnterSubmit={onEnterSubmit}
      />
    </div>
  )
}
