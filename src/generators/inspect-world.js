// Use the production road mesh builders without constructing houses or lamps.
import * as T from '../../three.module.min.js'
import {build} from '../../model.js'
import {loadNetwork,loadWorld,buildWorld} from '../world.js'
import {completeGround} from './build-ground.js'
import {inspectGround,planFacilities} from './placement.js'
import {installDrains} from './drainage.js'
import {triangles,curbDistance} from './ground.js'
import {restore} from '../area.js'
import {geo} from '../geo.js'

export async function inspectWorld(patch=restore(),material){
  const source=await loadWorld(await loadNetwork())
  const world=buildWorld(source,patch),{data,renderArea:area}=world
  const mats=material?await material(data):Object.fromEntries('road walk concrete line zinc iron cover slab joint grass void rust'.split(' ').map(k=>[k,new T.MeshBasicMaterial()]))
  const network=completeGround(build(data,mats),world,mats)
  const ground=inspectGround(network)
  const {items,issues}=planFacilities(area,ground)
  installDrains(network,items,ground,mats,issues)
  return {network,items,issues,world,ground}
}
export async function projection(id){
  const {network,world}=await inspectWorld()
  const mesh=network.getObjectByName(id===world.parts.find(p=>p.area===world.primary).id?'district-roads':'district-'+id)
  const features=[]
  mesh.traverse(o=>{
    if(!o.isMesh||!['road','walk','concrete'].includes(o.name))return
    const paths=[]
    triangles(o,p=>paths.push([...p,p[0]].map(geo)))
    features.push({type:'Feature',properties:{_layer:'mesh',material:o.name},geometry:{type:'MultiLineString',coordinates:paths}})
  })
  const toe=curbDistance(network)
  const diff=[]
  const fgd=world.parts.find(part=>part.id===id).area.fgd
  for(const line of fgd.walk)for(const [x,z] of line){
    if(toe([x,z])>.05)
      diff.push([[x-.12,z-.12],[x+.12,z+.12]].map(geo))
  }
  features.push({type:'Feature',properties:{_layer:'check'},geometry:{type:'MultiLineString',coordinates:diff}})
  return features
}
