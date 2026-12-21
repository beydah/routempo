import { istanbulDay } from './time'
import type { ProviderStatus } from './types'

interface CacheEntry<T> {
  value: T
  expiresAt: number
}

const DEFAULT_GOOGLE_DAILY_LIMIT = 250 // <= 7,500/mo inside Google 10k free tier
const DEFAULT_HERE_DAILY_LIMIT = 800 // <= 800/day inside HERE Limited Plan 1,000/day free (no credit card!)

interface QuotaState {
  dayKey: string
  googleUsed: number
  hereUsed: number
  routeCache: Map<string, CacheEntry<unknown>>
  placeCache: Map<string, CacheEntry<unknown>>
}

const globalForQuota = globalThis as unknown as { __routempoQuota?: QuotaState }

function getState(): QuotaState {
  const today = istanbulDay(Date.now())
  if (!globalForQuota.__routempoQuota) {
    globalForQuota.__routempoQuota = {
      dayKey: today,
      googleUsed: 0,
      hereUsed: 0,
      routeCache: new Map(),
      placeCache: new Map(),
    }
  }
  if (globalForQuota.__routempoQuota.dayKey !== today) {
    globalForQuota.__routempoQuota.dayKey = today
    globalForQuota.__routempoQuota.googleUsed = 0
    globalForQuota.__routempoQuota.hereUsed = 0
  }
  return globalForQuota.__routempoQuota
}

export function getGoogleApiKey(): string | null {
  const key = process.env.GOOGLE_MAPS_API_KEY?.trim()
  return key && key.length >= 16 ? key : null
}

export function getHereApiKey(): string | null {
  const key = process.env.HERE_API_KEY?.trim()
  return key && key.length >= 16 ? key : null
}

export function getDailyLimit(): number {
  const raw = Number(process.env.ROUTEMPO_DAILY_GOOGLE_LIMIT)
  if (Number.isFinite(raw) && raw >= 0 && raw <= 5000) return Math.floor(raw)
  return DEFAULT_GOOGLE_DAILY_LIMIT
}

export function getHereDailyLimit(): number {
  const raw = Number(process.env.ROUTEMPO_DAILY_HERE_LIMIT)
  if (Number.isFinite(raw) && raw >= 0 && raw <= 5000) return Math.floor(raw)
  return DEFAULT_HERE_DAILY_LIMIT
}

export function getProviderStatus(ibbStats?: { stops: number; routes: number; patterns: number }): ProviderStatus {
  const state = getState()
  const gLimit = getDailyLimit()
  const hLimit = getHereDailyLimit()
  const googleConfigured = Boolean(getGoogleApiKey())
  const hereConfigured = Boolean(getHereApiKey())
  const activeProvider = googleConfigured ? 'google' : hereConfigured ? 'here' : 'ibb-gtfs'

  return {
    activeProvider,
    googleConfigured,
    hereConfigured,
    ibbGtfsLoaded: Boolean(ibbStats && ibbStats.stops > 0),
    ibbStats,
    dailyLimit: gLimit,
    dailyUsed: state.googleUsed,
    remaining: Math.max(0, gLimit - state.googleUsed),
    hereDailyLimit: hLimit,
    hereDailyUsed: state.hereUsed,
    hereRemaining: Math.max(0, hLimit - state.hereUsed),
    dayKey: state.dayKey,
  }
}

export function consumeGoogleBudget(count = 1): boolean {
  if (!getGoogleApiKey()) return false
  const state = getState()
  const limit = getDailyLimit()
  if (state.googleUsed + count > limit) return false
  state.googleUsed += count
  return true
}

export function consumeHereBudget(count = 1): boolean {
  if (!getHereApiKey()) return false
  const state = getState()
  const limit = getHereDailyLimit()
  if (state.hereUsed + count > limit) return false
  state.hereUsed += count
  return true
}

export function resetQuotaForTest(): void {
  const state = getState()
  state.googleUsed = 0
  state.hereUsed = 0
  state.routeCache.clear()
  state.placeCache.clear()
}

function pruneMap<T>(map: Map<string, CacheEntry<T>>, maxEntries = 250): void {
  const now = Date.now()
  for (const [k, v] of map.entries()) {
    if (v.expiresAt <= now) map.delete(k)
  }
  while (map.size > maxEntries) {
    const first = map.keys().next().value
    if (first === undefined) break
    map.delete(first)
  }
}

export function getCachedRoute<T>(key: string): T | null {
  const state = getState()
  const entry = state.routeCache.get(key)
  if (!entry) return null
  if (entry.expiresAt <= Date.now()) {
    state.routeCache.delete(key)
    return null
  }
  return entry.value as T
}

export function setCachedRoute<T>(key: string, value: T, ttlMs = 5 * 60_000): void {
  const state = getState()
  pruneMap(state.routeCache, 200)
  state.routeCache.set(key, { value, expiresAt: Date.now() + ttlMs })
}

export function getCachedPlaces<T>(key: string): T | null {
  const state = getState()
  const entry = state.placeCache.get(key)
  if (!entry) return null
  if (entry.expiresAt <= Date.now()) {
    state.placeCache.delete(key)
    return null
  }
  return entry.value as T
}

export function setCachedPlaces<T>(key: string, value: T, ttlMs = 10 * 60_000): void {
  const state = getState()
  pruneMap(state.placeCache, 300)
  state.placeCache.set(key, { value, expiresAt: Date.now() + ttlMs })
}
