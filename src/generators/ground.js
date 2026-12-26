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
function split(poly,a,b,inset=0) {
  const inside=[], outside=[]
  for(let i=0;i<poly.length;i++){
    const p=poly[i], q=poly[(i+1)%poly.length]
    const m=cross(a,b,p)-inset, n=cross(a,b,q)-inset
    if(m>=-tol) inside.push(p)
    if(m<tol) outside.push(p)
    if((m< -tol&&n>tol)||(n< -tol&&m>tol)){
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

export function surface(group,match){
  const faces=[]
  group.traverse(o=>{if(o.isMesh&&match(o.name)) triangles(o,p=>faces.push(p))})
  return faceIndex(faces)
}

function faceIndex(faces){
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
    for(const {p:[a,b,c]} of cells.get(cell(x)+','+cell(z))??[]){
      const w=[cross(b,c,[x,z]),cross(c,a,[x,z]),cross(a,b,[x,z])]
      if(w.some(n=>n< -tol)) continue
      const h=(a[2]*w[0]+b[2]*w[1]+c[2]*w[2])/(w[0]+w[1]+w[2])
      y=y==null?h:Math.max(y,h)
    }
    return y
  }
  return {nearby,at,insert}
}

export function polygonTriangles(rings){
  const [shell,...holes]=rings.map(r=>r.slice(0,-1).map(([x,z])=>new T.Vector2(x,z)))
  const flat=[shell,...holes].flat().map(v=>v.toArray())
  return T.ShapeUtils.triangulateShape(shell,holes).map(face=>face.map(i=>flat[i]))
}

function area(poly){
  let total=0
  for(let i=1;i<poly.length-1;i++) total+=cross(poly[0],poly[i],poly[i+1])
  return Math.abs(total)/2
}

// Preserve position, UV and vertex tint along the edge of the cut.
export function cutCarriageway(group,faces){
  if(!faces?.length) return
  const index=faceIndex(faces.flatMap(polygonTriangles).map(p=>cross(...p)<0?p.reverse():p))
  group.traverse(mesh=>{
    if(!mesh.isMesh||!/(^|-)road$/.test(mesh.name)) return
    const source=mesh.geometry, attributes=Object.entries(source.attributes)
    if(source.index) return // Run before display tiles are built.
    const pos=source.getAttribute('position')
    const output=attributes.map(()=>[])
    let changed=false
    function emit(tri,offset,sign){
      for(const p of tri){
        const a=cross(triSource[1],triSource[2],p)/sign
        const b=cross(triSource[2],triSource[0],p)/sign
        attributes.forEach(([,attr],j)=>{
          const k=attr.itemSize, start=offset*k
          for(let n=0;n<k;n++){
            const v=attr.array[start+n],u=attr.array[start+k+n],w=attr.array[start+2*k+n]
            output[j].push(a*v+b*u+(1-a-b)*w)
          }
        })
      }
    }
    let triSource
    for(let i=0;i<pos.count;i+=3){
      triSource=[i,i+1,i+2].map(j=>[pos.getX(j),pos.getZ(j)])
      const sign=cross(...triSource)
      const nearby=index.nearby(box(triSource))
      let fragments=[triSource]
      if(Math.abs(sign)>tol&&nearby.size){
        for(const {p} of nearby){
          const next=[]
          for(const fragment of fragments){
            let remaining=fragment
            const outside=[]
            for(let j=0;j<3&&remaining.length>=3;j++){
              const parts=split(remaining,p[j],p[(j+1)%3])
              remaining=parts[0]
              if(area(parts[1])>tol) outside.push(parts[1])
            }
            if(area(remaining)>tol){
              changed=true
              next.push(...outside)
            } else next.push(fragment)
          }
          fragments=next
          if(!fragments.length) break
        }
      }
      if(fragments.length===1&&fragments[0]===triSource){
        attributes.forEach(([,attr],j)=>{
          output[j].push(...attr.array.subarray(i*attr.itemSize,(i+3)*attr.itemSize))
        })
      } else {
        for(const part of fragments)
          for(let j=1;j<part.length-1;j++) emit([part[0],part[j],part[j+1]],i,sign)
      }
    }
    if(!changed) return
    mesh.geometry=new T.BufferGeometry()
    attributes.forEach(([key,a],i)=>mesh.geometry.setAttribute(key,new T.Float32BufferAttribute(output[i],a.itemSize)))
    source.dispose()
  })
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

