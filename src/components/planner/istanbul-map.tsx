'use client'

import * as React from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useTheme } from 'next-themes'
import { extractRouteStops, type LiveProgressState } from './trip-tracker'
import { getMapStrokeColor } from '@/lib/routing/line-colors'
import type { Place, TripCandidate } from '@/lib/routing/types'

const ISTANBUL_CENTER: [number, number] = [41.028, 28.978]
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

interface IstanbulMapProps {
  from: Place | null
  to: Place | null
  selectedTrip: TripCandidate | null
  pickingTarget: 'from' | 'to' | null
  isOptimizing: boolean
  mapAnimation: boolean
  liveProgress: LiveProgressState
  onMapPick: (lat: number, lon: number) => void
  pickBanner?: string | null
}

function makeDotIcon(color: string, ringColor: string, size = 14) {
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2.5px solid ${ringColor};box-shadow:0 2px 8px rgba(0,0,0,0.3);"></div>`,
  })
}

function makePulseIcon(color: string, ringColor: string) {
  return L.divIcon({
    className: '',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
    html: `<div style="position:relative;width:20px;height:20px;display:flex;align-items:center;justify-content:center;"><span style="position:absolute;inset:0;border-radius:9999px;background:${color};opacity:0.28;"></span><span style="width:11px;height:11px;border-radius:9999px;background:${color};border:2px solid ${ringColor};box-shadow:0 2px 8px rgba(0,0,0,0.35);"></span></div>`,
  })
}

/** Generate smooth curved corridor probe points between origin & destination (zero extra API calls!). */
function makeProbeCurve(
  a: [number, number],
  b: [number, number],
  bend: number,
  steps = 22,
): [number, number][] {
  const midLat = (a[0] + b[0]) / 2
  const midLon = (a[1] + b[1]) / 2
  const dLat = b[0] - a[0]
  const dLon = b[1] - a[1]
  // Perpendicular control point
  const ctrlLat = midLat - dLon * bend * 0.45
  const ctrlLon = midLon + dLat * bend * 0.55

  const pts: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const inv = 1 - t
    const lat = inv * inv * a[0] + 2 * inv * t * ctrlLat + t * t * b[0]
    const lon = inv * inv * a[1] + 2 * inv * t * ctrlLon + t * t * b[1]
    pts.push([lat, lon])
  }
  return pts
}

export function IstanbulMap({
  from,
  to,
  selectedTrip,
  pickingTarget,
  isOptimizing,
  mapAnimation,
  liveProgress,
  onMapPick,
  pickBanner,
}: IstanbulMapProps) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const mapRef = React.useRef<L.Map | null>(null)
  const tileRef = React.useRef<L.TileLayer | null>(null)
  const overlayRef = React.useRef<L.LayerGroup | null>(null)
  const probeRef = React.useRef<L.LayerGroup | null>(null)
  const onPickRef = React.useRef(onMapPick)
  const pickingRef = React.useRef(pickingTarget)
  const { resolvedTheme } = useTheme()

  onPickRef.current = onMapPick
  pickingRef.current = pickingTarget

  React.useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const map = L.map(containerRef.current, {
      center: ISTANBUL_CENTER,
      zoom: 12,
      zoomControl: false,
      minZoom: 10,
      maxZoom: 18,
    })

    L.control.zoom({ position: 'topright' }).addTo(map)
    tileRef.current = L.tileLayer(OSM_TILE_URL, {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map)
    overlayRef.current = L.layerGroup().addTo(map)
    probeRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (pickingRef.current) {
        onPickRef.current(e.latlng.lat, e.latlng.lng)
      }
    })

    const ro = new ResizeObserver(() => {
      map.invalidateSize()
    })
    ro.observe(containerRef.current)

    return () => {
      ro.disconnect()
      map.remove()
      mapRef.current = null
      tileRef.current = null
      overlayRef.current = null
      probeRef.current = null
    }
  }, [])

  React.useEffect(() => {
    const el = containerRef.current
    if (!el) return
    el.style.cursor = pickingTarget ? 'crosshair' : ''
  }, [pickingTarget])

  // Route-optimization probe sweep animation while searching (respects toggle & prefers-reduced-motion)
  React.useEffect(() => {
    const probeLayer = probeRef.current
    const map = mapRef.current
    if (!probeLayer || !map) return
    probeLayer.clearLayers()

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (!isOptimizing || !mapAnimation || reducedMotion || !from || !to) return

    const a: [number, number] = [from.lat, from.lon]
    const b: [number, number] = [to.lat, to.lon]
    map.fitBounds(L.latLngBounds([a, b]), { padding: [56, 56], maxZoom: 14 })

    const bends = [-0.55, -0.22, 0.04, 0.28, 0.58]
    const colors = ['#10b981', '#0ea5e9', '#dbfa77', '#eab308', '#8b5cf6']
    const curves = bends.map((bend) => makeProbeCurve(a, b, bend, 24))
    const lines = curves.map((_, i) =>
      L.polyline([], {
        color: colors[i % colors.length],
        weight: i === 2 ? 4 : 3,
        opacity: 0.72,
        dashArray: '8 10',
        lineCap: 'round',
      }).addTo(probeLayer),
    )

    let frame = 0
    const timer = window.setInterval(() => {
      frame = (frame + 1) % 34
      lines.forEach((line, idx) => {
        const curve = curves[idx]
        const head = Math.min(curve.length, Math.max(2, frame - idx * 2))
        const tail = Math.max(0, head - 11)
        line.setLatLngs(curve.slice(tail, head))
      })
    }, 65)

    return () => {
      window.clearInterval(timer)
      probeLayer.clearLayers()
    }
  }, [isOptimizing, mapAnimation, from, to])

  // Render route polylines, ALL intermediate stops, and live GPS progress
  React.useEffect(() => {
    const map = mapRef.current
    const overlay = overlayRef.current
    if (!map || !overlay) return

    overlay.clearLayers()
    const isDark = resolvedTheme === 'dark'
    const ring = isDark ? '#111816' : '#ffffff'
    const boundsPoints: [number, number][] = []

    if (selectedTrip) {
      const legsWithPaths = (selectedTrip.legs ?? []).filter(
        (l) => Array.isArray(l.path) && l.path.length >= 2,
      )
      const allRouteStops = extractRouteStops(selectedTrip)
      const alertStopIndex = allRouteStops.length >= 2 ? allRouteStops.length - 2 : -1
      let globalStopCursor = 0

      if (legsWithPaths.length > 0) {
        for (const leg of legsWithPaths) {
          const pts = leg.path!
          const isWalk = leg.mode === 'WALK' || leg.mode === 'TRANSFER'
          const color = getMapStrokeColor(leg.mode, leg.line, leg.color)

          if (!isWalk) {
            // Soft outer halo + crisp casing so routes pop like Apple Maps / Behance transit concepts
            L.polyline(pts, {
              color,
              weight: 11,
              opacity: 0.16,
              lineCap: 'round',
              lineJoin: 'round',
            }).addTo(overlay)
            L.polyline(pts, {
              color: ring,
              weight: 8,
              opacity: 0.85,
              lineCap: 'round',
              lineJoin: 'round',
            }).addTo(overlay)
          }

          L.polyline(pts, {
            color,
            weight: isWalk ? 3.5 : 5,
            opacity: isWalk ? 0.85 : 0.98,
            dashArray: isWalk ? '5 8' : undefined,
            lineCap: 'round',
            lineJoin: 'round',
          }).addTo(overlay)

          // Render ALL intermediate stops along the transit leg with tooltips & live progress state
          if (!isWalk) {
            const stopsList = leg.stopsList ?? []
            if (stopsList.length >= 2) {
              stopsList.forEach((st, sIdx) => {
                const isEndpoint = sIdx === 0 || sIdx === stopsList.length - 1
                const isPassed =
                  liveProgress.active && globalStopCursor < liveProgress.currentStopIndex
                const isAlertStop = liveProgress.active && globalStopCursor === alertStopIndex

                if (isEndpoint) {
                  L.marker([st.lat, st.lon], {
                    icon: makeDotIcon(
                      sIdx === 0 ? color : ring,
                      sIdx === 0 ? ring : color,
                      12,
                    ),
                    zIndexOffset: 240,
                  })
                    .bindTooltip(`${leg.line} · ${st.name}`, { direction: 'top', offset: [0, -6] })
                    .addTo(overlay)
                } else {
                  L.circleMarker([st.lat, st.lon], {
                    radius: isAlertStop ? 6 : 3.5,
                    color: isAlertStop ? '#f59e0b' : color,
                    weight: isAlertStop ? 2.5 : 1.8,
                    fillColor: isPassed ? '#94a3b8' : ring,
                    fillOpacity: isPassed ? 0.55 : 0.96,
                    opacity: isPassed ? 0.5 : 0.95,
                  })
                    .bindTooltip(
                      isAlertStop ? `🔔 1 durak kala · ${st.name}` : st.name,
                      { direction: 'top', offset: [0, -4] },
                    )
                    .addTo(overlay)
                }
                globalStopCursor++
              })
            } else {
              L.marker(pts[0], { icon: makeDotIcon(color, ring, 11) })
                .bindTooltip(leg.from, { direction: 'top', offset: [0, -6] })
                .addTo(overlay)
              L.marker(pts[pts.length - 1], { icon: makeDotIcon(ring, color, 11) })
                .bindTooltip(leg.to, { direction: 'top', offset: [0, -6] })
                .addTo(overlay)
            }
          }

          for (const p of pts) boundsPoints.push(p)
        }
      } else if (selectedTrip.path?.length >= 2) {
        const color = getMapStrokeColor(selectedTrip.mode)
        L.polyline(selectedTrip.path, {
          color,
          weight: 11,
          opacity: 0.16,
          lineCap: 'round',
        }).addTo(overlay)
        L.polyline(selectedTrip.path, {
          color: ring,
          weight: 8,
          opacity: 0.82,
          lineCap: 'round',
        }).addTo(overlay)
        L.polyline(selectedTrip.path, {
          color,
          weight: 5,
          opacity: 0.96,
          dashArray: selectedTrip.mode === 'foot' ? '5 8' : undefined,
          lineCap: 'round',
        }).addTo(overlay)
        for (const p of selectedTrip.path) boundsPoints.push(p)
      }
    }

    // Live GPS marker when tracking is active
    if (liveProgress.active && liveProgress.userPos) {
      L.marker(liveProgress.userPos, {
        icon: makePulseIcon('#2563eb', ring),
        zIndexOffset: 700,
      }).addTo(overlay)
    }

    if (from) {
      L.marker([from.lat, from.lon], {
        icon: makeDotIcon('#134d40', ring, 16),
        zIndexOffset: 500,
      })
        .bindTooltip(from.short || from.name, { direction: 'top', offset: [0, -8] })
        .addTo(overlay)
      boundsPoints.push([from.lat, from.lon])
    }

    if (to) {
      L.marker([to.lat, to.lon], {
        icon: makeDotIcon('#e1523d', ring, 16),
        zIndexOffset: 500,
      })
        .bindTooltip(to.short || to.name, { direction: 'top', offset: [0, -8] })
        .addTo(overlay)
      boundsPoints.push([to.lat, to.lon])
    }

    if (boundsPoints.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [52, 52], maxZoom: 15 })
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 13, { animate: true })
    }
  }, [from, to, selectedTrip, resolvedTheme, liveProgress])

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={containerRef} className="h-full w-full" aria-label="İstanbul haritası" />
      {pickBanner && (
        <div className="pointer-events-none absolute left-1/2 top-4 z-20 -translate-x-1/2 rounded-full border border-primary/30 bg-card/95 px-4 py-1.5 text-xs font-semibold text-foreground shadow-lg backdrop-blur-sm">
          {pickBanner}
        </div>
      )}
    </div>
  )
}
