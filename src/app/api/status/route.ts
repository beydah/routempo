import { NextResponse } from 'next/server'
import { getGtfsStats } from '@/lib/routing/istanbul-gtfs'
import { getProviderStatus } from '@/lib/routing/quota'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json(getProviderStatus(getGtfsStats()))
}
