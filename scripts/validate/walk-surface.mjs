import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from '../../three.module.min.js'
import {build} from '../../model.js'
import {walkSurface} from '../../src/walk-surface.js'
import {tileDetails} from '../../src/detail-culling.js'
import {WalkingMotion} from '../../walking.js'

// The original downward ray is the reference, including drain and lot rules.
function reference(root) {
  const caster=new T.Raycaster()
  caster.ray.direction.set(0,-1,0)
  return (x,z)=>{
    caster.ray.origin.set(x,2,z)
    const hit=caster.intersectObject(root)[0]
    if(!hit)return -.44
    return hit.object.name==='meadow'||hit.object.name.startsWith('yard-')
      ? hit.point.y : Math.max(0,hit.point.y)
  }
}

const data=JSON.parse(fs.readFileSync(new URL('../../junction.json',import.meta.url)))
data.extension={meters:25}
const mats=Object.fromEntries('road walk concrete line zinc iron cover slab joint grass void rust'
  .split(' ').map(k=>[k,new T.MeshBasicMaterial({side:T.DoubleSide})]))
const root=build(data,mats)
tileDetails(root)
const points=[]
const tested=new Set()
root.traverse(mesh=>{
  if(!mesh.isMesh||mesh.name==='grass')return
  const geo=mesh.geometry, pos=geo.attributes.position
  const n=(geo.index||pos).count/3
  const v=i=>new T.Vector3().fromBufferAttribute(pos,geo.index?geo.index.getX(i):i)
  for(let i=0;i<n;i+=Math.max(1,Math.floor(n/18))){
    const p=v(3*i).add(v(3*i+1)).add(v(3*i+2)).divideScalar(3)
    points.push([p.x,p.z])
  }
  tested.add(mesh.name)
})
for(const layer of ['road','walk','concrete','joint','iron','cover'])assert(tested.has(layer),layer)
for(let i=-20;i<=20;i++)points.push([i/4,-18],[i/4,-10],[-14,i/4])
if(process.argv[2]){
  const lines=fs.readFileSync(process.argv[2],'utf8').trim().split(/\r?\n/).slice(1)
  for(const line of lines){
    const [x,y,z]=line.split(',').slice(15,18).map(Number)
    if(y<3)points.push([x,z])
  }
}
const before=reference(root),after=walkSurface(root,-.44)
function check(a,b,x,z){
  const y=a(x,z), actual=b(x,z)
  assert(Math.abs(y-actual)<1e-6,JSON.stringify({x,z,y,actual}))
}
for(const [x,z] of points)check(before,after,x,z)

function replay(floor){
  const walker=new WalkingMotion(()=>0)
  walker.reset(0,-14,floor)
  const poses=[]
  for(let i=0;i<180;i++){
    walker.update(1/60,3,0,false,floor,{minX:-40,maxX:40,minZ:-40,maxZ:40})
    poses.push(walker.pose)
  }
  return poses
}
const expected=replay(before)
assert(expected.some(p=>p.fallen))
assert.deepEqual(replay(after),expected)

const small=new T.Group()
const lot=new T.Mesh(new T.PlaneGeometry(4,4).rotateX(-Math.PI/2),mats.walk)
lot.name='yard-test'
lot.position.set(-2,-.25,2)
small.add(lot)
const first=walkSurface(small,-.44)
assert.equal(first(-2,2),-.25)
assert.equal(first(-7,2),-.44)
lot.position.y=.34
const updated=walkSurface(small,-.44)
assert.equal(updated(-2,2),.34)
assert.equal(updated(-2,2),.34)
const measure=(fn,n)=>{
  const start=performance.now()
  for(let i=0;i<n;i++)for(const [x,z] of points)fn(x,z)
  return +((performance.now()-start)/(n*points.length)).toFixed(4)
}
console.log(JSON.stringify({points:points.length,poses:expected.length,errors:0,
  rayMs:measure(before,1),indexedMs:measure(after,20)}))
