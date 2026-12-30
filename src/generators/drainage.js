import * as T from '../../three.module.min.js'
import { Layer } from '../../model.js'
import { drain, drainOpening } from '../../drain.js'
import { cutCarriageway } from './ground.js'
import { local,bearing } from '../geo.js'

const move=([x,z],[u,v],d)=>[x+u*d,z+v*d]
const distance=([x,z],[a,b])=>Math.hypot(x-a,z-b)
const lockedPosition=item=>item.positionLocked||item.status==='確認済み'
const keys=['iron','zinc','concrete','joint','void']
const layers=()=>Object.fromEntries(keys.map(k=>[k,new Layer()]))
const fallback={iron:0x966f54,zinc:0xb3b5b2,concrete:0x94928e,joint:0x353434,void:0x111416}
function attach(group,parts,mats){
  for(const [key,layer] of Object.entries(parts)){
    if(!layer.positions.length) continue
    const mat=mats[key]??new T.MeshStandardMaterial({color:fallback[key],roughness:.79,
      metalness:key==='iron'?.28:0,vertexColors:true,side:T.DoubleSide})
    group.add(layer.mesh('drain-'+key,mat))
  }
}

function spec(item){
  const scale=item.scale>0?item.scale:1
  const type=({'fine-grate':1,'slotted-grate':2,'cast-grate':6})[item.modelId]??0
  const d={type,axis:type===2?0:1,finish:item.finish??0,offset:type===6?.02:.04,
    length:(type===6?.52:.46)*scale,width:(type===6?.47:.31)*scale,thickness:.05*scale,pitch:.026*scale}
  return {d,hole:drainOpening(d,0,.018)}
}

export function previewDrain(group,model,mats,item){
  const {d,hole}=spec({modelId:model,finish:item?.finish}),parts=layers()
  drain(parts,d,hole,(u,s,y)=>[s,y,u-d.offset-d.width/2])
  attach(group,parts,mats)
}

// Ground.surface stores CCW XZ triangles. The left normal points into
// pavement. Reject all diagonals, open cuts and edges without a curb.
export function nearestCurb(origin,{road,walk},radius=2.5){
  const [x,z]=origin
  let best
  for(const {p} of road.nearby([x-radius,z-radius,x+radius,z+radius])){
    for(let i=0;i<3;i++){
      const a=p[i],b=p[(i+1)%3],len=distance(a,b)
      if(len<.002) continue
      const t=[(b[0]-a[0])/len,(b[1]-a[1])/len],n=[-t[1],t[0]]
      const s=Math.max(0,Math.min(len,(x-a[0])*t[0]+(z-a[1])*t[1]))
      const toe=move(a,t,s),gap=distance(origin,toe)
      if(gap>radius||gap>=(best?.gap??Infinity)) continue
      const outside=move(move(a,t,Math.min(len*.9,Math.max(len*.1,s))),n,-.025)
      if(road.at(...outside)!=null||walk.at(...outside)==null) continue
      best={toe,t,n,gap}
    }
  }
  return best
}

function projectDrain(item,ground){
  const origin=local([item.lon,item.lat]),curb=nearestCurb(origin,ground)
  if(!curb) return 'drain-no-curb'
  const initial=fitSeat(item,ground,origin,curb)
  if(initial!=='drain-footprint-conflict'||lockedPosition(item))return initial
  // At an opening the closest segment can be a short bevel. Search
  // the same side only, rechecking the complete footprint each time.
  for(let i=1;i<=10;i++)for(const sign of [-1,1]){
    const c=nearestCurb(move(origin,curb.t,sign*i*.1),ground)
    if(!c||distance(origin,c.toe)>2.5||c.n[0]*curb.n[0]+c.n[1]*curb.n[1]<.96)continue
    const fit=fitSeat(item,ground,origin,c)
    if(typeof fit!=='string')return fit
  }
  return initial
}
function fitSeat(item,ground,origin,curb){
  const {toe,t,n}=curb,{d,hole}=spec(item)
  const inset=d.offset+d.width/2
  const locked=lockedPosition(item)
  const center=locked?origin:move(toe,n,inset)
  if(locked&&(Math.abs(curb.gap-inset)>.08||Math.abs(item.height||0)>.003)) return 'drain-locked-conflict'
  const at=(u,s)=>move(move(center,t,s),n,u-inset)
  const ring=[at(hole.min,hole.start),at(hole.max,hole.start),at(hole.max,hole.end),at(hole.min,hole.end)]
  // Check the full slab, not just its centre. Never bridge a return or
  // interpolate from the sidewalk when a surveyed station is in conflict.
  for(let i=0;i<=6;i++) for(let j=0;j<=6;j++){
    const q=at(hole.min+(hole.max-hole.min)*i/6,hole.start+(hole.end-hole.start)*j/6)
    if(ground.road.at(...q)==null||ground.walk.at(...q)!=null||ground.paint.at(...q)!=null)
      return locked?'drain-locked-conflict':'drain-footprint-conflict'
  }
  const project=(u,s,y)=>{
    const [x,z]=at(u,s),height=ground.road.at(x,z)
    if(height==null) throw Error('drain-missing-surface '+item.id)
    return [x,height+y,z]
  }
  return {id:item.id,d,hole,center,t,n,ring,project}
}

// Run once on the fresh, untiled carriageway. The same cut drives the
// asphalt, surrounds, recessed walls and bottom, including at mesh seams.
export function installDrains(network,items,ground,mats,issues){
  if(network.userData.drainSeats) throw Error('duplicate-drain-generation')
  const parts=layers(),seats=[],cuts=[]
  const covers=items.filter(i=>i.kind==='cover')
  network.userData.coverFootprints=[
    ...(network.userData.coverFootprints??[]),
    ...covers.map(i=>[...local([i.lon,i.lat]),(i.modelId==='square'?.265:.31)*(i.scale||1),
      i.modelId==='square',T.MathUtils.degToRad((i.rotation??0)-bearing([0,0],[0,-1]))])
  ]
  const drains=items.filter(i=>i.kind==='drain')
  drains.sort((a,b)=>Number(lockedPosition(b))-Number(lockedPosition(a)))
  for(const item of drains){
    const seat=projectDrain(item,ground)
    const conflict=typeof seat==='string'?seat:
      seats.some(o=>distance(o.center,seat.center)<(o.d.length+seat.d.length)/2+.04)||
      network.userData.coverFootprints.some(o=>distance(o,seat.center)<o[2]+seat.d.length*.6)
        ?'drain-occupied':null
    if(conflict){
      const [x,z]=local([item.lon,item.lat])
      issues.push({id:item.id,roadId:item.roadId,x,z,code:conflict,severity:lockedPosition(item)?'error':'warning'})
      continue
    }
    const {d,hole,ring,project,center,t,id}=seat
    drain(parts,d,hole,project)
    cuts.push([[...ring,ring[0]]])
    seats.push({id,center,t,d,ring})
  }
  cutCarriageway(network,cuts)
  attach(network,parts,mats)
  network.userData.drainSeats=seats
}
