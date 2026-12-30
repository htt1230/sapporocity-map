import * as T from '../../three.module.min.js'
import {residences,nearWall} from '../generators/housing.js'
import {resolveSurvey,mergeReviewed} from '../generators/housing-survey.js'
import {withRoofReview} from '../generators/roof-review.js'
import {streetProfile} from '../generators/roof-estimate.js'
import {utilityPole,utilitySpan} from '../renderer/facility-utilities.js'
import {random} from '../generators/residential-materials.js'

import {blocks as massing} from '../generators/fgd.js'
import {fixtures} from '../../fixtures.js'

const dir='assets/snow/', area='data/areas/takuhoku-7-2/'
async function read(name) {
  const res=await fetch(name)
  if(!res.ok)throw Error(name+' '+res.status)
  return res
}
export async function townData(){
  const [town,field,release,housing,primary,approved,roof]=await Promise.all([
    read(dir+'district.json').then(r=>r.json()),
    read(dir+'district.bin').then(r=>new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()),
    ...['current','housing','housing-survey','housing-approved','housing-roofs'].map(f=>read(area+f+'.json').then(r=>r.json()))
  ])
  if(town.release!==release.release)throw Error('道路リリースが変わりました。snow-town.mjs で再抽出してください。')
  const n=(town.w+1)*(town.h+1)
  if(field.byteLength!==n*3)throw Error('地表データのサイズが一致しません')
  const elevation=new Int16Array(field,0,n),kind=new Uint8Array(field,n*2)
  const height=i=>kind[i]?elevation[i]*.001:0
  const rows=new Map(housing.houses.map(h=>[h.id,h]))
  const survey=mergeReviewed(primary,approved)
  // Reference the current house surveys. The small cutout supplies the same FGD rings.
  const subset=town.houses.map(({id,poly})=>{
    if(!rows.has(id))throw Error('Missing house '+id)
    return {...rows.get(id),supplement:[[...poly,poly[0]]]}
  })
  const selected=withRoofReview({houses:subset},roof,survey)
  const review=resolveSurvey({},selected,survey)
  if(review.issues.length)throw Error('住宅外周の差異 '+review.issues.length)
  const homes=selected.houses.map((h,i)=>streetProfile(h,town.houses[i].poly,review.models[h.id]))
  const {x,z,w,h,step}=town
  const index=(a,b)=>T.MathUtils.clamp(Math.round((a-x)/step),0,w)+T.MathUtils.clamp(Math.round((b-z)/step),0,h)*(w+1)
  const anchors=new Map(town.houses.flatMap(t=>t.poly.map((p,i)=>[p.join(),t.ground[i]])))
  const floor=(a,b)=>anchors.get(a+','+b)??height(index(a,b))
  const blocks=residences({},homes,review.models,review.sites,{at:floor})
  const nearby=town.surroundings??[]
  if(nearby.length){
    const group=massing({buildings:nearby.map(b=>b.outline),heights:nearby.map(b=>b.height)})
    const pos=group.geometry.attributes.position
    for(let j=0;j<pos.count;j++)pos.setY(j,pos.getY(j)+floor(pos.getX(j),pos.getZ(j)))
    blocks.add(group)
    const cells=new Map()
    const key=(x,z)=>Math.floor(x/20)+','+Math.floor(z/20)
    function register(item,x0,z0,x1,z1){
      for(let x=Math.floor(x0/20);x<=Math.floor(x1/20);x++)
        for(let z=Math.floor(z0/20);z<=Math.floor(z1/20);z++){
          const id=x+','+z
          if(!cells.has(id))cells.set(id,[])
          cells.get(id).push(item)
        }
    }
    for(const {outline} of nearby){
      const xs=outline[0].map(p=>p[0]),zs=outline[0].map(p=>p[1])
      register({outline},Math.min(...xs)-.2,Math.min(...zs)-.2,Math.max(...xs)+.2,Math.max(...zs)+.2)
    }
    for(const {xyz:[x,,z]} of town.poles)register({x,z},x-.3,z-.3,x+.3,z+.3)
    const residential=blocks.userData.blocked
    blocks.userData.blocked=(x,z)=>!!cells.get(key(x,z))?.some(item=>{
      if(!item.outline)return Math.hypot(item.x-x,item.z-z)<.28
      const [outer,...holes]=item.outline
      return nearWall([x,z],outer,.18)&&!holes.some(h=>nearWall([x,z],h,0))
    })||residential(x,z)
  }
  const services=new T.Group(),contacts=new Map()
  for(const {item,xyz,kind,yaw,height,scale} of town.poles){
    const g=new T.Group()
    g.position.fromArray(xyz);g.rotation.y=yaw;g.updateMatrix()
    const points=utilityPole(g,item,kind,height,scale,(a,b)=>({point:{y:floor(a,b)}}),{},null)
    for(const lines of Object.values(points))for(const p of lines)p.applyMatrix4(g.matrix)
    contacts.set(item.id,points);services.add(g)
  }
  for(const q of town.wires)utilitySpan(services,contacts.get(q.from),contacts.get(q.to),q.modelId??'high',q.scale>0?q.scale:1)
  if(town.junction){
    const map=new T.DataTexture(new Uint8Array([255,255,255,255]),1,1)
    map.needsUpdate=true
    const concrete=new T.MeshStandardMaterial({map,roughness:.92})
    const junction=new T.Group()
    const control=await fixtures(junction,town.junction,concrete)
    control.signals(0)
    services.add(junction)
  }
  return {...town,index,kind,height,blocks,services,sites:review.sites,models:review.models}
}

// Cap actual roof triangles, including pitched planes. Only exposed edges get skirts.
export function roofSnow(town,material){
  const vertices=[],edges=new Map(),weights=[],skirtUV=new Map()
  const vertex=(p,f=1)=>{vertices.push(...p);weights.push(f)}
  function triangle(a,b,c){
    const cross=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2])
    if(Math.abs(cross)<.002)return
    if(cross<0)[b,c]=[c,b]
    vertex(a);vertex(b);vertex(c)
    for(const [p,q] of [[a,b],[b,c],[c,a]]){
      const k=[p,q].map(v=>v.map(t=>t.toFixed(3)).join()).sort().join('/')
      if(edges.has(k))edges.delete(k)
      else edges.set(k,[p,q])
    }
  }
  town.blocks.traverse(m=>{
    if(!['building','block-building'].includes(m.name))return
    const {attributes:{position:p},index:i}=m.geometry
    const v=k=>new T.Vector3().fromBufferAttribute(p,i?i.getX(k):k).toArray()
    for(let j=0;j<(i?.count??p.count);j+=3)triangle(v(j),v(j+1),v(j+2))
  })
  // Wind lobbies have a separate lower cap. Follow the survey's wall frame.
  for(const {id,ground} of town.houses){
    const model=town.models[id]
    for(const [i,wall] of Object.entries(model?.facades??{})){
      if(!wall.entryTower)continue
      const {at,width,depth,top}=wall.entryTower
      const [x,z]=model.shape[i],[X,Z]=model.shape[(+i+1)%model.shape.length]
      const len=Math.hypot(X-x,Z-z),u=(X-x)/len,v=(Z-z)/len
      const height=ground.reduce((sum,h)=>sum+h,0)/ground.length+top+.008
      const [a,b,c,d]=[[-1,0],[1,0],[1,1],[-1,1]].map(([sign,front])=>{
        const along=len*at+(width/2+.07)*sign,out=.07+front*depth
        return [x+along*u+out*v,height,z+along*v-out*u]
      })
      triangle(a,b,c);triangle(a,c,d)
    }
  }
  for(const [x,z,w,d,a,style] of town.sites.garages){
    if(['ivory','graphite'].includes(style))continue
    const top=town.height(town.index(x,z))+(d>4?2.48:2.06)+.101
    const [p,q,r,s]=[[-1,-1],[-1,1],[1,1],[1,-1]].map(([u,v])=>{
      u*=w/2+.06;v*=d/2+.07
      return [x+Math.cos(a)*u-Math.sin(a)*v,top,z+Math.sin(a)*u+Math.cos(a)*v]
    })
    triangle(p,q,r);triangle(p,r,s)
  }
  // Round the lip outward instead of stretching a top-down texture down the fascia.
  const corners=new Map(),key=p=>p.map(v=>v.toFixed(3)).join()
  for(const [p,q] of edges.values()){
    const dx=q[0]-p[0],dz=q[2]-p[2],l=Math.hypot(dx,dz)
    for(const v of [p,q]){
      const k=key(v),off=corners.get(k)??[0,0]
      off[0]-=dz/l;off[1]+=dx/l;corners.set(k,off)
    }
  }
  for(const [p,q] of edges.values()){
    const length=Math.hypot(p[0]-q[0],p[2]-q[2])
    const lip=(v,r,f)=>{
      const [x,z]=corners.get(key(v))
      skirtUV.set(weights.length,[v===p?0:length/3,f*.14])
      vertex([v[0]+x*r,v[1],v[2]+z*r],f)
    }
    const layers=[[0,1],[.077,.953],[.119,.814],[.123,.41],[.08,0]]
    for(let j=1;j<layers.length;j++){
      const a=layers[j-1],b=layers[j]
      lip(q,...a);lip(p,...a);lip(p,...b)
      lip(q,...a);lip(p,...b);lip(q,...b)
    }
  }
  const g=new T.BufferGeometry(),pos=new T.Float32BufferAttribute(vertices,3),uv=[]
  for(let i=0;i<pos.count;i++)uv.push(...(skirtUV.get(i)??[pos.getX(i)/3,-pos.getZ(i)/3]))
  g.setAttribute('position',pos);g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  const caps=new T.Mesh(g,material)
  caps.castShadow=caps.receiveShadow=true
  caps.userData.setDepth=d=>{
    caps.visible=d>.002
    if(!caps.visible)return
    for(let i=0;i<pos.count;i++)pos.setY(i,vertices[3*i+1]+d*.83*weights[i])
    pos.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere()
  }
  return caps
}

export function snowflakes(){
  const count=24000,points=new Float32Array(count*3),rand=random(63)
  for(let i=0;i<points.length;i++)points[i]=rand()
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(points,3))
  const u={time:{value:0},wind:{value:0},pixels:{value:720}}
  const mat=new T.ShaderMaterial({uniforms:u,transparent:true,depthWrite:false,
    vertexShader:`
    uniform float time,wind,pixels;
    varying float opacity;
    void main(){
      float size=fract(position.z*131.6);
      vec3 p=position*vec3(40.,21.,40.);
      p.y-=time*(.65+size*.94);
      p.x+=wind+sin(time*1.44+p.z)*.23;
      p.z+=sin(time*1.28+position.x*18.)*.17;
      vec3 rel=mod(p-cameraPosition+vec3(20.,5.,20.),vec3(40.,21.,40.))-vec3(20.,5.,20.);
      vec4 v=viewMatrix*vec4(cameraPosition+rel,1.);
      gl_Position=projectionMatrix*v;
      float d=max(.25,-v.z);
      gl_PointSize=clamp(pixels*(.009+.021*size)/d,1.8,14.);
      opacity=(1.-smoothstep(13.,20.,length(rel)))*smoothstep(.32,1.7,d)*(.58+.4*size);
    }`,fragmentShader:`
    varying float opacity;
    void main(){
      float r=length((gl_PointCoord-.5)*vec2(1.,.78));
      vec3 tint=mix(vec3(1.),vec3(.62,.73,.84),smoothstep(.19,.4,r));
      gl_FragColor=vec4(tint,opacity*(1.-smoothstep(.11,.47,r)));
    }`})
  const flurry=new T.Points(g,mat)
  flurry.frustumCulled=false;flurry.renderOrder=10
  flurry.userData.update=(dt,rate,wind,pixels)=>{
    u.time.value+=dt;u.wind.value+=dt*wind;u.pixels.value=pixels
    g.setDrawRange(0,Math.round(rate*count));flurry.visible=rate>0
  }
  return flurry
}
