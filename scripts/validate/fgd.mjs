import {joinDistrict} from '../../src/generators/expansion.js'
import reporter from "./report.cjs"
import fs from 'node:fs'
import * as T from '../../three.module.min.js'
import {build} from '../../model.js'
import {buildRoads} from '../../src/generators/roads.js'
import {prepareConnections} from '../../src/generators/connections.js'
import {boundaries,blocks} from '../../src/generators/fgd.js'
import {buildArea,empty} from '../../src/area.js'
import {arterialLayout} from '../../arterial.js'
import {trimMarkings,triangles} from '../../src/generators/ground.js'
import {inspectGround,planFacilities} from '../../src/generators/placement.js'
import {buildMeadow} from '../../src/generators/meadow.js'
import {local} from '../../src/geo.js'
import {northAlignment} from '../../north-extension.js'


await reporter.runReport('fgd', ({generated, add}, positionals) => {
  const [dir, output]=positionals
  const read=k=>JSON.parse(fs.readFileSync(k+'.json'))
  const data=read('junction')
  data.northExtension={...read('north-extension'),bearing:data.bearing}
  data.vectors=read('survey/vector')
  data.eastArterial=read('survey/sapporo/kita-ku/ainosato/barato-fukui-east-sections')
  data.westArterial=read('survey/sapporo/kita-ku/barato/barato-fukui-west-sections')
  const base=read(dir+'/roads'),traffic=read(dir+'/traffic'),fgd=read(dir+'/fgd')
  const mats=Object.fromEntries('road walk concrete line zinc iron cover slab joint grass void rust'
    .split(' ').map(k=>[k,new T.MeshBasicMaterial()]))
  const floor=[],curb=[],wide=[],line=[],meadow=[]
  let items,issues,rawPaint
  const districtRoad=[]
  for(const fitted of [false,true]){
    if(fitted) data.boundaries=boundaries(fgd)
    const area=buildArea({base:{...base,fgd:fitted?fgd:null},traffic,junction:data,signalSettings:data.signals},empty())
    prepareConnections(area,data)
    const legacy=build(data,mats)
    const streets=buildRoads(area,mats,data)
    joinDistrict(legacy,streets)
    if(fitted){
      rawPaint=[]
      legacy.traverse(mesh=>{
        if(mesh.isMesh && /(^|-)line$/.test(mesh.name)) triangles(mesh,p=>rawPaint.push(p.flatMap(q=>q.slice(0,2))))
      })
      if(!process.env.FGD_BASE){
        trimMarkings(legacy)
        for(const mesh of streets.children){
          if(mesh.isMesh && mesh.name==='road') triangles(mesh,p=>districtRoad.push(p.flatMap(q=>q.slice(0,2))))
        }
      }
      ;({items,issues}=planFacilities(area,inspectGround(legacy)))
      Object.assign(generated, { roads: area.roads.length, facilities: items.length })
      for(const issue of issues) add('warning', issue.code, issue)
      if(!process.env.FGD_BASE){
      const meadowGroup=buildMeadow(area,legacy,mats,-.006,fgd.buildings.length?blocks(fgd):null)
      meadowGroup.traverse(mesh=>{
        if(mesh.isMesh) triangles(mesh,p=>meadow.push(p.flatMap(q=>q.slice(0,2))))
      })
      legacy.traverse(mesh=>{
        if(mesh.isMesh && /(^|-)line$/.test(mesh.name)) triangles(mesh,p=>line.push(p.flatMap(q=>q.slice(0,2))))
      })
      }
    }
    const road=[]
    for(const mesh of [...streets.children,...legacy.children]){
      if(!/(^|-)(road|concrete|walk|joint)$/.test(mesh.name)) continue
      const a=mesh.geometry.attributes.position.array
      if(!a.every(Number.isFinite)) throw Error(mesh.name)
      for(let i=0;i<a.length;i+=9){
        const tri=[a[i],a[i+2],a[i+3],a[i+5],a[i+6],a[i+8]]
        if(mesh.name.endsWith('road')) road.push(tri)
        else if(fitted && a[i]>-400 && a[i]<50 && a[i+2]>-240 && a[i+2]<40){
          floor.push(tri)
          if(mesh.name.endsWith('concrete')){
            for(let j=0;j<3;j++){
              const k=(j+1)%3
              if(Math.abs(a[i+3*j+1])<.001&&Math.abs(a[i+3*k+1])<.001)
                curb.push([tri[2*j],tri[2*j+1],tri[2*k],tri[2*k+1]])
            }
          }
        }
      }
    }
    const routes={}
    for(const west of [false,true]){
      const l=arterialLayout(data,west)
      routes[west?'west':'east']=Array.from({length:Math.floor(l.length)},(_,i)=>l.edges(i))
    }
    const north=northAlignment(data)
    routes.north=Array.from({length:Math.floor(north.end)-22},(_,i)=>north.section(i+22).map(x=>[x,-i-22]))
    wide.push(routes)
    generated[fitted?'roadTrianglesAfter':'roadTrianglesBefore']=road.length
    fs.writeFileSync(output+'/'+(fitted?'new':'old'),JSON.stringify(road))
  }
  if(fgd.buildings.length&&!blocks(fgd).geometry.attributes.position.array.every(Number.isFinite)) throw Error('building')
  fs.writeFileSync(output+'/surfaces',JSON.stringify({floor,curb,wide,rawPaint,line,meadow,districtRoad,items:items.map(o=>({...o,xz:local([o.lon,o.lat])})),issues}))

  Object.assign(generated, { pavementTriangles:floor.length, markingTriangles:line.length, meadowTriangles:meadow.length, buildings:fgd.buildings.length })
}, {areaFromPositionals:true})
