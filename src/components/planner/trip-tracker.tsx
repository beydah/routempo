'use client'

import * as React from 'react'
import { Bell, BellOff, Navigation } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { COPY, type Lang } from '@/lib/i18n'
import { haversineMeters } from '@/lib/routing/backbone'
import type { IntermediateStop, TripCandidate } from '@/lib/routing/types'

export interface LiveProgressState {
  active: boolean
  userPos: [number, number] | null
  currentStopIndex: number
  totalStops: number
  currentStopName: string | null
  nextAlightStop: string | null
  alertFired: boolean
}

function playGentleChime() {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    ;[587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + idx * 0.16)
      gain.gain.setValueAtTime(0.001, now + idx * 0.16)
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.16 + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.35)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + idx * 0.16)
      osc.stop(now + idx * 0.16 + 0.38)
    })
  } catch {
    // Audio playback optional
  }
}

export function extractRouteStops(trip: TripCandidate): IntermediateStop[] {
  const out: IntermediateStop[] = []
  for (const leg of trip.legs ?? []) {
    if (leg.mode === 'WALK' || leg.mode === 'TRANSFER') continue
    for (const st of leg.stopsList ?? []) {
      const prev = out.at(-1)
      if (!prev || prev.name !== st.name) out.push(st)
    }
  }
  return out
}

interface TripTrackerProps {
  trip: TripCandidate
  lang: Lang
  progress: LiveProgressState
  onProgressChange: (next: LiveProgressState) => void
}

export function TripTracker({ trip, lang, progress, onProgressChange }: TripTrackerProps) {
  const t = COPY[lang]
  const stops = React.useMemo(() => extractRouteStops(trip), [trip])
  const watchIdRef = React.useRef<number | null>(null)
  const wakeLockRef = React.useRef<{ release: () => Promise<void> } | null>(null)
  const alertedRef = React.useRef(false)

  const stopTracking = React.useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
    if (wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {})
      wakeLockRef.current = null
    }
    alertedRef.current = false
    onProgressChange({
      active: false,
      userPos: null,
      currentStopIndex: -1,
      totalStops: stops.length,
      currentStopName: null,
      nextAlightStop: stops.at(-1)?.name ?? null,
      alertFired: false,
    })
  }, [onProgressChange, stops])

  // Stop tracking automatically if user switches to a different route
  React.useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current)
      }
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {})
      }
    }
  }, [trip])

  if (trip.mode !== 'transit' || stops.length < 2) return null

  const startTracking = async () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.error(t.trackGpsError)
      return
    }

    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        await Notification.requestPermission()
      } catch {
        // Proceed with in-app toast & chime
      }
    }

    try {
      const navWithLock = navigator as unknown as {
        wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> }
      }
      if (navWithLock.wakeLock) {
        wakeLockRef.current = await navWithLock.wakeLock.request('screen')
      }
    } catch {
      // Wake lock optional
    }

    alertedRef.current = false
    const alightStop = stops[stops.length - 1]

    onProgressChange({
      active: true,
      userPos: null,
      currentStopIndex: 0,
      totalStops: stops.length,
      currentStopName: null,
      nextAlightStop: alightStop.name,
      alertFired: false,
    })

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const userLat = pos.coords.latitude
        const userLon = pos.coords.longitude
        const here = { lat: userLat, lon: userLon }

        // Find nearest stop along route
        let nearestIdx = 0
        let bestDist = Infinity
        for (let i = 0; i < stops.length; i++) {
          const d = haversineMeters(here, stops[i])
          if (d < bestDist) {
            bestDist = d
            nearestIdx = i
          }
        }

        const distToAlight = haversineMeters(here, alightStop)
        const stopsLeft = Math.max(0, stops.length - 1 - nearestIdx)
        const shouldAlert = !alertedRef.current && (stopsLeft <= 1 || distToAlight <= 550)

        if (shouldAlert) {
          alertedRef.current = true
          playGentleChime()
          const msg = `${t.trackApproaching} (${alightStop.name})`
          toast.warning(msg, { duration: 10_000 })
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
              new Notification('Routempo', {
                body: msg,
                icon: '/logo.png',
                tag: 'routempo-alight-alert',
              })
            } catch {
              // Fallback already shown via toast
            }
          }
        }

        onProgressChange({
          active: true,
          userPos: [userLat, userLon],
          currentStopIndex: nearestIdx,
          totalStops: stops.length,
          currentStopName: stops[nearestIdx]?.name ?? null,
          nextAlightStop: alightStop.name,
          alertFired: alertedRef.current,
        })
      },
      () => {
        toast.error(t.trackGpsError)
        stopTracking()
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 3000 },
    )
  }

  const remainingStops =
    progress.currentStopIndex >= 0 ? Math.max(0, stops.length - 1 - progress.currentStopIndex) : stops.length - 1
  const pct =
    progress.currentStopIndex >= 0
      ? Math.min(100, Math.round((progress.currentStopIndex / Math.max(1, stops.length - 1)) * 100))
      : 0

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={progress.active ? 'destructive' : 'default'}
          onClick={() => (progress.active ? stopTracking() : void startTracking())}
          className="flex-1 h-8 text-xs font-semibold"
        >
          {progress.active ? (
            <>
              <BellOff className="size-3.5" />
              <span>{t.trackStop}</span>
            </>
          ) : (
            <>
              <Bell className="size-3.5" />
              <span>{t.trackStart}</span>
            </>
          )}
        </Button>
      </div>

      {progress.active && (
        <div className="rounded-lg border border-primary/25 bg-primary/[0.06] px-3 py-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1.5 text-primary truncate">
              <Navigation className="size-3 shrink-0" />
              {progress.currentStopName ? progress.currentStopName : t.trackWaiting}
            </span>
            <span className="font-mono text-foreground tabular-nums shrink-0">
              {remainingStops === 0
                ? t.trackArrived
                : `${remainingStops} ${t.trackRemaining}`}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-border">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>
        </div>
      )}
    </div>
  )
}
