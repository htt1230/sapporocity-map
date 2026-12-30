// Write only alternate models. Never write to the canonical glb/ directory.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {estimates} from '../../src/generated/roof-estimates.js'
import {streetProfile} from '../../src/generators/roof-estimate.js'
import {houseModel} from '../../samples/housing/model.js'
import {pack} from './glb.mjs'
const dir='samples/housing/'
const targets=[]
let previous
for(const [id,e] of Object.entries(estimates)){
  if(process.argv.includes('--paired')&&!e.paired)continue
  assert.match(e.no,/^\d{3}$/)
  const row=JSON.parse(fs.readFileSync(dir+'data/'+e.no+'.json'))
  assert.equal(row.id,id)
  assert.equal(e.fid,row.gsiId)
  assert(!row.archive&&!row.survey?.buildings?.[id])
  const input=row.profile
  for(const x of [streetProfile(input,row.shape,true),streetProfile(input,row.shape.slice(1)),streetProfile({...input,height:input.height+1},row.shape)])
    assert(!x.ridgeEstimate)
  if(e.paired){
    for(const aerialRoof of [undefined,{...input.aerialRoof,token:'changed'},{...input.aerialRoof,color:'#000000'}])
      assert(!streetProfile({...input,aerialRoof},row.shape).ridgeEstimate)
  }
  row.profile=streetProfile(input,row.shape)
  assert.equal(row.profile.ridgeEstimate,e)
  row.status='屋根推定・道路側未確認'
  const model=houseModel(row,previous)
  previous=model
  assert.equal(model.userData.openings.length,0)
  assert.deepEqual(model.userData.bases[0].shape,row.shape)
  const edges=new Map()
  let height=-Infinity
  for(const mesh of model.children){
    const pos=mesh.geometry.attributes.position
    for(let i=0;i<pos.count;i++){
      height=Math.max(height,pos.getY(i))
      const point=k=>[pos.getX(k),pos.getY(k),pos.getZ(k)].join()
      const a=point(i),b=point(i%3===2?i-2:i+1)
      assert.notEqual(a,b)
      if(pos.getY(i)<0&&pos.getY(i%3===2?i-2:i+1)<0)continue
      const key=[a,b].sort().join('/')
      const sides=edges.get(key)??[]
      sides.push(a<b?1:-1)
      edges.set(key,sides)
    }
  }
  assert(Math.abs(height-row.height)<.001)
  for(const sides of edges.values())assert.deepEqual(sides.sort(),[-1,1])
  targets.push([e.no,pack(model,row)])
}
fs.mkdirSync(dir+'estimated',{recursive:true})
for(const [no,bytes] of targets){
  const path=dir+'estimated/'+no+'.glb'
  if(fs.existsSync(path)){
    if(!bytes.equals(fs.readFileSync(path)))throw Error('Existing variant differs: '+no)
  }else fs.writeFileSync(path,bytes,{flag:'wx'})
}
console.log({variants:targets.length,errors:0})
