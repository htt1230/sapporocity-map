import * as T from '../../../../three.module.min.js'
import {mergeGeometries} from '../../vendor/three/addons/utils/BufferGeometryUtils.js'

// Rings run counter-clockwise. Consecutive profiles run from back to front.
function contour(w,h,r,n) {
  const out=[]
  r=Math.min(w/2,h/2,r)
  for(let k=0;k<4;k++)for(let i=0;i<=n;i++){
    const a=(k+i/n)*Math.PI/2
    out.push([(k===0||k===3?1:-1)*(w/2-r)+Math.cos(a)*r,(k<2?1:-1)*(h/2-r)+Math.sin(a)*r])
  }
  return out
}
function surface(rows,closed=true,flip=false){
  const pos=[],uv=[],idx=[],n=rows[0].length
  for(const [i,row] of rows.entries())for(const [j,p] of row.entries()){
    pos.push(...p.slice(0,3))
    uv.push(...(p.length===5?p.slice(3):[j/n,i/(rows.length-1)]))
    if(i===0||!closed&&j===n-1)continue
    const a=(i-1)*n+j,b=(i-1)*n+(j+1)%n
    // Sharp lips use coincident rows for split normals. Skip zero-area faces.
    if(rows[i]===rows[i-1])continue
    const same=(s,t)=>s[0]===t[0]&&s[1]===t[1]&&s[2]===t[2]
    if(!same(rows[i-1][j],rows[i-1][(j+1)%n])){
      if(flip)idx.push(a,a+n,b)
      else idx.push(a,b,a+n)
    }
    if(!same(row[j],row[(j+1)%n])){
      if(flip)idx.push(b,a+n,b+n)
      else idx.push(b,b+n,a+n)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
export function profile(sections,segments=5){
  const rows=sections.map(([z,w,h,r,dx=0,dy=0])=>contour(w,h,r,segments).map(([x,y])=>[x+dx,y+dy,z,x/w+.5,y/h+.5]))
  const cap=row=>row.map(()=>[0,0,row[0][2],.5,.5])
  const g=surface([cap(rows[0]),rows[0],...rows,rows.at(-1),cap(rows.at(-1))])
  return g
}
export function panel(w,h,d,r,n,b=.003){
  if(n===1)return profile([[-d/2,w,h,r],[d/2,w,h,r]],n)
  b=Math.min(b,r*.8,d*.48)
  return profile([[-d/2,w-2*b,h-2*b,r-b],[-d/2+b,w,h,r],[d/2-b,w,h,r],[d/2,w-2*b,h-2*b,r-b]],n)
}
export function lathe(points,n){
  const max=Math.max(...points.map(p=>p[0]))*2
  return surface(points.map(([r,z])=>Array.from({length:n},(_,i)=>{
    const a=i*2*Math.PI/n,x=r*Math.cos(a),y=r*Math.sin(a)
    return [x,y,z,x/max+.5,y/max+.5]
  })))
}
export function lens(r,bulge,n){
  const steps=n>=48?10:n>=24?5:2
  return lathe(Array.from({length:steps+1},(_,i)=>{
    const s=1-i/steps
    return [r*s,bulge*(1-s*s)]
  }),n)
}
// Open metal sheet with a changing cutout along the bottom. The inner
// surface, rolled edge and painted outside have distinct normals.
export function visor(r,length,shape,lod){
  const ped=['pla','ed1343','ed1346','pvt1','pvt2','rice','bento','hex'].includes(shape),wide=ped||shape==='ed1189',bike=shape==='cycle'
  const [m,n]=[[24,48],[7,20],[3,8]][lod]
  const rows=offset=>Array.from({length:m+1},(_,i)=>{
    const u=i/m,t=1-Math.pow(1-u,2)
    const ease=x=>x*x*(3-2*x)
    const neck=ease(Math.min(1,t/.36))
    const tip=ease(Math.max(0,(t-.65)/.35))
    const limit=shape==='square'?Math.PI:shape==='omRound'?2.93:shape==='squareArrow'?2.06-.7*tip:shape==='squareArrow2'?2.24-.54*t-.7*tip:ped?1.78:bike?2.73-.55*t:wide?2.04-.46*t:['ed1133','ed1176','stl'].includes(shape)?2.32-.78*t:2.54-.87*neck-.64*tip
    const power=ped?.21:wide?.72:shape==='vss'?.84:1
    return Array.from({length:n+1},(_,j)=>{
      const a=(j*2/n-1)*limit
      const curve=x=>Math.sign(x)*Math.abs(x)**power
      const rad=r+offset+(.004*t)
      const x=rad*curve(Math.sin(a)),y=rad*curve(Math.cos(a))
      const z=length*t*(1-(ped?.24:bike?.12:wide?.08:shape==='square'?.095:.045)*(1-y/r))
      return [x,y,z]
    })
  })
  const outer=rows(0),inner=rows(-.0027)
  const rim=side=>surface([outer.map(row=>row.at(side)),inner.map(row=>row.at(side))],false,side===0)
  return [mergeGeometries([surface(outer,false,true),surface([outer.at(-1),inner.at(-1)],false,true),rim(0),rim(-1)]),surface(inner,false)]
}
export function assembly(){
  const parts=new Map()
  function put(mat,g,x=0,y=0,z=0,rot){
    if(rot)g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rot)))
    g.translate(x,y,z)
    if(!parts.has(mat))parts.set(mat,[])
    parts.get(mat).push(g)
  }
  function rod(mat,r,a,b,n=8){
    const from=new T.Vector3(...a),to=new T.Vector3(...b),delta=to.clone().sub(from)
    const g=new T.CylinderGeometry(r,r,delta.length(),n)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize()))
    put(mat,g,...from.lerp(to,.5).toArray())
  }
  function finish(){
    return [...parts].map(([material,geos])=>{
      const geometry=mergeGeometries(geos)
      for(const g of geos)g.dispose()
      geometry.computeBoundingSphere()
      return {material,geometry}
    })
  }
  function bodySurfaces(){
    return [...parts].flatMap(([mat,geos])=>geos.map(g=>new T.Mesh(g,mat)))
  }
  return {put,rod,finish,bodySurfaces}
}
