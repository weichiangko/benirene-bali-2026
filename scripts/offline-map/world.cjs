const t=require('topojson-client'),w=require('world-atlas/land-50m.json');
const f=t.feature(w,w.objects.land);const g=f.features?f.features.map(x=>x.geometry):[f.geometry];const r=[];g.forEach(x=>(x.type==='Polygon'?[x.coordinates]:x.coordinates).forEach(p=>r.push(p[0])));
require('fs').writeFileSync('world.json',JSON.stringify(r));console.log(r.length)
