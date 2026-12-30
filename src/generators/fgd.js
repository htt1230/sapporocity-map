import * as T from '../../three.module.min.js'
import {dist,mix2} from '../../alignment.js'

// Index original segments, retaining path and abscissa for tracing a corner.
function index(lines) {
  const cells=new Map()
  for(const points of lines) {
    const chain=[0], path={points,chain}
    for(let i=1;i<points.length;i++) {
      const a=points[i-1], b=points[i], length=dist(a,b)
      chain.push(chain.at(-1)+length)
      if(!length) continue
      const segment={a,b,length,path,i}
      for(let x=Math.floor((Math.min(a[0],b[0])-18)/32);x<=Math.floor((Math.max(a[0],b[0])+18)/32);x++)
        for(let z=Math.floor((Math.min(a[1],b[1])-18)/32);z<=Math.floor((Math.max(a[1],b[1])+18)/32);z++){
          const key=x+','+z
          if(!cells.has(key)) cells.set(key,[])
          cells.get(key).push(segment)
        }
    }
  }
  return ({p:[x,z],tangent:[dx,dz]},side,min,max)=>{
    let hit
    for(const {a,b,length,path,i} of cells.get(Math.floor(x/32)+','+Math.floor(z/32))??[]){
      const u=b[0]-a[0],v=b[1]-a[1],den=dx*u+dz*v
      if(Math.abs(den)<length*.72) continue
      const t=((x-a[0])*dx+(z-a[1])*dz)/den
      if(t<0||t>1) continue
      const d=side*((a[1]+v*t-z)*dx-(a[0]+u*t-x)*dz)
      if(d>=min&&d<=max&&(!hit||hit.d>d)) hit={d,path,s:path.chain[i-1]+t*length,parallel:Math.abs(den)/length}
    }
    return hit
  }
}

// An edit may lie entirely between two approach sections. Splice a
// two-ended correction into its host line before building the trace index.
// Unattached edits retain priority at each actual transverse intersection.
function corrected(lines,edits=[]){
  if(!edits.length) return {lines,free:[]}
  const result=lines.slice(),free=[]
  function anchor(points,p){
    let best
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i-1],dx=points[i][0]-x,dz=points[i][1]-z
      const t=Math.max(0,Math.min(1,((p[0]-x)*dx+(p[1]-z)*dz)/(dx*dx+dz*dz)))
      const error=dist(p,[x+t*dx,z+t*dz])
      if(error<.025&&(!best||error<best.error)) best={i,t,error}
    }
    return best
  }
  for(const edit of edits.slice().reverse()){
    const attached=result.some((points,i)=>{
      const a=anchor(points,edit[0]),b=anchor(points,edit.at(-1))
      if(!a||!b||a.i+a.t===b.i+b.t) return false
      const forward=a.i+a.t<b.i+b.t
      const [start,end]=forward?[a,b]:[b,a]
      const part=forward?edit:edit.slice().reverse()
      const before=points.slice(0,start.i),after=points.slice(end.i)
      if(dist(before.at(-1),part[0])<.025) before.pop()
      if(dist(after[0],part.at(-1))<.025) after.shift()
      result[i]=[...before,...part,...after]
      result[i].edited=true
      return true
    })
    if(!attached) free.unshift(edit)
  }
  return {lines:result,free}
}

// Build one graph per boundary class. Never take the nearest arm at a fork.
// Split coincident edges before testing degree so reversed duplicates vanish.
export function chains(lines,issues=[]){
  const nodes=new Map(), segments=new Set()
  const key=p=>p.join(',')
  function node(p){
    const id=key(p)
    if(!nodes.has(id))nodes.set(id,{p,links:new Set()})
    return nodes.get(id)
  }
  function connect(a,b){
    if(a===b)return
    const id=[key(a.p),key(b.p)].sort().join('/')
    if(segments.has(id))return
    segments.add(id)
    a.links.add(b);b.links.add(a)
  }
  for(const line of lines)for(let i=1;i<line.length;i++)connect(node(line[i-1]),node(line[i]))
  const ends=[...nodes.values()].filter(a=>a.links.size===1)
  const candidates=new Map()
  for(const a of ends){
    const others=ends.filter(b=>b!==a&&dist(a.p,b.p)<.025)
    if(others.length)candidates.set(a,others)
  }
  const toward=(a,b)=>{
    const [n]=a.links
    const u=a.p[0]-n.p[0],v=a.p[1]-n.p[1]
    return (u*(b.p[0]-a.p[0])+v*(b.p[1]-a.p[1]))/(dist(a.p,n.p)*dist(a.p,b.p))
  }
  for(const [a,matches] of candidates){
    const [b]=matches
    if(a.links.size>1)continue
    if(matches.length===1&&candidates.get(b)?.length===1&&!a.links.has(b)&&
       toward(a,b)>.7&&toward(b,a)>.7)connect(a,b)
    else issues.push({reason:'ambiguous-end',point:a.p})
  }
  const out=[],degree=new Map([...nodes.values()].map(n=>[n,n.links.size]))
  function run(n){
    while(n.links.size){
      const points=[n.p]
      let a=n
      do{
        const [b]=a.links
        a.links.delete(b);b.links.delete(a)
        points.push(b.p);a=b
      }while(degree.get(a)===2&&a.links.size)
      out.push(points)
    }
  }
  for(const [n,d] of degree){
    if(d>2)issues.push({reason:'branch',point:n.p})
    if(d!==2)run(n)
  }
  for(const n of nodes.values())run(n)
  return out
}

export function boundaries(data,issues=[]){
  // Match walk_faces.sidewalks: a curb endpoint within the 25 mm
  // topology snap replaces its coincident verge vertex, once, before tracing.
  const endpoints=new Map()
  const cell=([x,z])=>[Math.floor(x),Math.floor(z)]
  for(const line of [...data.walk,...data.manualWalk??[]]) for(const p of [line[0],line.at(-1)]){
    const [x,z]=cell(p)
    for(let i=x-1;i<=x+1;i++) for(let j=z-1;j<=z+1;j++){
      const key=i+','+j
      if(!endpoints.has(key)) endpoints.set(key,[])
      endpoints.get(key).push(p)
    }
  }
  const snap=p=>endpoints.get(cell(p).join(','))?.find(q=>dist(p,q)<.025)??p
  const lots=corrected(chains(data.edge.map(line=>line.map(snap)),issues),data.manualEdge)
  const curbs=corrected(chains(data.walk,issues),data.manualWalk)
  const edge=index(lots.lines),walk=index(curbs.lines)
  const manualEdge=index(lots.free),manualWalk=index(curbs.free)
  const query=(frame,side,expected,walkWidth=0)=>{
    const chosenOuter=manualEdge(frame,side,.45,expected+5)
    const outer=chosenOuter??edge(frame,side,Math.max(1.4,expected-3),expected+3)
    if(!outer){
      // A measured wide sidewalk can put the outer edge outside the
      // nominal search. Require two real traces bracketing the same side.
      if(data.surfaceVersion!==1||!walkWidth)return
      const front=walk(frame,side,Math.max(.35,expected-walkWidth-4),expected)
      if(!front)return
      const back=edge(frame,side,front.d+.1,front.d+8)
      if(back)return {inner:front,outer:back}
      return
    }
    const chosenInner=manualWalk(frame,side,.35,outer.d-.03)
    const inner=chosenInner??walk(frame,side,Math.max(.35,outer.d-Math.max(5,walkWidth+.45)),outer.d-.10)??outer
    return {inner,outer,manual:!!(chosenOuter||chosenInner||inner.path.points.edited||outer.path.points.edited)}
  }
  query.issues=issues
  return query
}

// Traverse only connected source vertices. Never bridge separate source paths.
export function trace(a,b,limit=40){
  // Paths are maximal non-branching chains, including reversed source features.
  if(!a||!b||a.path!==b.path) return
  const {points,chain}=a.path, L=chain.at(-1)
  let delta=b.s-a.s
  if(dist(points[0],points.at(-1))<1e-6 && Math.abs(delta)>L/2) delta-=Math.sign(delta)*L
  if(Math.abs(delta)>limit||Math.abs(delta)<.01) return
  const at=t=>{
    let s=a.s+delta*t
    if(s<0) s+=L
    if(s>L) s-=L
    let lo=0,hi=chain.length-1
    while(hi-lo>1){
      const j=(lo+hi)>>1
      if(chain[j]<s) lo=j
      else hi=j
    }
    return mix2(points[lo],points[hi],(s-chain[lo])/(chain[hi]-chain[lo]))
  }
  const knots=[]
  for(const s of chain){
    for(const shift of [-L,0,L]){
      const t=(s+shift-a.s)/delta
      if(t>0&&t<1) knots.push(t)
    }
  }
  return Object.assign(at,{knots})
}

// Keep existing junction mouths fixed. Accept only continuous paired observations.
export function fitVerge(sample,from,to,query,sign=1){
  if(!query) return sample
  const rows=[]
  for(let i=0;i<=Math.ceil(to-from);i++){
    const s=Math.min(to,from+i), {frame,points}=sample(s)
    const offsets=[-1,1].map((side,j)=>{
      const hit=query(frame,side*sign,dist(frame.p,points[j+2]))
      if(!hit||hit.inner===hit.outer) return
      const result=[hit.inner,hit.outer].map((h,n)=>{
        const p=frame.offset(side*sign*h.d), q=points[j+2*n]
        return [p[0]-q[0],p[1]-q[1]]
      })
      if(result.every(v=>Math.hypot(...v)<1.6)) return result
    })
    rows.push(offsets)
  }
  for(const j of [0,1]){
    let start=0
    for(let i=0;i<=rows.length;i++){
      const a=rows[i-1]?.[j], b=rows[i]?.[j]
      if(a&&b&&a.every((v,n)=>dist(v,b[n])<.22)) continue
      for(let k=start;k<i;k++){
        const w=Math.min(1,(k-start)/10,(i-1-k)/10)
        if(rows[k][j]) rows[k][j]=rows[k][j].map(v=>v.map(x=>x*w))
      }
      start=i
    }
  }
  return s=>{
    const result=sample(s)
    if(s<=from||s>=to) return result
    const i=Math.floor(s-from),t=(s-from-i)/Math.min(1,to-from-i)
    result.points=result.points.map((p,n)=>{
      const offset=k=>rows[k]?.[n%2]?.[n>>1]??[0,0]
      const d=mix2(offset(i),offset(i+1),t)
      return [p[0]+d[0],p[1]+d[1]]
    })
    return result
  }
}

export function blocks({buildings,height,heights},material){
  const ring=points=>points.slice(0,-1).map(([x,z])=>new T.Vector2(x,-z))
  const shapes=buildings.map(([outline,...holes])=>{
    const shape=new T.Shape(ring(outline))
    shape.holes=holes.map(h=>new T.Path(ring(h)))
    return shape
  })
  const geometry=new T.ExtrudeGeometry(shapes,{depth:heights?1:height,bevelEnabled:false})
  if(heights){
    // ExtrudeGeometry emits a cap group and a wall group per footprint.
    // A unit prism with the measured rise keeps one draw call per tile.
    if(geometry.groups.length!==2*heights.length)throw Error('Missing building group')
    const p=geometry.attributes.position
    geometry.groups.forEach(({start,count},i)=>{
      const rise=heights[i>>1]
      for(let j=start;j<start+count;j++)p.setZ(j,p.getZ(j)*rise)
    })
  }
  geometry.rotateX(-Math.PI/2)
  const mesh=new T.Mesh(geometry,material??new T.MeshStandardMaterial({color:0xd7d1c5,roughness:.92}))
  mesh.name='building'
  mesh.castShadow=mesh.receiveShadow=true
  return mesh
}
