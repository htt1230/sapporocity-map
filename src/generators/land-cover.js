import * as T from '../../three.module.min.js'
import {gardens} from './gardens.js'
import {random} from './residential-materials.js'

// The raster is a local reflectance estimate. Only the unnamed lot finish
// receives it. Explicit paving, garden beds and all road surfaces keep theirs.
export async function loadCover(district){
  if(!district.cover)return null
  try{
    const read=async file=>{
      const r=await fetch(new URL(file,district.path))
      if(!r.ok)throw Error(file+' '+r.status)
      return r.json()
    }
    const [data,current]=await Promise.all([read(district.cover),read('current.json')])
    if(data.release!==current.release)throw Error('land cover release mismatch')
    const map=await new T.TextureLoader().loadAsync(new URL(data.raster,district.path).href)
    map.flipY=false
    map.colorSpace=T.SRGBColorSpace
    map.anisotropy=4
    return {data,map}
  }catch(error){
    console.warn('地表資料を利用できません',error)
    return null
  }
}

export function tintLots(mesh,cover,finishes){
  if(!mesh||!cover)return
  if(!cover.material){
    const mat=mesh.material.clone()
    if(finishes?.gravel){
      mat.map=finishes.gravel.map
      mat.normalMap=finishes.gravel.normalMap
      mat.normalScale.setScalar(.48)
      mat.roughnessMap=finishes.gravel.roughnessMap
    }
    mat.userData.aerial=true
    mat.customProgramCacheKey=()=> 'local-lot-colour-v1'
    mat.onBeforeCompile=shader=>{
      shader.uniforms.lotPhoto={value:cover.map}
      shader.uniforms.lotBounds={value:new T.Vector4(...cover.data.frame)}
      shader.vertexShader='varying vec2 lotXZ;\n'+shader.vertexShader.replace(
        '#include <project_vertex>', '#include <project_vertex>\nlotXZ=(modelMatrix*vec4(transformed,1.)).xz;')
      shader.fragmentShader='uniform sampler2D lotPhoto;uniform vec4 lotBounds;varying vec2 lotXZ;\n'+
        shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 uvLot=(lotXZ-lotBounds.xy)/lotBounds.zw;
        vec3 reflected=texture2D(lotPhoto,uvLot).rgb;
        if(all(greaterThanEqual(uvLot,vec2(0.)))&&all(lessThanEqual(uvLot,vec2(1.)))){
          // Keep the near-field grain of the shared aggregate without the
          // procedural grass tint. The wide-scale colour is georeferenced.
          float grit=diffuseColor.g/max(vColor.g,.001);
          diffuseColor.rgb=reflected*(.52+grit*.84);
        }`)
    }
    cover.material=mat
  }
  mesh.material=cover.material
}

// Blade bases are at the surveyed ground height. Only the individual blades
// vary within a clump. The placement itself comes from the green mask.
function blades(){
  const rand=random(213),pos=[],colors=[]
  for(let i=0;i<13;i++){
    const a=i*2.4,c=Math.cos(a),s=Math.sin(a)
    const h=.46+rand()*.63, reach=.19+rand()*.74
    function edge(t,sign){
      const r=.14+reach*(.22*t+.78*t*t),w=.053*(1-t*t)*sign
      pos.push(c*r-s*w,h*t,s*r+c*w)
      const v=.44+.66*t
      colors.push(v,v,.78*v)
    }
    edge(0,-1);edge(0,1);edge(.54,1)
    edge(0,-1);edge(.54,1);edge(.54,-1)
    edge(.54,-1);edge(.54,1);edge(1,0)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.computeVertexNormals()
  return geo
}

export function plantLots(meadow,cover,buildings,terrain){
  const ground=meadow.getObjectByName('meadow')
  if(!ground||!cover||!buildings?.visible)return null
  const sites=buildings.userData.sites
  if(!sites)return null
  const group=new T.Group(),details=[],trunks=[],stats={frontage:0,trees:0,shrubs:0,herbs:0}
  group.name='Aerial planting'
  group.userData.supports=[]
  // Sample only the remaining lot triangles after all cutouts. This works
  // with both cached and rebuilt geometry, including manual overrides.
  const caster=new T.Raycaster(),hits=[]
  caster.ray.direction.set(0,-1,0)
  function height(x,z){
    caster.ray.origin.set(x,100,z)
    hits.length=0
    ground.raycast(caster,hits)
    return hits[0]?.point.y
  }
  const plants=[],taken=sites.plants.slice()
  for(const [x,z,u,v,type] of sites.fences){
    if(type!=='hedge')continue
    const n=Math.ceil(Math.hypot(u-x,v-z)/.65)
    for(let j=0;j<n;j++)taken.push([x+(u-x)*j/n,z+(v-z)*j/n,1.4])
  }
  function clear(x,z,r){
    return height(x,z)!=null && height(x+r,z)!=null && height(x-r,z)!=null &&
      height(x,z+r)!=null && height(x,z-r)!=null && !buildings.userData.blocked(x,z)
  }
  for(const records of [cover.data.frontage,cover.data.plants]){
    for(const plant of records){
      const [x,z,h]=plant
      if(!clear(x,z,h>2 ? .49 : .26))continue
      if(taken.some(([u,v,k])=>(x-u)**2+(z-v)**2<(.41*(k+h)+.33)**2))continue
      if(sites.poles.some(([u,v])=>(x-u)**2+(z-v)**2<.68))continue
      if(records===cover.data.frontage)stats.frontage++
      h>2?stats.trees++:stats.shrubs++
      plants.push(plant)
      taken.push(plant)
    }
  }
  gardens(group,{plants,fences:[]},details,trunks,{at:(x,z)=>height(x,z)??terrain.at(x,z)})
  const cells=new Map(),rand=random(769)
  for(const [x,z,h] of cover.data.herbs){
    if(!clear(x,z,.38))continue
    const key=Math.floor(x/24)+','+Math.floor(z/24)
    if(!cells.has(key))cells.set(key,[])
    const clumps=cells.get(key)
    const count=2+Math.floor(rand()*5)
    const angle=rand()*Math.PI
    for(let j=0;j<count;j++){
      const a=(rand()-.5)*.86,b=(rand()-.5)*.43
      const u=x+a*Math.cos(angle)-b*Math.sin(angle),v=z+a*Math.sin(angle)+b*Math.cos(angle),y=height(u,v)
      const scale=h*(.47+.74*rand())
      const reach=scale*1.12
      if(y==null||height(u+reach,v)==null||height(u-reach,v)==null||
        height(u,v+reach)==null||height(u,v-reach)==null)continue
      const mat=new T.Matrix4().makeRotationY(6.28*rand())
      mat.scale(new T.Vector3(scale,scale,scale)).setPosition(u,y-.007,v)
      clumps.push([mat,new T.Color(0x465927).lerp(new T.Color(0x868f42),rand())])
      stats.herbs++
    }
  }
  const geo=blades(),mat=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:1})
  for(const clumps of cells.values()){
    if(!clumps.length)continue
    const m=new T.InstancedMesh(geo,mat,clumps.length)
    clumps.forEach(([a,c],i)=>{m.setMatrixAt(i,a);m.setColorAt(i,c)})
    m.name='wild grass'
    m.receiveShadow=true
    m.computeBoundingBox()
    group.add(m)
    details.push(m)
  }
  meadow.userData.mapCover=stats
  group.userData.blocked=(x,z)=>trunks.some(t=>(t.x-x)**2+(t.z-z)**2<t.r*t.r)
  group.userData.detail=camera=>{
    for(const m of details)m.visible=m.name==='wild grass'?m.boundingBox.distanceToPoint(camera.position)<46:
      camera.isOrthographicCamera||camera.position.y>70||m.boundingBox.distanceToPoint(camera.position)<188
  }
  group.userData.dispose=()=>{
    const geoms=new Set([geo]),mats=new Set([mat])
    for(const m of group.children){
      geoms.add(m.geometry);mats.add(m.material)
      if(m.isInstancedMesh)m.dispose()
    }
    for(const g of geoms)g.dispose()
    for(const m of mats){m.map?.dispose();m.dispose()}
    group.removeFromParent()
  }
  return group
}
