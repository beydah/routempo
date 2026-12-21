export type TravelMode = 'transit' | 'car' | 'bike' | 'foot'

export type TransitSubMode =
  | 'BUS'
  | 'METROBUS'
  | 'SUBWAY'
  | 'TRAM'
  | 'RAIL'
  | 'FERRY'
  | 'FUNICULAR'
  | 'MINIBUS'

export const ALL_TRANSIT_SUBMODES: readonly TransitSubMode[] = [
  'BUS',
  'METROBUS',
  'SUBWAY',
  'TRAM',
  'RAIL',
  'FERRY',
  'FUNICULAR',
  'MINIBUS',
] as const

export type TransitVehicleKind = TransitSubMode | 'WALK' | 'TRANSFER'

export type HillPreference = 'flat' | 'balanced' | 'fast'

export type SortMode = 'balanced' | 'fastest' | 'energy' | 'calm' | 'transfers' | 'walk'

export interface Place {
  name: string
  short?: string
  subtitle?: string
  lat: number
  lon: number
  hub?: boolean
  source?: 'hub' | 'google' | 'here' | 'ibb' | 'photon' | 'transitous' | 'map' | 'gps'
}

export interface IntermediateStop {
  name: string
  lat: number
  lon: number
}

export interface TransitStopLeg {
  mode: TransitVehicleKind
  line: string
  lineName?: string
  color?: string
  textColor?: string
  headsign?: string
  from: string
  to: string
  time: number
  arrival: number
  stopCount?: number
  realTime?: boolean
}

export interface JourneyLeg {
  mode: TransitVehicleKind
  line: string
  lineName?: string
  color?: string
  textColor?: string
  headsign?: string
  from: string
  to: string
  start: number
  end: number
  duration: number
  distanceMeters?: number
  stopCount?: number
  realTime?: boolean
  path?: [number, number][]
  stopsList?: IntermediateStop[]
}

export interface ElevationSummary {
  profile: number[] // sampled heights in meters (for mini sparkline)
  ascentMeters: number
  descentMeters: number
  maxGradePct: number
  hilliness: 'flat' | 'moderate' | 'steep'
}

export interface TripCandidate {
  id?: string
  mode: TravelMode
  depart: number
  arrive: number
  source: 'google' | 'here' | 'ibb-gtfs' | 'transitous' | 'backbone' | 'osrm'
  estimated?: boolean
  estimatedTraffic?: boolean
  realTime?: boolean
  distanceMeters?: number
  freeFlowMs?: number
  trafficFactor?: number
  trafficDelayMin?: number
  historicalKmh?: number
  path: [number, number][]
  legs?: JourneyLeg[]
  stops?: TransitStopLeg[]
  transfers?: number
  walk?: number
  wait?: number
  detail: string
  demandRank?: number | null
  crowdingScore?: number // 0..100 (higher = more crowded)
  energyScore?: number // 0..100 (higher = easier / less tiring)
  timeEnergyScore?: number // 0..100 composite (higher = better overall)
  elevation?: ElevationSummary
  routeTag?: string // e.g. 'flattest' | 'rail-hybrid' | 'direct'
}

export interface RouteRequestPayload {
  from: { lat: number; lon: number; name?: string }
  to: { lat: number; lon: number; name?: string }
  start: number
  end: number
  lo?: number
  hi?: number | null
  modes?: TravelMode[]
  transitModes?: TransitSubMode[]
  hillPreference?: HillPreference
  vehicles?: number | null
  walk?: number | null
  lang?: 'tr' | 'en'
}

export interface ProviderStatus {
  activeProvider: 'google' | 'here' | 'ibb-gtfs'
  googleConfigured: boolean
  hereConfigured: boolean
  ibbGtfsLoaded: boolean
  ibbStats?: { stops: number; routes: number; patterns: number }
  dailyLimit: number
  dailyUsed: number
  remaining: number
  hereDailyLimit: number
  hereDailyUsed: number
  hereRemaining: number
  dayKey: string
}

export interface RouteResponsePayload {
  matches: TripCandidate[]
  near: TripCandidate[]
  failed: TravelMode[]
  roadTrafficFactor?: number
  provider: {
    transit: 'google' | 'here' | 'ibb-gtfs' | 'transitous' | 'backbone' | 'none'
    road: 'google' | 'here' | 'osrm' | 'none'
    googleActive: boolean
    hereActive: boolean
    quotaExhausted: boolean
  }
  quota: ProviderStatus
}
