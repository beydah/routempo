import {mkdirSync,copyFileSync} from 'node:fs'
mkdirSync('dist',{recursive:true})
for (const file of ['index.html','style.css','time.js','backbone.js','connections.js','about.html','info.css','robots.txt','sitemap.xml','history.js','history-data.js','demand.js','demand-data.js','app.js','engine.js','road.js','transit.js','policy.html','LICENSE']) copyFileSync(file,'dist/'+file)
for (const file of ['leaflet.js','leaflet.css','LICENSE']) copyFileSync('node_modules/leaflet/'+(file==='LICENSE'?'':'dist/')+file,'dist/'+(file==='LICENSE'?'leaflet-license.txt':file))
