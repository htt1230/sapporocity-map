// Run from the repository root, after scripts/survey/pipeline.py.
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {parseArgs} from 'node:util'
import {geo} from '../../src/geo.js'
import {mergeReviewed,resolveSurvey} from '../../src/generators/housing-survey.js'
import {withRoofReview} from '../../src/generators/roof-review.js'
import {houseModel} from '../../samples/housing/model.js'
import {pack} from './glb.mjs'
import {browserTask,origin} from './browser.mjs'

const {values:{area,force,house,roofs}}=parseArgs({options:{area:{type:'string',default:'takuhoku-7-2'},force:{type:'boolean'},house:{type:'string'},roofs:{type:'boolean'}}})
assert.match(area,/^[a-z0-9-]+$/)
const source='data/areas/'+area+'/', output='samples/housing/'
const cache='survey/derived/'+area+'/library/'
const read=(file,fallback)=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):fallback
const load=k=>read(source+k+'.json')
const hash=data=>createHash('sha256').update(data).digest('hex')
function write(file,data){
  if(typeof data!=='string'&&!Buffer.isBuffer(data))data=JSON.stringify(data)+'\n'
  if(fs.existsSync(file)&&fs.readFileSync(file).equals(Buffer.from(data)))return
  fs.writeFileSync(file+'.tmp',data)
  fs.renameSync(file+'.tmp',file)
}
for(const p of [cache,output+'data',output+'glb',output+'thumb'])fs.mkdirSync(p,{recursive:true})
const pilot=load('housing-survey'),survey=mergeReviewed(pilot,load('housing-approved'))
const roofReview=load('housing-roofs')
const housing=withRoofReview(load('housing'),roofReview,survey),work=load('housing-work'),gis=load('housing-gsi')
const lod1=load('housing-lod1')
const release=load('current').release,fgd=load('releases/'+release+'/fgd')
const sources=read('survey/sapporo/kita-ku/takuhoku/'+area+'-housing.json',{})
const {entries,models,issues}=resolveSurvey(fgd,housing,survey)
assert.equal(issues.length,0)
const registry=read(output+'registry.json',{})
const revisions=read(output+'facade-revisions.json',{})
const all=new Map(read(output+'catalog.json',[]).map(row=>[row.no,row]))
const byId=new Map(housing.houses.map(h=>[h.id,h]))
const order=[...new Set([...Object.keys(pilot.buildings),...byId.keys()])]
assert.equal(order.length,byId.size)
let next=Math.max(0,...Object.values(registry).map(Number))+1
for(const id of order)registry[area+'/'+id]??=String(next++).padStart(3,'0')
assert.equal(new Set(Object.values(registry)).size,Object.keys(registry).length)
write(output+'registry.json',JSON.stringify(registry,null,2)+'\n')
const version=hash(['scripts/library/build.mjs','scripts/library/glb.mjs','samples/housing/model.js','samples/housing/thumbnail.js',
  ...['housing','roof-review','housing-survey','yards','gardens','meadow','residential-materials'].map(k=>'src/generators/'+k+'.js')
].map(k=>hash(fs.readFileSync(k))).join())
const html=no=>`<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>家屋${no} ｜ 住宅ライブラリ</title><link rel="stylesheet" href="library.css"></head>
<body data-house="${no}"><main id="viewer"></main><script type="module" src="viewer.js"></script></body></html>
`
const queue=[]
let previous,generated=0
assert(!(house&&roofs),'Select houses or reviewed roofs')
const requested=new Set(house?.split(','))
const selected=roofs?order.filter(id=>byId.get(id).aerialRoof||read(output+'data/'+registry[area+'/'+id]+'.json')?.profile.aerialRoof)
  .sort((a,b)=>(roofReview.buildings[a]?.street??'').localeCompare(roofReview.buildings[b]?.street??'')):
  order.filter(id=>!house||requested.has(registry[area+'/'+id])||requested.has(id))
if(house)assert.equal(selected.length,requested.size,'Unknown or duplicate house')
assert.ok(selected.length,'Unknown house')
for(const id of selected){
  const profile=byId.get(id), row=entries[id], model=models[id], manual=survey.buildings[id], task=work.buildings[id]
  const no=registry[area+'/'+id],label='家屋'+no
  const shape=model?.shape??row.outline
  const ref=manual?.primaryView
  const refs=new Set([ref,...Object.values(row.walls).map(w=>w.source),...manual?.site?.source??[]].filter(Boolean))
  const views=Object.fromEntries([...refs].map(k=>[k,survey.views[k]]))
  const observation=housing.observations?.[id]
  const xs=shape.map(p=>p[0]),zs=shape.map(p=>p[1])
  const originXZ=[(Math.max(...xs)+Math.min(...xs))/2,(Math.max(...zs)+Math.min(...zs))/2]
  const observed=Object.keys(model?.facades??{}).map(Number)
  const face=observed.find(i=>model.facades[i].source===ref)??observed[0]??profile.front
  const front=[shape[face],shape[(face+1)%shape.length]]
  const angle=Math.atan2(front[1][1]-front[0][1],front[1][0]-front[0][0])
  const extent=a=>{
    const v=shape.map(([x,z])=>x*Math.cos(a)+z*Math.sin(a))
    return Math.max(...v)-Math.min(...v)
  }
  const size=[extent(angle),extent(angle+Math.PI/2),row.height]
  const [lon,lat]=geo(originXZ)
  const status=task.status==='比較検証済み'&&manual?.comparison?.complete?'比較検証済み':model?'部分反映':'資料不足'
  const summary={no,label,area,id,gsiId:gis[id].fid,gsiGmlId:gis[id].gmlId,floors:row.floors,roof:model?.roofForm??null,
    finish:model?.finish??null,paint:model?.paint??null,status,review:task.status,observed:observed.length,walls:shape.length,
    height:row.height,openingCount:observed.length?observed.reduce((n,i)=>n+(model.facades[i].windows?.length??0),0):null}
  const solid=lod1?.[id]
  const sourceCheck=solid?{heightDelta:row.height-solid.height,footprintIoU:solid.footprintIoU,
    modifiedFootprint:JSON.stringify(row.outline)!==JSON.stringify(shape)}:null
  const record={...summary,solid,sourceCheck,release,profile,gsi:gis[id],location:{lat,lon},origin:originXZ,size,front,
    footprint:profile.supplement??fgd.buildings[profile.index],shape,roofSample:row.roofSample,check:task,wallData:row.walls,
    survey:manual?{views,buildings:{[id]:manual}}:null,
    archive:observation?{active:false,observation,views:sources.streetView?.filter(v=>v.pano===observation.survey)}:null,
    sources:{geodata:housing.source,aerial:sources.aerial,orthophoto:'https://maps.gsi.go.jp/#19/'+lat+'/'+lon+'/&base=seamlessphoto&ls=seamlessphoto&disp=1'},
    model:'glb/'+no+'.glb',thumbnail:'thumb/'+no+'.png'}
  const destination=revisions[id]??record.model
  const token=hash(version+JSON.stringify([profile,record.footprint,record.survey,record.gsi,record.status,destination]))
  const stamp=cache+no+'.json'
  const checkpoint=read(stamp,{})
  const current=!force&&checkpoint.token===token
  write(output+no+'.html',html(no))
  write(output+'data/'+no+'.json',record)
  if(force||(checkpoint.meshToken??checkpoint.token)!==token||!fs.existsSync(output+destination)){
    const group=houseModel(record,previous)
    previous=group
    assert.equal(group.userData.openings.length,record.openingCount??0)
    assert.equal(group.userData.bases[0].height,row.height)
    write(output+destination,pack(group,record))
    write(stamp,{meshToken:token,token:current?token:null})
    generated++
  }
  if(!current||!fs.existsSync(output+record.thumbnail))queue.push({record,stamp,token})
  all.set(no,summary)
}
if(queue.length)await browserTask(async page=>{
  await page.goto(origin+'/render')
  await page.evaluate(async()=>{window.snap=(await import('/samples/housing/thumbnail.js')).thumbnail})
  // Maintain the street order. A checkpoint is written after each thumbnail.
  for(const {record,stamp,token} of queue){
    const png=await page.evaluate(r=>window.snap(r),record)
    write(output+record.thumbnail,Buffer.from(png,'base64'))
    write(stamp,{token,meshToken:token})
  }
})
write(output+'catalog.json',[...all.values()].sort((a,b)=>Number(a.no)-Number(b.no)))
console.log(JSON.stringify({total:order.length,selected:selected.length,generated,thumbnails:queue.length,cached:selected.length-queue.length}))
