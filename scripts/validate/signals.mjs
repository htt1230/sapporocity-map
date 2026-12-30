import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from '../../three.module.min.js'
import {runtime, signalCatalog} from '../../src/signal-pack.js'
import {buildFacilities, models} from '../../src/renderer/facilities.js'

const lock=JSON.parse(fs.readFileSync(new URL('../../vendor/signal/version.json',import.meta.url)))
const api=await runtime(), catalog=await signalCatalog()
const ready=catalog.filter(r=>r.available)
const counts={catalog:catalog.length,unmade:catalog.length-ready.length,registered:0,errors:0}
assert.equal(lock.three,'0.'+T.REVISION+'.0')
assert.equal(lock.records,catalog.length)
assert.equal(lock.available,ready.length)
assert.equal(new Set([...models,...catalog].map(m=>m.id)).size,models.length+catalog.length)
const settings={mode:0,green:20,blink:4,amber:3,clear:2}
const item={id:'test',lon:141.38,lat:43.158,rotation:186.3,kind:'signal',height:6.18,arm:3,axis:0}
const make=items=>buildFacilities(items,new T.Group(),{},settings)
const arrow=ready.find(r=>r.kind==='arrow')
const car=ready.find(r=>r.kind==='vertical')
const linked=(r,parentId)=>({parentId,id:'arrow-'+parentId,kind:'arrow',modelId:r.id,control:'on',direction:api.statesFor(r)[0]})
for(const r of ready){
  let h
  try{
    h=await api.createTrafficSignal({modelId:r.id,lod:2})
    assert.equal(h.record.id,r.id)
    assert(h.object3D instanceof T.Group)
    assert(h.getAnchors().arm.every(Number.isFinite))
    const states=api.statesFor(r)
    for(const [i,state] of states.entries()){h.setState(state,i);h.update(i+.2)}
    if(h.spec.countdown){h.setCountdown(0);h.setCountdown(h.spec.countdown)}
    counts.registered++
  }catch(e){counts.errors++;console.error(r.id,e.message)}
  finally{h?.dispose()}
}
assert.equal(counts.errors,0)
const unavailable=catalog.find(r=>!r.available)
const rejected=await make([unavailable,arrow].map(r=>({...item,modelId:r.id})))
assert.equal(rejected.userData.unavailableModels.length,2)
assert.equal(rejected.children.length,0)
for(const light of ['電球','LED']){
  const r=ready.find(r=>r.light===light&&r.kind==='vertical')
  const a=await api.createTrafficSignal({modelId:r.id,state:'off'})
  const b=await api.createTrafficSignal({modelId:r.id,state:'red'})
  const red=h=>h.emitters.find(e=>e.name==='red').mesh.material
  assert.notEqual(red(a),red(b))
  const constant=red(b).emissiveIntensity
  a.setState('red-flash',0)
  const values=new Set()
  for(let i=0;i<=120;i++){a.update(i/60);values.add(red(a).emissiveIntensity)}
  assert(values.size>1)
  assert.equal(red(b).emissiveIntensity,constant)
  a.dispose();b.dispose()
}
const signal={...item,modelId:car.id,arrowHead:linked(arrow,item.id)}
const model=await make([signal])
const root=model.getObjectByName('signal-pack/'+car.id)
const head=root.children[0].children[0]
const support=model.getObjectByName(item.id)
assert.equal(head.userData.modelId,car.id)
assert.equal(head.position.y,item.height)
assert(support.children.length>=2)
assert(root.children[0].position.distanceTo(support.position)<1e-6)
assert(Math.abs(root.children[0].rotation.y)<.001)
assert(model.getObjectByName('signal-pack/'+arrow.id))
model.userData.signals(22)
model.userData.disposeSignals()
assert(!model.getObjectByName('signal-pack/'+car.id))
const batch=await make([signal,{...signal,id:'second',arrowHead:null,axis:1,lon:item.lon+.000001}])
batch.userData.signals(4)
assert(batch.getObjectByName('signal-pack/'+car.id).children[0].children.some(c=>c.isInstancedMesh))
batch.userData.disposeSignals()
const old=await make([{...item,modelId:'legacy-vehicle',legacyUnchanged:true}])
assert.equal(old.children.length,0)
const pedestrian=ready.find(r=>r.id==='ho_kot14t11c4j8')
const ped={...item,kind:'pedestrian',height:3.33,arm:.52,modelId:pedestrian.id}
const walk=await make([ped])
const pedHead=walk.getObjectByName(ped.modelId)
const lit=()=>pedHead.children.filter(m=>m.material.name==='経過表示'&&m.material.emissiveIntensity>0).length
const initial=lit()
walk.userData.signals(19)
assert(initial>lit()&&lit()>0)
walk.userData.signals(21)
walk.userData.signals(25)
assert(lit()>0)
walk.userData.disposeSignals()
const crossing=await make([ped,{...ped,id:'opposite',axis:1,lon:item.lon+.000001}])
crossing.userData.signals(21)
crossing.userData.signals(45)
crossing.userData.disposeSignals()

// A new frame must not retain both LODs, even when released during a swap.
const lod=await make([signal])
const camera=new T.PerspectiveCamera()
const base=lod.getObjectByName(item.id).position
for(const [zoom,level] of [[1,0],[160,2],[72,1]]){
  camera.position.copy(base).addScalar(zoom/Math.sqrt(3))
  lod.userData.signals(2,camera)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(lod.getObjectsByProperty('name',car.id).length,1)
  assert.equal(lod.getObjectByName(car.id).userData.lod,level)
}
camera.position.copy(base)
lod.userData.signals(3,camera)
lod.userData.disposeSignals()
await new Promise(resolve=>setImmediate(resolve))
assert(!lod.getObjectByName(car.id))
console.log(JSON.stringify(counts))
