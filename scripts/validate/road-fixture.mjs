import {joinDistrict} from '../../src/generators/expansion.js'
import {installDrains} from '../../src/generators/drainage.js'
import {build} from '../../model.js'
import {buildRoads} from '../../src/generators/roads.js'
import {prepareConnections} from '../../src/generators/connections.js'
import {boundaries} from '../../src/generators/fgd.js'
import {buildArea,empty} from '../../src/area.js'
import {trimMarkings} from '../../src/generators/ground.js'
import {inspectGround,planFacilities} from '../../src/generators/placement.js'
import {buildMeadow} from '../../src/generators/meadow.js'

export async function district(read,material){
  const data=await read('junction')
  data.northExtension={...await read('north-extension'),bearing:data.bearing}
  data.vectors=await read('survey/vector')
  data.eastArterial=await read('survey/sapporo/kita-ku/ainosato/barato-fukui-east-sections')
  data.westArterial=await read('survey/sapporo/kita-ku/barato/barato-fukui-west-sections')
  const root='data/areas/takuhoku-7-2/',dir=globalThis.process?.env?.SURFACE_PRIMARY ? process.env.SURFACE_PRIMARY+'/' : root+'releases/'+(await read(root+'current')).release+'/'
  const base=await read(dir+'roads'), traffic=await read(dir+'traffic')
  base.fgd=await read(dir+'fgd')
  const area=buildArea({base,traffic,junction:data,signalSettings:data.signals},empty())
  data.boundaries=boundaries(base.fgd)
  prepareConnections(area,data)
  const mats=await material(data),ground=build(data,mats)
  const streets=buildRoads(area,mats,data)
  joinDistrict(ground,streets)
  trimMarkings(ground)
  const surfaces=inspectGround(ground)
  const {items,issues}=planFacilities(area,surfaces)
  installDrains(ground,items,surfaces,mats,issues)
  const meadow=buildMeadow(area,ground,mats)
  return {ground,streets,items,issues,meadow,surfaces,mats,data}
}
