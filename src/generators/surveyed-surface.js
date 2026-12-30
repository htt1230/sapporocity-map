import {curbRamp,curbProfile} from '../../model.js'
import {polygonTriangles} from './ground.js'
import {dist,mix2} from '../../alignment.js'

const xyz=([x,z],h=0)=>[x,h,z]
const delta=(a,b)=>[a[0]-b[0],a[1]-b[1]]
function normal(a,b){
  const d=dist(a,b)
  return [(a[1]-b[1])/d,(b[0]-a[0])/d]
}
function sampleAt(p,edges,k){
  let nearest=Infinity,params=k,drop={amount:0,low:k.low}
  for(const e of edges){
    const axis=e.axis,s=axis.nearest(p),f=axis.frame(s),d=dist(f.p,p)
    if(d>=nearest||d>18)continue
    const [u,v]=delta(p,f.p)
    nearest=d
    params=e.curb
    const side=f.tangent[0]*v-f.tangent[1]*u>0?1:0
    drop=curbRamp(params,side,s,e.crossings,e.road.driveways??[])
  }
  return {...drop,k:params}
}
function close(layer,a,b){
  layer.quad(a,b,[b[0],-.44,b[2]],[a[0],-.44,a[2]])
}

// Working rings are oriented with paving to the left, including holes.
// The toe stays on the survey. Only the back of the block is offset.
function border(ring,flags,edges,k,layers,hole){
  const rows=[]
  const sign=Math.sign(ring.slice(1).reduce((s,[x,z],i)=>s+ring[i][0]*z-ring[i][1]*x,0))
  const side=hole?-sign:sign
  for(let i=0;i<ring.length-1;i++){
    const a=ring[i],b=ring[i+1],len=dist(a,b)
    if(!len)continue
    const n=normal(a,b).map(x=>x*side)
    const isolated=flags[i]&&!flags.at(i-1)&&!flags[(i+1)%flags.length]
    const count=Math.max(isolated?2:1,Math.ceil(len/(edges.length ? .25 : 3)))
    for(let j=0;j<count;j++){
      // Leave space for the full-width transverse return at either end.
      if(!flags[i]&&j&&Math.min(j,count-j)*len/count<k.width/.96)continue
      rows.push({p:mix2(a,b,j/count),n,curb:flags[i],len})
    }
  }
  for(const [i,r] of rows.entries()){
    const prev=rows.at(i-1)
    const {k:cfg,amount,low}=sampleAt(r.p,edges,k)
    if(!r.curb&&!prev.curb){
      r.top=xyz(r.p,cfg.walk+.012)
      continue
    }
    const a=prev.curb?prev.n:r.n,b=r.curb?r.n:prev.n
    const scale=Math.max(.5,1+a[0]*b[0]+a[1]*b[1])
    const n=[(a[0]+b[0])/scale,(a[1]+b[1])/scale]
    // At an end, the last profile must meet the actual unkerbed edge.
    // A free normal here cuts a triangle out of the lot-facing pavement.
    // Intersect that edge for convex joins. At a re-entrant join there is
    // no positive intersection: taper the extrusion to a vertical end.
    if(!prev.curb||!r.curb){
      const other=(prev.curb?rows[(i+1)%rows.length]:prev).p
      const ray=delta(other,r.p),forward=ray[0]*n[0]+ray[1]*n[1]
      if(forward<=.2*dist(other,r.p)){
        n.fill(0)
        r.tip=true
      }else{
        n[0]=ray[0]/forward
        n[1]=ray[1]/forward
        r.endWidth=forward*.96
      }
    }
    const offset=d=>[r.p[0]+n[0]*d,r.p[1]+n[1]*d]
    // A measured taper can be narrower than a block. Limit only the
    // horizontal extrusion by intersecting the actual verge, never the rise.
    let width=Math.min(cfg.width,r.endWidth??Infinity)
    for(let j=1;j<ring.length;j++){
      const a=ring[j-1],b=ring[j],u=b[0]-a[0],v=b[1]-a[1],det=n[0]*v-n[1]*u
      if(Math.abs(det)<1e-10)continue
      const [x,z]=delta(a,r.p),t=(x*v-z*u)/det,s=(x*n[1]-z*n[0])/det
      if(t>.000001&&s>=0&&s<=1)width=Math.min(width,t*.8)
    }
    if(!prev.curb||!r.curb)width=Math.min(width,(prev.curb?r.len:prev.len)*.4)
    Object.assign(r,{width,cfg,amount,low,offset})
  }
  // Offset rays can cross on short facets of a convex corner even when
  // each ray separately stays inside the outline. Constrain both ends of
  // each block so its rear edge advances in the original direction.
  for(let pass=0;pass<32;pass++){
    let ok=true
    for(const [i,r] of rows.entries()){
      const q=rows[(i+1)%rows.length]
      const a=r.offset?r.offset(r.width):r.p,b=q.offset?q.offset(q.width):q.p
      const dx=q.p[0]-r.p[0],dz=q.p[1]-r.p[1]
      const d2=dx*dx+dz*dz, projected=(b[0]-a[0])*dx+(b[1]-a[1])*dz
      // Each rear edge must also leave BOTH base points on the road
      // side. Otherwise the rear bevel folds over the paving.
      const front=p=>side*((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]))<0
      if(projected>d2*.05&&(!r.curb||(r.tip||front(r.p))&&(q.tip||front(q.p))))continue
      const scale=projected>d2*.05 ? .5 : .85*d2/(d2-projected)
      for(const s of [r,q])if(s.offset)s.width*=scale
      ok=false
    }
    // Test non-neighbouring segments too. A hairpin-shaped return can
    // intersect a more distant block. Recompute only the affected widths.
    const cells=new Map(),shrink=new Set()
    const verts=rows.map(r=>r.offset?r.offset(r.width):r.p)
    const turn=([x,z],[u,v],[a,b])=>(u-x)*(b-z)-(v-z)*(a-x)
    for(const [i,a] of verts.entries()){
      const next=(i+1)%verts.length,b=verts[next]
      for(let x=Math.floor(Math.min(a[0],b[0]));x<=Math.floor(Math.max(a[0],b[0]));x++)
        for(let z=Math.floor(Math.min(a[1],b[1]));z<=Math.floor(Math.max(a[1],b[1]));z++){
          const cell=x+','+z
          if(!cells.has(cell))cells.set(cell,[])
          const list=cells.get(cell)
          for(const j of list){
            const end=(j+1)%verts.length
            if(j===next||end===i)continue
            const c=verts[j],d=verts[end]
            if(turn(a,b,c)*turn(a,b,d)<0&&turn(c,d,a)*turn(c,d,b)<0)
              for(const k of [i,next,j,end])if(rows[k].offset)shrink.add(rows[k])
          }
          list.push(i)
        }
    }
    for(const s of shrink)s.width*=.5
    if(ok&&!shrink.size)break
    if(pass===31)throw Error('Self-intersecting sidewalk inset')
  }
  for(const [i,r] of rows.entries()){
    if(!r.offset)continue
    const prev=rows.at(i-1)
    const {cfg,amount,low,offset,width}=r
    const profile=width<cfg.width?{...cfg,width,bevel:Math.min(cfg.bevel,width/3)}:cfg
    r.rim=curbProfile(profile,amount,low,1,0,0,offset)
    // A vertical terminal has just one elevation along the upper seam.
    // Otherwise the last bevel collapses to a vertical discontinuity.
    if(r.tip)r.rim[r.rim.length-1]=r.rim.at(-2)
    r.top=r.rim.at(-1)
    if(!prev.curb||!r.curb){
      for(let j=1;j<r.rim.length;j++)close(layers.slab,r.rim[j-1],r.rim[j])
    }
  }
  // Where a dropped curb reaches a narrow return, grade the back
  // edge as well. Keep the measured toe and the specified block height.
  if(edges.length){
    const low=rows.filter(r=>r.offset&&r.amount>0)
    for(const r of rows)if(!r.offset)for(const q of low){
      const d=dist([r.top[0],r.top[2]],[q.top[0],q.top[2]])
      r.top[1]=Math.min(r.top[1],q.top[1]+d*.18)
    }
  }
  for(const [i,r] of rows.entries()){
    const next=rows[(i+1)%rows.length]
    if(!r.curb)close(layers.slab,r.top,next.top)
    else for(let j=1;j<r.rim.length;j++){
      const a=r.rim[j-1],b=r.rim[j],c=next.rim[j],d=next.rim[j-1]
      // Anchor the triangle touching the top edge on the wider end of
      // a tapered block. A sub-mm bevel can flip in Float32 otherwise.
      if(r.width<next.width)layers.concrete.quad(b,c,d,a,j<3?.75:.94)
      else layers.concrete.quad(a,b,c,d,j<3?.75:.94)
    }
  }
  return rows.map(r=>r.top)
}

// Earcut may remove collinear XZ vertices that have different elevations.
// Split the containing edge at every omitted station before lifting the face.
function pavingTriangles(contours){
  // Earcut otherwise emits near-zero-area "ears" along straight runs.
  // They flip or disappear on Float32 conversion. Restore ALL stations
  // after triangulation, including the cut-downs on these straight runs.
  const runs=new Map()
  const anchors=contours.map(path=>{
    const ring=path.slice(0,-1)
    const stops=ring.filter(([x,z],i)=>{
      const [a,b]=ring.at(i-1),[u,v]=ring[(i+1)%ring.length]
      return Math.abs((x-a)*(v-b)-(z-b)*(u-a))>1e-10*Math.hypot(u-a,v-b)
    })
    if(stops.length<3)return path
    const kept=new Set(stops)
    const start=ring.indexOf(stops[0])
    let run=[stops[0]]
    for(let i=1;i<=ring.length;i++){
      const p=ring[(start+i)%ring.length]
      run.push(p)
      if(!kept.has(p))continue
      if(run.length>2){
        runs.set(run[0]+'/'+p,run)
        runs.set(p+'/'+run[0],run.slice().reverse())
      }
      run=[p]
    }
    return [...stops,stops[0]]
  })
  // Key by the original directed edge. A proximity test against all
  // omitted points also splits unrelated diagonals in thin triangles.
  const out=[]
  function split(tri){
    for(let i=0;i<3;i++){
      const a=tri[i],b=tri[(i+1)%3],c=tri[(i+2)%3]
      const fan=runs.get(a+'/'+b)
      if(!fan)continue
      runs.delete(a+'/'+b)
      runs.delete(b+'/'+a)
      for(let j=1;j<fan.length;j++)split([fan[j-1],fan[j],c])
      return
    }
    out.push(tri)
  }
  for(const t of polygonTriangles(anchors))split(t)
  return improveFaces(out)
}

// Replace only unstable internal diagonals. A long chord close to a
// dropped kerb can otherwise flip in Float32 and put a high triangle on
// top of a ramp. Original boundary segments, holes and stations are locked.
function improveFaces(tris){
  const ids=new Map(),sides=new Map(),queue=[]
  function id(p){
    const k=p.join(',')
    if(!ids.has(k))ids.set(k,ids.size)
    return ids.get(k)
  }
  const edge=(a,b)=>a<b?a+':'+b:b+':'+a
  function connect(t,add){
    for(let i=0;i<3;i++){
      const a=t[i],b=t[(i+1)%3],key=edge(id(a),id(b))
      if(!sides.has(key))sides.set(key,new Map())
      const m=sides.get(key)
      if(!add){m.delete(t);continue}
      m.set(t,[a,b,t[(i+2)%3]])
      if(m.size===2)queue.push(key)
    }
  }
  const turn=([x,y],[u,v],[p,q])=>(u-x)*(q-y)-(v-y)*(p-x)
  const length=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2
  const quality=(a,b,c)=>Math.abs(turn(a,b,c))/(length(a,b)+length(b,c)+length(c,a))
  for(const t of tris)connect(t,true)
  while(queue.length){
    const m=sides.get(queue.pop())
    if(m.size!==2)continue
    const [[p,[a,b,c]],[q,[,,d]]]=m
    const old=Math.min(quality(a,b,c),quality(a,b,d))
    if(old>.05||turn(c,d,a)*turn(c,d,b)>=0||turn(a,b,c)*turn(a,b,d)>=0)continue
    if(Math.min(quality(c,d,a),quality(c,d,b))<=old*1.01)continue
    connect(p,false);connect(q,false)
    p.splice(0,3,c,d,a);q.splice(0,3,d,c,b)
    connect(p,true);connect(q,true)
  }
  return tris
}

export function surveyedSurface(data,edges,layers){
  const f=data.fgd
  if(f?.surfaceVersion!==1)return false
  if(!f.sidewalks||!f.carriageways?.length||f.curbEdges?.length!==f.sidewalks.length)
    throw Error('Missing FGD surface topology')
  for(const rings of f.carriageways)for(const tri of polygonTriangles(rings))
    layers.road.triangle(...tri.map(p=>xyz(p)))
  const detailed=edges.filter(e=>e.road.driveways?.length||e.crossings.length||
    e.road.curbHeight!=null||e.road.curbWidth!=null)
  const nearby=(ring)=>{
    const xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1])
    const box=[Math.min(...xs)-16,Math.min(...zs)-16,Math.max(...xs)+16,Math.max(...zs)+16]
    return detailed.filter(e=>[...e.crossings,...(e.road.driveways??[]).flatMap(([,a,b])=>[{s:a},{s:b}]),...(e.road.curbWidth!=null||e.road.curbHeight!=null?[{s:e.axis.length/2}]:[])].some(({s})=>{
      const [x,z]=e.axis.point(s)
      return x>=box[0]&&x<=box[2]&&z>=box[1]&&z<=box[3]
    }))
  }
  for(const [faces,tags] of [[f.sidewalks,f.curbEdges],[f.medians,f.medianEdges]]){
    for(const [i,face] of faces.entries()){
      const heights=new Map()
      const contours=face.map((ring,j)=>{
        const reverse=j>0
        const poly=border(ring,tags[i][j],nearby(ring),layers.curb,layers,reverse)
        const outline=poly.map(([x,y,z])=>{heights.set(x+','+z,y);return [x,z]})
        outline.push(outline[0])
        return outline
      })
      for(const tri of pavingTriangles(contours))
        layers.walk.triangle(...tri.map(q=>xyz(q,heights.get(q.join(',')))))
    }
  }
  return true
}
