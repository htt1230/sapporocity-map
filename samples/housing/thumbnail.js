import * as T from '../../three.module.min.js'
import {houseModel,frontAngle} from './model.js'

const renderer=new T.WebGLRenderer({antialias:true,alpha:true})
renderer.setSize(480,320)
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFSoftShadowMap
renderer.outputColorSpace=T.SRGBColorSpace
const scene=new T.Scene()
const sky=new T.HemisphereLight(0xfcfdff,0xe1e8ef,1.8)
const sun=new T.DirectionalLight(0xfff5e4,2.35)
sun.castShadow=true
sun.shadow.mapSize.set(1024,1024)
Object.assign(sun.shadow.camera,{left:-23,right:23,top:23,bottom:-23,near:.1,far:120})
sun.shadow.camera.updateProjectionMatrix()
sun.shadow.normalBias=.015
const plane=new T.Mesh(new T.PlaneGeometry(140,140),new T.ShadowMaterial({opacity:.14}))
plane.rotation.x=-Math.PI/2
plane.position.y=-.002
plane.receiveShadow=true
scene.add(sky,sun,plane)
const cam=new T.OrthographicCamera(-1,1,1,-1,.1,150)
let prev
export function thumbnail(record){
  const group=houseModel(record,prev)
  prev=group
  scene.add(group)
  const a=frontAngle(record)-.58
  cam.position.set(Math.sin(a)*46,23,Math.cos(a)*46)
  cam.lookAt(0,0,0)
  cam.updateMatrixWorld()
  sun.position.set(Math.sin(a+.83)*32,42,Math.cos(a+.83)*32)
  const box=new T.Box3()
  group.traverse(o=>{
    if(!o.isMesh||o.name==='ground-occlusion')return
    const p=o.geometry.attributes.position,m=new T.Matrix4(),v=new T.Vector3()
    for(let i=0;i<(o.isInstancedMesh?o.count:1);i++){
      if(o.isInstancedMesh){o.getMatrixAt(i,m);m.premultiply(o.matrixWorld)}
      else m.copy(o.matrixWorld)
      m.premultiply(cam.matrixWorldInverse)
      for(let j=0;j<p.count;j++)box.expandByPoint(v.fromBufferAttribute(p,j).applyMatrix4(m))
    }
  })
  const size=box.getSize(new T.Vector3()),c=box.getCenter(new T.Vector3())
  const h=Math.max(size.x/1.5,size.y)*.665
  Object.assign(cam,{left:c.x-h*1.5,right:c.x+h*1.5,bottom:c.y-h*1.05,top:c.y+h*.95})
  cam.updateProjectionMatrix()
  renderer.render(scene,cam)
  const result=renderer.domElement.toDataURL().split(',')[1]
  scene.remove(group)
  group.traverse(o=>{o.geometry?.dispose();if(o.isInstancedMesh)o.dispose()})
  return result
}
