import reporter from "./report.cjs"
import {resolve} from 'node:path'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {buildArea,empty,readPatch,asGeoJSON,xy} from '../../src/area.js'
import {local,geo,distance} from '../../src/geo.js'
import {buildRoads,clipRoads} from '../../src/generators/roads.js'
import * as T from '../../three.module.min.js'
import {buildMeadow} from '../../src/generators/meadow.js'
import {alignment} from '../../alignment.js'

await reporter.runReport('district', ({generated, metrics}) => {
  const get=name=>JSON.parse(readFileSync(process.env.VALIDATION_AREA_DIR ? resolve(process.env.VALIDATION_AREA_DIR,name+'.json') : new URL('../../data/areas/takuhoku-7-2/'+name+'.json',import.meta.url)))
  const source={base:get('roads'),traffic:get('traffic')}
  const a=buildArea(source,empty())
  assert.deepEqual(a,buildArea(source,empty()))
  assert.equal(a.roads.length,source.base.roads.length)
  assert.ok(a.nodes.length>0)
  assert.equal(new Set(a.items.map(o=>o.id)).size,a.items.length)
  Object.assign(generated, { roads:a.roads.length, nodes:a.nodes.length, facilities:a.items.length })
  metrics.facilitiesByKind=Object.fromEntries(Object.entries(Object.groupBy(a.items,o=>o.kind)).map(([k,v])=>[k,v.length]))
  metrics.speeds=a.items.filter(o=>o.kind==='sign').map(o=>o.speed||o.modelId)
  const axes=a.roads.map(r=>[alignment(r.points.map(local),{tolerance:.36,blend:12}),r.width/2])
  for(const o of a.items){
    assert.ok(Number.isFinite(o.lat)&&Number.isFinite(o.lon)&&o.updatedAt&&o.source&&o.status)
    if(o.kind==='sign'||o.kind==='grass'){
      const p=xy(o)
      for(const [axis,half] of axes)assert.ok(distance(p,axis.point(axis.nearest(p)))>=half-.05,o.id)
    }
    if(o.modelId==='speed')assert.ok(a.regulations.some(r=>r.speed===o.speed))
  }
  const signal=a.items.find(o=>o.kind==='signal')
  const old=empty()
  const arm=a.nodes.find(n=>n.id===signal.junctionId).arms.find(r=>r.roadId===signal.roadId)
  const oldId='signal:'+arm.roadId+':'+arm.end
  old.items[oldId]={...signal,id:oldId,rotation:42}
  const migrated=buildArea(source,old)
  assert.equal(migrated.items.length,a.items.length)
  assert.equal(migrated.items.find(i=>i.id===signal.id).rotation,42)
  assert.equal(migrated.signalOverrides.size,1)
  delete old.items[oldId]
  old.removed.push(oldId)
  assert.equal(buildArea(source,old).items.length,a.items.length-1)
  assert.equal(a.signalOverrides.size,0)
  assert.equal(a.items.filter(i=>i.kind==='sign').length,9)
  const patch=empty()
  patch.items[signal.id]={...signal,rotation:51,status:'確認済み'}
  const road=a.roads.find(r=>!r.connector)
  patch.roads[road.id]={width:road.width+.2}
  patch.removed.push(a.items.find(o=>o.kind==='cover').id)
  const regen=buildArea(source,readPatch(JSON.parse(JSON.stringify(patch))))
  assert.equal(regen.items.find(o=>o.id===signal.id).rotation,51)
  assert.equal(regen.roads.find(r=>r.id===road.id).width,road.width+.2)
  assert.equal(regen.items.length,a.items.length-1)
  assert.deepEqual(readPatch(JSON.parse(JSON.stringify(asGeoJSON(regen,patch)))),patch)
  const exported=asGeoJSON(regen,structuredClone(patch))
  exported.features.find(f=>f.properties.id===signal.id).geometry.coordinates[0]+=.000001
  assert.notEqual(readPatch(exported).items[signal.id].lon,signal.lon)
  const fixture={boundary:[[-10,-10],[10,-10],[10,10],[-10,10]].map(geo),
    roads:[0,12,20].map(z=>({points:[[-100,z],[100,z]].map(geo),width:6,left:1,right:1,id:String(z)}))}
  const clipped=clipRoads(fixture)
  assert.equal(clipped.length,2)
  for(const r of clipped)assert.ok(Math.abs(distance(...r.points.map(local))-20)<.01)
  const m=buildRoads(a,{})
  let triangles=0
  m.traverse(o=>{if(o.isMesh){for(const attr of Object.values(o.geometry.attributes))assert.ok(attr.array.every(Number.isFinite));triangles+=o.geometry.attributes.position.count/3}})
  generated.roadTriangles=triangles
  assert.ok(triangles>0)
  // A straight 8 m road divides a 20 × 20 m test block. The road extends
  // beyond both edges, so area alone cannot hide a leak into the carriageway.
  const roadMesh=new T.Mesh(new T.PlaneGeometry(8,28).rotateX(-Math.PI/2))
  roadMesh.name='road'
  const block=buildMeadow({boundary:fixture.boundary},roadMesh,{grass:new T.MeshStandardMaterial()})
  const vertices=block.getObjectByName('meadow').geometry.attributes.position
  let area=0
  for(let i=0;i<vertices.count;i+=3){
    const pts=[0,1,2].map(j=>new T.Vector3().fromBufferAttribute(vertices,i+j))
    for(const p of pts)assert.ok(Math.abs(p.x)<=10.0001&&Math.abs(p.z)<=10.0001)
    assert.ok(pts.every(p=>p.x<=-3.9999)||pts.every(p=>p.x>=3.9999))
    area+=new T.Triangle(...pts).getArea()
  }
  assert.ok(Math.abs(area-240)<.001)
  for(const x of [0,6,11]){
    const ray=new T.Raycaster(new T.Vector3(x,2,0),new T.Vector3(0,-1,0))
    assert.equal(ray.intersectObject(block).length>0,x===6)
  }
  metrics.meadowAreaM2=area
})
