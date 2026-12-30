import {browserTask,origin} from '../library/browser.mjs'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const area='data/areas/takuhoku-7-2/'
const read=k=>JSON.parse(fs.readFileSync(area+'housing-'+k+'.json'))
const {buildings}=read('resume'), survey=read('survey')
const garages=Object.entries(buildings).flatMap(([n,item])=>
  (survey.buildings[item.id]?.site?.garages??[]).map((t,i)=>[n,i,...t]))
assert.ok(garages.length,'No independent garages in survey')
const folder='survey/derived/takuhoku-7-2/garages/'
fs.mkdirSync(folder,{recursive:true})

await browserTask(async page=>{
  page.setDefaultTimeout(360000)
  // Expose the same collision footprints used by walking, only in this test.
  const source=path=>fs.readFileSync(path,'utf8')
  await page.route('**/src/generators/housing.js*',route=>route.fulfill({
    contentType:'text/javascript',
    body:source('src/generators/housing.js').replace('group.userData.count=count',
      'group.userData.footprints=colliders.map(c=>c.poly);group.userData.count=count')
  }))
  await page.route('**/main.js*',route=>route.fulfill({
    contentType:'text/javascript',
    body:source('main.js')+'\nwindow.garageTest={model,buildings,renderer}'
  }))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.garageTest)
  const stats=await page.evaluate(async garages=>{
    const {model,buildings,renderer}=window.garageTest
    renderer.setAnimationLoop(null)
    const T=await import('/three.module.min.js')
    model.updateWorldMatrix(true,true)
    const triangles=[],p=new T.Vector3()
    // Include the whole swept area of each candidate, independent of its heading.
    const sites=garages.map(([,,x,z,w,d])=>[x,z,Math.hypot(w,d)*.5+5])
    model.traverseVisible(m=>{
      if(!m.isMesh||!/(?:^|-)(road|walk|concrete|slab|joint)$/.test(m.name))return
      const g=m.geometry,pos=g.attributes.position,idx=g.index
      if(!g.boundingBox)g.computeBoundingBox()
      const bounds=g.boundingBox.clone().applyMatrix4(m.matrixWorld)
      const nearby=sites.filter(([x,z,r])=>x+r>=bounds.min.x&&x-r<=bounds.max.x&&
                                         z+r>=bounds.min.z&&z-r<=bounds.max.z)
      if(!nearby.length)return
      const pt=j=>{
        p.fromBufferAttribute(pos,idx?idx.getX(j):j).applyMatrix4(m.matrixWorld)
        return [p.x,p.z]
      }
      const end=Math.min(g.drawRange.start+g.drawRange.count,idx?.count??pos.count)
      for(let j=g.drawRange.start;j<end-2;j+=3){
        const a=pt(j),b=pt(j+1),c=pt(j+2)
        const x0=Math.min(a[0],b[0],c[0]),x1=Math.max(a[0],b[0],c[0])
        const z0=Math.min(a[1],b[1],c[1]),z1=Math.max(a[1],b[1],c[1])
        if(nearby.some(([x,z,r])=>x+r>=x0&&x-r<=x1&&z+r>=z0&&z-r<=z1))
          triangles.push([m.name,a,b,c])
      }
    })
    return {triangles,footprints:buildings.userData.footprints,actual:buildings.userData.sites.garages}
  },garages)
  assert(stats.footprints.length>=garages.length)
  for(const surface of ['road','walk','concrete'])
    assert(stats.triangles.some(([name])=>name.split('-').at(-1)===surface),surface)
  assert.deepEqual(stats.actual.map(JSON.stringify).sort(),garages.map(([,,...g])=>JSON.stringify(g)).sort())
  const file=folder+'mesh.json'
  fs.writeFileSync(file,JSON.stringify({garages,triangles:stats.triangles,footprints:stats.footprints}))
  if(process.argv.includes('--capture'))return
  const result=spawnSync('python',['scripts/survey/garage_fit.py',file],{stdio:'inherit'})
  assert.equal(result.status,0,'garage clearance')
})
