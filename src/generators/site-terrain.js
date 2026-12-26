// Local metres. The input is the final, clipped road network, including
// the fitted corners and dropped kerbs. Never change the road vertices.
import {local} from '../geo.js'
const lerp=(a,b,t)=>a+(b-a)*t
const clamp=t=>Math.max(0,Math.min(1,t))
export function siteTerrain(area,network,fallback=0){
  const boundary=area.boundary.map(local)
  const xs=boundary.map(p=>p[0]), zs=boundary.map(p=>p[1])
  const x0=Math.floor(Math.min(...xs))-3,z0=Math.floor(Math.min(...zs))-3
  const w=Math.ceil(Math.max(...xs))-x0+4,h=Math.ceil(Math.max(...zs))-z0+4
  const n=w*h,index=(x,z)=>Math.round(x-x0)+w*Math.round(z-z0)
  const mask=new Uint8Array(n), heights=new Float64Array(n).fill(fallback)
  const inRange=(x,z)=>x>=x0&&x<x0+w-1&&z>=z0&&z<z0+h-1
  const segments=new Map(),borders=new Map()
  const key=(x,z)=>Math.floor(x/2)+','+Math.floor(z/2)
  function edge(a,b,kind){
    const [x,z,y]=a, [u,v,t]=b, dx=u-x,dz=v-z,l2=dx*dx+dz*dz
    if(l2<1e-10)return
    const line={x,z,y,dx,dz,dy:t-y,l2,kind}
    const steps=Math.ceil(Math.sqrt(l2)*2)
    let last
    for(let j=0;j<=steps;j++){
      const px=x+dx*j/steps,pz=z+dz*j/steps
      if(!inRange(px,pz))continue
      const k=key(px,pz)
      if(last===k)continue
      last=k
      if(!segments.has(k))segments.set(k,[])
      segments.get(k).push(line)
    }
  }
  // Road and walk pixels are fixed boundary conditions, preventing diffusion
  // across a street. Walk tops have precedence over the carriageway.
  network.updateWorldMatrix(true,true)
  network.traverse(m=>{
    if(!m.isMesh||!/(^|-)(walk|road|slab)$/.test(m.name))return
    const {index:idx,attributes:{position:p}}=m.geometry, e=m.matrixWorld.elements
    const vertex=i=>{
      const j=idx?idx.getX(i):i,x=p.getX(j),y=p.getY(j),z=p.getZ(j)
      return [e[0]*x+e[4]*y+e[8]*z+e[12],e[2]*x+e[6]*y+e[10]*z+e[14],e[1]*x+e[5]*y+e[9]*z+e[13]]
    }
    const kind=m.name.endsWith('walk')?2:m.name.endsWith('slab')?3:1
    for(let j=0;j<(idx?.count??p.count);j+=3){
      const a=vertex(j),b=vertex(j+1),c=vertex(j+2)
      const l=Math.min(a[0],b[0],c[0]),r=Math.max(a[0],b[0],c[0])
      const t=Math.min(a[1],b[1],c[1]),u=Math.max(a[1],b[1],c[1])
      if(r<x0||l>=x0+w||u<z0||t>=z0+h)continue
      if(kind===3){
        const [s,q,f]=[a,b,c].sort((i,k)=>k[2]-i[2])
        if(q[2]-f[2]>.04)edge(s,q,3)
        continue
      }
      const dx=b[0]-a[0],dz=b[1]-a[1],ex=c[0]-a[0],ez=c[1]-a[1],det=dx*ez-dz*ex
      if(Math.abs(det)<1e-9)continue
      for(let x=Math.max(x0,Math.ceil(l));x<=Math.min(x0+w-1,r);x++)
        for(let z=Math.max(z0,Math.ceil(t));z<=Math.min(z0+h-1,u);z++){
          const s=((x-a[0])*ez-(z-a[1])*ex)/det,q=((z-a[1])*dx-(x-a[0])*dz)/det
          const k=index(x,z)
          if(s>=-1e-6&&q>=-1e-6&&s+q<=1.000001&&mask[k]<=kind){
            heights[k]=a[2]+s*(b[2]-a[2])+q*(c[2]-a[2])
            mask[k]=kind
          }
        }
      if(kind===2){
        // Cancel common edges below. Also support meshes without a slab.
        mark(a,b);mark(b,c);mark(c,a)
      }
    }
  })
  for(const pair of borders.values())edge(...pair,2)
  function mark(a,b){
    const i=a[0]+','+a[1],j=b[0]+','+b[1], k=i<j?i+';'+j:j+';'+i
    if(borders.has(k))borders.delete(k)
    else borders.set(k,[a,b])
  }
  function nearest(x,z){
    let d=1.44,y,kind=0
    for(let i=Math.floor((x-1.2)/2);i<=Math.floor((x+1.2)/2);i++)
      for(let j=Math.floor((z-1.2)/2);j<=Math.floor((z+1.2)/2);j++){
        const list=segments.get(i+','+j)
        if(!list)continue
        for(const p of list){
          const a=x-p.x,b=z-p.z,t=clamp((a*p.dx+b*p.dz)/p.l2)
          const r=(a-p.dx*t)**2+(b-p.dz*t)**2
          if(r<d-1e-10||(Math.abs(r-d)<1e-10&&p.kind>kind)){
            d=r;y=p.y+t*p.dy;kind=p.kind
          }
        }
      }
    return {d,y}
  }
  for(let k=0;k<n;k++){
    if(mask[k]===2)continue
    const p=nearest(x0+k%w,z0+Math.floor(k/w))
    if(p.d<=.72){mask[k]=3;heights[k]=p.y}
  }
  const pins=area.terrain?.samples??[]
  for(const [x,z,y] of pins)if(inRange(x,z)){
    const k=index(x,z)
    if(!mask[k]){heights[k]=y;mask[k]=4}
  }
  const queue=new Int32Array(n),seen=mask.slice()
  let length=0
  for(let k=0;k<n;k++)if(mask[k])queue[length++]=k
  const start=length
  for(let i=0;i<length;i++){
    const k=queue[i]
    for(const j of [k-1,k+1,k-w,k+w]){
      if(j<0||j>=n||seen[j]||Math.abs(k%w-j%w)>1)continue
      heights[j]=heights[k];seen[j]=1;queue[length++]=j
    }
  }
  for(let pass=0;pass<60;pass++){
    for(let i=start;i<length;i++){
      const k=queue[i]
      if(k<w||k>=n-w||k%w===0||k%w===w-1)continue
      heights[k]=(heights[k-1]+heights[k+1]+heights[k-w]+heights[k+w])*.25
    }
  }
  const cache=new Map()
  function at(x,z){
    if(!inRange(x,z))return fallback
    const key=Math.round((x-x0)*10000)+Math.round((z-z0)*10000)*(w*10000)
    if(cache.has(key))return cache.get(key)
    const i=Math.floor(x),j=Math.floor(z),k=index(i,j)
    const a=lerp(heights[k],heights[k+1],x-i),b=lerp(heights[k+w],heights[k+w+1],x-i)
    let y=lerp(a,b,z-j)
    const near=nearest(x,z)
    if(near.y!=null)y=lerp(near.y,y,clamp((Math.sqrt(near.d)-.001)/1.19))
    for(const patch of area.terrain?.patches??[]){
      if(inPolygon(x,z,patch.ring))y=patch.y+(x-patch.ring[0][0])*(patch.dx??0)+(z-patch.ring[0][1])*(patch.dz??0)
    }
    cache.set(key,y)
    return y
  }
  return {at}
}
function inPolygon(x,z,ring){
  let inside=false
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [a,b]=ring[i],[c,d]=ring[j]
    if((b>z)!==(d>z)&&x<(c-a)*(z-b)/(d-b)+a)inside=!inside
  }
  return inside
}
