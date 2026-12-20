import {getHub,planBackbone,PRESETS,searchHubs} from './backbone.js'
import {connections} from './connections.js'
import {demand} from './demand.js'
import {expandRoadWindow,historicalSpeed} from './history.js'
import {search,road} from './road.js'
import {transit} from './transit.js'
import {clock,day,minute,windowFor} from './time.js'
import {optimize,filterTrips} from './engine.js'
const $=id=>document.getElementById(id)
let en=new URLSearchParams(location.search).get('lang')==='en'
const t=(tr,eng)=>en?eng:tr
const node=(tag,parent,text)=>{const n=document.createElement(tag);n.textContent=text;parent.append(n);return n}
const modeNames=()=>({transit:t('Toplu taşıma','Transit'),car:t('Otomobil','Car'),foot:t('Yürüyüş','Walking'),bike:t('Bisiklet','Bicycle')} )
let modes=modeNames()
const keys=Object.keys(modes)
function storage(key,value){
 try{if(value!==undefined)localStorage.setItem('nzc.'+key,JSON.stringify(value));return JSON.parse(localStorage.getItem('nzc.'+key))}catch{return null}
}
const params=new URLSearchParams(location.hash.slice(1))
const config=['start','end','lo','hi','changes','walk']
const selected=()=>keys.filter(k=>$(k).checked)
const values=()=>Object.fromEntries([...config,'date'].map(id=>[id,$(id).value]))
const icons={
transit:'M5 18V6Q5 3 12 3T19 6V18Z M5 12H19 M7 18L5 21 M17 18L19 21 M9 15h.1 M15 15h.1',
car:'M3 18V11L6 5H18L21 11V18H3 M4 11H20 M6 18V20 M18 18V20 M7 14h1 M16 14h1',
foot:'M14 5a1.5 1.5 0 1 1 .1 0 M6 13L8 9L13 7L16 11L20 12 M13 7L11 14L15 17L16 22 M11 14L9 18L5 21',
bike:'M5 13a4 4 0 1 0 .1 0 M19 13a4 4 0 1 0 .1 0 M5 17L9 9H16L11 17H5 M11 17L8 7H6 M19 17L15 5H18'}
for(const k of keys){
 const label=node('label',$('modes'),'')
 label.innerHTML='<input type="checkbox" id="'+k+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[k]+'"/></svg><span></span>'
 $(k).checked=params.has('via')?params.get('via').split(',').includes(k):['transit','car'].includes(k)
}
const next=Math.ceil((Date.now()+minute)/300000)*300000
$('date').min=day(Date.now());$('date').value=day(next)
$('start').value=clock(next);$('end').value=clock(next+60*minute)
for(const id of config)if(params.has(id))$(id).value=params.get(id)
function nextDate(){const now=Date.now();$('date').value=day(now+($('start').value<=clock(now)?86400000:0))}
if(params.has('start'))nextDate()
if(/^\d{4}-\d{2}-\d{2}$/.test(params.get('day')) && params.get('day')>=day(Date.now()))$('date').value=params.get('day')
function zone(){
 $('zone').textContent='İstanbul · UTC+3'+($('end').value<$('start').value?t(' · Bitiş ertesi gün',' · Ends next day'):'')
 $('filters').classList.toggle('on',config.slice(2).some(id=>$(id).value))
}
const map=L.map('map',{scrollWheelZoom:false}).setView([41.025,29.025],11)
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map)
const markers=L.layerGroup().addTo(map), lines=L.layerGroup().addTo(map)
const points={}, lookups={}
let active,picking,focus='a',analysis,current,modeFilter='all'
const msg=text=>$('status').textContent=text
const idle=()=>{active=null;$('go').textContent=t('Rotaları karşılaştır →','Compare routes →');$('go').removeAttribute('aria-busy')}
function reset(){
 active?.abort();idle();analysis=null;current=null;modeFilter='all';lines.clearLayers();$('results').replaceChildren();msg('');zone()
 $('form').hidden=false;$('edit').hidden=true
}
function draw(){
 markers.clearLayers()
 for(const id of ['a','b']){
  const p=points[id]
  if(p)L.circleMarker(p,{radius:8,weight:3,color:'white',fillColor:id==='a'?'#126344':'#d85827',fillOpacity:1}).bindTooltip(node('span',document.createDocumentFragment(),p.name)).addTo(markers)
 }
}
function choose(id,p){
 clearNote()
 reset();closeList(id);points[id]=p;$(id).value=p?.name||'';$(id+'list').replaceChildren();draw()
 if(points.a&&points.b)map.fitBounds([points.a,points.b],{padding:[32,32],maxZoom:16})
 else if(p)map.setView(p,15)
 focus=id==='a'?'b':'a';$(id).parentElement.classList.toggle('selected',!!p)
}
const cap=(kind,limit)=>{
 const d=day(Date.now()),key=kind+d.slice(0,7),old=storage(key)||{}
 const count=old.date===d?old.count:0
 if(count>=limit||old.month>=limit*15)throw Error('quota')
 if(!storage(key,{count:count+1,month:(old.month||0)+1,date:d}))throw Error('quota')
}
const errText=e=>e.message==='quota'||e.status===429||e.message.includes('429')?t('İstek sınırına ulaşıldı. Daha sonra dene.','Limit reached. Try later.'):!navigator.onLine?t('Çevrimdışısın.','Offline.'):e.name==='TimeoutError'?t('İstek zaman aşımına uğradı.','Request timed out.'):t('Servise ulaşılamadı. Tekrar dene.','Service unavailable. Retry.')
const timers={}
function closeList(id){
 clearTimeout(timers[id]);lookups[id]?.abort();$(id+'list').replaceChildren()
 $(id).setAttribute('aria-expanded','false');$(id).removeAttribute('aria-activedescendant')
}
function suggest(id,places,empty){
 const box=$(id+'list')
 box.replaceChildren()
 $(id).setAttribute('aria-expanded','true')
 if(!places.length)node('small',box,empty)
 for(const [i,p] of places.entries()){
  const b=node('button',box,p.name)
  b.id=id+'-'+i;b.role='option';b.tabIndex=-1
  b.onmousedown=e=>e.preventDefault()
  b.onclick=()=>{choose(id,p);$(id).focus();closeList(id)}
 }
}
function mergePlaces(local,remote){
 const seen=new Set(),out=[]
 for(const p of [...local,...remote]){
  const key=p.name.toLowerCase()
  if(seen.has(key))continue
  seen.add(key);out.push(p)
 }
 return out.slice(0,8)
}
async function find(id){
 const q=$(id).value.trim()
 closeList(id)
 if(/^\d{2}\.\d+,\s*\d{2}\.\d+$/.test(q)){
  const [lat,lon]=q.split(',').map(Number)
  return pin(id,lat,lon)
 }
 if(q.length<2)return suggest(id,[],t('En az iki harf yaz.','Enter at least two characters.'))
 const local=searchHubs(q)
 if(local.length)suggest(id,local,'')
 else suggest(id,[],t('Aranıyor…','Searching…'))
 const req=lookups[id]=new AbortController()
 try{
  cap('search',60)
  const places=await search(q,req.signal)
  if(req.signal.aborted)return
  const combined=mergePlaces(local,places)
  suggest(id,combined,t('Bulunamadı. İlçe ekle veya haritadan seç.','Try adding the district or pick on map.'))
 }catch(e){
  if(!req.signal.aborted&&!local.length)suggest(id,[],errText(e))
 }
}
async function resolveInput(id){
 const q=$(id).value.trim()
 if(!q)return null
 if(/^\d{2}\.\d+,\s*\d{2}\.\d+$/.test(q)){
  const [lat,lon]=q.split(',').map(Number)
  if(lat>=40.75&&lat<=41.62&&lon>=27.95&&lon<=29.98)return {lat,lon,name:lat.toFixed(5)+', '+lon.toFixed(5)}
 }
 const local=searchHubs(q)
 if(local.length)return local[0]
 if(!navigator.onLine)return null
 try{
  cap('search',60)
  const remote=await search(q,AbortSignal.timeout(7000))
  return remote[0]||null
 }catch{return null}
}
for(const id of ['a','b']){
 const input=$(id),box=$(id+'list')
 input.role='combobox';input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',box.id);input.setAttribute('aria-expanded','false')
 box.role='listbox';box.setAttribute('aria-live','polite')
 document.querySelector('[data-search='+id+']').onclick=()=>{input.focus();find(id)}
 input.onfocus=()=>{
  focus=id;closeList(id==='a'?'b':'a')
  if(!input.value&&places().length)suggest(id,places())
 }
 input.oninput=()=>{
  reset();closeList(id);delete points[id];input.parentElement.classList.remove('selected');draw()
  const q=input.value.trim()
  if(q.length>=2){
   const local=searchHubs(q)
   if(local.length)suggest(id,local,'')
   timers[id]=setTimeout(()=>find(id),450)
  }
 }
 input.onkeydown=e=>{
  const options=[...box.querySelectorAll('button')],i=options.findIndex(b=>b.id===input.getAttribute('aria-activedescendant'))
  if(['ArrowUp','ArrowDown'].includes(e.key)&&options.length){
   e.preventDefault()
   const k=(i+(e.key==='ArrowDown'?1:-1)+options.length)%options.length
   options.forEach((o,j)=>o.setAttribute('aria-selected',String(k===j)))
   input.setAttribute('aria-activedescendant',options[k].id);options[k].scrollIntoView({block:'nearest'})
  }else if(e.key==='Enter'){e.preventDefault();if(options.length)options[Math.max(i,0)].click();else find(id)}
  else if(e.key==='Escape'||e.key==='Tab')closeList(id)
 }
}
document.addEventListener('click',e=>{for(const id of ['a','b'])if(!$(id).parentElement.contains(e.target))closeList(id)},true)
$('swap').onclick=()=>{const {a,b}=points,x=$('a').value,y=$('b').value;choose('a',b);choose('b',a);$('a').value=y;$('b').value=x}
function pin(id,lat,lon){
 if(lat<40.75||lat>41.62||lon<27.95||lon>29.98||!Number.isFinite(lat+lon)){msg(t('İstanbul içinde nokta seç.','Pick a location in Istanbul.'));return}
 choose(id,{lat,lon,name:lat.toFixed(5)+', '+lon.toFixed(5)})
}
$('geo').onclick=()=>{
 if(!navigator.geolocation)return msg(t('Konum desteklenmiyor.','Geolocation unavailable.'))
 msg(t('Konum aranıyor…','Locating…'))
 navigator.geolocation.getCurrentPosition(({coords})=>pin('a',coords.latitude,coords.longitude),()=>msg(t('Konum alınamadı. Haritadan seç.','Location unavailable. Pick on map.')),{timeout:10000})
}
function fullMap(id){
 picking=id
 $('map').classList.add('full');$('closemap').hidden=false
 $('closemap').textContent=(id?$(id).labels[0].textContent+t(' · Haritaya dokun',' · Tap map'):'')+t('  ✕ Kapat','  ✕ Close')
 map.invalidateSize();$('closemap').focus()
}
$('closemap').onclick=()=>{picking=null;$('map').classList.remove('full');$('closemap').hidden=true;map.invalidateSize();$('pin').focus()}
$('pin').onclick=()=>fullMap(focus)
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('closemap').hidden)$('closemap').click()})
map.on('click',e=>{if(picking){const id=picking;$('closemap').click();pin(id,e.latlng.lat,e.latlng.lng)}})
new ResizeObserver(()=>map.invalidateSize()).observe($('map'))
document.querySelectorAll('input:not(#a):not(#b)').forEach(el=>el.onchange=reset)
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
 hash.set('day',$('date').value)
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
const root=$('results')
const snapshot=()=>({a:points.a,b:points.b,...values(),modes:selected()})
const list=k=>storage(k)||[]
function places(){return [...new Map([...list('stars'),...list('recent')].flatMap(r=>[r.a,r.b]).map(p=>[p.name,p])).values()].slice(0,6)}
function remember(k){
 const r=snapshot()
 const same=x=>JSON.stringify({...x,date:null})===JSON.stringify({...r,date:null})
 return storage(k,[r,...list(k).filter(x=>!same(x))].slice(0,10))
}
$('favorite').onclick=()=>{
 if(!points.a||!points.b)return msg(t('İki nokta seç.','Select both points.'))
 msg(remember('stars')?t('Rota bu cihazda kaydedildi.','Saved on this device.'):t('Depolama kapalı.','Storage disabled.'))
}
function drawer(){
 const box=$('items');box.replaceChildren()
 node('p',box,t('Bu tarayıcıya kaydedilen noktalar aynı cihazı kullanan kişilerce görülebilir.','Others using this browser can see saved places.'))
 const label=node('label',box,''),toggle=node('input',label,'')
 toggle.type='checkbox';toggle.checked=!!storage('remember');toggle.onchange=()=>storage('remember',toggle.checked)
 label.append(t(' Son 10 aramayı hatırla',' Remember last 10 trips'))
 for(const k of ['stars','recent']){
  node('h3',box,k==='stars'?t('Kaydedilenler','Favorites'):t('Son planlar','Recent plans'))
  if(!list(k).length)node('small',box,t('Henüz kayıt yok.','Nothing saved yet.'))
  list(k).forEach((r,i)=>{
   const row=node('div',box,'');row.className='actions'
   node('button',row,r.a.name+' → '+r.b.name+' · '+r.start).onclick=()=>{
    choose('a',r.a);choose('b',r.b)
    config.forEach(id=>$(id).value=r[id]);keys.forEach(k=>$(k).checked=r.modes.includes(k));nextDate();zone();$('drawer').close()
   }
   node('button',row,t('Sil','Remove')).onclick=()=>{storage(k,list(k).filter((_,j)=>i!==j));drawer()}
  })
 }
 node('button',box,t('Kayıtları temizle','Clear all')).onclick=()=>{
  if(confirm(t('Bu cihazdaki tüm kayıtlar silinsin mi?','Remove all saved trips on this device?'))){storage('stars',[]);storage('recent',[]);storage('remember',false);drawer()}
 }
}
$('saved').onclick=()=>{drawer();$('drawer').showModal()}
$('dismiss').onclick=()=>$('drawer').close()
function renderPresets(){
 const box=$('presets')
 if(!box)return
 box.replaceChildren()
 for(const p of PRESETS){
  const btn=node('button',box,p.label)
  btn.type='button'
  btn.onclick=()=>{
   clearNote()
   const a=getHub(p.from),b=getHub(p.to)
   if(!a||!b)return
   choose('a',a);choose('b',b)
   $('go').click()
  }
 }
}
renderPresets()
function render(){
 const {matches:allMatches,near,options,failed}=analysis
 const {start,lo,hi}=options
 const availModes=[...new Set(allMatches.map(r=>r.mode))]
 if(modeFilter!=='all'&&!availModes.includes(modeFilter))modeFilter='all'
 const matches=modeFilter==='all'?allMatches:allMatches.filter(r=>r.mode===modeFilter)
 const at=ms=>clock(ms)+(day(ms)!==day(start)?' (+1)':'')
 const delta=n=>(n>0?'+':'')+min(n)
 const best=optimize(matches,start),base=best.baseline
 root.replaceChildren()
 const tags=new Map()
 const add=(r,label)=>{if(r)tags.set(r,[...tags.get(r)||[],label])}
 add(best.balanced,t('Dengeli','Balanced'));add(best.earliest,t('İlk varış','Earliest arrival'));add(best.shortest,t('En kısa','Shortest'));add(base,t('İlk kalkış','First departure'))
 for(const k of keys){
  const r=matches.find(r=>r.mode===k)
  if(r&&!tags.has(r))add(r,modes[k])
 }
 for(const [k,txt] of failed)node('p',root,modes[k]+' · '+txt()).className='warn'
 if(!matches.length){
  node('h2',root,t('Tam eşleşme yok','No exact match'))
  node('button',root,t('Tekrar dene','Retry')).onclick=()=>{$('edit').click();$('go').click()}
 }
 else {
  node('h2',root,t('Rota seçenekleri','Trip options'))
  node('small',root,points.a.name+' → '+points.b.name)
  if(best.balanced){
   const box=node('div',root,'');box.className='insight'
   const savedVsBase=base?duration(base)-duration(best.shortest||best.balanced):0
   const worst=matches.reduce((m,r)=>Math.max(m,duration(r)),0)
   const savedVsWorst=worst-duration(best.shortest||best.balanced)
   if(savedVsBase>=2*minute&&best.shortest){
    node('strong',box,t(
     at(best.shortest.depart)+' kalkışıyla '+min(savedVsBase)+' daha kısa sürer',
     'Leaving at '+at(best.shortest.depart)+' saves '+min(savedVsBase)+' vs first departure'
    ))
   } else if(savedVsWorst>=3*minute&&best.shortest){
    node('strong',box,t(
     'En verimli kalkış '+at(best.shortest.depart)+' ('+min(duration(best.shortest))+') · en yoğun saate göre '+min(savedVsWorst)+' avantaj',
     'Sweet spot '+at(best.shortest.depart)+' ('+min(duration(best.shortest))+') · '+min(savedVsWorst)+' faster than slowest slot'
    ))
   } else {
    node('strong',box,t(
     'Önerilen: '+modes[best.balanced.mode]+' · '+at(best.balanced.depart)+' → '+at(best.balanced.arrive)+' ('+min(duration(best.balanced))+')',
     'Recommended: '+modes[best.balanced.mode]+' · '+at(best.balanced.depart)+' → '+at(best.balanced.arrive)+' ('+min(duration(best.balanced))+')'
    ))
   }
   const sub=[]
   if(best.balanced.estimated)sub.push(t('İstanbul omurga tarifesi (tahmini)','Istanbul backbone schedule (estimated)'))
   if(best.balanced.estimatedTraffic)sub.push(t('İBB tarihsel trafik hız eğrisiyle modellendi','Modeled with İBB historical speed curve'))
   if(!sub.length)sub.push(t('En kısa süre ve en erken varış eşit ağırlıklı dengelendi','Balanced equally between trip duration and arrival time'))
   node('small',box,sub.join(' · '))
  }
  if(availModes.length>1){
   const tabs=node('div',root,'');tabs.className='mode-tabs';tabs.role='group';tabs.ariaLabel=t('Ulaşım türü filtresi','Mode filter')
   for(const m of ['all',...availModes]){
    const b=node('button',tabs,m==='all'?t('Tümü','All')+' ('+allMatches.length+')':modes[m]+' ('+allMatches.filter(r=>r.mode===m).length+')')
    b.type='button';b.setAttribute('aria-pressed',String(modeFilter===m))
    b.onclick=()=>{modeFilter=m;render()}
   }
  }
  if(!base)node('small',root,t('İlk kalkışta uygun rota yok.','No baseline at the requested start.'))
 }
 const actions=[],detail=document.createElement('section')
 detail.className='timeline'
 function select(r,scroll=false){
  current=r
  for(const [b,x] of actions)b.setAttribute('aria-pressed',String(x===r))
  lines.clearLayers()
  for(const x of tags.keys())if(x!==r)L.polyline(x.path,{color:'#556c79',weight:4,opacity:.45}).addTo(lines)
  const path=L.polyline(r.path,{color:'#11644e',weight:6}).addTo(lines)
  map.fitBounds(path.getBounds(),{padding:[24,24],animate:false})
  detail.replaceChildren()
  const heading=node('div',detail,'');heading.className='actions'
  node('b',heading,t('Yolculuk','Journey')+' · '+min(duration(r)))
  node('button',heading,t('Haritayı aç ↗','Open map ↗')).onclick=()=>fullMap(null)
  if(duration(r)>150*minute)node('p',detail,t('Olağan dışı uzun rota. Tarifeyi ayrıca kontrol et.','Unusually long trip. Verify the timetable.')).className='warn'
  node('small',detail,t('Çıkıştan önce ','Before departure ')+min(r.depart-start)+t(' · Toplam ',' · Total ')+min(r.arrive-start))
  const stop=(ms,text)=>{const li=node('div',detail,'');li.className='leg';node('b',li,at(ms));node('span',li,text)}
  stop(r.depart,points.a.name)
  let last=r.depart
  for(const l of r.legs||[]){
    const ms=Number.isFinite(l.start)?l.start:last
    if(ms-last>=minute)stop(last,t('Bekleme · ','Wait · ')+min(ms-last))
    const title=l.mode==='WALK'?modes.foot:l.mode==='TRANSFER'?t('Aktarma','Transfer'):l.line
    stop(ms,[title,min(l.duration*1000),l.from==='START'?'':l.from,l.to==='END'?'':l.to].filter(Boolean).join(' · '))
    if(l.line)busyness(detail,l.line,ms)
    last=Number.isFinite(l.end)?l.end:ms+l.duration*1000
  }
  if(r.km){
   const note=r.estimatedTraffic
    ? t('İBB tarihsel trafik katsayısı ×'+r.trafficFactor+' (~'+r.historicalKmh+' km/h). Serbest akış '+min(r.freeFlowMs)+'.','Modeled via İBB historical speed ×'+r.trafficFactor+' (~'+r.historicalKmh+' km/h). Free-flow '+min(r.freeFlowMs)+'.')
    : t('Trafik ve vapur beklemesi hariç.','Excludes traffic and ferry waits.')
   node('p',detail,modes[r.mode]+' · '+r.km.toFixed(1)+' km · '+note)
  }
  if(r.estimated)node('small',detail,t('Canlı tarife eksikliğinde İstanbul raylı/metrobüs/vapur omurga ağı kullanıldı. Çıkmadan önce resmi sefer saatlerini doğrula.','Used Istanbul rail/metrobus/ferry backbone estimate where live feed was sparse. Verify operator timetables before leaving.'))
  stop(r.arrive,points.b.name)
  if(r.mode==='car'||r.legs?.some(l=>l.mode==='BUS')){
   const h=historicalSpeed(r.depart)
   const box=node('small',detail,t('12 bölge · Şub 2024–Oca 2025 · ','12 cells · Feb 2024–Jan 2025 · ')+h.kmh+' km/h · '+t('Rotaya özel değil. ','Not route specific. '))
   node('a',box,'İBB').href='https://data.ibb.gov.tr/dataset/hourly-traffic-density-data-set'
   node('a',box,t(' · Lisans',' · License')).href='https://data.ibb.gov.tr/license'
  }
  navigate(detail,r.mode)
  node('small',detail,t('Google Maps rotayı yeniden hesaplar. Orada saati tekrar seç.','Google Maps recalculates. Set the time again there.'))
  if(scroll)detail.scrollIntoView({block:'nearest'})
 }
 function card(r,label){
  const b=node('button',root,'');b.className='trip'
  node('em',b,label)
  node('strong',b,at(r.depart)+' → '+at(r.arrive)+' · '+min(duration(r)))
  node('span',b,modes[r.mode]+(r.detail?' · '+r.detail:''))
  if(r.estimated){const tag=node('span',b.querySelector('em')||b,' · '+t('Omurga tahmini','Backbone est.'));tag.className='badge-est'}
  else if(r.estimatedTraffic){const tag=node('span',b.querySelector('em')||b,' · ×'+r.trafficFactor+' '+t('trafik','traffic'));tag.className='badge-est'}
  if(r.stops)node('small',b,r.transfers+t(' aktarma · ',' transfers · ')+r.walk+t(' dk yürüyüş · ',' min walk · ')+r.wait+t(' dk bekleme',' min wait'))
  if(base&&base!==r)node('small',b,t('İlk kalkışa göre süre ','vs baseline duration ')+delta(duration(r)-duration(base))+t(', varış ',', arrival ')+delta(r.arrive-base.arrive))
  b.onclick=()=>select(r,true);actions.push([b,r])
 }
 for(const [r,labels] of tags)card(r,labels.join(' · '))
 if(near.length){
  node('h3',root,t('Varış aralığı dışında','Outside arrival window'))
  for(const r of near)card(r,r.arrive<lo?min(lo-r.arrive)+t(' erken',' early'):min(r.arrive-hi)+t(' geç',' late'))
 }
 if(matches.length){
  node('small',root,t('Kalkış → süre · Örneklenen rotalar','Departure → duration · Sampled routes'))
  const chart=node('div',root,'');chart.className='chart'
  const textView=node('details',root,'')
  node('summary',textView,t('Tüm seçenekler','All options')+' ('+matches.length+')')
  const max=Math.max(...matches.map(duration))
  for(const r of [...matches].sort((a,b)=>a.depart-b.depart)){
   const b=node('button',chart,at(r.depart))
   node('div',b,min(duration(r)));node('small',b,modes[r.mode])
   if(r===best.balanced||r===best.shortest)b.className='best-slot'
   b.style.height=(65+42*duration(r)/max)+'px'
   b.onclick=()=>select(r,true);actions.push([b,r])
   const line=node('button',textView,at(r.depart)+' → '+at(r.arrive)+' · '+min(duration(r))+' · '+(r.detail||modes[r.mode]))
   line.onclick=()=>select(r,true)
   line.className='trip';actions.push([line,r])
  }
 }
 root.append(detail)
 if(matches.length||near.length)select(current&&[...matches,...near].includes(current)?current:best.balanced||near[0])
 if(failed.some(([k])=>k==='transit')){
  const legs=connections(points.a,points.b,options.vehicles)
  if(legs){
   const guide=node('section',root,'')
   node('h3',guide,t('İETT hat rehberi','İETT line guide'))
   node('p',guide,t('Sadece durak bağlantısı. Sefer, varış ve yürüyüş sınırı doğrulanmadı.','Stops only. Schedule, arrival and walking limits are unverified.'))
   for(const l of legs){
    const row=node('p',guide,'')
    node('a',row,l.line+' ↗').href='https://iett.istanbul/RouteDetail?hkod='+l.line
    row.append(' · '+l.a.name+' → '+l.b.name)
    busyness(guide,l.line,options.start)
   }
   const button=node('button',guide,t('Duraklara yürüyüşü hesapla','Check walking to and from stops'))
   button.onclick=async()=>{
    button.disabled=true;button.textContent=t('Hesaplanıyor…','Checking…')
    try{
     const controller=AbortSignal.timeout(27000)
     const durations=[]
     for(const [a,b] of [[points.a,legs[0].a],[legs.at(-1).b,points.b]]){
      if(!guide.isConnected)return
      if(a.lat===b.lat&&a.lon===b.lon){durations.push(0);continue}
      cap('foot',20)
      const [way]=await road(a,b,options.start,'foot',controller)
      if(!way)throw Error('segment')
      durations.push(duration(way))
     }
     const sum=Math.ceil((durations[0]+durations[1])/minute)
     node('p',guide,t('İlk ve son yürüyüş toplamı ≈ ','Combined first and last walks ≈ ')+sum+t(' dk · Aktarma içi hariç.',' min · Excludes transfer walking.')+(sum>options.walk?t(' Sınır aşılıyor.',' Exceeds limit.'):''))
     button.remove()
    }catch(e){button.disabled=false;button.textContent=errText(e)}
   }
  }
 }
 for(const [k] of failed)navigate(root,k)
 if(failed.length)node('small',root,t('Haritalar bağlantısı aynı noktaları açar. Kuralları yeniden seç.','Maps opens the endpoints. Set preferences again.'))
}
$('edit').onclick=()=>{reset();$('a').focus();closeList('a')}
function language(){
 document.documentElement.lang=en?'en':'tr'
 for(const n of document.querySelectorAll('[data-en]')){
  n.dataset.tr??=n.textContent;n.textContent=en?n.dataset.en:n.dataset.tr
 }
 $('lang').textContent=en?'TR':'EN'
 $('swap').ariaLabel=t('Yer değiştir','Swap endpoints')
 $('map').ariaLabel=t('Harita','Map');$('dismiss').ariaLabel=t('Kapat','Close')
 for(const id of ['a','b']){
  $(id).placeholder=t('Adres veya durak','Place or stop')
  document.querySelector('[data-search='+id+']').ariaLabel=t('Ara · ','Search · ')+$(id).labels[0].textContent
 }
 modes=modeNames()
 for(const k of keys)$(k).parentElement.querySelector('span').textContent=modes[k]
 zone()
 if(analysis)render()
 if(active)$('go').textContent=t('İptal','Cancel')
}
language()
$('lang').onclick=()=>{en=!en;language()}
$('go').onclick=async()=>{
 if(active){reset();return}
 reset()
 if(!navigator.onLine)return msg(t('Çevrimdışısın.','You are offline.'))
 for(const id of ['a','b'])if(!points[id]){
  if($(id).value.trim().length>=2){
   msg(t('Konum eşleştiriliyor…','Resolving location…'))
   const auto=await resolveInput(id)
   if(auto){choose(id,auto);continue}
  }
  msg(t('Listeden konum seç veya haritaya dokun.','Choose a suggestion or pick on map.'))
  $(id).focus();if($(id).value.trim())await find(id)
  return
 }
 if(points.a.lat===points.b.lat&&points.a.lon===points.b.lon)return msg(t('Farklı bir hedef seç.','Pick a different destination.'))
 if(!selected().length)return msg(t('En az bir ulaşım türü seç.','Choose at least one mode.'))
 for(const id of ['changes','walk'])if(!$(id).checkValidity()){$('filters').open=true;$(id).reportValidity();return}
 let options
 try{options=windowFor(values())}catch(e){
  const errors={past:t('Kalkış geçti. Şimdi ile güncelle.','Past departure. Use Now.'),arrival:t('Varış aralığını kontrol et.','Check arrival range.'),range:t('Kalkış aralığı en fazla 6 saat.','Maximum departure window is 6 hours.')}
  msg(errors[e.message]||t('Tarihi ve saatleri kontrol et.','Check date and times.'));return
 }
 options.walk=Number($('walk').value||Infinity);options.vehicles=Number($('changes').value||Infinity)
 const {start,end}=options
 const ctrl=active=new AbortController(),failed=[],rows=[],pending=new Set(selected())
 $('go').textContent=t('İptal','Cancel');$('go').setAttribute('aria-busy','true')
 const progress=()=>msg(t('Hesaplanıyor · ','Checking · ')+[...pending].map(k=>modes[k]).join(', '))
 progress()
 const id=crypto.randomUUID().slice(0,8)
 await Promise.all(selected().map(async mode=>{
  try{
   cap(mode,20)
   const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(23500)])
   if(mode==='transit'){
    let live=[]
    let liveErr=null
    try{live=await transit(points.a,points.b,start,end,signal)}
    catch(e){if(ctrl.signal.aborted)throw e;liveErr=e}
    const validLive=live.filter(r=>r.walk<=options.walk&&r.stops.length<=options.vehicles)
    const fallback=planBackbone(points.a,points.b,start,end,{vehicles:options.vehicles,walk:options.walk})
    const bestLiveMs=validLive.length?Math.min(...validLive.map(duration)):Infinity
    const bestFbMs=fallback.length?Math.min(...fallback.map(duration)):Infinity
    if(validLive.length){
     rows.push(...validLive)
     // Augment when Transitous only returns a severe detour (>1.6x & >20m slower than Istanbul rail/metrobus spine)
     if(fallback.length&&bestLiveMs>bestFbMs*1.6&&bestLiveMs-bestFbMs>20*minute)rows.push(...fallback)
    } else if(fallback.length){
     rows.push(...fallback)
    } else if(liveErr){
     failed.push([mode,()=>errText(liveErr)+' · '+id])
    } else if(live.length){
     failed.push([mode,()=>t('Araç veya yürüyüş sınırı aşıldı.','Walk or vehicle limit exceeded.')])
    } else {
     failed.push([mode,()=>t('Bu aralıkta rota yok. Tarife kapsamı eksik olabilir.','No route in window. Coverage may be incomplete.')])
    }
   } else {
    const baseTrips=await road(points.a,points.b,start,mode,signal)
    if(!baseTrips.length)failed.push([mode,()=>t('Bu aralıkta rota yok.','No route in window.')])
    else if(mode==='car')rows.push(...expandRoadWindow(baseTrips[0],start,end,15))
    else rows.push(...baseTrips)
   }
  }catch(e){if(!ctrl.signal.aborted){failed.push([mode,()=>errText(e)+' · '+id]);console.warn({id,mode,kind:e.name,status:e.status})}}
  pending.delete(mode);if(active===ctrl)progress()
 }))
 if(active!==ctrl)return
 idle();msg('')
 analysis={...filterTrips(rows,options),options,failed}
 if(storage('remember') && rows.length)remember('recent')
 $('form').hidden=true;$('edit').hidden=false
 render();$('panel').scrollTop=0;$('edit').focus();if(innerWidth<=800)window.scrollTo(0,0)
}
