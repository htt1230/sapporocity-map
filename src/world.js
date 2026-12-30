import {load,areaId,empty,buildArea,make,position,xy} from './area.js'
import {clearApproach} from './railway/observations.js'
import {district} from './network.js'
import {resolveMouths} from './generators/junctions.js'
import {boundaries} from './generators/fgd.js'
import {prepareConnections} from './generators/connections.js'
import {local,bearing,distance} from './geo.js'
import {point} from '../surface.js'
import {utilityPlan} from './utility-plan.js'
import {core,north,armId,roadEdits,corridors} from './road-catalog.js'

const root=new URL('../',import.meta.url)
async function json(file){
  const r=await fetch(new URL(file,root),{signal:AbortSignal.timeout(30000)})
  if(!r.ok)throw Error(file+' HTTP '+r.status)
  return r.json()
}
export async function loadNetwork({corridor=true}={}){
  const [data,extension,vectors,east,west]=await Promise.all(['junction','north-extension','survey/vector',
    'survey/sapporo/kita-ku/ainosato/barato-fukui-east-sections','survey/sapporo/kita-ku/barato/barato-fukui-west-sections'].map(s=>json(s+'.json')))
  if(corridor)data.arterialBoundaries=await json('data/barato-fgd.json')
  return Object.assign(data,{northExtension:{...extension,bearing:data.bearing},vectors,eastArterial:east,westArterial:west})
}

export async function loadWorld(data,editor=false,progress){
  const registry=await json('data/areas/index.json')
  const regions=new Map()
  for(const record of registry){
    const region=record.id===areaId?district:{...record,path:new URL('data/areas/'+record.directory+'/',root)}
    if(regions.has(record.id))throw Error('地区ID重複 '+record.id)
    regions.set(record.id,{...record,region})
  }
  const cache=new Map(), pending=new Map()
  // Suppress just the white masses replaced by the railway survey,
  // including a canopy whose footprint belongs to a neighbouring area.
  const replaced=new Set(registry.flatMap(r=>r.railReplaces??[]))
  async function ensure(id){
    if(cache.has(id)||!regions.has(id))return
    if(!pending.has(id)){
      pending.set(id,load(data,regions.get(id).region).then(src=>{
        if(id!==areaId)src.base.secondary=true
        const f=src.base.fgd
        if(replaced.size&&f?.buildingInfo){
          const keep=f.buildingInfo.map((o,i)=>replaced.has(o.fid)?-1:i).filter(i=>i>=0)
          f.buildings=keep.map(i=>f.buildings[i])
          f.buildingInfo=keep.map(i=>f.buildingInfo[i])
        }
        cache.set(id,src)
        progress?.("zones",regions.get(id).name,cache.size,regions.size)
      }).finally(()=>pending.delete(id)))
    }
    return pending.get(id)
  }
  await Promise.all([...regions.keys()].filter(id=>!editor||id===areaId).map(ensure))
  return {data,cache,regions,ensure,compiled:new Map(),traffic:cache.get(areaId).traffic}
}

export function part(patch,id){
  if(!id||id===areaId)return patch
  patch.districts??={}
  return patch.districts[id]??=empty()
}
export function subset(patch,id){
  return !id||id===areaId?patch:patch.districts?.[id]??empty()
}
const fixed=(id,scope,p,fields)=>make(fields.kind,id,{...position(p),scope,source:'既存モデル',...fields})
function inventory(data){
  const list=[]
  for(const {id,p,scope,height,stay,angle,cans} of data.utilities.poles)
    list.push(fixed(id,scope,p,{kind:'pole',height:height??(angle?12.88:12.1),
      rotation:186.3-angle*180/Math.PI,transformer:!!cans.length,stay:!!stay,
      lamp:['legacy:pole:sw','legacy:pole:west'].includes(id)}))
  const poles=new Map(list.map(o=>[o.id,o]))
  for(const {id,scope,from,to,modelId} of data.utilities.wires)
    list.push(fixed(id,scope,xy(poles.get(from)),{kind:'wire',from,to,modelId}))
  list.push(fixed('legacy:guide',core,[-18.35,-5.91],{kind:'sign',modelId:'guide',rotation:96.3,height:3.95}))
  data.covers.forEach(([x,z,r],i)=>list.push(fixed('legacy:cover:'+i,core,[x,z],{kind:'cover',scale:r/.30})))
  const d=data.drains
  d.points.forEach(([i,s,t],j)=>{
    const arm=(data.connections.sections?.arms??data.arms)[i]
    const p=point(i,arm.edges[s>0?1:0]-s*(d.offset+d.width/2),t)
    list.push(fixed('legacy:drain:'+j,core,p,{kind:'drain',modelId:d.type===6?'cast-grate':'grate',finish:d.finish}))
  })
  return list
}
const signalScope=o=>o.id.includes(':arterial:')?'barato-fukui-'+(o.id.includes('ainosato')?'east':'west'):
  o.id.includes(':himawari:')?north:core
const unique=(rows,what)=>{
  const seen=new Map()
  for(const r of rows){
    if(!r.id)throw Error(what+' IDなし')
    if(!seen.has(r.id))seen.set(r.id,r)
    else if(seen.get(r.id).scope===r.scope)throw Error(what+' ID重複 '+r.id)
  }
  return [...seen.values()]
}
export function buildWorld(source,patch){
  const {cache,compiled,regions}=source
  const scopes=Object.keys(patch.districts??{}).filter(k=>!regions.has(k))
  const changes=Object.assign({},...scopes.map(k=>subset(patch,k).roads))
  const base=source.data
  const key=JSON.stringify(changes)
  let layout=source.layout
  if(!layout||layout.key!==key){
    const data={...base,arms:structuredClone(base.arms),vectors:{...base.vectors,arms:[...base.vectors.arms]},
      northExtension:structuredClone(base.northExtension)}
    roadEdits(data,changes)
    layout=source.layout={key,data}
  }
  const data=layout.data,parts=[],owned=new Set()
  const names=new Map([...regions].map(([id,r])=>[id,r.name]))
  const zones=new Map()
  for(const id of regions.keys()){
    const src=cache.get(id)
    if(!src)continue
    const {districts,...delta}=subset(patch,id)
    const sig=JSON.stringify(delta)+(id===areaId?key:'')
    let entry=compiled.get(id)
    if(entry?.sig!==sig){
      const input={...src,junction:data}
      const area=buildArea(input,delta)
      area.fgd=resolveMouths(area.fgd,area.roads)
      layout.ready=false
      const roads=area.roads.filter(r=>!owned.has(r.id))
      entry={sig,area:{...area,roads}}
      compiled.set(id,entry)
      if(id===areaId)layout.ready=false
    }
    for(const road of entry.area.roads)owned.add(road.id)
    parts.push({id,area:entry.area})
    zones.set(id,entry.area.boundary)
  }
  const primary=compiled.get(areaId).area
  if(!layout.ready){
    data.boundaries=primary.fgd?boundaries(primary.fgd):undefined
    data.frontages=parts.filter(p=>p.area.fgd?.surfaceVersion).map(({area})=>({
      query:boundaries(area.fgd),fgd:area.fgd,primary:area===primary
    }))
    prepareConnections(primary,data)
    data.utilities=utilityPlan(data)
    layout.legacy=corridors(data)
    layout.stock=inventory(data)
    layout.ready=true
  }
  const {legacy,stock}=layout
  for(const [k,v] of legacy.names)names.set(k,v)
  const roads=[],nodes=[],items=[],regulations=[]
  for(const {id,area} of parts){
    const hidden=r=>id===areaId&&(data.connections.owned.has(r.id)||data.connections.inherited.has(r.id))
    for(const road of area.roads)if(!hidden(road))roads.push({...road,scope:id})
    for(const n of area.nodes)nodes.push({...n,scope:id})
    for(const o of area.items)items.push({...o,scope:o.id.startsWith('legacy:')?signalScope(o):id})
    regulations.push(...area.regulations.map(o=>({...o,scope:id})))
  }
  roads.push(...legacy.roads)
  for(const r of legacy.roads)for(const rule of r.rules??[])regulations.push({...rule,roadId:r.id,scope:r.scope})
  for(const n of legacy.nodes){
    const arms=n.ids.flatMap(id=>{
      const r=roads.find(r=>r.id===id)
      if(!r)return []
      const pts=r.points.map(local),d=pts.map(p=>distance(p,n.p))
      const directions=[0,pts.length-1].filter(i=>d[i]>3)
      return directions.map(i=>({roadId:id,bearing:bearing(pts[i],n.p),end:i===0?1:0,width:r.width}))
    })
    const existing=nodes.find(v=>distance(v.p,n.p)<2)
    if(existing)existing.arms=[...existing.arms.filter(a=>roads.some(r=>r.id===a.roadId)),...arms]
    else nodes.push({...n,arms,scope:n.ids[0]})
  }
  // Legacy junction arms only exist after the district and corridor graphs join.
  // Never move the surveyed head to derive its approach.
  for(const o of items){
    if(!o.junctionPoint||o.positionLocked)continue
    let node,range=22
    for(const n of nodes){
      const d=distance(o.junctionPoint,n.p)
      if(n.arms.length&&d<range){node=n;range=d}
    }
    if(!node)continue
    const score=a=>Math.cos((a.bearing-o.approach)*Math.PI/180)
    const arm=node.arms.reduce((best,a)=>score(a)>score(best)?a:best)
    o.junctionId=node.id
    o.roadId=arm.roadId
  }
  const edits=new Map()
  for(const scope of scopes){
    const delta=subset(patch,scope)
    for(const o of Object.values(delta.items))edits.set(o.id,{...o,scope,positionLocked:true})
    for(const id of delta.removed)edits.set(id,null)
  }
  data.editorItems=edits
  data.covers=base.covers.filter((_,i)=>!edits.has('legacy:cover:'+i))
  data.drains={...base.drains,points:base.drains.points.filter((_,i)=>!edits.has('legacy:drain:'+i))}
  const stockIds=new Set(stock.map(o=>o.id))
  for(const original of stock){
    const o=edits.has(original.id)?edits.get(original.id):original
    if(!o)continue
    const native=o.modelId==='guide'||(!edits.has(o.id)&&
      !(o.kind==='wire'&&(edits.has(o.from)||edits.has(o.to))))
    items.push({...o,native})
  }
  for(const o of edits.values())if(o&&!stockIds.has(o.id))items.push(o)
  const approaches=parts.flatMap(({area})=>(area.railway?.features??[]).filter(o=>o.kind==='crossing'&&o.type==='pedestrian'&&o.approachLength))
  if(approaches.length)for(const pole of items){
    if(pole.kind!=='pole'||pole.native||pole.positionLocked||pole.status!=='推定配置'||pole.source!=='道路断面から推定')continue
    const shifted=clearApproach(xy(pole),approaches,compiled.get(pole.scope)?.area.blocked)
    if(shifted)Object.assign(pole,position(shifted),{placementAdjustment:'railway-approach'})
  }
  const byId=new Map(items.map(o=>[o.id,o]))
  const facilities=unique(items.filter(o=>o.kind!=='wire'||(byId.has(o.from)&&byId.has(o.to))).map(o=>
    o.kind==='wire'?{...o,lat:byId.get(o.from).lat,lon:byId.get(o.from).lon}:o),'設備')
  const all=unique(roads,'道路')
  return {data,primary,parts,roads:all,items:facilities,regulations,nodes:unique(nodes,'交差点'),names,zones,boundary:primary.boundary,
    renderArea:{...primary,siteChecks:new Map(parts.map(({id,area})=>[id,area.blocked])),items:facilities.filter(o=>!o.native),nativePoles:facilities.filter(o=>o.native&&o.kind==='pole')}}
}
