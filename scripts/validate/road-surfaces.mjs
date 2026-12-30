import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from '../../three.module.min.js'
import {district} from './road-fixture.mjs'
import {inspectGround} from '../../src/generators/placement.js'
import {installDrains,nearestCurb} from '../../src/generators/drainage.js'
import {surface,triangles,cross,area,split} from '../../src/generators/ground.js'
import {Layer} from '../../model.js'
import {geo,local,distance} from '../../src/geo.js'
import {buildRoads} from '../../src/generators/roads.js'
import {boundaries} from '../../src/generators/fgd.js'
import {point} from '../../surface.js'
import {fitLane,ordinarySections,bridge} from '../../src/generators/lane-reference.js'

const mats=()=>Object.fromEntries('road walk concrete line zinc iron cover slab joint grass void rust'
  .split(' ').map(k=>[k,new T.MeshBasicMaterial()]))
const failures=new Set()
const check=(ok,code,id)=>{if(!ok)failures.add(code+' '+id)}
const box=p=>[Math.min(...p.map(q=>q[0])),Math.min(...p.map(q=>q[1])),Math.max(...p.map(q=>q[0])),Math.max(...p.map(q=>q[1]))]
function intersects(index,tri){
  for(const {p} of index.nearby(box(tri))){
    let poly=tri
    for(let i=0;i<3&&poly.length>=3;i++)poly=split(poly,p[i],p[(i+1)%3])[0]
    if(area(poly)>1e-5)return true
  }
  return false
}
function checkCenter(mesh,{start:a,end:b,id,straight}){
  if(!straight)return
  const len=distance(a,b)
  let count=0
  triangles(mesh,p=>{
    for(const q of p){
      const s=((q[0]-a[0])*(b[0]-a[0])+(q[1]-a[1])*(b[1]-a[1]))/len
      const dz=Math.abs(cross(a,b,q))/len
      if(s<0||s>len||dz>1)continue
      count++
      check(dz<=.076,'center-kink',id)
    }
  })
  check(count||len<10,'missing-center',id)
}
function checkSeams(group){
  for(const ends of group.userData.paintSeams)for(const a of ends){
    const b=ends.find(b=>a.t[0]*b.t[0]+a.t[1]*b.t[1]<-.95)
    check(distance(a.end,a.expected)<.001,'center-end',a.id)
    check(b&&distance(a.at,b.at)<.001,'center-gap',a.id)
    if(!b)continue
    const sin=Math.abs(cross(a.at,a.inside,b.inside))/(distance(a.at,a.inside)*distance(a.at,b.inside))
    check(sin<.015,'center-turn',a.id)
  }
}
function regression(){
  // The measured axis is offset from rdcl. Include both a bus bay and
  // centimetre-scale errors on two independently surveyed approaches.
  const base=Array.from({length:81},(_,i)=>[i,.26+.046*Math.cos(i*1.7)])
  const road=(a,b)=>({id:'test'+a,width:8,left:4,right:4,centerLine:true,points:[[a,0],[b,0]].map(geo)})
  const query=boundaries({edge:[[[0,-8],[80,-8]],[[0,8],[80,8]]],
    walk:[-4,4].map(d=>base.map(([x,z])=>[x,z+d])),
    manualWalk:[[[30,4.3],[28,6],[22,6],[20,4.3]]]})
  const g=buildRoads({roads:[road(0,40),road(40,80)]},mats(),{boundaries:query})
  assert.equal(g.userData.centers.length,2)
  assert.equal(g.userData.paintSeams.length,1)
  checkSeams(g)
  const line=g.getObjectByName('center-line')
  triangles(line,p=>assert.ok(p.every(([,z])=>Math.abs(z-.26)<.10),'bay or noise moved paint'))
  for(const run of g.userData.centers)checkCenter(line,run)
  const bend=ordinarySections(base.map(([s])=>({s,width:8,p:[s,Math.sin(s/80*Math.PI)],n:[0,1]})))
  assert.equal(fitLane(bend).straight,false)
  const a={p:[0,0],t:[1,0]},b={p:[5,1],t:[1,0]}
  assert.deepEqual(bridge(a,b,0).p,a.p)
  assert.deepEqual(bridge(a,b,1).p,b.p)
  const land=new T.Group(),materials=mats()
  for(const [name,lo,hi] of [['road',0,6],['walk',-2,0]]){
    const layer=new Layer(),q=(x,z)=>[x,.02*x+.03*z,z]
    layer.quad(q(0,lo),q(8,lo),q(8,hi),q(0,hi))
    land.add(layer.mesh(name,materials[name]))
  }
  const [lon,lat]=geo([3,-.7])
  const item={lon,lat,id:'stale',kind:'drain',modelId:'fine-grate'}
  const locked={...item,id:'surveyed',positionLocked:true}
  const surfaces=inspectGround(land),issues=[]
  const [east,north]=geo([6,.22])
  const confirmed={...item,id:'confirmed',status:'確認済み',lon:east,lat:north,finish:2}
  installDrains(land,[item,locked,confirmed],surfaces,materials,issues)
  assert.equal(issues[0].severity,'error')
  assert.equal(land.getObjectByName('drain-zinc').material,materials.zinc)
  assert.equal(land.getObjectByName('drain-iron').material,materials.iron)
  assert.deepEqual(land.userData.drainSeats.find(s=>s.id==='confirmed').center,local([east,north]))
  assert.deepEqual(issues.map(i=>i.id),['surveyed'])
  assert.deepEqual([locked.lon,locked.lat],[lon,lat])
  assert.equal(land.userData.drainSeats.length,2)
  assert.throws(()=>installDrains(land,[],surfaces,materials,issues),/duplicate/)
  assert.equal(inspectGround(land).road.at(...land.userData.drainSeats[0].center),undefined)
  checkSeats(land,surfaces)
}
function checkSeats(ground,surfaces){
  const lid=surface(ground,n=>/^drain-(iron|zinc)$/.test(n))
  for(const {id,center,t,d} of ground.userData.drainSeats){
    const curb=nearestCurb(center,surfaces)
    check(curb&&Math.abs(curb.gap-d.offset-d.width/2)<.081,'drain-distance',id)
    check(curb&&Math.abs(curb.t[0]*t[1]-curb.t[1]*t[0])<.025,'drain-rotation',id)
    for(const u of [-1,0,1])for(const v of [-1,1]){
      const a=u*d.width*.45,b=v*(d.length/2-.003)
      const x=center[0]+t[0]*b-t[1]*a,z=center[1]+t[1]*b+t[0]*a
      check(Math.abs(lid.at(x,z)-surfaces.road.at(x,z))<.002,'drain-height',id)
    }
  }
}
regression()
if(!process.argv.includes('--unit')){
  const {ground,streets,items,meadow,issues,surfaces,data}=await district(k=>JSON.parse(fs.readFileSync(k+'.json')),mats)
  const seats=ground.userData.drainSeats
  for(const issue of issues)if(issue.code.startsWith('drain'))check(false,issue.code,issue.id)
  checkSeats(ground,surfaces)
  const grass=surface(meadow,n=>n==='meadow')
  const IDs=new Set(),faces=new Set()
  const loc=p=>p[0].slice(0,2).map(n=>n.toFixed(2)).join(',')
  const pits=surface(ground,n=>/(^|-)void$/.test(n))
  const lids=surface(ground,n=>/^(iron|zinc)$/.test(n))
  for(const [i,side,s] of data.drains.points){
    const d=data.drains,arm=(data.connections.sections?.arms??data.arms)[i]
    const edge=arm.edges[side>0?1:0]
    const q=point(i,edge-side*(d.offset+d.width/2),s)
    const id='junction/'+i+'/'+side
    check(pits.at(...q)<-1,'missing-pit',id)
    for(const sign of [-1,1]){
      const x=d.offset+d.width/2
      const y=lids.at(...point(i,edge-side*x,s+sign*(d.length/2-.003)))
      check(Math.abs(y-data.slope*x-.018*Math.min(1,x/1.2))<.003,'drain-height',id)
    }
  }
  ground.traverse(o=>{
    if(!o.isMesh)return
    const road=/(^|-)road$/.test(o.name),pit=/(^|-)void$/.test(o.name),paint=/(^|-)line$/.test(o.name)
    if(!road&&!pit&&!paint)return
    if(IDs.has(o.geometry.uuid))check(false,'duplicate-mesh',o.name)
    IDs.add(o.geometry.uuid)
    triangles(o,p=>{
      if(paint){
        if(intersects(surfaces.walk,p))check(false,'paint-curb',loc(p))
        return
      }
      if(road){
        if(intersects(pits,p))check(false,'uncut-road',loc(p))
        const key=p.map(v=>v.join(',')).sort().join('|')
        if(faces.has(key))check(false,'duplicate-road',loc(p))
        faces.add(key)
      }
      if(intersects(grass,p))check(false,pit?'grass-pit':'grass-road',loc(p))
    })
  })
  for(const id of streets.userData.missingCenters)check(false,'missing-paired-section',id)
  checkSeams(streets)
  const lines=streets.getObjectByName('center-line')
  for(const run of streets.userData.centers)checkCenter(lines,run)
  const drains=items.filter(i=>i.kind==='drain')
  const stale=drains.filter(i=>surfaces.road.at(...local([i.lon,i.lat]))==null).length
  console.log(JSON.stringify({sourceOffRoad:stale,drains:seats.length,existing:data.drains.points.length,straight:streets.userData.centers.filter(o=>o.straight).length}))
}
console.log(JSON.stringify({errors:failures.size,locations:[...failures].slice(0,15)}))
if(failures.size)process.exitCode=1
