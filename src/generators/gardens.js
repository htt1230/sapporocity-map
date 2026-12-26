import * as T from '../../three.module.min.js'
import { random,texture } from './residential-materials.js'

// Branchlet silhouette with individual pointed leaves and gaps for the light.
function leaves(){
  const n=128, data=new Uint8Array(n*n*4), rand=random(312)
  for(let i=0;i<104;i++){
    const r=Math.sqrt(rand())*52,a=rand()*6.283
    const x=64+Math.cos(a)*r,y=64+Math.sin(a)*r
    const b=a+rand()-.5,c=Math.cos(b),s=Math.sin(b)
    const l=5+rand()*7,w=l*(.32+rand()*.31),v=130+rand()*120
    for(let j=Math.max(0,Math.floor(y-l));j<Math.min(n,y+l);j++){
      for(let k=Math.max(0,Math.floor(x-l));k<Math.min(n,x+l);k++){
        const u=((k-x)*c+(j-y)*s)/l,t=(-(k-x)*s+(j-y)*c)/w
        if(Math.abs(t)+u*u>=1)continue
        const m=v*(.9+.1*t)
        data.set([m,m,m*.91,255],(j*n+k)*4)
      }
    }
  }
  const map=texture(data,n)
  map.wrapS=map.wrapT=T.ClampToEdgeWrapping
  return new T.MeshStandardMaterial({map,alphaTest:.36,side:T.DoubleSide,roughness:1,vertexColors:true})
}

function shade(){
  const n=64, bytes=new Uint8Array(n*n*4)
  for(let i=0;i<n*n;i++){
    const x=((i%n)+.5)/32-1,y=(Math.floor(i/n)+.5)/32-1
    bytes.set([255,255,255,Math.pow(1-Math.min(1,x*x+y*y),2)*148],i*4)
  }
  return new T.MeshBasicMaterial({map:texture(bytes,n),transparent:true,color:0x191814,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1})
}

export function gardens(group,sites,details,colliders,terrain) {
  const rand=random(6218), leaf=leaves(), shadow=shade(), plane=new T.PlaneGeometry(1,1)
  const bark=new T.MeshStandardMaterial({roughness:.99})
  const trunk=new T.CylinderGeometry(.55,1,1,7),cells=new Map(), shades=[]
  const plants=sites.plants.slice()
  for(const [x,z,u,v,kind] of sites.fences){
    if(kind!=='hedge')continue
    const n=Math.ceil(Math.hypot(u-x,v-z)/.68)
    for(let i=0;i<n;i++) plants.push([x+(u-x)*i/n,z+(v-z)*i/n,1.21+rand()*.28])
  }
  for(const [x,z,h,tint] of plants){
    const datum=terrain.at(x,z)
    const key=Math.floor(x/48)+','+Math.floor(z/48)
    if(!cells.has(key))cells.set(key,{points:[],uv:[],colors:[],branches:[]})
    const {points,uv,colors,branches}=cells.get(key)
    const tree=h>2, r=Math.min(tree?2.18:.89,h*(tree ? .36:.56))
    const green=new T.Color(tint??0x607336)
    if(tree)colliders.push({x,z,r:.22+h*.028})
    shades.push(new T.Matrix4().makeRotationX(-Math.PI/2).scale(new T.Vector3(r*3.4,r*3.4,1)).setPosition(x,datum+.003,z))
    const axis=new T.Vector3(0,1,0)
    function branch(a,b,w){
      const dir=b.clone().sub(a)
      const scale=new T.Vector3(w,dir.length(),w)
      const rotation=new T.Quaternion().setFromUnitVectors(axis,dir.normalize())
      branches.push(new T.Matrix4().compose(a.clone().lerp(b,.5),rotation,scale))
    }
    const root=new T.Vector3(x,datum-.03,z),top=new T.Vector3(x+(rand()-.5)*r*.35,datum+h*.81,z+(rand()-.5)*r*.35)
    group.userData.supports.push({x,z,bottom:root.y})
    branch(root,top,h*.024)
    const clusters=tree?14:5
    for(let i=0;i<clusters;i++){
      const angle=i*2.4,level=(i+.5)/clusters
      const reach=r*(.8-level*.31)*(.76+rand()*.38)
      const center=new T.Vector3(x+Math.sin(angle)*reach,datum+h*(tree ? .44:.26)+h*level*(tree ? .5:.58),z+Math.cos(angle)*reach)
      branch(root.clone().lerp(top,.24+.51*level),center,h*.009)
      for(let j=0;j<(tree?16:9);j++){
        const v=rand()*2-1,a=rand()*Math.PI*2
        const dx=Math.cos(a)*Math.sqrt(1-v*v),dz=Math.sin(a)*Math.sqrt(1-v*v)
        const p=center.clone().addScaledVector(new T.Vector3(dx,v,dz),r*.46*rand())
        const tint=green.clone().multiplyScalar((.64+rand()*.68)*(.59+level*.57))
        const size=r*(.43+rand()*.59)
        const card=new T.Quaternion().setFromEuler(new T.Euler(rand()*2.7,rand()*6.28,rand()*3))
        for(const [u,t] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]){
          const q=new T.Vector3((u-.5)*size,(t-.5)*size,0).applyQuaternion(card).add(p)
          points.push(q.x,Math.max(datum+.025,q.y),q.z)
          colors.push(tint.r,tint.g,tint.b)
          uv.push(u,t)
        }
      }
    }
  }
  function instances(geom,mat,matrices,name){
    if(!matrices.length)return
    const mesh=new T.InstancedMesh(geom,mat,matrices.length)
    mesh.name=name
    matrices.forEach((m,i)=>mesh.setMatrixAt(i,m))
    mesh.computeBoundingBox()
    mesh.castShadow=mesh.receiveShadow=name==='branches'
    if(mesh.castShadow)details.push(mesh)
    group.add(mesh)
    return mesh
  }
  bark.color.set(0x624d39)
  instances(plane,shadow,shades,'ground-occlusion')
  for(const {points,colors,uv,branches} of cells.values()){
    const g=new T.BufferGeometry()
    for(const [name,data,width] of [['position',points,3],['color',colors,3],['uv',uv,2]])
      g.setAttribute(name,new T.Float32BufferAttribute(data,width))
    g.computeVertexNormals()
    const canopy=new T.Mesh(g,leaf)
    canopy.name='foliage'
    canopy.castShadow=canopy.receiveShadow=true
    g.computeBoundingBox()
    canopy.boundingBox=g.boundingBox
    group.add(canopy)
    details.push(canopy)
    instances(trunk,bark,branches,'branches')
  }
}
