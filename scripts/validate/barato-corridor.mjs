import fs from 'node:fs'
import {loadNetwork,loadWorld,buildWorld} from '../../src/world.js'
import {boundaries} from '../../src/generators/fgd.js'
import {empty} from '../../src/area.js'
import {arterialLayout} from '../../arterial.js'
import {geo} from '../../src/geo.js'
import {dashIntervals} from '../../src/vendor/road-marking-engine/geometry.js'
import {stripes} from '../../alignment.js'
import {authoredPaint} from '../../src/generators/marking-engine.js'
import * as T from '../../three.module.min.js'
import assert from 'node:assert/strict'

globalThis.fetch=async url=>new Response(fs.readFileSync(url))
const world=buildWorld(await loadWorld(await loadNetwork()),empty())
const report={}
const file='data/barato-fgd.json'
const probes=fs.existsSync(file)?[{query:boundaries(JSON.parse(fs.readFileSync(file)))}]:world.data.frontages
const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
// Keep the historical pair test as-is. A separate ray test explains each
// rejection against the original feature IDs, including oblique returns.
const raw=JSON.parse(fs.readFileSync(file))
function intersections(f,side,kind){
  const [x,z]=f.p,[tx,tz]=f.tangent,rows=[]
  raw[kind].forEach((line,i)=>{
    for(let n=1;n<line.length;n++){
      const [u,v]=line[n-1],[a,b]=line[n],dx=a-u,dz=b-v
      const den=dx*tx+dz*tz
      if(Math.abs(den)<1e-9)continue
      const t=((x-u)*tx+(z-v)*tz)/den
      if(t<0||t>1)continue
      const d=side*((v+dz*t-z)*tx-(u+dx*t-x)*tz)
      if(d>0&&d<25)rows.push({id:raw.sourceIds[kind][i],d,parallel:Math.abs(den)/Math.hypot(dx,dz)})
    }
  })
  return rows.sort((a,b)=>a.d-b.d)
}
function inspect(f,side,inner,outer){
  const lot=intersections(f,side,'edge').filter(h=>h.d>inner)
  const edge=lot.find(h=>h.parallel>=.96&&Math.abs(h.d-outer)<=3)
  const curb=intersections(f,side,'walk').filter(h=>Math.abs(h.d-inner)<=3)
  const near=curb.filter(h=>h.parallel>=.96)
  const reason=!edge?lot.some(h=>Math.abs(h.d-outer)<=3)?'return-edge':lot.length?'outside-edge-band':'no-edge-in-25m'
    :!near.length?curb.length?'return-curb':'no-curb-in-band'
    :near.every(h=>edge.d-h.d>Math.max(5,outer-inner+1.45))?'wide-frontage':'pair-conflict'
  const delta=near.length===1?Math.abs(inner-near[0].d):null
  return {reason,edge:edge??lot[0],curb,delta}
}
const ledger={}
for(const west of [false,true]){
  const {axis,edges,length,sign,survey,project,missing,branches,medians}=arterialLayout(world.data,west)
  const name=west?'west':'east'
  const pairs=[],exceptions=[],rejected=[]
  ledger[name]=rejected
  let samples=0,unpaired=0
  for(let s=0;s<length;s+=2){
    const f=axis.frame(s),points=edges(s)
    for(const j of [0,1]){
      if(missing.some(([a,b])=>a<=s&&b>=s)||branches.some(({a,b,side})=>side===j&&a<=s&&b>=s))continue
      samples++
      const offset=dist(f.p,points[j+2]),walk=dist(points[j],points[j+2])
      const hits=probes.map(o=>o.query(f,(j?1:-1)*sign,offset,walk+1))
        .filter(q=>q&&q.inner!==q.outer&&Math.min(q.inner.parallel,q.outer.parallel)>=.96)
      if(!hits.length){
        unpaired++
        rejected.push({s,j,point:geo(points[j]),...inspect(f,(j?1:-1)*sign,dist(f.p,points[j]),offset)})
        continue
      }
      const d=Math.min(...hits.map(h=>Math.abs(h.inner.d-dist(f.p,points[j]))))
      pairs.push(d)
      if(d>.05)exceptions.push({s,j,d:+d.toFixed(3),point:geo(points[j])})
    }
  }
  const photo=survey.sections.map(([x,a,b])=>{
    const p=project([x,a]),q=project([x,b])
    const s=axis.nearest(project([x,(a+b)/2]))
    const [l,r]=edges(Math.min(length,Math.max(0,s)))
    return {s:Math.round(s),photo:+dist(p,q).toFixed(2),model:+dist(l,r).toFixed(2)}
  })
  // Independent evidence, never counted as a matched RdEdg / RdCompt pair.
  // The closest photo station is context, not proof of a constant width.
  for(const row of rejected){
    const station=photo.reduce((p,q)=>Math.abs(q.s-row.s)<Math.abs(p.s-row.s)?q:p)
    const p=edges(row.s)
    row.nearestPhoto={station:station.s,separation:Math.abs(station.s-row.s),width:station.photo}
    row.modelWidth=dist(p[0],p[1])
    row.curbCheck=row.delta==null?'unresolved':row.delta<=.05?'within-5cm':'over-5cm'
  }
  pairs.sort((a,b)=>a-b)
  report[name]={length:Math.round(length),samples,unpaired,hits:pairs.length,median:pairs[Math.floor(pairs.length/2)],over5cm:exceptions.length,
    medianSections:medians.length,crossings:survey.crossings.length,photo,exceptions}
  const {photo:_,exceptions:__,...totals}=report[name]
  const reasons={}
  for(const r of rejected)reasons[r.reason]=(reasons[r.reason]??0)+1
  const curbOnly=rejected.filter(o=>o.delta!=null)
  console.log(name,totals,{reasons,unique:curbOnly.length,within:curbOnly.filter(o=>o.delta<=.05).length})
  assert.equal(samples,pairs.length+rejected.length)
  assert.ok(!exceptions.length, 'FGD paired residual > 5 cm, '+name+' '+JSON.stringify(exceptions.slice(0,3)))
}
fs.writeFileSync('docs/tasks/startup/arterial-rejected.json',JSON.stringify(ledger,(k,v)=>typeof v==='number'?+v.toFixed(8):v))
fs.writeFileSync('docs/tasks/startup/arterial.json',JSON.stringify(report,null,2))
assert.deepEqual([...stripes(8,27,5,5,1,[[12,14]])],[[11,12],[14,16],[21,26]])
assert.deepEqual([...stripes(1,12,3,4,1)],dashIntervals(1,12,{dash:3,gap:4,phase:1}))
const axis={length:50,frame:s=>({p:[s,0],tangent:[1,0]})}
for(const symbol of [undefined,'straight','left','right','hatch','diamond']){
  const g=new T.Group(),material=new T.MeshStandardMaterial()
  authoredPaint(axis,[{from:10,to:20,width:.15,dash:3,gap:2,offset:1,color:'orange',symbol}],g,{line:material},{at:x=>x*.01},false)
  assert.ok(g.children.length)
  for(const m of g.children){
    const {position:p,color}=m.geometry.attributes
    assert.equal(m.material,material)
    assert.ok(p.count>0)
    if(!symbol)assert.ok(color.getY(0)<.5)
    for(let i=0;i<p.count;i++)assert.ok(Math.abs(p.getY(i)-p.getX(i)*.01-.002)<.0001)
  }
}
console.log('marking checks 8')
