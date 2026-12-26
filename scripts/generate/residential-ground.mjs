import fs from 'node:fs'
import * as T from '../../three.module.min.js'
import {build} from '../../model.js'
import {buildRoads} from '../../src/generators/roads.js'
import {prepareConnections} from '../../src/generators/connections.js'
import {boundaries} from '../../src/generators/fgd.js'
import {buildArea,empty,xy} from '../../src/area.js'
import {buildMeadow} from '../../src/generators/meadow.js'
import {triangles} from '../../src/generators/ground.js'
import {inspectGround,planFacilities} from '../../src/generators/placement.js'

// Export the actual ground mask, not a guessed centreline buffer.
const read=k=>JSON.parse(fs.readFileSync(k+'.json'))
const dir=process.argv[2]
const src=dir+'/releases/'+read(dir+'/current').release+'/'
const data=read('junction')
data.northExtension={...read('north-extension'),bearing:data.bearing}
data.vectors=read('survey/vector')
data.eastArterial=read('survey/sapporo/kita-ku/ainosato/barato-fukui-east-sections')
data.westArterial=read('survey/sapporo/kita-ku/barato/barato-fukui-west-sections')
const fgd=read(src+'fgd')
data.boundaries=boundaries(fgd)
const area=buildArea({base:{...read(src+'roads'),fgd},traffic:read(src+'traffic'),junction:data,signalSettings:data.signals},empty())
const mats=Object.fromEntries('road walk concrete line zinc iron cover slab joint grass void rust'
  .split(' ').map(k=>[k,new T.MeshBasicMaterial()]))
prepareConnections(area,data)
const ground=build(data,mats)
ground.add(buildRoads(area,mats,data))
if(process.argv[3]==='--verify-heights'){
  const {verifyGround}=await import('../validate/housing-heights.mjs')
  verifyGround(dir,area,ground,mats,fgd)
  process.exit(0)
}
const yard=[]
triangles(buildMeadow(area,ground,mats,-.006,null).getObjectByName('meadow'),p=>yard.push(p.map(q=>q.slice(0,2))))
const items=planFacilities(area,inspectGround(ground)).items
const poles=items.filter(o=>o.kind==='pole').map(xy)
fs.writeFileSync(process.argv[3],JSON.stringify({yard,poles}))
console.log(yard.length,'ground triangles',poles.length,'existing poles')
