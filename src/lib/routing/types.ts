export type TravelMode = 'transit' | 'car' | 'bike' | 'foot'

export type TransitVehicleKind =
  | 'SUBWAY'
  | 'RAIL'
  | 'TRAM'
  | 'BUS'
  | 'FERRY'
  | 'FUNICULAR'
  | 'WALK'
  | 'TRANSFER'

export interface Place {
  name: string
  short?: string
  subtitle?: string
  lat: number
  lon: number
  hub?: boolean
  source?: 'hub' | 'google' | 'here' | 'ibb' | 'photon' | 'transitous' | 'map' | 'gps'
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
  historicalKmh?: number
  path: [number, number][]
  legs?: JourneyLeg[]
  stops?: TransitStopLeg[]
  transfers?: number
  walk?: number
  wait?: number
  detail: string
  demandRank?: number | null
}

export interface RouteRequestPayload {
  from: { lat: number; lon: number; name?: string }
  to: { lat: number; lon: number; name?: string }
  start: number
  end: number
  lo?: number
  hi?: number | null
  modes?: TravelMode[]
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
  provider: {
    transit: 'google' | 'here' | 'ibb-gtfs' | 'transitous' | 'backbone' | 'none'
    road: 'google' | 'here' | 'osrm' | 'none'
    googleActive: boolean
    hereActive: boolean
    quotaExhausted: boolean
  }
  quota: ProviderStatus
}
