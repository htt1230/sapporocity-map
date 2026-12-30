// Local edits are transformations of the measured rings. The same map is
// applied to both sides of every shared edge and to the section query lines.
import {distance,local} from '../geo.js'
import {alignment} from '../../alignment.js'
import {cross,polygonTriangles,area} from './ground.js'

const clamp=t=>Math.max(0,Math.min(1,t))
const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t)
const project=(p,a,b)=>{
  const x=b[0]-a[0],z=b[1]-a[1]
  return clamp(((p[0]-a[0])*x+(p[1]-a[1])*z)/(x*x+z*z||1))
}
const error=reason=>{throw Error('境界補正を保留　'+reason)}
function traceEdit(f,path,curb){
  // Require a unique path on one contiguous run of the requested class.
  const candidates=[]
  for(const [i,poly] of f.sidewalks.entries())for(const [j,ring] of poly.entries()){
    const flags=f.curbEdges[i][j],n=flags.length
    const stations=[0],hits=[]
    for(let k=0;k<n;k++)stations.push(stations.at(-1)+distance(ring[k],ring[k+1]))
    const length=stations.at(-1)
    for(const p of [path[0],path.at(-1)]){
      let best
      for(let k=0;k<n;k++){
        if(!!flags[k]!==curb)continue
        const a=ring[k],b=ring[k+1],t=project(p,a,b),q=mix(a,b,t),d=distance(q,p)
        if(d<.025&&(!best||d<best.d))best={s:stations[k]+distance(a,q),q,d}
      }
      if(best)hits.push(best)
    }
    if(hits.length!==2)continue
    let [a,b]=hits,points=path
    if((b.s-a.s+length)%length>length/2){[a,b]=[b,a];points=path.slice().reverse()}
    const span=(b.s-a.s+length)%length
    if(span<.05)continue
    const chain=[a.q]
    let allowed=true
    for(let k=0;k<2*n;k++){
      const s=stations[k%n]+(k>=n?length:0),e=s+stations[k%n+1]-stations[k%n]
      if(e<=a.s+1e-7||s>=a.s+span-1e-7)continue
      if(!!flags[k%n]!==curb)allowed=false
      if(s>a.s+1e-7)chain.push(ring[k%n])
    }
    if(allowed)candidates.push({chain:[...chain,b.q],points:[a.q,...points.slice(1,-1),b.q]})
  }
  if(candidates.length!==1)error('同じ境界上に両端を指定してください')
  const {chain,points}=candidates[0]
  const arc=pts=>{
    const lengths=[0]
    for(let i=1;i<pts.length;i++){
      const d=distance(pts[i-1],pts[i])
      if(d<1e-6)error('頂点重複')
      lengths.push(lengths.at(-1)+d)
    }
    const s=lengths.map(v=>v/lengths.at(-1))
    return {s,at:t=>{
      const j=Math.max(1,s.findIndex(d=>d>=clamp(t)))
      return mix(pts[j-1],pts[j],clamp((t-s[j-1])/(s[j]-s[j-1])))
    }}
  }
  const src=arc(chain),dst=arc(points)
  const knots=[...new Set([...src.s,...dst.s])].map(t=>src.at(t))
  return {knots,move(p){
    for(let i=1;i<chain.length;i++){
      const a=chain[i-1],b=chain[i],t=project(p,a,b)
      if(distance(mix(a,b,t),p)<.00002)return dst.at(src.s[i-1]+(src.s[i]-src.s[i-1])*t)
    }
    return p
  }}
}

function roadEdit(before,after){
  const pts=before.points.map(local),axis=alignment(pts),next=alignment(after.points.map(local))
  const half=before.width/2,dw=(after.width-before.width)/2
  const radius=half+Math.max(before.left,before.right)+3
  const knots=[]
  for(let s=0;s<=axis.length;s+=2)knots.push(axis.point(s))
  // Bound the influence at the junction so the adjoining roads keep
  // their original connection coordinates away from the moved end.
  return {axis,radius,knots,move(p){
    const s=axis.nearest(p),a=axis.frame(s),b=next.frame(next.length*s/axis.length)
    const [x,z]=p.map((v,i)=>v-a.p[i])
    const d=-a.tangent[1]*x+a.tangent[0]*z
    const side=d<0?'left':'right'
    const across=clamp((Math.abs(d)-half)/Math.max(.1,before[side]))
    const delta=Math.sign(d)*(dw*clamp(Math.abs(d)/half)+across*(after[side]-before[side]))
    const run=x*a.tangent[0]+z*a.tangent[1]
    const weight=clamp(1-Math.abs(run)/6)*clamp((radius-Math.abs(d))/3)
    return mix(p,[b.p[0]+run*b.tangent[0]-(d+delta)*b.tangent[1],
                  b.p[1]+run*b.tangent[1]+(d+delta)*b.tangent[0]],weight)
  }}
}
function validate(f,changed){
  const cells=new Map()
  for(const layer of ['carriageways','sidewalks','medians'])for(const poly of f[layer]){
    if(changed.has(poly)){
      const areas=poly.map(r=>Math.abs(r.slice(1).reduce((sum,b,i)=>sum+cross(r[0],r[i],b),0)/2))
      const expected=areas[0]-areas.slice(1).reduce((a,b)=>a+b,0)
      const actual=polygonTriangles(poly).reduce((s,t)=>s+area(t),0)
      if(!Number.isFinite(actual)||expected<=0||Math.abs(actual-expected)>1e-5)error('面積・穴の不整合')
    }
    for(const ring of poly)for(let i=1;i<ring.length;i++){
      const a=ring[i-1],b=ring[i]
      if(distance(a,b)<1e-8)error('辺の消失')
      for(let x=Math.floor(Math.min(a[0],b[0])/8);x<=Math.floor(Math.max(a[0],b[0])/8);x++)
        for(let z=Math.floor(Math.min(a[1],b[1])/8);z<=Math.floor(Math.max(a[1],b[1])/8);z++){
          const key=x+','+z
          if(!cells.has(key))cells.set(key,[])
          const rows=cells.get(key)
          for(const [c,d,q] of rows)if(changed.has(poly)||changed.has(q)){
            if(cross(a,b,c)*cross(a,b,d)<-1e-10&&cross(c,d,a)*cross(c,d,b)<-1e-10)error('隣接面との交差')
          }
          rows.push([a,b,poly])
        }
    }
  }
}
function transform(f,edit){
  const out={...f},changed=new Set(),cache=new Map()
  const moved=p=>{
    const id=p.join(',')
    if(!cache.has(id))cache.set(id,edit.move(p))
    return cache.get(id)
  }
  function line(r,flags){
    const points=[],tags=[]
    let touched=false
    for(let i=1;i<r.length;i++){
      const a=r[i-1],b=r[i],ts=[0]
      for(const k of edit.knots){
        const t=project(k,a,b)
        if(t<=1e-6||t>=1-1e-6)continue
        const d=distance(k,mix(a,b,t))
        if(d<(edit.radius??.00001)&&(!edit.axis||Math.abs(cross(a,b,k))<distance(a,b)*edit.radius))ts.push(t)
      }
      let last=-1
      for(const t of ts.sort((a,b)=>a-b)){
        if(t-last<1e-6)continue
        last=t
        const p=t?mix(a,b,t):a,q=moved(p)
        if(distance(p,q)>1e-8)touched=true
        points.push(q)
        if(flags)tags.push(flags[i-1])
      }
    }
    const q=moved(r.at(-1))
    points.push(q)
    return touched||distance(q,r.at(-1))>1e-8?[points,tags]:[r,flags]
  }
  for(const [layer,tag] of [['carriageways'],['sidewalks','curbEdges'],['medians','medianEdges']]){
    if(tag)out[tag]=f[tag].slice()
    out[layer]=f[layer].map((poly,i)=>{
      const rows=poly.map((ring,j)=>line(ring,tag&&f[tag][i][j]))
      if(rows.every(([r],j)=>r===poly[j]))return poly
      if(tag)out[tag][i]=rows.map(r=>r[1])
      const face=rows.map(r=>r[0])
      changed.add(face)
      return face
    })
  }
  if(!changed.size)error('確定面と接続しない補正')
  for(const k of ['walk','edge','median'])out[k]=(f[k]??[]).map(r=>line(r)[0])
  validate(out,changed)
  return out
}

export function adjustFaces(f,base,roads){
  if(f?.surfaceVersion!==1)return f
  let current=f
  const pending=[],acceptedTraces=[]
  for(const [kind,lines] of [['edge',f.manualEdge],['walk',f.manualWalk]]){
    for(const path of (lines??[]).slice().reverse()){
      try{current=transform(current,traceEdit(current,path,kind==='walk'));acceptedTraces.push(path)}
      catch(e){pending.push({kind,path,reason:e.message})}
    }
  }
  for(const [i,r] of roads.entries()){
    const before=base[i]
    if(!['points','left','right','width'].some(k=>JSON.stringify(r[k])!==JSON.stringify(before[k])))continue
    try{current=transform(current,roadEdit(before,r))}
    catch(e){pending.push({kind:'road',id:r.id,reason:e.message});Object.assign(r,before)}
  }
  // All section consumers must see the exact accepted traces. Keep rejected
  // requests in the edit store; never feed them to a second clipper.
  return {...current,manualEdge:[],manualWalk:[],pending,acceptedTraces}
}
