import { activeDistrictPath } from './district-release.js'
import { loadWalkEdits, applyWalkEdits } from './walk-edits.js'
import { boundaries } from './generators/fgd.js'
import { registerEquipment, surveyedUtilities, district } from './network.js'
import {geo,local,bearing,distance} from './geo.js'
import {clipRoads} from './generators/roads.js'
import {alignment} from '../alignment.js'
import {legacySignals} from './legacy-signals.js'

export const areaId=district.id, key='roadmodule:district:'+areaId+':1'
export const labels={signal:'車両信号',pedestrian:'歩行者信号',sign:'道路標識',pole:'電柱',wire:'電線',cover:'マンホール',drain:'グレーチング',grass:'草'}
export const statuses=['未設定','推定配置','データ取得済み','確認済み']
export const empty=()=>({areaId,version:1,roads:{},items:{},removed:[]})
export const position=p=>{const [lon,lat]=geo(p);return {lon,lat}}
export const xy=o=>local([o.lon,o.lat])
export const coord=o=>[o.lat,o.lon]
const presets={signal:['',5.7],pedestrian:['',3.1],pole:['concrete',11.8],wire:['high',0],cover:['round',0],drain:['grate',0],grass:['grass',0],sign:['stop',2.6]}
export function make(kind,id,fields){
  const [modelId,height]=presets[kind]
  return {id,kind,modelId,height,scale:1,rotation:0,roadId:null,junctionId:null,
    status:'推定配置',source:'道路断面から推定',updatedAt:'2026-12-21T00:00:00+09:00',
    ...(['signal','pedestrian'].includes(kind)?{hood:true,arm:kind==='signal'?3:0,orientation:'vertical',post:true,arrow:''}:{}),
    ...fields}
}
export async function load(existing) {
  const path=await activeDistrictPath(district.path)
  async function get(url) {
    const r=await fetch(url,{signal:AbortSignal.timeout(30000)})
    if(!r.ok) throw Error(url.pathname+' HTTP '+r.status)
    return r.json()
  }
  const [base,traffic,junction,vectors,fgd]=await Promise.all([
    get(new URL('roads.json',path)),get(new URL('traffic.json',path)),
    existing ?? get(new URL('../junction.json',import.meta.url)),
    existing?.vectors ?? get(new URL('../survey/vector.json',import.meta.url)),
    district.fgd ? get(new URL('fgd.json',path)) : null,
  ])
  if (district.sites && fgd && base.fgdBuildings) {
    const sites=await get(new URL(district.sites,district.path)).catch(()=>null)
    if (sites && path.pathname.endsWith('/'+sites.release+'/')) base.sites=sites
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
function inheritedSignals(nodes, settings) {
  const rad = Math.PI / 180
  return legacySignals(settings?.pedLayouts).map(plan => {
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
      approach, rotation, arm, height, orientation: 'vertical', post: true, hood: true,
      modelId: kind === 'signal' ? 'legacy-vehicle' : 'legacy-pedestrian',
      junctionId: junction?.id ?? null, roadId: target?.roadId ?? null,
      axis: plan.axis, mountZ: u * Math.sin(delta) + v * Math.cos(delta), postHeight: plan.postHeight,
      source: id.includes(':himawari:') ? '既存のひまわり通T字路モデル' : '既存の拓北6・7条交差点モデル',
    })
  })
}

export function buildArea({base,traffic,signalSettings,junction},patch){
  const fgd=patch.boundary ? null : base.fgd
  const source={...base,fgd,boundary:patch.boundary??base.boundary,
    roads:base.roads.map(r=>({...r,...patch.roads[r.id],manualGeometry:!!patch.roads[r.id]}))}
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
  source.openings=base.openings?.map(o=>{
    const node=moved.get(String(o.node))
    if(!node)return o
    return {...o,node,direction:o.direction.map((v,i)=>v+node[i]-o.node[i])}
  })
  const roads=clipRoads(source)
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
  const generated=[]
  const add=(kind,id,fields)=>generated.push(make(kind,id,fields))
  const inherited = inheritedSignals(nodes, signalSettings)
  const inheritedIds = new Set(inherited.map(o => o.id))
  generated.push(...inherited)
  for(const r of roads){
    const axis=alignment(r.points.map(local),{tolerance:.36,blend:12})
    const roadId=r.id
    let prev
    for(let n=0,s=16;s<axis.length-11;n++,s+=32){
      const {offset,p,tangent}=axis.frame(s)
      const rotation=bearing([0,0],tangent), side=r.left>=r.right?-1:1
      const put=(kind,u,extra={})=>{
        const id=kind+':'+roadId+':'+n
        add(kind,id,{roadId,rotation,...position(offset(u)),...extra})
        return id
      }
      if(Math.max(r.left,r.right)>.85 && (!surveyedUtilities.has(roadId) || !r.junction)) put('drain',side*(r.width/2-.32))
      if(Math.max(r.left,r.right)>.85 && !surveyedUtilities.has(roadId)){
        const u=side*(r.width/2+.55)
        const pole=put('pole',u,{transformer:n%3===0,lamp:n%2===0})
        if(prev) for(const modelId of ['high','low','communications'])
          add('wire',pole+':'+modelId,{...position(offset(u)),roadId,modelId,from:prev,to:pole})
        prev=pole
        put('grass',side*(r.width/2+.31),{seed:n+7})
      }
      if(n%2===0) put('cover',.19*r.width)
    }
  }
  // Continue spans over graph nodes where a block was split into short roads.
  const polesByRoad=new Map()
  for(const o of generated.filter(o=>o.kind==='pole')){
    if(!polesByRoad.has(o.roadId))polesByRoad.set(o.roadId,[])
    polesByRoad.get(o.roadId).push(o)
    const [x,z]=xy(o)
    add('grass','base:'+o.id,{roadId:o.roadId,...position([x+.16,z+.05])})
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
      for(const d of [0,1.5,-1.5,3,-3]){
        const q=axis.frame(Math.max(0,Math.min(axis.length,s+d))).offset(side*(road.width/2+.65))
        if(!inLane(q)&&!near(q,'pedestrian')&&!near(q,'pole')&&!near(q,'signal')&&!near(q,'sign')){adjusted=position(q);break}
      }
    }
    if(!adjusted.lon&&(inLane(p)||near(p,'pole')||near(p,'signal')))continue
    add('sign',sign.id,{...sign,...adjusted,height:sign.height||2.6,updatedAt:sign.updatedAt??'2026-12-21T00:00:00+09:00'})
  }
  registerEquipment(roads, generated, source.fgd && junction ? {...junction,boundaries:boundaries(source.fgd)} : junction)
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
    if(target===id || !patch.items[target])byId.set(target,{...item,id:target,positionLocked:true})
  }
  for(const id of patch.removed)byId.delete(aliases.get(id)??id)

  const signalOverrides = new Map()
  const placementFields = ['lon','lat','height','rotation','scale','arm','post']
  const appearanceFields = ['modelId','orientation','arrow','hood','approach']
  for (const original of inherited) {
    const current = byId.get(original.id)
    if (!current) {
      signalOverrides.set(original.id, { keepArm: false })
      continue
    }
    const same = field => current[field] === original[field]
    const samePlacement = placementFields.every(same)
    if (!(samePlacement && appearanceFields.every(same))) {
      const keepArm = samePlacement
      const keepPost = ['lon','lat','rotation','arm','post'].every(same)
      signalOverrides.set(original.id, { keepArm, keepPost })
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
export function asGeoJSON(area,patch){
  const feature=(type,coordinates,properties)=>({type:'Feature',geometry:{type,coordinates},properties})
  const ring=area.boundary.slice()
  if(String(ring[0])!==String(ring.at(-1)))ring.push(ring[0])
  const features=[
    feature('Polygon',[ring],{role:'boundary'}),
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
    if(g.type==='Point'&&o.id&&o.kind)p.items[o.id]={...o,lon:g.coordinates[0],lat:g.coordinates[1]}
    if(o.role==='boundary')p.boundary=g.coordinates[0]
    if(o.role==='road')p.roads[o.id]={points:g.coordinates,width:o.width,left:o.left,right:o.right}
  }
  const valid=pair=>Array.isArray(pair)&&pair.length===2&&pair.every(Number.isFinite)&&distance(local(pair),[0,0])<550
  if(p.boundary&&(!Array.isArray(p.boundary)||p.boundary.length<3||!p.boundary.every(valid)))throw Error('境界が不正です')
  for(const [id,r] of Object.entries(p.roads)){
    if(Object.keys(r).some(k=>!['width','left','right','points'].includes(k)))throw Error('道路補正に未対応の属性があります')
    if(!id||typeof r!=='object')throw Error('道路IDが不正です')
    if(r.points&&(r.points.length<2||!r.points.every(valid)||r.points.some((p,i)=>i&&distance(local(p),local(r.points[i-1]))<.05)))throw Error('道路座標が不正です')
    for(const k of ['width','left','right'])if(k in r&&(!Number.isFinite(r[k])||r[k]<(k==='width'?1:0)||r[k]>40))throw Error('幅員が不正です')
  }
  for(const [id,o] of Object.entries(p.items))if(o.id!==id||!Object.hasOwn(labels,o.kind)||!valid([o.lon,o.lat])||![o.height,o.rotation,o.scale].every(Number.isFinite)||o.scale<=0||o.scale>10||o.height<0||o.height>50||o.arm!=null&&(!Number.isFinite(o.arm)||Math.abs(o.arm)>20)||o.modelId==="speed"&&!(o.speed>0&&o.speed<=120)||!statuses.includes(o.status))throw Error('設備の形式が不正です '+id)
  return p
}
export const restore=()=>readPatch(JSON.parse(localStorage.getItem(key)??'null')??empty())
