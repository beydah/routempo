'use client'

import * as React from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useTheme } from 'next-themes'
import { getMapStrokeColor } from '@/lib/routing/line-colors'
import type { Place, TripCandidate } from '@/lib/routing/types'

const ISTANBUL_CENTER: [number, number] = [41.028, 28.978]
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

interface IstanbulMapProps {
  from: Place | null
  to: Place | null
  selectedTrip: TripCandidate | null
  pickingTarget: 'from' | 'to' | null
  onMapPick: (lat: number, lon: number) => void
  pickBanner?: string | null
}

function makeDotIcon(color: string, ringColor: string, size = 14) {
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2.5px solid ${ringColor};box-shadow:0 2px 8px rgba(0,0,0,0.32);"></div>`,
  })
}

export function IstanbulMap({
  from,
  to,
  selectedTrip,
  pickingTarget,
  onMapPick,
  pickBanner,
}: IstanbulMapProps) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const mapRef = React.useRef<L.Map | null>(null)
  const tileRef = React.useRef<L.TileLayer | null>(null)
  const overlayRef = React.useRef<L.LayerGroup | null>(null)
  const onPickRef = React.useRef(onMapPick)
  const pickingRef = React.useRef(pickingTarget)
  const { resolvedTheme } = useTheme()

  onPickRef.current = onMapPick
  pickingRef.current = pickingTarget

  // Mount Leaflet map once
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
    const overlay = L.layerGroup().addTo(map)
    overlayRef.current = overlay
    mapRef.current = map

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (pickingRef.current) {
        onPickRef.current(e.latlng.lat, e.latlng.lng)
      }
    })

    return () => {
      map.remove()
      mapRef.current = null
      tileRef.current = null
      overlayRef.current = null
    }
  }, [])

  // Mount zero-key OpenStreetMap tile layer (styled softly for Light & Dark via CSS)
  React.useEffect(() => {
    const map = mapRef.current
    if (!map || tileRef.current) return
    tileRef.current = L.tileLayer(OSM_TILE_URL, {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map)
  }, [])

  // Update crosshair cursor while picking
  React.useEffect(() => {
    const el = containerRef.current
    if (!el) return
    el.style.cursor = pickingTarget ? 'crosshair' : ''
  }, [pickingTarget])

  // Render origin, destination, and multi-leg colored polylines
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

      if (legsWithPaths.length > 0) {
        for (const leg of legsWithPaths) {
          const pts = leg.path!
          const isWalk = leg.mode === 'WALK' || leg.mode === 'TRANSFER'
          const color = getMapStrokeColor(leg.mode, leg.line, leg.color)

          if (!isWalk) {
            // Subtle outer casing so colored lines pop clearly on both Positron and Dark Matter
            L.polyline(pts, {
              color: ring,
              weight: 8,
              opacity: 0.78,
              lineCap: 'round',
              lineJoin: 'round',
            }).addTo(overlay)
          }

          L.polyline(pts, {
            color,
            weight: isWalk ? 3.5 : 5,
            opacity: isWalk ? 0.85 : 0.96,
            dashArray: isWalk ? '5 8' : undefined,
            lineCap: 'round',
            lineJoin: 'round',
          }).addTo(overlay)

          // Boarding & alighting stop dots for transit legs
          if (!isWalk) {
            const startPt = pts[0]
            const endPt = pts[pts.length - 1]
            L.marker(startPt, { icon: makeDotIcon(color, ring, 11) })
              .bindTooltip(leg.from, { direction: 'top', offset: [0, -6] })
              .addTo(overlay)
            L.marker(endPt, { icon: makeDotIcon(ring, color, 11) })
              .bindTooltip(leg.to, { direction: 'top', offset: [0, -6] })
              .addTo(overlay)
          }

          for (const p of pts) boundsPoints.push(p)
        }
      } else if (selectedTrip.path?.length >= 2) {
        const color = getMapStrokeColor(selectedTrip.mode)
        L.polyline(selectedTrip.path, {
          color: ring,
          weight: 8,
          opacity: 0.75,
          lineCap: 'round',
        }).addTo(overlay)
        L.polyline(selectedTrip.path, {
          color,
          weight: 5,
          opacity: 0.95,
          dashArray: selectedTrip.mode === 'foot' ? '5 8' : undefined,
          lineCap: 'round',
        }).addTo(overlay)
        for (const p of selectedTrip.path) boundsPoints.push(p)
      }
    }

    if (from) {
      L.marker([from.lat, from.lon], { icon: makeDotIcon('#134d40', ring, 16), zIndexOffset: 500 })
        .bindTooltip(from.short || from.name, { direction: 'top', offset: [0, -8] })
        .addTo(overlay)
      boundsPoints.push([from.lat, from.lon])
    }

    if (to) {
      L.marker([to.lat, to.lon], { icon: makeDotIcon('#e1523d', ring, 16), zIndexOffset: 500 })
        .bindTooltip(to.short || to.name, { direction: 'top', offset: [0, -8] })
        .addTo(overlay)
      boundsPoints.push([to.lat, to.lon])
    }

    if (boundsPoints.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [48, 48], maxZoom: 15 })
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 13, { animate: true })
    }
  }, [from, to, selectedTrip, resolvedTheme])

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
