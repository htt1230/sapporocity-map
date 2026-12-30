import {adjustFaces} from './generators/face-edits.js'
import { activeDistrictPath } from './district-release.js'
import { loadWalkEdits, applyWalkEdits } from './walk-edits.js'
import { boundaries } from './generators/fgd.js'
import { registerEquipment, surveyedUtilities, district } from './network.js'
import {geo,local,bearing,distance} from './geo.js'
import {clipRoads} from './generators/roads.js'
import {nearWall} from './generators/housing.js'
import {alignment} from '../alignment.js'
import {legacySignals} from './legacy-signals.js'

export const areaId=district.id, key='roadmodule:district:'+areaId+':1'
export const labels={signal:'車両信号',pedestrian:'歩行者信号',sign:'道路標識',pole:'電柱',wire:'電線',cover:'マンホール',drain:'グレーチング',grass:'草',busStop:'バス停'}
export const statuses=['未設定','推定配置','データ取得済み','確認済み']
export const empty=()=>({areaId,version:1,roads:{},items:{},removed:[]})
export const position=p=>{const [lon,lat]=geo(p);return {lon,lat}}
export const xy=o=>local([o.lon,o.lat])
export const coord=o=>[o.lat,o.lon]
const presets={signal:['',5.7],pedestrian:['',3.1],pole:['concrete',11.8],wire:['high',0],cover:['round',0],drain:['grate',0],grass:['grass',0],sign:['stop',2.6],busStop:['chuo-bus-stop',0]}
export function make(kind,id,fields){
  const [modelId,height]=presets[kind]
  return {id,kind,modelId,height,scale:1,rotation:0,roadId:null,junctionId:null,
    status:'推定配置',source:'道路断面から推定',updatedAt:'2026-12-21T00:00:00+09:00',
    ...(['signal','pedestrian'].includes(kind)?{hood:true,arm:kind==='signal'?3:0,orientation:'vertical',post:true,arrow:''}:{}),
    ...(kind==='busStop'?{stopName:'停留所名',stopNameRoman:''}:{}),
    ...fields}
}
export async function load(existing,region=district) {
  const path=await activeDistrictPath(region.path)
  async function get(url) {
    const r=await fetch(url,{signal:AbortSignal.timeout(30000)})
    if(!r.ok) throw Error(url.pathname+' HTTP '+r.status)
    return r.json()
  }
  const [base,traffic,junction,vectors,fgd]=await Promise.all([
    get(new URL('roads.json',path)),get(new URL('traffic.json',path)),
    existing ?? get(new URL('../junction.json',import.meta.url)),
    existing?.vectors ?? get(new URL('../survey/vector.json',import.meta.url)),
    region.fgd ? get(new URL('fgd.json',path)) : null,
  ])
  if(fgd?.buildingInfo && base.fgdBuildings){
    // Published immutable FGD bundles can use a release-bound sidecar.
    // New staged releases carry the match in the verified building record.
    const map=region.plateau && !fgd.plateauStats ? await get(new URL(region.plateau,region.path)) : null
    const models=map && path.pathname.endsWith('/'+map.release+'/') ? map.models : null
    for(const info of fgd.buildingInfo){
      const m=info.plateau??models?.[info.fid]
      if(m && info.heightSource==='assumed' && m.height>0){
        info.plateau=m
        info.height=m.height
        info.heightSource='PLATEAU/'+m.source
      }
    }
  }
  if (region.sites && fgd && base.fgdBuildings) {
    const sites=await get(new URL(region.sites,region.path)).catch(()=>null)
    if (sites && (path.pathname.endsWith('/'+sites.release+'/') || fgd.siteSourceRelease===sites.release)) base.sites=sites
  }
  if(fgd && !base.fgdBuildings) fgd.buildings=[]
  base.fgd=fgd && applyWalkEdits(fgd,loadWalkEdits(base.code))
  return {base,traffic,signalSettings:junction.signals,junction:{...junction,vectors}}
}
export function junctions(roads){
  const nodes=[]
  for(const r of roads) for(const end of [0,1]){
    const pp=r.points, p=local(end?pp.at(-1):pp[0]), q=local(end?pp.at(-2):pp[1])
    let node=nodes.find(n=>distance(n.p,p)<1.5)
    if(!node){node={p,id:'j:'+r.id+':'+end,arms:[]};nodes.push(node)}
    node.arms.push({roadId:r.id,end,bearing:bearing(q,p),width:r.width})
  }
  return nodes.filter(n=>n.arms.length>=2)
}
export function approach(node,arm,kind){
  const a=(arm.bearing-6.3)*Math.PI/180, dx=Math.sin(a), dz=-Math.cos(a)
  const side=arm.width/2+.56-(kind==='signal'?3:0), d=kind==='signal'?10:-8
  return {roadId:arm.roadId,junctionId:node.id,approach:arm.bearing,rotation:(arm.bearing+180)%360,
    ...position([node.p[0]+d*dx+dz*side,node.p[1]+d*dz-dx*side])}
}
function inheritedSignals(nodes, settings, junctionData) {
  const rad = Math.PI / 180
  return legacySignals(settings?.pedLayouts,junctionData).map(plan => {
    const { id, kind, mast, local: [u, v], yaw, mountYaw = yaw, arm, height } = plan
    const [x, z] = mast
    const rotation = (186.3 - yaw / rad + 360) % 360
    const approach = (rotation + 180) % 360
    const difference = other => Math.abs(Math.atan2(Math.sin((other - approach) * rad), Math.cos((other - approach) * rad)))
    const node = nodes.reduce((nearest, n) =>
      distance(n.p, plan.junction) < distance(nearest?.p ?? [Infinity, Infinity], plan.junction) ? n : nearest, null)
    const junction = node && distance(node.p, plan.junction) < 22 ? node : null
    const target = junction?.arms.reduce((best, a) => difference(a.bearing) < difference(best.bearing) ? a : best)
    const delta = yaw - mountYaw
    return make(kind, id, {
      ...position([x + u * Math.cos(mountYaw) + v * Math.sin(mountYaw), z - u * Math.sin(mountYaw) + v * Math.cos(mountYaw)]),
      junctionPoint:plan.junction, approach, rotation, arm, height, orientation: 'vertical', post: true, hood: true,
      modelId: kind === 'signal' ? 'legacy-vehicle' : 'legacy-pedestrian',
      junctionId: junction?.id ?? null, roadId: target?.roadId ?? null,
      axis: plan.axis, mountZ: u * Math.sin(delta) + v * Math.cos(delta), postHeight: plan.postHeight,
      source: id.includes(':himawari:') ? '既存のひまわり通T字路モデル' : '既存の拓北6・7条交差点モデル',
    })
  })
}

import {surveyedRail} from './railway/observations.js'

function curbIndex(fgd){
  const bins=new Map(),key=(x,z)=>Math.floor(x/4)+','+Math.floor(z/4)
  fgd.sidewalks.forEach((rings,i)=>rings.forEach((ring,j)=>{
    fgd.curbEdges[i][j].forEach((front,k)=>{
      if(!front)return
      const [x,z]=ring[k],[u,v]=ring[k+1],a=u-x,b=v-z,d=a*a+b*b
      if(d<1e-8)return
      const near=([px,pz])=>{
        const t=Math.max(0,Math.min(1,((px-x)*a+(pz-z)*b)/d))
        return Math.hypot(px-x-a*t,pz-z-b*t)<.05
      }
      for(let l=Math.floor((Math.min(x,u)-.05)/4);l<=Math.floor((Math.max(x,u)+.05)/4);l++)
        for(let r=Math.floor((Math.min(z,v)-.05)/4);r<=Math.floor((Math.max(z,v)+.05)/4);r++){
          const cell=l+','+r
          if(!bins.has(cell))bins.set(cell,[])
          bins.get(cell).push(near)
        }
    })
  }))
  return p=>bins.get(key(...p))?.some(near=>near(p))
}

export function buildArea({base,traffic,signalSettings,junction},patch){
  let fgd=patch.boundary&&!base.secondary&&base.fgd?.surfaceVersion!==1 ? null : base.fgd
  const source={...base,fgd,boundary:patch.boundary??base.boundary,
    roads:base.roads.map(r=>({...r,...patch.roads[r.id],manualGeometry:['width','left','right','points'].some(k=>patch.roads[r.id]?.[k]!=null)}))}
  if(fgd?.railway){
    const overrides=patch.railway??{}
    const items=new Map(surveyedRail(fgd.railway).features.map(o=>[o.id,o]))
    for(const [key,value] of Object.entries(overrides))value?items.set(key,value):items.delete(key)
    source.railway={...fgd.railway,features:[...items.values()]}
  }
  const moved=new Map()
  for(const original of base.roads){
    const pts=patch.roads[original.id]?.points
    if(!pts)continue
    for(const i of [0,-1])if(String(original.points.at(i))!==String(pts.at(i)))moved.set(String(original.points.at(i)),pts.at(i))
  }
  source.roads=source.roads.map((r,i)=>({...r,points:r.points.map((p,j)=>{
    if(j!==0&&j!==r.points.length-1)return p
    return moved.get(String(base.roads[i].points.at(j===0?0:-1)))??p
  })}))
  if(fgd?.surfaceVersion===1){
    fgd=source.fgd=adjustFaces(fgd,base.roads,source.roads)
    for(const r of source.roads)r.manualGeometry=false
  }
  source.openings=base.openings?.map(o=>{
    const node=moved.get(String(o.node))
    if(!node)return o
    return {...o,node,direction:o.direction.map((v,i)=>v+node[i]-o.node[i])}
  })
  const roads=base.faced&&!patch.boundary?source.roads:clipRoads(source)
  const nodes=junctions(roads), ids=new Set(roads.map(r=>r.id))
  // Reproject matched regulatory stations onto edited centre lines. A cut
  // created only by moving the district boundary must not create new signs.
  const regs=[]
  for(const r of traffic.regulations){
    if(!r.roadId){regs.push(r);continue}
    const original=base.roads.find(road=>road.id===r.roadId)
    if(!original)continue
    const old=alignment(original.points.map(local))
    for(const road of roads.filter(road=>road.id.split('~')[0]===r.roadId)){
      if(!r.points?.length || String(road.points)===String(original.points)){regs.push(r);continue}
      const axis=alignment(road.points.map(local))
      const distances=r.points.map(p=>old.nearest(local(p)))
      const lo=old.nearest(local(road.points[0])),hi=old.nearest(local(road.points.at(-1)))
      if(Math.max(...distances)<lo-.1 || Math.min(...distances)>hi+.1 || hi<=lo)continue
      const points=distances.map(d=>geo(axis.point(Math.max(0,Math.min(1,(d-lo)/(hi-lo)))*axis.length)))
      regs.push({...r,roadId:road.id,points,start:!!r.start&&distances[0]>=lo&&distances[0]<=hi,
        end:!!r.end&&distances.at(-1)>=lo&&distances.at(-1)<=hi})
    }
  }
  for(const r of roads)if(r.rules){
    for(let i=regs.length-1;i>=0;i--)if(regs[i].roadId===r.id)regs.splice(i,1)
    regs.push(...r.rules.map(rule=>({...rule,roadId:r.id})))
  }
  const generated=[]
  const add=(kind,id,fields)=>generated.push(make(kind,id,fields))
  const inherited = base.secondary ? [] : inheritedSignals(nodes,signalSettings,junction)
  const inheritedIds = new Set(inherited.map(o => o.id))
  generated.push(...inherited)
  for(const plan of base.signalPlans??[]){
    if(!plan.evidence||!plan.id||!['signal','pedestrian'].includes(plan.kind))continue
    const fallback=plan.kind==='signal'?'legacy-vehicle':'legacy-pedestrian'
    add(plan.kind,plan.id,{...plan,modelId:plan.modelId||fallback,source:plan.evidence,
      status:plan.modelId&&plan.positionConfirmed?'確認済み':'推定配置'})
  }
  if(base.secondary&&fgd?.buildingInfo){
    const cells=new Map()
    for(const [ring] of fgd.buildings){
      const xs=ring.map(q=>q[0]),zs=ring.map(q=>q[1])
      for(let i=Math.floor((Math.min(...xs)-.4)/16);i<=Math.floor((Math.max(...xs)+.4)/16);i++)
        for(let j=Math.floor((Math.min(...zs)-.4)/16);j<=Math.floor((Math.max(...zs)+.4)/16);j++){
          const key=i+','+j
          if(!cells.has(key))cells.set(key,[])
          cells.get(key).push(ring)
        }
    }
    source.blocked=(x,z)=>cells.get(Math.floor(x/16)+','+Math.floor(z/16))?.some(r=>nearWall([x,z],r,.23))
  }
  const edgeQuery=base.secondary&&fgd&&boundaries(fgd)
  // An inferred drain needs a genuine road-facing kerb in the owned face.
  // A surveyed line alone may extend into a cut, driveway or pending walk.
  const seats=base.roadsOnly&&fgd?.curbEdges?curbIndex(fgd):null
  for(const r of roads){
    const axis=alignment(r.points.map(local),{tolerance:.36,blend:12})
    const roadId=r.id
    let prev
    for(let n=0,s=16;s<axis.length-11;n++,s+=32){
      const frame=axis.frame(s)
      const {offset,p,tangent}=frame
      const rotation=bearing([0,0],tangent), side=r.left>=r.right?-1:1
      const put=(kind,u,extra={})=>{
        const id=kind+':'+roadId+':'+n
        add(kind,id,{roadId,rotation,...position(offset(u)),...extra})
        return id
      }
      const walk=Math.max(r.left,r.right)
      const hit=edgeQuery&&!r.manualGeometry&&edgeQuery(frame,side,r.width/2+walk,walk)
      const half=hit?hit.inner.d:r.width/2
      const verge=hit?hit.outer.d-half<=.85:walk<=.85
      if(!verge && (!seats||hit&&seats(offset(side*half))) && (!surveyedUtilities.has(roadId) || !r.junction)) put('drain',side*(half-(base.secondary ? .195 : .32)))
      if(base.roadsOnly&&hit&&!verge)put('grass',side*(half+.3),{seed:n+7})
      if(!base.roadsOnly&&(!verge||base.secondary)&&!surveyedUtilities.has(roadId)){
        const u=side*(verge?(hit?hit.outer.d:half+walk)+.48:half+.55)
        if(verge&&source.blocked?.(...offset(u))){
          if(n%2===0)put('cover',-side*.19*r.width)
          prev=null
          continue
        }
        const pole=put('pole',u,{transformer:n%3===0,lamp:!base.secondary&&n%2===0,...(verge?{verge:true}:{})})
        if(prev) for(const modelId of ['high','low','communications'])
          add('wire',pole+':'+modelId,{...position(offset(u)),roadId,modelId,from:prev,to:pole})
        prev=pole
        if(!base.secondary)put('grass',side*(r.width/2+.31),{seed:n+7})
      }
      if(n%2===0) put('cover',base.secondary?-side*.19*r.width:.19*r.width)
    }
  }
  // Continue spans over graph nodes where a block was split into short roads.
  const polesByRoad=new Map()
  for(const o of generated.filter(o=>o.kind==='pole')){
    if(!polesByRoad.has(o.roadId))polesByRoad.set(o.roadId,[])
    polesByRoad.get(o.roadId).push(o)
    const [x,z]=xy(o)
    if(!base.secondary)add('grass','base:'+o.id,{roadId:o.roadId,...position([x+.16,z+.05])})
  }
  for(const node of nodes){
    const arms=node.arms.filter(arm=>polesByRoad.has(arm.roadId))
    for(let i=0;i<arms.length;i++)for(const b of arms.slice(i+1)){
      const a=arms[i]
      if(Math.cos((a.bearing-b.bearing)*Math.PI/180)>-.94)continue
      const end=arm=>polesByRoad.get(arm.roadId).at(arm.end?-1:0)
      const from=end(a), to=end(b)
      if(distance(xy(from),xy(to))>62)continue
      for(const modelId of ['high','low','communications'])
        add('wire','span:'+from.id+':'+to.id+':'+modelId,{...position(xy(from)),roadId:a.roadId,modelId,from:from.id,to:to.id})
    }
  }
  const paths=roads.map(r=>({r,axis:alignment(r.points.map(local),{tolerance:.36,blend:12})}))
  const cells=new Map()
  for(const e of paths){
    const pts=e.r.points.map(local)
    const range=i=>[Math.floor((Math.min(...pts.map(p=>p[i]))-24)/32),Math.floor((Math.max(...pts.map(p=>p[i]))+24)/32)]
    const [l,r]=range(0),[t,b]=range(1)
    for(let i=l;i<=r;i++)for(let j=t;j<=b;j++){
      const key=i+','+j
      if(!cells.has(key))cells.set(key,[])
      cells.get(key).push(e)
    }
  }
  const around=p=>cells.get(Math.floor(p[0]/32)+','+Math.floor(p[1]/32))??[]
  const inLane=p=>around(p).some(({r,axis})=>distance(axis.point(axis.nearest(p)),p)<r.width/2-.05)
  const near=(p,kind)=>[...generated,...Object.values(patch.items)].some(o=>
    o.kind===kind&&!patch.removed.includes(o.id)&&distance(xy(patch.items[o.id]??o),p)<1.2)
  for(const sign of traffic.signs){
    if(sign.roadId&&!ids.has(sign.roadId))continue
    const p=xy(sign)
    if(near(p,'sign')&&generated.some(o=>o.kind==='sign'&&o.modelId===sign.modelId&&distance(xy(o),p)<1.2&&Math.cos((o.rotation-sign.rotation)*Math.PI/180)>.95)) continue
    const road=roads.find(r=>r.id===sign.roadId)
    let adjusted={}
    if(road){
      const axis=alignment(road.points.map(local)), s=axis.nearest(p)
      if(distance(p,axis.point(s))>road.width/2+10)continue
      const f=axis.frame(s)
      const side=distance(f.offset(1),p)<distance(f.offset(-1),p)?1:-1
      const margin=base.secondary?Math.min(axis.length*.4,16):0
      const anchor=Math.max(margin,Math.min(axis.length-margin,s))
      for(const d of (base.secondary?[0,1.5,-1.5,3,-3,5,-5,8,-8]:[0,1.5,-1.5,3,-3])){
        const station=axis.frame(Math.max(margin,Math.min(axis.length-margin,anchor+d)))
        const hit=edgeQuery&&!road.manualGeometry&&edgeQuery(station,side,road.width/2+(side<0?road.left:road.right),side<0?road.left:road.right)
        const q=station.offset(side*((hit?.inner.d??road.width/2)+.65))
        if(base.secondary&&hit&&Math.abs(hit.inner.d-road.width/2)>1.1)continue
        if(!inLane(q)&&!near(q,'pedestrian')&&!near(q,'pole')&&!near(q,'signal')&&!near(q,'sign')){adjusted=position(q);break}
      }
    }
    if(!adjusted.lon&&(inLane(p)||near(p,'pole')||near(p,'signal')))continue
    add('sign',sign.id,{...sign,...adjusted,height:sign.height||2.6,updatedAt:sign.updatedAt??'2026-12-21T00:00:00+09:00'})
  }
  if(!base.secondary)registerEquipment(roads, generated, source.fgd && junction ? {...junction,boundaries:boundaries(source.fgd)} : junction)
  // Some residential streets have no raised walk. These supports use the
  // surveyed street side and a precomputed setback on the unpaved verge.
  if (fgd && source.sites) {
    const {poles,spans}=source.sites
    const poleId=i=>'residential-pole:'+i
    poles.forEach((p,i)=>{
      const span=spans.find(s=>s.includes(i))
      if(!span)return
      const q=poles[span[0]===i?span[1]:span[0]]
      add('pole',poleId(i),{...position(p),rotation:bearing(p,q),verge:true,
        transformer:i%5===0,height:11.25,source:'住宅街の写真と道路端から推定'})
    })
    for(const [a,b] of spans)for(const modelId of ['high','low','communications'])
      add('wire',poleId(a)+'-'+b+'-'+modelId,{...position(poles[a]),from:poleId(a),to:poleId(b),modelId})
  }
  // Older district profiles used the inbound GSI edge as the lamp ID.
  // Keep both their edits and deletions, without drawing a second lamp.
  const aliases = new Map()
  for (const node of nodes) for (const arm of node.arms) {
    for (const kind of ['signal','pedestrian']) {
      const previous = kind+':'+arm.roadId+':'+arm.end
      if (!patch.items[previous] && !patch.removed.includes(previous)) continue
      const p = xy(approach(node,arm,kind))
      const options = inherited.filter(o=>o.kind===kind && o.junctionId===node.id && o.roadId===arm.roadId)
      options.sort((a,b)=>distance(xy(a),p)-distance(xy(b),p))
      if (options.length) aliases.set(previous,options[0].id)
    }
  }
  const byId=new Map(generated.map(o=>[o.id,o]))
  for(const [id,o] of Object.entries(patch.items)){
    const {legacyUnchanged,useLegacyArm,useLegacyPost,legacyDatum,...item}=o
    const target=aliases.get(id)??id
    if(target!==id&&item.arrowHead)item.arrowHead={...item.arrowHead,parentId:target}
    if(target===id || !patch.items[target])byId.set(target,{...item,id:target,positionLocked:true})
  }
  for(const id of patch.removed)byId.delete(aliases.get(id)??id)

  const signalOverrides = new Map()
  const placementFields = ['lon','lat','height','rotation','scale','arm','post']
  const appearanceFields = ['modelId','orientation','arrow','hood','approach','arrowHead','locality']
  for (const original of inherited) {
    const current = byId.get(original.id)
    if (!current) {
      signalOverrides.set(original.id, { keepArm: false })
      continue
    }
    const same = field => current[field] === original[field]
    const samePlacement = placementFields.every(same)
    if (!(samePlacement && appearanceFields.every(same))) {
      const keepArm = samePlacement && (same('locality')||current.id.startsWith('legacy:takuhoku:'))
      const keepPost = ['lon','lat','rotation','arm','post'].every(same)
      signalOverrides.set(original.id, { keepArm, keepPost, locality:current.locality })
      const legacyDatum = same('lon') && same('lat') ? 0 : undefined
      const axis = same('approach') ? original.axis : undefined
      byId.set(original.id, { ...current, axis, legacyDatum, useLegacyArm: keepArm, useLegacyPost: keepPost })
    } else {
      byId.set(original.id, { ...current, legacyUnchanged: true })
    }
  }
  // The inherited approach may curve away from the raw GSI centreline.
  // Its generated grass has already been fitted to the rendered verge.
  const registered = new Set(district.connections.arms.map(a=>a.roadId))
  const items=[...byId.values()].filter(o=>{
    if(inheritedIds.has(o.id))return true
    if(o.roadId&&!ids.has(o.roadId))return false
    if(o.kind==='wire'||o.verge)return true
    const p=xy(o)
    let inside=false
    for(const {r,axis} of around(p)){
      const d=distance(axis.point(axis.nearest(p)),p)
      if(o.kind==='grass' && d<r.width/2-.05 && !(registered.has(o.roadId) && !patch.items[o.id]))return false
      if(d<r.width/2+Math.max(r.left,r.right)+2)inside=true
    }
    return inside
  })
  const poles=new Map(items.filter(o=>o.kind==='pole').map(o=>[o.id,o]))
  return {...source,roads,nodes,signalOverrides,regulations:regs,items:items.filter(o=>o.kind!=='wire'||(poles.has(o.from)&&poles.has(o.to))).map(o=>o.kind==='wire'?{...o,lon:poles.get(o.from).lon,lat:poles.get(o.from).lat}:o)}
}
export function asGeoJSON(area,patch,owner=areaId){
  const feature=(type,coordinates,properties)=>({type:'Feature',geometry:{type,coordinates},properties})
  const ring=area.boundary.slice()
  if(String(ring[0])!==String(ring.at(-1)))ring.push(ring[0])
  const features=[
    feature('Polygon',[ring],{role:'boundary',scope:owner}),
    ...[...area.zones??[]].filter(([id])=>id!==owner).map(([scope,points])=>
      feature('Polygon',[String(points[0])===String(points.at(-1))?points:[...points,points[0]]],{role:'boundary',scope})),
    ...area.roads.map(({points,...r})=>feature('LineString',points,{...r,role:'road'})),
    ...area.items.map(o=>feature('Point',[o.lon,o.lat],o))]
  return {type:'FeatureCollection',areaId,patch,features,baseline:features.map(fingerprint)}
}
function fingerprint(f){
  let h=2166136261
  for(const v of JSON.stringify(f))h=Math.imul(h^v.charCodeAt(0),16777619)
  return h>>>0
}
export function readPatch(input){
  if(input.areaId&&input.areaId!==areaId)throw Error('地区IDが一致しません')
  const p=input.type==='FeatureCollection'?input.patch??empty():input
  if(p.areaId!==areaId || p.version!==1 || !p.items || !p.roads || !Array.isArray(p.removed))throw Error('対象地区または補正形式が異なります')
  if(input.type==='FeatureCollection')for(const [i,f] of input.features.entries()){
    if(input.baseline?.[i]===fingerprint(f))continue
    const o=f.properties, g=f.geometry
    let target=p
    if(o.scope&&o.scope!==areaId&&!(o.id?.startsWith('legacy:')&&['signal','pedestrian'].includes(o.kind))){
      p.districts??={}
      target=p.districts[o.scope]??=empty()
    }
    if(g.type==='Point'&&o.id&&o.kind)target.items[o.id]={...o,lon:g.coordinates[0],lat:g.coordinates[1]}
    if(o.role==='boundary')target.boundary=g.coordinates[0]
    if(o.role==='road')target.roads[o.id]={...target.roads[o.id],points:g.coordinates,width:o.width,left:o.left,right:o.right}
  }
  const valid=pair=>Array.isArray(pair)&&pair.length===2&&pair.every(Number.isFinite)&&Math.abs(pair[0])<=180&&Math.abs(pair[1])<85
  for(const [id,row] of Object.entries(p.railway??{})){
    if(row===null)continue
    if(row.id!==id||!Array.isArray(row.points)||!row.points.length||
       !row.points.every(a=>Array.isArray(a)&&a.length===2&&a.every(Number.isFinite))||
       ['width','height','rotation'].some(k=>row[k]!=null&&!Number.isFinite(row[k]))||
       (['track','platform','bridge'].includes(row.kind)&&row.points.length<2))throw Error('鉄道補正の座標または寸法が不正です')
  }
  if(p.districts){
    for(const [id,part] of Object.entries(p.districts)){
      if(!id||Object.hasOwn(Object.prototype,id)||part.districts||part.type)throw Error('地区別補正が不正です')
      readPatch(part)
    }
  }
  if(p.boundary&&(!Array.isArray(p.boundary)||p.boundary.length<3||!p.boundary.every(valid)))throw Error('境界が不正です')
  for(const [id,r] of Object.entries(p.roads)){
    if(Object.keys(r).some(k=>!['width','left','right','points','curbWidth','curbHeight','paint','rules','centerOffset','cross','stop'].includes(k)))throw Error('道路補正に未対応の属性があります')
    if(!id||typeof r!=='object')throw Error('道路IDが不正です')
    for(const k of ['curbWidth','curbHeight'])if(k in r&&(!Number.isFinite(r[k])||r[k]<.04||r[k]>.6))throw Error('縁石寸法が不正です')
    if(r.centerOffset!=null&&(!Number.isFinite(r.centerOffset)||Math.abs(r.centerOffset)>20))throw Error('中央線の位置が不正です')
    if(r.rules&&(!Array.isArray(r.rules)||r.rules.some(o=>!o.points?.length||!o.points.every(valid))))throw Error('規制の位置が不正です')
    for(const m of r.paint??[]){
      if(m.symbol&&!['straight','left','right','diamond','hatch','wedge','chevron'].includes(m.symbol))throw Error('不正な標示記号')
      if(m.color&&!['white','orange','yellow'].includes(m.color))throw Error('不正な標示色')
      if(!['center','lane','edge','stop','crossing','symbol'].includes(m.kind)||![m.from,m.to,m.offset,m.width,m.dash,m.gap].every(Number.isFinite)||
        m.from<0||m.to<=m.from||m.to>100000||m.width<=0||m.width>50||Math.abs(m.offset)>50||m.dash<0||m.gap<0||m.dash>0&&m.dash<.1)throw Error('標示の範囲が不正です')
    }
    if(r.points&&(r.points.length<2||!r.points.every(valid)||r.points.some((p,i)=>i&&distance(local(p),local(r.points[i-1]))<.05)))throw Error('道路座標が不正です')
    for(const k of ['width','left','right'])if(k in r&&(!Number.isFinite(r[k])||r[k]<(k==='width'?1:0)||r[k]>40))throw Error('幅員が不正です')
  }
  const children=new Set()
  for(const [id,o] of Object.entries(p.items)){
    const a=o.arrowHead
    if(a){
      if(o.kind!=='signal'||!o.modelId||!a.id||a.kind!=='arrow'||a.parentId!==id||children.has(a.id)||p.items[a.id]||
        !a.modelId||!a.direction||![a.start??0,a.duration??0].every(v=>Number.isFinite(v)&&v>=0)||!['auto','on','off'].includes(a.control))throw Error('矢印灯器の関連付けが不正です '+id)
      children.add(a.id)
    }
    if(['signal','pedestrian'].includes(o.kind)&&o.control&&!['auto','off',...(o.kind==='signal'?['red','yellow','green','red-flash','yellow-flash']:['walk','walk-flash','stop'])].includes(o.control))throw Error('灯器制御が不正です '+id)
  }
  for(const [id,o] of Object.entries(p.items))if(o.id!==id||!Object.hasOwn(labels,o.kind)||!valid([o.lon,o.lat])||![o.height,o.rotation,o.scale].every(Number.isFinite)||o.scale<=0||o.scale>10||o.height<0||o.height>50||o.arm!=null&&(!Number.isFinite(o.arm)||Math.abs(o.arm)>20)||o.modelId==="speed"&&!(o.speed>0&&o.speed<=120)||!statuses.includes(o.status))throw Error('設備の形式が不正です '+id)
  for(const [id,o] of Object.entries(p.items))if(o.kind==='busStop'){
    if(o.modelId!=='chuo-bus-stop'||typeof o.stopName!=='string'||!o.stopName.trim()||typeof o.stopNameRoman!=='string')
      throw Error('バス停名またはローマ字表記が不正です '+id)
  }
  return p
}
export const restore=()=>readPatch(JSON.parse(localStorage.getItem(key)??'null')??empty())
