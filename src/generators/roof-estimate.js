import {estimates} from '../generated/roof-estimates.js'
import {Color} from '../../three.module.min.js'
import {roofReflectance} from './roof-review.js'

// Keep the original library record and GLB immutable. A new survey, updated
// footprint, corrected colour or different building height invalidates this fit.
export function streetProfile(h,ring,manual){
  const e=estimates[h.id]
  // A roof with an existing aerial colour is eligible only when that
  // exact sample and tile token were cross-checked on unused strips.
  if(e?.paired ? (!h.aerialRoof || h.aerialRoof.token!==e.sourceToken ||
       h.aerialRoof.color!==e.sample || e.color!==e.sample) : h.aerialRoof)return h
  if(!e||manual||h.roofForm||h.paint||h.roof!==e.sample||h.height!==e.height||
      ring?.length!==e.ring.length||ring.some(([x,z],i)=>Math.hypot(x-e.ring[i][0],z-e.ring[i][1])>.002))return h
  return {...h,ridgeEstimate:e}
}

// Split the exact footprint along the observed tone boundary. The two
// facets use ONE reflectance, so baked-in shadows don't turn with the sun.
export function pitchedMass(ring,h,batch,tint){
  const {axis,split,rise,color}=h.ridgeEstimate
  // Preserve the historical mixed-tone fits. Paired estimates use the
  // same swatch correction as the previous aerial colour-only surface.
  const roof=h.ridgeEstimate.paired ? roofReflectance(color) : new Color(color)
  const trim=roof.clone().multiplyScalar(.68)
  const peak=h.height, eave=peak-rise, thickness=.13
  const frame=h.ridgeEstimate.frame??ring
  const [a,b,c,d]=frame.map((_,i)=>frame[(i+axis)%4])
  const at=([x,z],y)=>[x,y,z]
  const cut=(p,q,t)=>p.map((x,i)=>x+(q[i]-x)*t)
  const m=cut(a,b,split),n=cut(d,c,split)
  // Sheet seams run downhill, independently of the building's world heading.
  const len=Math.hypot(n[0]-m[0],n[1]-m[1])
  const dx=(n[0]-m[0])/len,dz=(n[1]-m[1])/len
  const uv=([x,y,z])=>[x,y,z,((x-m[0])*dx+(z-m[1])*dz)/2.4,((x-m[0])*dz-(z-m[1])*dx)/2.4]
  const fitted=h.ridgeEstimate.frame&&surveyedEdges(ring,a,m,n,peak,rise,h.ridgeEstimate.span,split)
  const edges=fitted?.edges??[[a,m,eave,peak],[m,b,peak,eave],[b,c,eave,eave],
               [c,n,eave,peak],[n,d,peak,eave],[d,a,eave,eave]]
  // Rim and underside are estimates below aerial resolution. Keep the roof
  // extension out of the meadow mask and away from the collision footprint.
  const normals=edges.map(([p,q])=>{
    const dx=q[0]-p[0],dz=q[1]-p[1]
    const length=Math.hypot(dx,dz)
    return [dz/length,-dx/length]
  })
  const lip=edges.map(([p,,y],i)=>{
    const prev=normals[(i+edges.length-1)%edges.length],next=normals[i]
    const d=h.ridgeEstimate.overhang/(1+prev[0]*next[0]+prev[1]*next[1])
    const left=fitted?fitted.offset(p)<0:i===0||i===5
    const side=left?split:1-split
    const drop=y===peak?0:rise*h.ridgeEstimate.overhang/(h.ridgeEstimate.span*side)
    return [p[0]+d*(prev[0]+next[0]),y-drop,p[1]+d*(prev[1]+next[1])]
  })
  const under=lip.map(([x,y,z])=>[x,y-thickness,z])
  const lining=tint.clone().multiplyScalar(.66)
  edges.forEach(([p,q,y,v],i)=>{
    const low=at(p,y-thickness),high=at(q,v-thickness)
    batch.placeholder.quad(at(p,-.05),at(q,-.05),high,low,tint)
    const j=(i+1)%edges.length
    batch.eaves.quad(uv(lip[i]),uv(lip[j]),uv(at(q,v)),uv(at(p,y)),roof)
    batch.base.quad(under[i],under[j],lip[j],lip[i],trim)
    batch.base.quad(low,high,under[j],under[i],lining)
  })
  if(fitted){
    // Each half is nearly rectangular. Fan from its interior so even
    // collinear vertices share the exact same edges with the facade.
    for(const sign of [-1,1]){
      const half=edges.filter(([p,,y])=>y===peak||sign*fitted.offset(p)>0).map(([p,,y])=>at(p,y))
      const mid=half[0].map((_,i)=>half.reduce((s,v)=>s+v[i],0)/half.length)
      half.forEach((v,i)=>batch.roofs.tri(uv(mid),uv(v),uv(half[(i+1)%half.length]),roof))
    }
  }else{
    batch.roofs.quad(...[at(a,eave),at(m,peak),at(n,peak),at(d,eave)].map(uv),roof)
    batch.roofs.quad(...[at(m,peak),at(b,eave),at(c,eave),at(n,peak)].map(uv),roof)
  }
  batch.obstacles.push(ring)
}

// For facades with intermediate survey vertices use the fitted rectangle
// only to locate the tonal break. Split the original perimeter, not the box.
function surveyedEdges(ring,a,m,n,height,rise,span,split){
  const len=Math.hypot(n[0]-m[0],n[1]-m[1])
  const side=([x,z])=>((x-m[0])*(n[1]-m[1])-(z-m[1])*(n[0]-m[0]))/len
  const direction=side(a)<0?1:-1
  const offset=p=>direction*side(p)
  const vertices=[]
  ring.forEach((p,i)=>{
    const q=ring[(i+1)%ring.length],u=offset(p),v=offset(q)
    vertices.push([p,height-rise*Math.abs(u)/(span*(u<0?split:1-split))])
    if(u*v<0)vertices.push([p.map((x,k)=>x+(q[k]-x)*u/(u-v)),height])
  })
  const edges=vertices.map(([p,y],i)=>{
    const [q,v]=vertices[(i+1)%vertices.length]
    return [p,q,y,v]
  })
  return {edges,offset}
}
