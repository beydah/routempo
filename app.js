import {demand} from './demand.js'
import {historicalSpeed} from './history.js'
import {search,road} from './road.js'
import {transit} from './transit.js'
import {optimize} from './engine.js'
const $=id=>document.getElementById(id)
const en=location.search.includes('lang=en'), t=(tr,eng)=>en?eng:tr
const node=(tag,parent,text)=>{const n=document.createElement(tag);n.textContent=text;parent.append(n);return n}
if(en){document.documentElement.lang='en';document.querySelectorAll('[data-en]').forEach(n=>n.textContent=n.dataset.en);$('lang').textContent='TR'}
$('lang').onclick=()=>location.search=en?'':'lang=en'
const modes={transit:t('Toplu taşıma','Transit'),car:t('Otomobil','Car'),foot:t('Yürüyüş','Walking'),bike:t('Bisiklet','Bicycle')}
const keys=Object.keys(modes)
function storage(key,value){
 try{if(value!==undefined)localStorage.setItem('nzc.'+key,JSON.stringify(value));return JSON.parse(localStorage.getItem('nzc.'+key))}catch{return null}
}
const params=new URLSearchParams(location.hash.slice(1))
const saved=storage('prefs')
const prefs=params.has('from')?{...Object.fromEntries(params),modes:keys.filter(k=>params.get('via')?.split(',').includes(k))}:saved
for(const id of ['lo','hi','walk','changes'])$(id).value=prefs?.[id]||''
for(const mode of keys){
 const label=node('label',$('modes'),'')
 const input=node('input',label,'')
 input.type='checkbox';input.id=mode;input.checked=(prefs?.modes||['transit','car']).includes(mode)
 label.append(modes[mode])
}
const local=ms=>new Date(ms+10800000).toISOString(),clock=ms=>local(ms).slice(11,16),day=ms=>local(ms).slice(0,10)
const minute=60000, now=Date.now()
$('date').min=day(now)
$('start').value=prefs?.start||'07:00';$('end').value=prefs?.end||'09:00'
$('date').value=day(now+($('start').value<=clock(now)?86400000:0))
function zone(){$('zone').textContent='İstanbul · UTC+3'+($('end').value<$('start').value?t(' · Bitiş ertesi gün',' · Ends next day'):'')}
zone()
const map=L.map('map',{scrollWheelZoom:false}).setView([41.025,29.025],11)
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map)
const markers=L.layerGroup().addTo(map), lines=L.layerGroup().addTo(map)
const points={}, lookups={}
let active, picking, focus='a'
const msg=text=>$('status').textContent=text
const idle=()=>{$('go').textContent=t('Rotaları karşılaştır →','Compare routes →');active=null}
function reset(){active?.abort();idle();lines.clearLayers();$('results').replaceChildren();msg('');zone()}
function draw(){
 markers.clearLayers()
 for(const id of ['a','b']){
  const p=points[id]
  if(p)L.circleMarker(p,{radius:8,weight:3,color:'white',fillColor:id==='a'?'#126344':'#d85827',fillOpacity:1}).bindTooltip(node('span',document.createDocumentFragment(),p.name)).addTo(markers)
 }
}
function choose(id,p){
 clearNote()
 reset();lookups[id]?.abort();points[id]=p;$(id).value=p?.name||'';$(id+'list').replaceChildren();draw()
 if(points.a&&points.b)map.fitBounds([points.a,points.b],{padding:[32,32],maxZoom:16})
 else if(p)map.setView(p,15)
 focus=id==='a'?'b':'a'
}
const cap=(kind,limit)=>{
 const d=day(Date.now()),key=kind+d.slice(0,7),old=storage(key)||{}
 const count=old.date===d?old.count:0
 if(count>=limit||old.month>=limit*15)throw Error('quota')
 if(!storage(key,{count:count+1,month:(old.month||0)+1,date:d}))throw Error('quota')
}
const quota=t('Tarayıcı kullanım sınırı doldu veya yerel depolama kapalı.','Browser usage limit reached or local storage disabled.')
async function find(id){
 const box=$(id+'list'), q=$(id).value.trim()
 if(/^\d{2}\.\d+,\s*\d{2}\.\d+$/.test(q)){
  const [lat,lon]=q.split(',').map(Number)
  if(lat>=40.75&&lat<=41.62&&lon>=27.95&&lon<=29.98){pin(id,lat,lon);return}
 }
 if(q.length<2){$(id).focus();return}
 lookups[id]?.abort()
 const req=lookups[id]=new AbortController()
 box.textContent=t('Aranıyor…','Searching…')
 try{
  cap('search',60)
  const places=await search(q,req.signal)
  if(req.signal.aborted)return
  box.replaceChildren()
  for(const p of places)node('button',box,p.name).onclick=()=>choose(id,p)
  if(!places.length)box.textContent=t('Sonuç yok. Haritadan seçebilirsin.','No match. Try picking on the map.')
 }catch(e){if(!req.signal.aborted)box.textContent=e.message==='quota'?quota:t('Arama başarısız. Haritadan seç.','Search failed. Pick on map.')}
}
for(const id of ['a','b']){
 const btn=document.querySelector('[data-search='+id+']')
 btn.ariaLabel=t('Ara','Search')+' · '+$(id).labels[0].textContent
 btn.onclick=()=>find(id)
 $(id).onfocus=()=>focus=id
 $(id).oninput=()=>{reset();lookups[id]?.abort();delete points[id];draw();$(id+'list').replaceChildren()}
 $(id).onkeydown=e=>{if(e.key==='Enter')find(id);if(e.key==='Escape')$(id+'list').replaceChildren()}
}
document.addEventListener('click',e=>{for(const id of ['a','b'])if(!$(id).parentElement.contains(e.target)){lookups[id]?.abort();$(id+'list').replaceChildren()}})
$('swap').ariaLabel=t('Yönü ters çevir','Reverse trip')
$('swap').onclick=()=>{const {a,b}=points;choose('a',b);choose('b',a)}
function pin(id,lat,lon){choose(id,{lat,lon,name:lat.toFixed(5)+', '+lon.toFixed(5)})}
$('geo').onclick=()=>navigator.geolocation.getCurrentPosition(({coords})=>pin('a',coords.latitude,coords.longitude),()=>msg(t('Konum alınamadı.','Location unavailable.')),{timeout:10000})
$('pin').onclick=()=>{
 picking=picking?null:focus
 $('pin').textContent=picking?t('İptal','Cancel'):t('Haritadan seç','Pick on map')
 $('map').style.cursor=picking?'crosshair':''
 if(picking){$('map').scrollIntoView();L.popup().setLatLng(map.getCenter()).setContent(t('Haritaya dokun','Tap map')+' · '+$(picking).labels[0].textContent).openOn(map)}
 else map.closePopup()
}
map.on('click',e=>{if(picking){pin(picking,e.latlng.lat,e.latlng.lng);$('pin').click()}})
document.querySelectorAll('input:not(#a):not(#b)').forEach(el=>el.onchange=reset)
const config=['start','end','lo','hi','changes','walk']
function busyness(parent,line,time){
 const rank=demand(line,time)
 if(rank==null)return
 const n=node('small',parent,line+' · '+t('Hat içi talep sırası ','Relative line demand ')+rank+'/100 · '+t('1–18 Ekim 2024, doluluk değil. ','Oct 1–18 2024, not occupancy. '))
 node('a',n,'İBB').href='https://data.ibb.gov.tr/dataset/hourly-public-transport-data-set'
 node('a',n,t(' · Lisans',' · License')).href='https://data.ibb.gov.tr/license'
}
const curated=$('note')
function clearNote(){curated.hidden=true;curated.replaceChildren()}
document.querySelectorAll('input').forEach(n=>n.addEventListener('input',clearNote))
for(const id of ['swap','geo','pin'])$(id).addEventListener('click',clearNote)
$('now').onclick=()=>{
 clearNote()
 const next=(Math.ceil(Date.now()/minute)+1)*minute
 $('date').value=day(next);$('start').value=clock(next);$('end').value=clock(next+60*minute)
 $('lo').value='';$('hi').value='';reset()
}
$('bookmark').onclick=async()=>{
 if(!points.a||!points.b)return msg(t('İki nokta seç.','Choose two points.'))
 if(!confirm(t('Bağlantı seçilen koordinatları ve saatleri içerir. Yalnız güvendiğin kişilerle paylaş.','This link contains coordinates and times. Only share it with people you trust.')))return
 const pair=p=>p.lat.toFixed(6)+','+p.lon.toFixed(6)
 const hash=new URLSearchParams({from:pair(points.a),to:pair(points.b),via:keys.filter(k=>$(k).checked).join(',')})
 for(const id of config)hash.set(id,$(id).value)
 try{await navigator.clipboard.writeText(location.href.split('#')[0]+'#'+hash);msg(t('Kopyalandı.','Copied.'))}
 catch{msg(t('Kopyalanamadı.','Copy failed.'))}
}
for(const [id,k] of [['a','from'],['b','to']]){
 const [lat,lon]=(params.get(k)||'').split(',').map(Number)
 if(lat>=40.75&&lat<=41.62&&lon>=27.95&&lon<=29.98)pin(id,lat,lon)
}
if(points.a&&points.b&&params.get('day')===$('date').value&&params.has('note')){
 curated.hidden=false
 node('b',curated,t('Bağlantıdaki kişisel not · Canlı değil','Shared trip note · Not live'))
 node('p',curated,params.get('note').slice(0,360))
 for(const item of (params.get('legs')||'').split(',').slice(0,3)){
  const [line,at]=item.split('@')
  if(/^\d{2}:\d{2}$/.test(at))busyness(curated,line,Date.parse(params.get('day')+'T'+at+':00+03:00'))
 }
 navigate(curated,'transit')
}
const min=ms=>Math.round(ms/minute)+t(' dk',' min'),duration=r=>r.arrive-r.depart
function navigate(parent,mode){
 const coord=p=>p.lat+','+p.lon
 const params=new URLSearchParams({api:1,origin:coord(points.a),destination:coord(points.b),travelmode:({car:'driving',bike:'bicycling',foot:'walking',transit:'transit'})[mode]})
 const link=node('a',parent,modes[mode]+' · Google Maps ↗')
 link.className='nav';link.target='_blank';link.rel='noopener noreferrer';link.href='https://www.google.com/maps/dir/?'+params
}
function render(rows,start,missing){
 const root=$('results');root.replaceChildren()
 const primary=rows.filter(r=>r.mode==='transit')
 const best=optimize(primary.length?primary:rows,start),base=best.baseline
 if(primary.length)node('small',root,t('Toplu taşıma öncelikli · Diğer türler grafikte','Transit first · Other modes in chart'))
 if(rows.length&&!base)node('small',root,t('İlk çıkış sınırları karşılamıyor.','No matching baseline.'))
 const labels={balanced:t('Dengeli','Balanced'),earliest:t('En erken varış','First arrival'),shortest:t('En kısa süre','Shortest trip'),baseline:t('İlk çıkış','Baseline')}
 const picks=new Map()
 for(const [key,label] of Object.entries(labels)){
  const r=best[key]
  if(r)picks.set(r,[...picks.get(r)||[],label])
 }
 if(rows.length){
  node('small',root,t('Tarama','Checked')+' '+clock(Date.now())+' · '+t('Örneklenen rotalar için tahmin.','Estimates for sampled routes.'))
  const actions=[],detail=node('section',root,'')
  function select(r){
   actions.forEach(([b,x])=>b.setAttribute('aria-pressed',String(r===x)))
   lines.clearLayers()
   for(const alt of picks.keys())if(alt!==r)L.polyline(alt.path,{color:'#526b83',weight:4,opacity:.55}).addTo(lines)
   const path=L.polyline(r.path,{color:'#11644e',weight:6}).addTo(lines)
   map.fitBounds(path.getBounds(),{padding:[24,24]})
   detail.replaceChildren()
   node('b',detail,r.detail||modes[r.mode])
   if(r.stops)for(const l of r.stops){
    node('p',detail,clock(l.time)+' · '+l.line+' · '+l.from+' → '+l.to)
    busyness(detail,l.line,l.time)
   }
   if(r.mode==='transit')node('small',detail,t('Durak doluluğu bilinmiyor.','Stop crowding unknown.'))
   if(r.mode==='transit')node('p',detail,r.transfers+t(' aktarma',' transfers')+' · '+r.walk+t(' dk yürüyüş',' min walking')+' · '+r.wait+t(' dk bekleme',' min waiting'))
   else node('p',detail,r.km.toFixed(1)+' km · '+t('Trafiksiz tahmin. Vapur beklemesi hariç.','No traffic model. Ferry waits excluded.'))
   node('small',detail,t('İlk çıkıştan varışa ','Elapsed from earliest ')+min(r.arrive-start))
   if(['transit','car'].includes(r.mode)){
    const h=historicalSpeed(r.depart)
    const box=node('small',detail,t('İBB · 12 bölge, Şub 2024–Oca 2025 · ','İBB · 12 cells, Feb 2024–Jan 2025 · ')+h.hour+':00 · '+h.kmh+' km/h · '+t('Tarihsel örnek, rotaya özel değil. ','Historical sample, not route-specific. '))
    node('a',box,t('Veri','Data')).href='https://data.ibb.gov.tr/dataset/hourly-traffic-density-data-set'
    node('a',box,t(' · Lisans',' · License')).href='https://data.ibb.gov.tr/license'
   }
   navigate(detail,r.mode)
   node('small',detail,t('Google Maps rotayı yeniden hesaplar. Kalkış saatini orada seç.','Google Maps recalculates. Set departure there.'))
   node('button',detail,t('Haritada göster','View map')).onclick=()=>$('map').scrollIntoView()
  }
  for(const [r,tags] of picks){
   const b=node('button',root,'')
   node('em',b,tags.join(' · '))
   node('strong',b,clock(r.depart)+' → '+clock(r.arrive)+(day(r.arrive)!==day(start)?' (+1)':'')+' · '+min(duration(r)))
   node('span',b,modes[r.mode]+(r.detail?' · '+r.detail:''))
   if(base&&base!==r){
    const delta=n=>(n>0?'+':'')+min(n)
    node('small',b,t('İlk çıkışa göre','vs baseline')+' · '+t('Çıkış ','Depart ')+delta(r.depart-start)+' · '+t('Varış ','Arrival ')+delta(r.arrive-base.arrive)+' · '+t('Süre ','Duration ')+delta(duration(r)-duration(base)))
   }
   if(r.initialWait)node('small',b,t('İlk bekleme dahil ','Includes initial wait ')+r.initialWait+t(' dk',' min'))
   actions.push([b,r]);b.onclick=()=>select(r)
  }
  root.append(detail)
  node('b',root,t('Çıkış saati ve yol süresi','Departure and duration'))
  const chart=node('div',root,'');chart.className='chart'
  const max=Math.max(...rows.map(duration))
  for(const r of [...rows].sort((a,b)=>a.depart-b.depart)){
   const b=node('button',chart,modes[r.mode].slice(0,3)+' '+clock(r.depart));node('div',b,min(duration(r)))
   b.style.height=(45+45*duration(r)/max)+'px';b.title=modes[r.mode];b.ariaLabel=modes[r.mode]+' '+b.textContent
   b.onclick=()=>select(r);actions.push([b,r])
  }
  select(best.balanced)
 }
 for(const m of missing){
   if(m==='transit')node('p',root,t('Tarife kapsamı eksik olabilir. Google Maps’te varış saatini seçip doğrula.','Schedules may be missing. Check arrival time in Google Maps.'))
   navigate(root,m)
 }
}
$('go').onclick=async()=>{
 if(active){reset();return}
 reset()
 for(const id of ['a','b'])if(!points[id]){msg(t('Adres ara ve listeden seç.','Search and select a result.'));$(id).focus();return}
 const start=Date.parse($('date').value+'T'+$('start').value+':00+03:00')
 let end=Date.parse($('date').value+'T'+$('end').value+':00+03:00')
 if(end<start)end+=86400000
 const selected=keys.filter(k=>$(k).checked)
 if(!selected.length||!Number.isFinite(start+end)||start<Date.now()||end-start>6*3600000||!$('changes').reportValidity()||!$('walk').reportValidity()){msg(t('Ulaşım seç ve gelecekte en fazla 6 saatlik aralık gir.','Select a mode and a future window up to 6 hours.'));return}
 if(!navigator.onLine){msg(t('İnternet bağlantısı yok.','Offline.'));return}
 const bound=id=>{let ms=Date.parse($('date').value+'T'+$(id).value+':00+03:00');if(ms<start && clock(start)>'17:00' && $(id).value<'12:00')ms+=86400000;return ms}
 const lo=bound('lo')||start,hi=bound('hi')||Infinity
 if(hi<lo){msg(t('Varış aralığını kontrol et.','Check arrival times.'));return}
 storage('prefs',{lo:$('lo').value,hi:$('hi').value,walk:$('walk').value,changes:$('changes').value,start:$('start').value,end:$('end').value,modes:selected})
 const ctrl=active=new AbortController()
 $('go').textContent=t('İptal et','Cancel')
 const rows=[],missing=[],warnings=[]
 let done=0
 const progress=()=>msg(t('Rotalar kontrol ediliyor ','Checking routes ')+done+'/'+selected.length)
 progress()
 await Promise.all(selected.map(async mode=>{
  try{
   cap(mode,20)
   const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(20000)])
   const options=mode==='transit'?await transit(points.a,points.b,start,end,signal):await road(points.a,points.b,start,mode,signal)
   const valid=options.flatMap(r=>{
    if(mode==='transit' && (($('changes').value && r.stops.length>+$('changes').value)||($('walk').value && r.walk>+$('walk').value)))return []
    if(mode!=='transit' && r.arrive<lo){
     const depart=lo-duration(r)
     if(depart<=end)return [{...r,depart,arrive:lo}]
    }
    return r.arrive>=lo && r.arrive<=hi?[r]:[]
   })
   if(!valid.length)throw Error('empty')
   rows.push(...valid)
  }catch(e){
   missing.push(mode)
   warnings.push(modes[mode]+' · '+(e.message==='quota'||e.message.includes('429')?quota:e.message==='empty'?t('Bu sağlayıcıda eşleşme yok.','No matching route from this provider.'):t('Servise ulaşılamadı.','Provider unavailable.')))
  }
  if(active===ctrl){done++;progress();render(rows,start,missing)}
 }))
 if(active!==ctrl)return
 idle();msg(warnings.join(' '))
 if(innerWidth<=860)$('status').scrollIntoView({block:'start'})
}
