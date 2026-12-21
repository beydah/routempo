import type { TransitVehicleKind } from './types'

export interface LineVisual {
  bg: string
  fg: string
  kind: TransitVehicleKind
  shortLabel: string
}

const KNOWN_LINES: Record<string, { bg: string; fg: string; kind: TransitVehicleKind }> = {
  M1: { bg: '#e11d2e', fg: '#ffffff', kind: 'SUBWAY' },
  M1A: { bg: '#e11d2e', fg: '#ffffff', kind: 'SUBWAY' },
  M1B: { bg: '#e11d2e', fg: '#ffffff', kind: 'SUBWAY' },
  M2: { bg: '#009b4c', fg: '#ffffff', kind: 'SUBWAY' },
  M2A: { bg: '#009b4c', fg: '#ffffff', kind: 'SUBWAY' },
  M3: { bg: '#009ad9', fg: '#ffffff', kind: 'SUBWAY' },
  M3A: { bg: '#009ad9', fg: '#ffffff', kind: 'SUBWAY' },
  M4: { bg: '#e4007c', fg: '#ffffff', kind: 'SUBWAY' },
  M5: { bg: '#682c88', fg: '#ffffff', kind: 'SUBWAY' },
  M6: { bg: '#b6905c', fg: '#ffffff', kind: 'SUBWAY' },
  M7: { bg: '#f188b4', fg: '#18181b', kind: 'SUBWAY' },
  M8: { bg: '#3e6db5', fg: '#ffffff', kind: 'SUBWAY' },
  M9: { bg: '#f5b800', fg: '#18181b', kind: 'SUBWAY' },
  M11: { bg: '#9b59b6', fg: '#ffffff', kind: 'SUBWAY' },
  MARMARAY: { bg: '#0b4f8c', fg: '#ffffff', kind: 'RAIL' },
  B1: { bg: '#0b4f8c', fg: '#ffffff', kind: 'RAIL' },
  T1: { bg: '#004b93', fg: '#ffffff', kind: 'TRAM' },
  T3: { bg: '#995c32', fg: '#ffffff', kind: 'TRAM' },
  T4: { bg: '#ee7203', fg: '#ffffff', kind: 'TRAM' },
  T5: { bg: '#7d4199', fg: '#ffffff', kind: 'TRAM' },
  F1: { bg: '#7c6b53', fg: '#ffffff', kind: 'FUNICULAR' },
  F2: { bg: '#7c6b53', fg: '#ffffff', kind: 'FUNICULAR' },
  F3: { bg: '#7c6b53', fg: '#ffffff', kind: 'FUNICULAR' },
  F4: { bg: '#6b7280', fg: '#ffffff', kind: 'FUNICULAR' },
  TF1: { bg: '#0d9488', fg: '#ffffff', kind: 'FUNICULAR' },
  TF2: { bg: '#0d9488', fg: '#ffffff', kind: 'FUNICULAR' },
}

function contrastText(hex: string): string {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return '#ffffff'
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  const yiq = (r * 299 + g * 587 + b * 114) / 1000
  return yiq >= 158 ? '#111827' : '#ffffff'
}

export function getLineVisual(
  line: string,
  mode?: TransitVehicleKind,
  customColor?: string,
  customTextColor?: string,
): LineVisual {
  const raw = (line || '').trim()
  const key = raw.toUpperCase()
  const compactLabel = raw
    .replace(/^Vapur\s+/i, '')
    .replace(/^Metrob[üu]s\s+/i, '34 ')
    .trim()

  if (customColor && /^#[0-9a-fA-F]{6}$/.test(customColor)) {
    return {
      bg: customColor,
      fg:
        customTextColor && /^#[0-9a-fA-F]{6}$/.test(customTextColor)
          ? customTextColor
          : contrastText(customColor),
      kind: mode ?? 'BUS',
      shortLabel: compactLabel || raw,
    }
  }

  if (KNOWN_LINES[key]) {
    return { ...KNOWN_LINES[key], shortLabel: compactLabel || raw }
  }
  if (mode === 'METROBUS' || /METROB[ÜU]S|^34(A|AS|BZ|C|G|T|Z)?$/.test(key)) {
    return {
      bg: '#d97706',
      fg: '#ffffff',
      kind: 'METROBUS',
      shortLabel: raw.startsWith('34') ? raw : 'Metrobüs',
    }
  }
  if (mode === 'MINIBUS') {
    return {
      bg: '#0ea5e9',
      fg: '#ffffff',
      kind: 'MINIBUS',
      shortLabel: compactLabel || raw,
    }
  }
  if (mode === 'FERRY' || /VAPUR|IDO|ŞEHİR HATLARI|TURYOL|DENTUR/.test(key)) {
    return { bg: '#0284c7', fg: '#ffffff', kind: 'FERRY', shortLabel: compactLabel || 'Vapur' }
  }
  if (mode === 'SUBWAY') {
    return { bg: '#059669', fg: '#ffffff', kind: 'SUBWAY', shortLabel: compactLabel || raw }
  }
  if (mode === 'RAIL') {
    return { bg: '#0b4f8c', fg: '#ffffff', kind: 'RAIL', shortLabel: compactLabel || raw }
  }
  if (mode === 'TRAM' || mode === 'FUNICULAR') {
    return { bg: '#0f766e', fg: '#ffffff', kind: mode, shortLabel: compactLabel || raw }
  }
  if (mode === 'WALK' || mode === 'TRANSFER') {
    return { bg: '#64748b', fg: '#ffffff', kind: mode, shortLabel: '' }
  }
  return { bg: '#eab308', fg: '#18181b', kind: 'BUS', shortLabel: compactLabel || raw }
}

export function getMapStrokeColor(mode: string, line?: string, customColor?: string): string {
  if (mode === 'WALK' || mode === 'TRANSFER' || mode === 'foot') return '#64748b'
  if (mode === 'car') return '#0f766e'
  if (mode === 'bike') return '#2563eb'
  return getLineVisual(line || '', mode as TransitVehicleKind, customColor).bg
}
