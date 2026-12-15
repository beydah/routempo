import profiles from './demand-data.js'
// IBB hourly validations, October 2024. Relative rank within this line only.
// https://data.ibb.gov.tr/dataset/hourly-public-transport-data-set
// https://data.ibb.gov.tr/license
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Istanbul',hourCycle:'h23',hour:'2-digit',weekday:'short'})
export function demand(line,epochMs){
  if(typeof line!=='string'||!Number.isFinite(epochMs)||Math.abs(epochMs)>8.64e15)return null
  const key=line.trim().toUpperCase()
  if(!Object.hasOwn(profiles,key))return null
  const fields=Object.fromEntries(clock.formatToParts(epochMs).map(p=>[p.type,p.value]))
  if(['Sat','Sun'].includes(fields.weekday))return null
  return profiles[key][Number(fields.hour)]??null
}
