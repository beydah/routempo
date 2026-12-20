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
  source?: 'hub' | 'google' | 'photon' | 'transitous' | 'map' | 'gps'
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
  source: 'google' | 'transitous' | 'backbone' | 'osrm'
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
  googleConfigured: boolean
  dailyLimit: number
  dailyUsed: number
  remaining: number
  dayKey: string
}

export interface RouteResponsePayload {
  matches: TripCandidate[]
  near: TripCandidate[]
  failed: TravelMode[]
  provider: {
    transit: 'google' | 'transitous' | 'backbone' | 'none'
    road: 'google' | 'osrm' | 'none'
    googleActive: boolean
    quotaExhausted: boolean
  }
  quota: ProviderStatus
}
