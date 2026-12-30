import {buildRoads} from './roads.js'
import {extendRoads,joinDistrict} from './expansion.js'
import {closeCuts,trimMarkings} from './ground.js'
import {editedMarkings} from '../road-catalog.js'

export function completeGround(network,world,mats,report=()=>{}){
  const {renderArea:area,data}=world
  area.curb=data.curb
  for(const [i,part] of world.parts.entries()){
    report('roads',part.id,i,world.parts.length)
    if(part.area===world.primary){
      const streets=buildRoads(area,mats,data)
      streets.name='district-roads'
      joinDistrict(network,streets)
    }else extendRoads(network,part,mats,data.curb)
  }
  report('roads','地区境界の接合')
  if(world.parts.some(p=>p.area.fgd?.surfaceVersion))closeCuts(network,mats.slab)
  report('paint','路面追従・端部処理')
  editedMarkings(network,world.roads,mats)
  trimMarkings(network)
  return network
}
