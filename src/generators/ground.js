import * as T from '../../three.module.min.js'

export const cross = ([x,z],[u,v],[a,b]) => (u-x)*(b-z)-(v-z)*(a-x)
const cell = n => Math.floor(n/8)
const tol = 1e-7
const box = p => [
  Math.min(...p.map(q=>q[0])), Math.min(...p.map(q=>q[1])),
  Math.max(...p.map(q=>q[0])), Math.max(...p.map(q=>q[1])),
]
const blend = (a,b,t) => a.map((n,i)=>n+(b[i]-n)*t)

// All polygon operations use X,Z. The third component, when present, is Y.
export function split(poly,a,b,inset=0,epsilon=tol) {
  const inside=[], outside=[]
  for(let i=0;i<poly.length;i++){
    const p=poly[i], q=poly[(i+1)%poly.length]
    const m=cross(a,b,p)-inset, n=cross(a,b,q)-inset
    if(m>=-epsilon) inside.push(p)
    if(m<=epsilon) outside.push(p)
    if((m< -epsilon&&n>epsilon)||(n< -epsilon&&m>epsilon)){
      const r=blend(p,q,m/(m-n))
      inside.push(r)
      outside.push(r)
    }
  }
  return [inside,outside]
}

export function triangles(mesh,visit){
  const pos=mesh.geometry.getAttribute('position'), indices=mesh.geometry.index
  const vertex=i=>{
    const j=indices?indices.getX(i):i
    return [pos.getX(j),pos.getZ(j),pos.getY(j)]
  }
  for(let i=0;i<(indices?.count??pos.count);i+=3){
    const p=[vertex(i),vertex(i+1),vertex(i+2)]
    const order=[i,i+1,i+2]
    if(cross(...p)<0){p.reverse();order.reverse()}
    if(cross(...p)>tol) visit(p,order.map(k=>indices?indices.getX(k):k))
  }
}

export function surface(group,match,include){
  const faces=[]
  group.traverse(o=>{if(o.isMesh&&match(o.name)) triangles(o,p=>{if(!include||include(p))faces.push(p)})})
  return faceIndex(faces)
}

export function faceIndex(faces){
  const cells=new Map()
  const eachCell=([x,z,u,v],visit)=>{
    for(let i=cell(x);i<=cell(u);i++) for(let j=cell(z);j<=cell(v);j++) visit(i+','+j)
  }
  function insert(p){
    const bounds=box(p), entry={p,bounds}
    eachCell(bounds,key=>{
      if(!cells.has(key)) cells.set(key,[])
      cells.get(key).push(entry)
    })
  }
  for(const p of faces) insert(p)
  function nearby(bounds){
    const entries=new Set()
    eachCell(bounds,key=>{
      for(const item of cells.get(key)??[]){
        const [a,b,c,d]=item.bounds,[x,z,u,v]=bounds
        if(a<=u&&b<=v&&c>=x&&d>=z) entries.add(item)
      }
    })
    return entries
  }
  function at(x,z){
    let y
    for(const {p:[a,b,c],bounds} of cells.get(cell(x)+','+cell(z))??[]){
      if(x<bounds[0]-tol||x>bounds[2]+tol||z<bounds[1]-tol||z>bounds[3]+tol)continue
      const w=[cross(b,c,[x,z]),cross(c,a,[x,z]),cross(a,b,[x,z])]
      if(w.some(n=>n< -tol)) continue
      const h=(a[2]*w[0]+b[2]*w[1]+c[2]*w[2])/(w[0]+w[1]+w[2])
      y=y==null?h:Math.max(y,h)
    }
    return y
  }
  const touches=([x,z,u,v])=>{
    for(let i=cell(x);i<=cell(u);i++)for(let j=cell(z);j<=cell(v);j++)if(cells.has(i+','+j))return true
    return false
  }
  return {nearby,at,insert,touches}
}

export function polygonTriangles(rings){
  const [shell,...holes]=rings.map(r=>r.slice(0,-1).map(([x,z])=>new T.Vector2(x,z)))
  const flat=[shell,...holes].flat().map(v=>v.toArray())
  return T.ShapeUtils.triangulateShape(shell,holes).map(face=>face.map(i=>flat[i]))
}

export function area(poly){
  let total=0
  for(let i=1;i<poly.length-1;i++) total+=cross(poly[0],poly[i],poly[i+1])
  return Math.abs(total)/2
}

// Preserve position, UV and vertex tint along the edge of the cut.
export function cutCarriageway(group,faces){
  if(!faces?.length) return
  const index=faceIndex(faces.flatMap(polygonTriangles).map(p=>cross(...p)<0?p.reverse():p))
  subtractSurface(group,index,name=>/(^|-)road$/.test(name))
}

const cutSources=new WeakMap()
export function subtractSurface(group,index,match,retainCuts=false,include=null){
  group.traverse(mesh=>{
    if(!mesh.isMesh||!match(mesh.name)||(include&&!include(mesh)))return
    const source=mesh.geometry, attributes=Object.entries(source.attributes)
    if(!source.boundingBox)source.computeBoundingBox()
    const {min,max}=source.boundingBox
    if(!index.touches([min.x,min.z,max.x,max.z]))return
    if(source.index) return // Run before display tiles are built.
    const pos=source.getAttribute('position')
    const output=attributes.map(()=>[])
    let changed=false
    // CPU clipping is double precision but final geometry is Float32.
    // Round once, toward the retained fragment at cutter boundaries.
    const emitted=new Set()
    const snappedXZ=new Map()
    function snap(p){
      const q=p.map(Math.fround),id=p.join(',')
      if(!retainCuts||q[0]===p[0]&&q[1]===p[1])return q
      if(snappedXZ.has(id))return snappedXZ.get(id)
      if(index.at(...q)==null)return q
      const neighbors=v=>{
        const step=2**(Math.floor(Math.log2(Math.max(Math.abs(v),1e-30)))-23)
        return [v,Math.fround(v-step),Math.fround(v+step)]
      }
      const choices=neighbors(q[0]).flatMap(x=>neighbors(q[1]).map(z=>[x,z]))
      const cost=([x,z])=>Math.hypot(x-p[0],z-p[1])
      const out=choices.sort((a,b)=>cost(a)-cost(b)).find(v=>index.at(...v)==null)??q
      snappedXZ.set(id,out)
      return out
    }
    function emit(tri,offset,sign){
      const snapped=tri.map(snap)
      const key=snapped.map((p,j)=>{
        const a=cross(triSource[1],triSource[2],tri[j])/sign
        const b=cross(triSource[2],triSource[0],tri[j])/sign
        const y=a*pos.getY(offset)+b*pos.getY(offset+1)+(1-a-b)*pos.getY(offset+2)
        return p.join(',')+','+Math.fround(y)
      }).sort().join('/')
      if(emitted.has(key))return
      emitted.add(key)
      for(const [vertex,p] of tri.entries()){
        const a=cross(triSource[1],triSource[2],p)/sign
        const b=cross(triSource[2],triSource[0],p)/sign
        attributes.forEach(([,attr],j)=>{
          if(attr===pos){
            output[j].push(snapped[vertex][0],a*pos.getY(offset)+b*pos.getY(offset+1)+(1-a-b)*pos.getY(offset+2),snapped[vertex][1])
            return
          }
          const k=attr.itemSize, start=offset*k
          for(let n=0;n<k;n++){
            const v=attr.array[start+n],u=attr.array[start+k+n],w=attr.array[start+2*k+n]
            output[j].push(a*v+b*u+(1-a-b)*w)
          }
        })
      }
    }
    // Untouched spans stay in typed buffers. A connection usually affects
    // just a handful of triangles of a long, already published street.
    const spans=[]
    let first=0
    function flush(end){
      if(end>first)spans.push([first,end])
      first=end+3
    }
    let triSource
    for(let i=0;i<pos.count;i+=3){
      triSource=[i,i+1,i+2].map(j=>[pos.getX(j),pos.getZ(j)])
      const sign=cross(...triSource)
      const bounds=box(triSource)
      if(!index.touches(bounds))continue
      const nearby=index.nearby(bounds)
      if(nearby.size&&Math.abs(sign)<=tol&&triSource.every(([x,z])=>index.at(x,z)!=null)){
        changed=true
        flush(i)
        continue
      }
      let fragments=[triSource]
      if(Math.abs(sign)>tol&&nearby.size){
        for(const {p} of nearby){
          const next=[]
          for(const fragment of fragments){
            let remaining=fragment
            const outside=[]
            for(let j=0;j<3&&remaining.length>=3;j++){
              const parts=split(remaining,p[j],p[(j+1)%3],0,1e-13)
              remaining=parts[0]
              if(area(parts[1])>tol) outside.push(parts[1])
            }
            // A tiny overlap on one cutter can be stretched into a long
            // sliver by the next facet. Clip every positive intersection
            // before applying the usual triangle emission tolerance.
            if(area(remaining)>(retainCuts?1e-12:tol)){
              changed=true
              next.push(...outside)
            } else next.push(fragment)
          }
          fragments=next
          if(!fragments.length) break
        }
      }
      if(fragments.length!==1||fragments[0]!==triSource){
        flush(i)
        for(const part of fragments)
          for(let j=1;j<part.length-1;j++) emit([part[0],part[j],part[j+1]],i,sign)
      }
    }
    if(!changed) return
    mesh.geometry=new T.BufferGeometry()
    if(retainCuts&&/(^|-)walk$/.test(mesh.name))cutSources.set(mesh,index)
    flush(pos.count)
    const count=spans.reduce((n,[a,b])=>n+b-a,0)
    attributes.forEach(([key,a],i)=>{
      const k=a.itemSize,buffer=new Float32Array(output[i].length+count*k)
      buffer.set(output[i])
      let start=output[i].length
      for(const [lo,hi] of spans){
        buffer.set(a.array.subarray(lo*k,hi*k),start)
        start+=(hi-lo)*k
      }
      mesh.geometry.setAttribute(key,new T.BufferAttribute(buffer,k))
    })
    if(retainCuts&&/(^|-)walk$/.test(mesh.name))weldCut(mesh.geometry,output[attributes.findIndex(([k])=>k==='position')].length/3)
    source.dispose()
  })
}

// Multiple cutters may intersect the same edge within a few Float32
// units. Collapse only coincident 3D positions, preserving UV/material
// splits as separate vertices. A bevel or a genuine step stays distinct.
function weldCut(g,cutCount){
  if(!cutCount)return
  const p=g.attributes.position,points=new Map(),epsilon=.00001
  const order=i=>(i+cutCount)%p.count
  for(let n=0;n<p.count;n++){
    const i=order(n),x=p.getX(i),z=p.getZ(i),y=p.getY(i)
    const ix=Math.floor(x/epsilon),iz=Math.floor(z/epsilon)
    let near
    if(i<cutCount)for(let u=ix-1;u<=ix+1&&!near;u++)for(let v=iz-1;v<=iz+1&&!near;v++){
      near=points.get(u+','+v)?.find(a=>Math.hypot(a[0]-x,a[1]-y,a[2]-z)<epsilon)
    }
    if(near)p.setXYZ(i,...near)
    else{
      const k=ix+','+iz
      if(!points.has(k))points.set(k,[])
      points.get(k).push([x,y,z])
    }
  }
  let count=0
  for(let i=0;i<p.count;i+=3){
    const a=[0,1,2].map(j=>[p.getX(i+j),p.getZ(i+j)])
    if(cross(...a)===0)continue
    if(count!==i)for(const attr of Object.values(g.attributes)){
      const k=attr.itemSize
      attr.array.copyWithin(count*k,i*k,(i+3)*k)
    }
    count+=3
  }
  if(count<p.count)for(const [name,attr] of Object.entries(g.attributes))
    g.setAttribute(name,new T.BufferAttribute(attr.array.slice(0,count*attr.itemSize),attr.itemSize))
}

// Clip only markings that actually run outside the finished carriageway.
// Preserve source UV projection and normals on unchanged markings.
export function trimMarkings(group){
  const road=surface(group,n=>/(^|-)road$/.test(n))
  const walk=surface(group,n=>/(^|-)(walk|concrete|joint)$/.test(n))
  const painted=faceIndex([])
  function uncovered(mark,index){
    let fragments=[mark]
    for(const {p} of index.nearby(box(mark))){
      const next=[]
      for(const fragment of fragments){
        let remaining=fragment
        const outside=[]
        for(let j=0;j<3&&remaining.length>=3;j++){
          const parts=split(remaining,p[j],p[(j+1)%3])
          remaining=parts[0]
          if(area(parts[1])>tol) outside.push(parts[1])
        }
        if(area(remaining)>1e-6) next.push(...outside)
        else next.push(fragment)
      }
      fragments=next
      if(!fragments.length) break
    }
    return fragments
  }
  group.traverse(mesh=>{
    if(!mesh.isMesh||!/(^|-)line$/.test(mesh.name)) return
    const source=mesh.geometry
    const attributes=Object.entries(source.attributes)
    const out=attributes.map(()=>[])
    let changed=false
    triangles(mesh,(mark,indices)=>{
      const wanted=area(mark)
      const pieces=[]
      let covered=0
      for(const face of road.nearby(box(mark))){
        let part=mark
        const {p}=face
        for(let i=0;i<3&&part.length>=3;i++) part=split(part,p[i],p[(i+1)%3])[0]
        const size=area(part)
        if(size>tol){pieces.push({face,part});covered+=size}
      }
      function emit(poly){
        // Join markings at seams without emitting coplanar paint twice.
        const retained=uncovered(poly,painted)
        if(retained.length!==1||retained[0]!==poly) changed=true
        for(const fragment of retained){
          for(let i=1;i<fragment.length-1;i++){
            const triangle=[fragment[0],fragment[i],fragment[i+1]]
            if(area(triangle)<=tol) continue
            painted.insert(triangle)
            for(const p of [triangle[0],triangle[2],triangle[1]]){
              const w=[cross(mark[1],mark[2],p),cross(mark[2],mark[0],p),cross(mark[0],mark[1],p)]
                .map(n=>n/(2*wanted))
              attributes.forEach(([,attribute],j)=>{
                for(let k=0;k<attribute.itemSize;k++)
                  out[j].push(indices.reduce((v,n,m)=>v+w[m]*attribute.array[n*attribute.itemSize+k],0))
              })
            }
          }
        }
      }
      if(covered>=wanted-1e-6){
        const fragments=uncovered(mark,walk)
        if(fragments.length!==1||fragments[0]!==mark) changed=true
        fragments.forEach(emit)
        return
      }
      changed=true
      for(const {face,part} of pieces){
        let inset=part
        const {p}=face
        for(let i=0;i<3&&inset.length>=3;i++){
          const a=p[i], b=p[(i+1)%3], len=Math.hypot(b[0]-a[0],b[1]-a[1])
          if(len<1e-6) continue
          const x=(a[0]+b[0])/2, z=(a[1]+b[1])/2
          const exterior=road.at(x+(b[1]-a[1])*.025/len,z-(b[0]-a[0])*.025/len)==null
          if(exterior) inset=split(inset,a,b,.04*len)[0]
        }
        if(area(inset)>tol) uncovered(inset,walk).forEach(emit)
      }
    })
    if(!changed) return
    mesh.geometry=new T.BufferGeometry()
    attributes.forEach(([key,a],i)=>mesh.geometry.setAttribute(key,new T.Float32BufferAttribute(out[i],a.itemSize)))
    source.dispose()
  })
}


// Cut edges of two independently triangulated surfaces need a common set
// of stations. Split both on the union, preserving their own surface heights.
// Only a difference in elevation needs a vertical face.
// Cut against a piecewise-linear old surface. Split at the edges of the
// opposing triangles to avoid fitting one plane across a T-junction.
function cutProfile(edge,index){
  const [a,b]=edge
  const points=[]
  const bound=box(edge)
  for(const {p} of index.nearby([bound[0]-.0001,bound[1]-.0001,bound[2]+.0001,bound[3]+.0001])){
    const total=cross(...p)
    if(total<=tol)continue
    let lo=0,hi=1
    for(let j=0;j<3;j++){
      const u=p[j],v=p[(j+1)%3],x=cross(u,v,a),y=cross(u,v,b)
      const eps=.00005*Math.hypot(v[0]-u[0],v[1]-u[1])
      if(x< -eps&&y< -eps){hi=-1;break}
      if(x< -eps)lo=Math.max(lo,x/(x-y))
      if(y< -eps)hi=Math.min(hi,x/(x-y))
    }
    if(hi<=lo)continue
    const height=q=>p.reduce((s,v,i)=>s+v[2]*cross(p[(i+1)%3],p[(i+2)%3],q)/total,0)
    points.push({lo,hi,height})
  }
  const parts=[]
  let last=0
  for(const {lo,hi,height} of points.sort((a,b)=>a.lo-b.lo||b.hi-a.hi)){
    const t=Math.max(lo,last)
    if(hi<=t)continue
    const u=blend(a,b,t),v=blend(a,b,hi)
    const c=height(u),d=height(v)
    // Only join pavement to pavement. Vertical steps to the roadway
    // are handled by the block profile.
    if(Math.min(c,d)>.001&&Math.max(c,d)<1){
      parts.push([[u,v],[[u[0],u[1],c],[v[0],v[1],d]]])
      last=hi
    }
  }
  return parts
}

export function closeCuts(group,material){
  // Some legacy decks span under their own median and branch returns.
  // Subtract the actual raised footprint once, before seating drains.
  const decks={traverse:fn=>group.children.filter(o=>o.isMesh).forEach(fn)}
  const raised=surface(decks,n=>/(^|-)(walk|concrete|joint)$/.test(n))
  subtractSurface(decks,raised,n=>/(^|-)road$/.test(n),true)
  const cells=new Map(),pairs=new Map()
  const key=p=>[Math.round(p[0]*10000),Math.round(p[1]*10000)].join(',')
  const edges=[]
  const origins=new WeakMap(),legacy=new WeakMap(),walls=new Set()
  // Old connection ports suppress both end caps. The FGD can instead
  // continue on one side only. Remember original directed upper edges
  // and already extruded sides, after the arm's coordinate transform.
  const wallKey=(a,b)=>[key(a),key(b)].sort().join('/')
  for(const m of group.children){
    if(!m.isMesh||m.name!=='slab')continue
    const p=m.geometry.attributes.position
    for(let i=0;i<p.count;i+=3)for(let j=0;j<3;j++){
      const a=i+j,b=i+(j+1)%3
      if(p.getY(a)>0&&p.getY(b)>0)
        walls.add(wallKey([p.getX(a),p.getZ(a)],[p.getX(b),p.getZ(b)]))
    }
  }
  function register(a,b,index,old){
    const ka=key(a),kb=key(b)
    if(ka===kb)return
    const id=ka<kb?ka+'/'+kb:kb+'/'+ka
    const prev=pairs.get(id)
    if(prev&&Math.abs(prev[0][2]-(ka<kb?a:b)[2])<.0001&&Math.abs(prev[1][2]-(ka<kb?b:a)[2])<.0001)
      pairs.delete(id)
    else if(prev){edges.push(prev);pairs.delete(id);edges.push([a,b])}
    else {
      const pair=ka<kb?[a,b]:[b,a]
      pairs.set(id,pair)
      if(index)origins.set(pair,index)
      if(old&&!walls.has(id))legacy.set(pair,[a,b])
    }
  }
  group.traverse(mesh=>{
    if(!mesh.isMesh||!/(^|-)(walk|concrete|joint)$/.test(mesh.name))return
    const index=cutSources.get(mesh)
    triangles(mesh,tri=>{for(let j=0;j<3;j++)register(tri[j],tri[(j+1)%3],index,mesh.parent===group&&/(^|-)walk$/.test(mesh.name))})
    cutSources.delete(mesh)
  })
  for(const pair of pairs.values())edges.push(pair)
  for(const edge of edges)for(const p of edge){
    const c=cell(p[0])+','+cell(p[1])
    if(!cells.has(c))cells.set(c,new Map())
    cells.get(c).set(key(p),p)
  }
  const border=new Map()
  for(const edge of edges){
    const [a,b]=edge
    const dx=b[0]-a[0],dz=b[1]-a[1],l=dx*dx+dz*dz
    const stops=[0,1]
    for(let x=cell(Math.min(a[0],b[0])-.0001);x<=cell(Math.max(a[0],b[0])+.0001);x++)
      for(let z=cell(Math.min(a[1],b[1])-.0001);z<=cell(Math.max(a[1],b[1])+.0001);z++)
        for(const p of cells.get(x+','+z)?.values()??[]){
          const t=((p[0]-a[0])*dx+(p[1]-a[1])*dz)/l
          if(t>0&&t<1&&Math.abs(cross(a,b,p))<.0001*Math.sqrt(l))stops.push(t)
        }
    stops.sort((a,b)=>a-b)
    for(let i=1;i<stops.length;i++){
      const p=blend(a,b,stops[i-1]),q=blend(a,b,stops[i])
      const ka=key(p),kb=key(q)
      if(ka===kb)continue
      const id=ka<kb?ka+'/'+kb:kb+'/'+ka
      if(!border.has(id))border.set(id,[])
      const span=ka<kb?[p,q]:[q,p]
      if(origins.has(edge))origins.set(span,origins.get(edge))
      if(legacy.has(edge))legacy.set(span,legacy.get(edge))
      border.get(id).push(span)
    }
  }
  const pos=[],uv=[]
  function step([[a,b],[c,d]]){
    if(Math.max(Math.abs(a[2]-c[2]),Math.abs(b[2]-d[2]))<.0001)return
    for(const [p,h] of [[a,a[2]],[b,b[2]],[a,c[2]],[b,b[2]],[b,d[2]],[a,c[2]]]){
      pos.push(p[0],h,p[1]);uv.push((p[0]+p[1])/4,h/4)
    }
  }
  let support
  for(const spans of border.values()){
    // Collinear T-cuts can quantize multiple fragments onto one edge.
    // Cancel matching pairs by height before pairing the exposed profiles.
    const rows=spans.length<=2?spans:[]
    if(spans.length>2)for(const span of spans){
      const i=rows.findIndex(row=>row.every((v,j)=>Math.abs(v[2]-span[j][2])<.0001))
      if(i<0)rows.push(span)
      else rows.splice(i,1)
    }
    if(rows.length===2){step(rows);continue}
    if(rows.length!==1)continue
    const edge=rows[0]
    const profiles=origins.has(edge)?cutProfile(edge,origins.get(edge)):[]
    for(const pair of profiles)step(pair)
    if(!legacy.has(edge))continue
    const [a,b]=legacy.get(edge),dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)
    // Never cap a joint across a nearby continuing pavement. Check the
    // outside of the exposed span at multiple stations before extruding.
    support??=surface(group,n=>/(^|-)(road|walk|concrete|joint)$/.test(n))
    // Retained legacy pavement sometimes meets a vertical curb face
    // whose XZ projection is zero, or the road itself. Close that face
    // up to the opposite pavement, splitting at the cutter's end.
    const [p,q]=edge
    const span=(q[0]-p[0])*dx+(q[1]-p[1])*dz>0?edge:[q,p]
    const sideHeight=t=>{
      const [x,z]=blend(...span,t),d=Math.min(.0005,len*.05)
      return support.at(x+dz*d/len,z-dx*d/len)
    }
    if(origins.has(edge)){
      // Join the uncovered intervals too. A single bevel can intersect
      // only a fraction of the retained edge, leaving its ends exposed.
      const [s,t]=span,ex=t[0]-s[0],ez=t[1]-s[1]
      const at=([x,z])=>((x-s[0])*ex+(z-s[1])*ez)/(ex*ex+ez*ez)
      const ranges=profiles.map(([row])=>row.map(at).sort((a,b)=>a-b)).sort((a,b)=>a[0]-b[0])
      let from=0
      for(const [to,next] of [...ranges,[1,1]]){
        if(to-from>1e-7){
          const end=[from,to].map(v=>blend(s,t,v))
          const mid=sideHeight((from+to)/2)
          step([end,end.map(([x,z],j)=>[x,z,sideHeight(j?to:from)??mid??0])])
        }
        from=Math.max(from,next)
      }
      continue
    }
    if(profiles.length)continue
    const exposed=[.1,.5,.9].every(t=>{
      const [x,z]=blend(...edge,t)
      return [.0005,.01,.1].every(d=>support.at(x+dz*d/len,z-dx*d/len)==null)
    })
    if(exposed){
      const [p,q]=edge
      const span=(q[0]-p[0])*dx+(q[1]-p[1])*dz>0?edge:[q,p]
      step([span,span.map(([x,z])=>[x,z,-.44])])
    }
  }
  if(!pos.length)return
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(pos.length).fill(1),3))
  g.computeVertexNormals()
  const mesh=new T.Mesh(g,material)
  mesh.name='cut-slab'
  mesh.userData.generator='src/generators/ground.js'
  group.add(mesh)
}

// A vertical front face has zero XZ area. Read the actual bottom edge
// instead of looking for a non-zero projected triangle near the kerb.
export function curbDistance(group){
  const cells=new Map()
  group.traverse(m=>{
    if(!m.isMesh||!/(^|-)(concrete|joint)$/.test(m.name))return
    const pos=m.geometry.attributes.position,index=m.geometry.index
    for(let i=0;i<(index?.count??pos.count);i+=3){
      const tri=[i,i+1,i+2].map(j=>index?index.getX(j):j)
      const low=tri.filter(j=>Math.abs(pos.getY(j))<.001)
      if(low.length!==2||!tri.some(j=>pos.getY(j)>.001))continue
      const [a,b]=low.map(j=>[pos.getX(j),pos.getZ(j)])
      const dx=b[0]-a[0],dz=b[1]-a[1],l=dx*dx+dz*dz
      if(!l)continue
      const [x,z,u,v]=box([a,b])
      for(let s=cell(x-.1);s<=cell(u+.1);s++)for(let t=cell(z-.1);t<=cell(v+.1);t++){
        const k=s+','+t
        if(!cells.has(k))cells.set(k,[])
        cells.get(k).push({a,dx,dz,l})
      }
    }
  })
  return ([x,z])=>{
    let d=Infinity
    for(const {a,dx,dz,l} of cells.get(cell(x)+','+cell(z))??[]){
      const t=Math.min(1,Math.max(0,((x-a[0])*dx+(z-a[1])*dz)/l))
      d=Math.min(d,Math.hypot(x-a[0]-dx*t,z-a[1]-dz*t))
    }
    return d
  }
}
