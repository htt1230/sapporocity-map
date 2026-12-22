import * as T from '../../three.module.min.js'
import {buildFacilities} from '../renderer/facilities.js'

let renderer
const cache=new Map()
async function draw(item,angle=0.26,thumbnail=false){
  renderer??=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true})
  const scene=new T.Scene()
  const light=new T.DirectionalLight(0xfff4dc,2.3)
  light.position.set(4,6,5)
  scene.add(light,new T.HemisphereLight(0xebf5ff,0xa8a79c,2))
  const signal=['signal','pedestrian'].includes(item.kind)
  const object=await buildFacilities([{
    ...item, rotation:186.3, legacyUnchanged:false, useLegacyArm:false, useLegacyPost:false,
    ...(signal&&thumbnail?{arm:0,post:false,height:3}:{}),
  }],new T.Group())
  scene.add(object)
  const box=new T.Box3().setFromObject(object)
  if(box.isEmpty())return null
  const center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3())
  const camera=new T.PerspectiveCamera(32,thumbnail?1:1.65,.005,200)
  camera.position.set(Math.sin(angle),['drain','cover','grass'].includes(item.kind)?1.45:.24,Math.cos(angle))
    .normalize().multiplyScalar(Math.max(size.y,size.x/camera.aspect,size.z,.1)*2.45).add(center)
  camera.lookAt(center)
  renderer.setSize(thumbnail?144:528,thumbnail?144:320,false)
  renderer.render(scene,camera)
  const image=renderer.domElement.toDataURL()
  object.traverse(o=>{if(o.isInstancedMesh)o.dispose()})
  return image
}
export async function preview(host,thumbs,item,options,pick){
  const img=document.createElement('img')
  img.style.cssText='width:100%;height:100%;object-fit:contain;touch-action:none;cursor:grab'
  let angle=.27
  const refresh=async()=>{
    const url=await draw(item,angle)
    if(url)img.src=url
    else host.textContent='モデルまたは設定値が未指定です'
  }
  img.draggable=false
  img.onpointerdown=e=>img.setPointerCapture(e.pointerId)
  img.onpointermove=e=>{if(img.hasPointerCapture(e.pointerId)){angle+=e.movementX*.025;refresh()}}
  host.append(img)
  await refresh()
  for(const m of options){
    if(!host.isConnected)return
    const b=document.createElement('button')
    b.disabled=m.disabled??false
    if(item.modelId===m.id)b.className='active'
    b.onclick=()=>pick(m.id)
    if(!m.disabled){
      const key=[m.id,item.orientation,item.hood,item.arrow].join(':')
      if(!cache.has(key))cache.set(key,m.thumbnail||await draw({...item,modelId:m.id},.15,true))
      if(cache.get(key)){const icon=new Image();icon.src=cache.get(key);b.append(icon)}
    }
    b.append(m.name+(m.fallback?'（従来形状）':''))
    thumbs.append(b)
  }
}
