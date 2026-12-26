import {siteTerrain} from '../../src/generators/site-terrain.js'
import {buildMeadow} from '../../src/generators/meadow.js'
import {residences} from '../../src/generators/housing.js'
import {resolveSurvey,mergeReviewed} from '../../src/generators/housing-survey.js'
import {geo} from '../../src/geo.js'
import {triangles} from '../../src/generators/ground.js'
import * as T from '../../three.module.min.js'
import assert from 'node:assert/strict'
import fs from 'node:fs'

export function verifyGround(dir,area,ground,mats,fgd){
 const read=k=>JSON.parse(fs.readFileSync(dir+'/'+k+'.json'))
 const housing=read('housing'),survey=mergeReviewed(read('housing-survey'),read('housing-approved'))
 const {sites,models,issues}=resolveSurvey(fgd,housing,survey,read('residential-sites'))
 assert.deepEqual(issues,[])
 const field=siteTerrain(area,ground)
 const homes=residences(fgd,housing.houses,models,sites,field)
 const plot=buildMeadow(area,ground,mats,0,homes,field)
 const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0))
 const check=([x,z])=>{
   ray.ray.origin.set(x,4,z)
   return ray.intersectObject(plot)[0]?.point.y
 }
 let edgeCount=0,max=0,areaM2=0,maxGap=0
 plot.traverse(o=>{
   if(!o.isMesh)return
   triangles(o,points=>{
     const [[x,z],[u,v],[r,s]]=points
     areaM2+=Math.abs((u-x)*(s-z)-(v-z)*(r-x))/2
     for(const [a,b,y] of points){
       assert.ok(Number.isFinite(y))
     }
   })
 })
 const floors=homes.userData.bases
 assert.equal(floors.length,housing.houses.length)
 for(const {y,shape} of floors){
   const values=shape.map(([x,z])=>field.at(x,z))
   assert.ok(Math.abs(y-values.reduce((a,b)=>a+b,0)/values.length)<1e-6)
   for(const level of values)maxGap=Math.max(maxGap,Math.abs(level-y))
 }
 // Ground cells directly behind the walk. Only check unobstructed land, not end caps.
 ground.traverse(o=>{
   if(!o.isMesh||!/(^|-)slab$/.test(o.name))return
   const {position:p}=o.geometry.attributes
   for(let i=0;i<p.count;i+=3){
     const [a,b,c]=[i,i+1,i+2].sort((u,v)=>p.getY(v)-p.getY(u))
     if(p.getY(b)-p.getY(c)<.05)continue
     const x=(p.getX(a)+p.getX(b))/2,z=(p.getZ(a)+p.getZ(b))/2
     const dx=p.getX(b)-p.getX(a),dz=p.getZ(b)-p.getZ(a),l=Math.hypot(dx,dz)
     if(l<.06)continue
     const y=(p.getY(a)+p.getY(b))/2
     for(const k of [-.001,.001]){
       const v=check([x+dz*k/l,z-dx*k/l])
       if(v==null)continue
       max=Math.max(max,Math.abs(y-v));edgeCount++
     }
   }
 })
 let tested=0,clearance=-Infinity
 for(const {x,z,bottom} of homes.userData.supports){
   assert.ok(bottom<=field.at(x,z)+1e-6)
   const land=check([x,z])
   if(land==null)continue
   tested++
   clearance=Math.max(clearance,bottom-land)
 }
 assert.ok(tested>0)
 const summary={tested,clearance,houses:floors.length,min:Math.min(...floors.map(h=>h.y)),max:Math.max(...floors.map(h=>h.y)),maxGap,edgeCount,maxEdgeError:max,areaM2,finishes:plot.children.length,openings:homes.userData.openings.length}
 console.log(JSON.stringify(summary))
 assert.ok(clearance<.003)
 assert.ok(edgeCount>0 && max<.01)
 const test={boundary:[[-10,-10],[10,-10],[10,10],[-10,10]].map(geo)}
 const strip=new T.Mesh(new T.PlaneGeometry(2,22).rotateX(-Math.PI/2))
 strip.name='walk'
 const p=strip.geometry.attributes.position
 for(let i=0;i<p.count;i++)p.setY(i,.18+p.getZ(i)*.01)
 const slope=buildMeadow(test,strip,mats)
 for(const z of [-8,0,6]){
   ray.ray.origin.set(1.0001,1,z)
   assert.ok(Math.abs(ray.intersectObject(slope)[0].point.y-.18-z*.01)<.001)
   ray.ray.origin.set(0,1,z)
   assert.equal(ray.intersectObject(slope).length,0)
 }
}
