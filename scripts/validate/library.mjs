import fs from 'node:fs'
import assert from 'node:assert/strict'
import {GLTFLoader} from '../../assets/models/vendor/GLTFLoader.js'
import {houseModel} from '../../samples/housing/model.js'
import {mergeReviewed,resolveSurvey} from '../../src/generators/housing-survey.js'
import * as T from '../../three.module.min.js'

const dir='samples/housing/'
const read=k=>JSON.parse(fs.readFileSync(k,'utf8'))
const registry=read(dir+'registry.json')
const revisions=read(dir+'facade-revisions.json')
const catalog=read(dir+'catalog.json')
const loader=new GLTFLoader()
let previous,loaded=0,verified=0,observed=0
const areas=new Map()
for(const entry of catalog){
  const {area,no,id}=entry
  if(!areas.has(area)){
    const source=k=>read('data/areas/'+area+'/'+k+'.json')
    const housing=source('housing'),survey=mergeReviewed(source('housing-survey'),source('housing-approved'))
    const fgd=source('releases/'+source('current').release+'/fgd')
    const result=resolveSurvey(fgd,housing,survey)
    assert.equal(result.issues.length,0)
    areas.set(area,{...result,fgd,housing})
  }
  const {entries,models,fgd,housing}=areas.get(area)
  const row=read(dir+'data/'+no+'.json')
  assert.equal(row.profile.id,id)
  assert.equal(registry[area+'/'+id],no)
  assert.equal(row.gsi.fid,entry.gsiId)
  assert.ok(row.gsi.gmlId)
  const primary=housing.houses.find(h=>h.id===id)
  assert.deepEqual(row.footprint,primary.supplement??fgd.buildings[primary.index])
  assert.deepEqual(row.shape,models[id]?.shape??entries[id].outline)
  assert.equal(row.height,entries[id].height)
  const group=houseModel(row,previous)
  previous=group
  assert.equal(group.userData.bases[0].y,0)
  assert.equal(group.userData.bases[0].height,row.height)
  assert.equal(group.userData.openings.length,row.openingCount??0)
  if(models[id])observed++
  if(entry.status==='比較検証済み')verified++
  const html=fs.readFileSync(dir+no+'.html','utf8')
  assert.ok(html.includes('data-house="'+no+'"')&&html.includes('src="viewer.js"'))
  const image=fs.readFileSync(dir+row.thumbnail)
  assert.ok(image.length>1000&&image.readUInt32BE(16)===480)
  for(const modelPath of new Set([row.model,revisions[id]??row.model])){
    const file=fs.readFileSync(dir+modelPath)
    assert.equal(file.readUInt32LE(8),file.length)
    const json=JSON.parse(file.subarray(20,20+file.readUInt32LE(12)).toString())
    assert.equal(json.nodes[0].extras.plateauId,id)
    assert.ok(json.meshes[0].primitives.length)
    // Decode the binary geometry with the existing Three loader, without DOM image decoding.
    for(const img of json.images??[]){
      const b=json.bufferViews[img.bufferView]
      assert.equal(file.readUInt32BE(28+file.readUInt32LE(12)+b.byteOffset),0x89504e47)
    }
    for(const p of json.meshes[0].primitives)delete p.material
    delete json.materials
    delete json.textures
    delete json.images
    const header=Buffer.from(JSON.stringify(json))
    const bytes=Buffer.from(file)
    bytes.fill(32,20,20+bytes.readUInt32LE(12))
    bytes.set(header,20)
    const parsed=await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
    const box=new T.Box3().setFromObject(parsed.scene)
    assert.ok(!box.isEmpty()&&box.max.y>=row.height-.01)
    parsed.scene.traverse(m=>{if(m.geometry)assert.ok(m.geometry.attributes.position.array.every(Number.isFinite))})
    loaded++
  }
}
assert.equal(new Set(catalog.map(r=>r.no)).size,catalog.length)
for(const {entries} of areas.values())assert.ok(Object.keys(entries).every(id=>catalog.some(r=>r.id===id)))
console.log(JSON.stringify({pages:catalog.length,glb:loaded,observed,verified,errors:0}))
