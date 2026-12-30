import {surface,triangles,trimMarkings,split,area as measure} from '../../src/generators/ground.js'
import {alignment} from '../../alignment.js'
import fs from 'node:fs'
import {loadNetwork,loadWorld,buildWorld} from '../../src/world.js'
import {empty,readPatch,asGeoJSON,xy,position} from '../../src/area.js'
import {local,distance} from '../../src/geo.js'
import {extendRoads} from '../../src/generators/expansion.js'
import {inspectGround,planFacilities} from '../../src/generators/placement.js'
import {installDrains} from '../../src/generators/drainage.js'
import * as T from '../../three.module.min.js'
import assert from 'node:assert/strict'
globalThis.localStorage={getItem:()=>null}
import {candidateData} from './candidate-routes.mjs'
const {registry,overrides}=candidateData(process.argv.slice(2))
globalThis.fetch=async url=>({ok:true,status:200,json:async()=>{
 const src=String(url).replaceAll('\\','/')
 if(src.endsWith('data/areas/index.json'))return registry
 const [,dir,file]=src.match(/\/areas\/([^/]+)\/(?:releases\/\w+\/)?([^/]+)$/)??[]
 if(overrides.has(dir)){
   if(file==='current.json')return {release:'0'.repeat(64)}
   if(['roads.json','traffic.json','fgd.json'].includes(file))return JSON.parse(fs.readFileSync(overrides.get(dir)+'/'+file))
 }
 return JSON.parse(fs.readFileSync(url))
}})
const data=await loadNetwork(),src=await loadWorld(data),w=buildWorld(src,empty())
const id='takuhoku-7-8',part=w.parts.find(p=>p.id===id),{area}=part
const editor=await loadWorld(data,true)
for(const region of src.regions.keys())await editor.ensure(region)
const map=buildWorld(editor,empty())
for(const k of ['items','roads','nodes']){
 const ids=w[k].map(i=>i.id)
 assert.equal(new Set(ids).size,ids.length)
 assert.deepEqual(map[k].map(i=>i.id).sort(),ids.sort())
}
const rows=w.items.filter(i=>i.scope===id)
const main=new T.Group(),mats=new Proxy({},{get:()=>new T.MeshBasicMaterial()})
const snapshot='survey/derived/road-check/junction/mesh.json'
const previous=new T.Group()
if(fs.existsSync(snapshot)){
  for(const [name,faces] of Object.entries(JSON.parse(fs.readFileSync(snapshot)).faces)){
    const positions=[]
    for(const face of faces){
      // Only the two saved junction windows along the new boundary.
      if(!face.some(([x,z])=>x< -294||z< -165))continue
      for(const [x,z,y] of face)positions.push(x,y,z)
    }
    if(!positions.length)continue
    const geom=new T.BufferGeometry()
    geom.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    const old=new T.Mesh(geom)
    old.name=name.split(':')[1]
    previous.add(old)
  }
  main.add(previous)
}
const mesh=extendRoads(main,part,mats,w.data.curb)
trimMarkings(main)
const g=inspectGround(main)
const prior=surface(previous,n=>/(^|-)(road|walk|concrete|joint)$/.test(n))
const fails=new Set()
function check(ok,reason){if(!ok)fails.add(reason)}
let paint=0
mesh.traverse(m=>{
 if(!m.isMesh)return
 const stripe=m.name.endsWith('line')
 if(stripe)paint+=m.geometry.attributes.position.count/3
 const compare=stripe?g.walk:prior
 triangles(m,tri=>{
   const [x,z]=tri[0]
   const xs=tri.map(p=>p[0]),zs=tri.map(p=>p[1])
   const bounds=[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)]
   if(!compare.touches(bounds))return
   for(const {p} of compare.nearby(bounds)){
     let poly=tri
     for(let i=0;i<3&&poly.length>=3;i++)poly=split(poly,p[i],p[(i+1)%3])[0]
     check(measure(poly)<1e-5,m.name+' overlap '+Math.round(x)+','+Math.round(z))
   }
 })
})
const old=w.roads.filter(r=>r.scope!==id).map(r=>({r,a:alignment(r.points.map(local))}))
const ends=new Map()
for(const r of area.roads){
  check(r.width>=2&&r.left>=0&&r.right>=0&&Math.abs(r.width+r.left+r.right-r.edgeWidth)<.03,'section '+r.id)
  for(const q of [r.points[0],r.points.at(-1)])ends.set(String(q),[q,(ends.get(String(q))?.[1]??0)+1])
}
const ring=area.boundary.map(local)
const border=ring.slice(1).map((p,i)=>alignment([ring[i],p]))
const near=(p,a)=>distance(p,a.point(a.nearest(p)))
for(const [q,n] of ends.values()){
  if(n!==1)continue
  const p=local(q)
  check(old.some(({a,r})=>near(p,a)<r.width/2+.1)||border.some(a=>near(p,a)<5),'open '+p)
}
for(const group of mesh.userData.paintSeams)for(const a of group){
  if(!a.at)continue
  check(distance(a.at,a.inside)<.1,'center '+a.id)
}
check(!mesh.userData.missingCenters.length,'missing center')
check(paint>0,'missing markings')
const speed=rows.filter(i=>i.kind==='sign'&&i.modelId==='speed')
for(const [i,a] of speed.entries()){
  check(a.sourceId&&a.speed>0&&a.regulationPoint,'speed source '+a.id)
  for(const b of speed.slice(i+1))check(a.speed!==b.speed||Math.cos((a.rotation-b.rotation)*Math.PI/180)<.9||distance(xy(a),xy(b))>=2.5,'sign '+a.id)
}
console.log(JSON.stringify({oldMeshes:previous.children.length,paint,problems:fails.size,exceptions:[...fails].slice(0,8)}))
const {items,issues}=planFacilities({...area,items:rows},g)
installDrains(main,items,g,mats,issues)
console.log(JSON.stringify({roads:area.roads.length,items:rows.length,issues:issues.length,omitted:rows.length-items.length}))
for(const o of issues)console.log(o.code,Math.round(o.x),Math.round(o.z),o.id)
const pole=items.find(i=>i.kind==='pole'),cover=items.find(i=>i.kind==='cover')
const patch=empty()
patch.districts={[id]:{...empty(),items:{[pole.id]:{...pole,height:10}},removed:[cover.id]}}
const diff=readPatch(JSON.parse(JSON.stringify(asGeoJSON(map,patch))))
const updated=buildWorld(src,diff)
assert(!updated.renderArea.items.some(i=>i.id===cover.id))
assert.equal(updated.renderArea.items.find(i=>i.id===pole.id).height,10)
assert.equal(w.primary,updated.primary)
if(fails.size||issues.length||rows.length!==items.length)process.exitCode=1
