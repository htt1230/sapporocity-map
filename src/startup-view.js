import * as T from '../three.module.min.js'
import {background,progress} from './loading.js'

// Warm only visible sampler inputs in the initial frustum. Upload once per
// texture, yielding between batches. Other inputs keep Three's lazy path.
export async function prepareView(renderer,scene,camera,preparePass){
  scene.updateMatrixWorld(true)
  camera.updateMatrixWorld()
  const view=new T.Frustum().setFromProjectionMatrix(
    new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
  const textures=new Set(),materials=new Set()
  scene.traverseVisible(o=>{
    if(!o.isMesh||materials.has(o.material)||o.frustumCulled&&!view.intersectsObject(o))return
    materials.add(o.material)
    for(const m of [o.material].flat()){
      for(const t of [m.map,m.normalMap,m.roughnessMap,m.aoMap,m.alphaMap,m.emissiveMap]){
        if(t?.isTexture&&t.image?.width&&!t.isRenderTargetTexture)textures.add(t)
      }
    }
  })
  let i=0,deadline=performance.now()+18
  for(const texture of textures){
    renderer.initTexture(texture)
    i++
    if(performance.now()>=deadline){
      progress('shader','初期視野のテクスチャ転送',i,textures.size)
      await new Promise(r=>requestAnimationFrame(r))
      deadline=performance.now()+18
    }
  }
  progress('shader','描画プログラムを準備中')
  if(renderer.compileAsync)await (preparePass?preparePass(scene,camera):renderer.compileAsync(scene,camera))
}

// Prefetch only adjacent LODs at pedestrian height. A rebuild invalidates
// the pending callbacks. LOD.update remains responsible for fast jumps.
export function approachDetails(equipment,camera){
  const eye=new T.Vector3()
  let latest=null
  return ()=>{
    if(camera.isOrthographicCamera||camera.position.y>30||!equipment.parent)return
    if(latest&&latest.distanceToSquared(camera.position)<144)return
    latest=camera.position.clone()
    const here=latest
    const idle=globalThis.requestIdleCallback??(fn=>setTimeout(fn,20))
    idle(()=>{
      if(!equipment.parent||latest!==here)return
      const start=performance.now()
      let n=0
      for(const lod of equipment.userData.approach??[]){
        if(!lod.prepare||lod.getWorldPosition(eye).distanceToSquared(here)>65*65)continue
        lod.prepare()
        if(++n===4||performance.now()-start>7)break
      }
      if(n)background('近隣マンホール '+n+' 件',start)
    })
  }
}
