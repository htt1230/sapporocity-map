import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {make,empty,readPatch,buildArea,asGeoJSON} from '../../src/area.js'
import {models} from '../../src/renderer/facilities.js'
import {busStopFactory,paintBusStopName} from '../../src/renderer/facility-bus-stop.js'
import {planFacilities} from '../../src/generators/placement.js'
import * as T from '../../three.module.min.js'

const dir=new URL('../../data/areas/takuhoku-7-2/',import.meta.url)
const read=(name,base=dir)=>JSON.parse(readFileSync(new URL(name,base)))
const release=read('current.json').release
const data=new URL('releases/'+release+'/',dir)
const source={base:read('roads.json',data),traffic:read('traffic.json',data)}
const old=buildArea(source,empty())
const existing=old.items.find(o=>o.kind==='pole')
assert.ok(existing)
const stop=make('busStop','manual-test-bus-stop',{
  lon:existing.lon,lat:existing.lat,rotation:95,source:'手動・テスト用',
  status:'未設定',stopName:'拓北7条2丁目',stopNameRoman:'Takuhoku 7 jo 2 chome',
})
const patch=empty();patch.items[stop.id]=stop
assert.ok(models.some(m=>m.kind==='busStop'&&m.id===stop.modelId))
const result=buildArea(source,readPatch(JSON.parse(JSON.stringify(patch))))
assert.equal(result.items.length,old.items.length+1)
const inserted=result.items.find(o=>o.id===stop.id)
for(const k of ['stopName','stopNameRoman','rotation','lon','lat'])assert.equal(inserted[k],stop[k])
assert.equal(readPatch(JSON.parse(JSON.stringify(asGeoJSON(result,patch)))).items[stop.id].stopNameRoman,stop.stopNameRoman)
const updated=asGeoJSON(result,structuredClone(patch))
updated.features.find(f=>f.properties.id===stop.id).properties.stopName='別の停留所'
assert.equal(readPatch(updated).items[stop.id].stopName,'別の停留所')
const without=structuredClone(patch);delete without.items[stop.id];without.removed.push(stop.id)
assert.equal(buildArea(source,without).items.length,old.items.length)
assert.throws(()=>readPatch({...patch,items:{[stop.id]:{...stop,stopName:''}}}),/バス停名/)
assert.throws(()=>readPatch({...patch,items:{[stop.id]:{...stop,stopNameRoman:1}}}),/バス停名/)
// Labels are generated separately; even long strings remain inside the band.
const drawn=[]
const fakeCanvas={getContext:()=>({scale(){},measureText:t=>({width:t.length*180}),fillText(t,x,y,maxWidth){drawn.push([t,x,y,maxWidth,this.font])}})}
paintBusStopName('長い停留所名を表示するための確認',stop.stopNameRoman,false,fakeCanvas)
assert.equal(fakeCanvas.width,768);assert.ok(fakeCanvas.height<200)
assert.equal(drawn.length,2);assert.equal(drawn[1][0],stop.stopNameRoman)
assert.equal(drawn[1][3],930)
const fakeSurface=(v)=>({at:()=>v,nearby:()=>[]})
const ground={road:fakeSurface(undefined),paint:fakeSurface(undefined),walk:fakeSurface(.17)}
const placed=planFacilities({items:[inserted]},ground)
assert.equal(placed.items[0].groundY,.17)
assert.equal(placed.issues.length,0)
const onRoad=planFacilities({items:[inserted]},{...ground,road:fakeSurface(0)})
assert.equal(onRoad.issues[0].code,'bus-stop-on-road')
assert.equal(onRoad.items[0].lon,stop.lon)
const binary=readFileSync(new URL('../../assets/models/chuo-bus-stop.glb',import.meta.url))
assert.equal(binary.toString('ascii',0,4),'glTF')
const glb=JSON.parse(binary.toString('utf8',20,20+binary.readUInt32LE(12)))
const panel=glb.nodes.find(n=>n.name==='Double sided printed display panel')
assert.ok(panel)
const bounds=glb.accessors[glb.meshes[panel.mesh].primitives[0].attributes.POSITION]
assert.ok(Math.abs(bounds.max[2]-.028)<1e-6&&Math.abs(bounds.min[2]+.028)<1e-6)
assert.ok(binary.length<1_000_000)
console.log('PASS: manual placement, name/roman edit, JSON/GeoJSON round-trip, deletion, validation, ground placement diagnostic, label fit, GLB alignment')
