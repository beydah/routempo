import data from './history-data.js'

// Descriptive context only, never a live, route-specific or predictive ETA.
// Derived from https://data.ibb.gov.tr/dataset/hourly-traffic-density-data-set
// Istanbul Metropolitan Municipality Open Data License https://data.ibb.gov.tr/license
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul', weekday:'short', hour:'2-digit', hourCycle:'h23'
})
export function historicalSpeed(epochMillis) {
  if (!Number.isFinite(epochMillis) || Math.abs(epochMillis)>8.64e15) throw new RangeError('Invalid timestamp')
  const parts=Object.fromEntries(clock.formatToParts(epochMillis).map(p=>[p.type,p.value]))
  const hour=Number(parts.hour)
  const weekend=parts.weekday==='Sat'||parts.weekday==='Sun'
  const [kmh,samples]=data[hour+(weekend?24:0)]
  return {kmh,samples,hour,weekend}
}
