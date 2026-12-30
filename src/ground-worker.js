import * as T from '../three.module.min.js'
import {buildWorld} from './world.js'
import {build} from '../model.js'
import {completeGround} from './generators/build-ground.js'
import {finishDistrict} from './generators/expansion.js'
import {pack,buffers} from './mesh-transfer.js'

const mats=Object.fromEntries('road walk concrete line zinc iron cover slab joint grass void rust'.split(' ').map(k=>[k,new T.MeshStandardMaterial()]))
const report=(...progress)=>postMessage({progress})
function send(root,levels){
  const tree=pack(root,mats)
  postMessage({tree,levels},[...buffers(tree)])
}
self.onmessage=({data:job})=>{
  try{
    if(job.source){
      const world=buildWorld(job.source,job.patch)
      send(completeGround(build(world.data,mats),world,mats,report))
      return
    }
    const root=new T.Group()
    root.userData.coverFootprints=job.covers
    for(const {name,rail,position,index,matrix} of job.meshes){
      const g=new T.BufferGeometry()
      g.setAttribute('position',new T.BufferAttribute(position,3))
      if(index)g.setIndex(new T.BufferAttribute(index,1))
      const mesh=new T.Mesh(g,mats.road)
      mesh.name=name
      mesh.userData.rail=rail
      mesh.matrixAutoUpdate=false
      mesh.matrix.fromArray(matrix)
      root.add(mesh)
    }
    const {blocks,meadow}=finishDistrict(root,job.part,mats,job.items)
    send(new T.Group().add(blocks,meadow),job.items.map(i=>[i.id,i.groundY]))
  }catch(e){postMessage({failure:e.stack||String(e)})}
}
