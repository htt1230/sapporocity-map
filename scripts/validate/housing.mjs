import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { residences } from '../../src/generators/housing.js'
import { resolveSurvey, states } from '../../src/generators/housing-survey.js'
import { WalkingMotion } from '../../walking.js'
import { district } from '../../src/network.js'

const read = p=>JSON.parse(readFileSync(new URL(p,district.path),'utf8'))
const fgd = read('releases/'+read('current.json').release+'/fgd.json')
const housing=read(district.housing)
const {houses,observations}=housing
const inventory=read(district.sites)
const survey=read(district.survey)
// A surface-only release may reference the same immutable parcel source.
if(inventory.release!==read('current.json').release){
  assert.equal(fgd.siteSourceRelease,inventory.release)
  assert.deepEqual(fgd.buildings,read('releases/'+inventory.release+'/fgd.json').buildings)
}
assert.deepEqual(observations,read('housing-observations.json'))
const {issues,models,entries,sites}=resolveSurvey(fgd,housing,survey,inventory)
assert.deepEqual(issues,[])
assert.equal(houses.filter(h=>!h.supplement).length,132)
assert.equal(houses.length,Object.keys(read('housing-gsi.json')).length)
assert.equal(houses.length,Object.keys(read('housing-lod1.json')).length)
assert.equal(Object.keys(models).length,Object.keys(survey.buildings).length)
assert.ok(Object.keys(models).length>=5)
const model = residences(fgd,houses,models,sites)
const {openings}=model.userData
const pilot=new Set(Object.keys(survey.buildings).slice(0,5))
assert.equal(openings.filter(o=>pilot.has(o.id)).length,31)
const histogram=rows=>Object.fromEntries(states.map(s=>[s,rows.filter(v=>v.status===s).length]))
const buildings=Object.values(entries)
const summary={buildings:histogram(buildings),walls:histogram(buildings.flatMap(v=>Object.values(v.walls))),openings:openings.length}
assert.ok(buildings.every(v=>states.includes(v.status)))
for(const [id,record] of Object.entries(survey.buildings)){
  const house=houses.find(v=>v.id===id)
  const walls=Object.values(record.walls)
  assert.ok(record.site.source.every(k=>survey.views[k]))
  if(record.status==='比較検証済み')
    assert.ok(record.comparison?.complete && walls.every(w=>w.status==='比較検証済み'))
  for(const wall of walls){
    assert.ok(states.includes(wall.status))
    if(wall.status==='比較検証済み')assert.ok(wall.comparison && survey.views[wall.source])
    if(!wall.windows)continue
    assert.ok(survey.views[wall.source])
    for(const [u,y,w,t] of wall.windows)assert.ok(u>0&&u<1&&y>0&&w>0&&t>0)
  }
  for(const [i,a] of models[id].shape.entries()){
    const actual=openings.filter(x=>x.id===id && x.wall===i).map(x=>[x.u,x.y,x.w,x.t])
    const expected=models[id].facades[i]?.windows.map(w=>w.slice(0,4))??[]
    assert.deepEqual(actual,expected)
    const b=models[id].shape[(i+1)%walls.length]
    for(const [u,,width] of actual)assert.ok(Math.min(u,1-u)*Math.hypot(b[0]-a[0],b[1]-a[1])>=width/2)
  }
  // Rotating the first vertex cannot move an observed opening to another wall.
  const points=entries[id].outline
  const rotated=[...points.slice(1),points[0],points[1]]
  const changed={buildings:{[house.index]:[rotated]}}
  const profile={...house,anchor:points[1]}
  // Test the actual outline source when the building came from supplementary XML.
  if(house.supplement)profile.supplement=[rotated]
  const resolve=()=>resolveSurvey(changed,{houses:[profile]},survey)
  const shifted=resolve().models[id]
  for(const [k,wall] of Object.entries(models[id].facades))
    assert.deepEqual(shifted.facades[(+k+walls.length-1)%walls.length],wall)
  rotated[2]=[rotated[2][0]+.5,rotated[2][1]]
  assert.ok(!resolve().models[id])
}
assert.ok(openings.every(o=>models[o.id]))
assert.equal(Object.keys(resolveSurvey(fgd,housing,null,inventory).models).length,0)
const progress=new URL('housing-progress.json',district.path)
const report={version:survey.version,source:district.survey,summary,entries}
if(process.argv.includes('--write'))writeFileSync(progress,JSON.stringify(report)+'\n')
else assert.deepEqual(read('housing-progress.json'),report)
console.log(summary)
const {blocked,count} = model.userData
assert.equal(count,houses.length)
assert.equal(count,new Set(houses.map(h=>h.index)).size)
assert.equal(count,new Set(houses.map(h=>h.id)).size)
assert.ok(count>0)
for(const h of houses) {
  assert.ok(['411','412'].includes(h.usage) && h.height>0 && h.floors>0)
  assert.ok(blocked(...(models[h.id]?.shape[0]??h.anchor)))
  assert.ok(h.front<(h.supplement??fgd.buildings[h.index])[0].length-1)
}
for(const mesh of model.children) {
  for(const a of [...Object.values(mesh.geometry.attributes),mesh.instanceMatrix,mesh.instanceColor])
    if(a) assert.ok(a.array.every(Number.isFinite),mesh.name)
}
const walk = new WalkingMotion(()=>1)
const bounds = {minX:-400,maxX:50,minZ:-210,maxZ:50,blocked}
const floor = ()=>0
walk.reset(-119.8,-69,floor)
for(let i=0;i<250;i++)walk.update(.05,0,-4,false,floor,bounds)
assert.ok(Math.abs(walk.z+119)<.001)
walk.reset(-105,-45,floor)
for(let i=0;i<30;i++)walk.update(.05,0,-16,false,floor,bounds)
assert.ok(!blocked(walk.x,walk.z) && walk.z > -54.2 && walk.z < -49)
for (const key of ['plants','spans','poles','garages','ports','fences','gravel','paving']) {
  assert.ok(sites[key].length,key)
}
const connected=new Set()
for(const [a,b] of sites.spans){
  assert.ok(a!==b && sites.poles[a] && sites.poles[b])
  connected.add(a)
  connected.add(b)
}
assert.equal(connected.size,sites.poles.length)
for(const [x,z] of sites.garages) assert.ok(blocked(x,z))
for(const [x,z,u,v] of sites.fences)assert.ok(blocked((x+u)/2,(z+v)/2))
for(const [x,z,h] of sites.plants) if(h>2) assert.ok(blocked(x,z))
for(const [x,z] of [[-105.37,-43.59],[-119.8,-69],[-287,-48.4],[-191.76,-133.28]]) assert.ok(!blocked(x,z))
console.log(count,'residential profiles checked, street and wall collision OK')
