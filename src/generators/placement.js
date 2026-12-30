import { vergeContinuation } from '../../barato-fukui-fixtures.js'
import { local, geo } from '../geo.js'
import { surface } from './ground.js'

export function inspectGround(ground) {
  return {
    road:surface(ground,n=>/(^|-)road$/.test(n)),
    walk:surface(ground,n=>/(^|-)(walk|concrete|joint)$/.test(n)),
    paint:surface(ground,n=>/(^|-)line$/.test(n)),
  }
}

function intersectsDisk(index,x,z,radius){
  if(index.at(x,z)!=null) return true
  for(const {p} of index.nearby([x-radius,z-radius,x+radius,z+radius])){
    for(let i=0;i<3;i++){
      const [a,b]=[p[i],p[(i+1)%3]]
      const u=b[0]-a[0],v=b[1]-a[1]
      const length=u*u+v*v
      const t=length?Math.max(0,Math.min(1,((x-a[0])*u+(z-a[1])*v)/length)):0
      if((x-a[0]-u*t)**2+(z-a[1]-v*t)**2<radius*radius) return true
    }
  }
  return false
}

function clear([x,z],radius,{road,walk,paint}) {
  if(intersectsDisk(road,x,z,radius)||intersectsDisk(paint,x,z,radius)) return false
  for(let i=-1;i<16;i++){
    const theta=i*Math.PI/8
    const a=x+(i<0?0:Math.cos(theta)*radius), b=z+(i<0?0:Math.sin(theta)*radius)
    if((walk.at(a,b)??0)<.065) return false
  }
  return true
}

export function placePole(origin,radius,ground,{toward,locked=false}={}) {
  if(clear(origin,radius,ground)) return origin
  if(locked) return
  // Stay near the original station and on the same roadside. Try the
  // transverse offset first, with limited longitudinal adjustment.
  const [dx,dz]=toward??[1,0], depth=toward?3.2:1.6
  for(let r=.15;r<=depth;r+=.15){
    for(const v of [0,.25,-.25,.5,-.5,.8,-.8]){
      for(const side of [-1,1]){
        const x=origin[0]+dx*r*side-dz*v,z=origin[1]+dz*r*side+dx*v
        if(clear([x,z],radius,ground)) return [x,z]
      }
    }
  }
}

// Check the fallback after the existing sidewalk placement search. The
// roadside plan defines a single offset from the verge reference at each
// station. Validate the generated point directly, without a new tolerance.
export function legacyPoleIssue([x,z],ground,verge) {
  if(ground.road.at(x,z)!=null) return 'pole-on-road'
  if(verge){
    const {layout,side,station}=verge
    const spec=vergeContinuation[side]
    if(spec && layout.missing.some(([a,b])=>a<station&&station<b)){
      const [dx,dz]=layout.axis.frame(station).tangent
      const [backX,backZ]=layout.edges(station)[2]
      const inset=-spec.vergeSetback
      if(x===backX-layout.sign*dz*inset && z===backZ+layout.sign*dx*inset) return
    }
  }
  return 'pole-outside-walk'
}

export function planFacilities(area,ground) {
  const issues=[], items=[], byId=new Map((area.nativePoles??[]).map(p=>[p.id,p]))
  for(const item of area.items){
    let placed=item
    if(item.kind==='wire') continue
    const p=local([item.lon,item.lat])
    const [x,z]=p
    const id=item.id,roadId=item.roadId
    const issue=code=>issues.push({code,id,roadId,x,z})
    const hasRoad=ground.road.at(x,z)!=null
    const locked=item.positionLocked||item.status==='確認済み'
    if(item.kind==='pole'){
      const radius=(item.modelId==='steel'?.137:.183)*(item.scale||1)+.018
      const yaw=((item.rotation??0)-6.3)*Math.PI/180
      const toward=[Math.cos(yaw),Math.sin(yaw)]
      const verge=item.verge && !intersectsDisk(ground.road,x,z,radius)
        && !intersectsDisk(ground.paint,x,z,radius) && !intersectsDisk(ground.walk,x,z,radius)
      let point=verge?p:placePole(p,radius,ground,{toward,locked})
      if(!point&&item.verge&&!locked&&item.source==='道路断面から推定'){
        // No raised walk at this station. Search the same roadside using
        // the final pavement footprint, excluding recorded building lots.
        const blocked=area.siteChecks?.get(item.scope)
        for(const d of [.15,.3,.45,.6,.75,1]){
          for(const s of [-1,1]){
            const a=x+toward[0]*d*s,b=z+toward[1]*d*s
            if(!blocked?.(a,b)&&!intersectsDisk(ground.road,a,b,radius)&&
               !intersectsDisk(ground.walk,a,b,radius)&&!intersectsDisk(ground.paint,a,b,radius)){
              point=[a,b];break
            }
          }
          if(point)break
        }
      }
      if(!point){
        issue(hasRoad?'pole-on-road':'pole-outside-walk')
        if(!locked) continue
      }
      if(point){
        // Aim the luminaire toward the nearest carriageway on this side.
        let lampDirection
        for(let d=.25;d<=7&&!lampDirection;d+=.25){
          for(const side of [-1,1]){
            const [u,v]=toward.map(k=>side*k*d)
            if(ground.road.at(point[0]+u,point[1]+v)!=null){
              const angle=Math.atan2(u,v)
              const base=(186.3-(item.rotation??0))*Math.PI/180
              lampDirection={yaw:angle-base}
              break
            }
          }
        }
        const [lon,lat]=geo(point)
        placed={...item,lon,lat,lampYaw:lampDirection?.yaw,groundY:ground.walk.at(...point)}
      }
    } else if(item.kind==='busStop'){
      // Manual bus stops retain their surveyed/edited position; flag an
      // intersecting square base using its conservative circumscribed circle.
      const radius=.248*Math.SQRT2*(item.scale||1)
      if(intersectsDisk(ground.road,x,z,radius)||intersectsDisk(ground.paint,x,z,radius))issue('bus-stop-on-road')
      else if(!clear(p,radius,ground))issue('bus-stop-outside-walk')
      const groundY=ground.walk.at(x,z)
      if(groundY!=null)placed={...item,groundY}
    } else if(['signal','pedestrian','sign','grass'].includes(item.kind)&&hasRoad &&
              !((item.legacyUnchanged||item.useLegacyPost)&&['signal','pedestrian'].includes(item.kind))){
      // Legacy signal records can refer to the head over a lane instead of
      // its mast. Only edited or standalone fixtures have a base here.
      if(!locked&&['grass','sign'].includes(item.kind)){
        const radius=item.kind==='grass'?.04:.15
        const point=placePole(p,radius,ground,{toward:[1,0]})??placePole(p,radius,ground,{toward:[0,1]})
        if(!point){issue(item.kind+'-on-road'); continue}
        const [lon,lat]=geo(point)
        placed={...item,lon,lat,groundY:ground.walk.at(...point),placementAdjustment:'surveyed-verge'}
      }else issue(item.kind+'-on-road')
    } else if(item.kind==='cover'&&!hasRoad&&ground.walk.at(x,z)==null){
      issue(item.kind+'-outside-surface')
      if(!locked) continue
    }
    items.push(placed)
    byId.set(id,placed)
  }
  for(const wire of area.items.filter(item=>item.kind==='wire')){
    const from=byId.get(wire.from),to=byId.get(wire.to)
    if(!from||!to){
      const [x,z]=local([wire.lon,wire.lat])
      issues.push({code:'wire-without-pole',id:wire.id,roadId:wire.roadId,x,z})
      continue
    }
    items.push({...wire,lon:from.lon,lat:from.lat})
  }
  return {items,issues}
}

