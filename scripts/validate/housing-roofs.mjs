import fs from 'node:fs'
import assert from 'node:assert/strict'
import {browserTask,origin} from '../library/browser.mjs'
const read=p=>JSON.parse(fs.readFileSync(p))
const src='data/areas/takuhoku-7-2/',out='docs/district/housing-roofs/'
const resume=read(src+'housing-resume.json')
const [version,only]=process.argv.slice(2)
assert(['before','trial','after'].includes(version))
const root=out+version+'/'
fs.mkdirSync(root,{recursive:true})
const route=Object.entries(resume.streetQueue).sort(([a],[b])=>a.localeCompare(b))
const byId=new Map(Object.values(resume.buildings).map(b=>[b.id,b]))
const a=6.3*Math.PI/180,C=Math.cos(a),R=Math.sin(a)
const views=route.map(([street,group],i)=>{
  const ids=group.map(h=>h.no)
  const rings=ids.flatMap(no=>read('samples/housing/data/'+no+'.json').shape)
  const x=rings.map(([x,z])=>C*x-R*z), z=rings.map(([x,z])=>R*x+C*z)
  const u=(Math.min(...x)+Math.max(...x))/2,v=(Math.min(...z)+Math.max(...z))/2
  const width=Math.max(24,Math.max(...x)-Math.min(...x)+7,(Math.max(...z)-Math.min(...z)+7)*1.5)
  return {key:String(i+1).padStart(2,'0'),street,ids,x:C*u+R*v,z:C*v-R*u,width}
})
if(fs.existsSync(out+'views.json'))assert.deepEqual(read(out+'views.json'),views)
else fs.writeFileSync(out+'views.json',JSON.stringify(views))
const work=views.filter(v=>(!only||v.ids.includes(only))&&(version!=='before'||!fs.existsSync(root+v.key+'.jpg')))
if(!work.length)process.exit(0)
await browserTask(async page=>{
  page.setDefaultTimeout(300000)
  await page.setViewportSize({width:900,height:600})
  await page.route('**/main.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('main.js','utf8')+
    '\nwindow.probe={T,scene,camera,renderer,buildings,housing,model};'}))
  if(version==='before')await page.route('**/housing-roofs.json',r=>r.fulfill({json:{buildings:{}}}))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.probe||document.querySelector('.loading-error'))
  const counts=await page.evaluate(async()=>{
    const {renderer,buildings,model,housing}=window.probe
    renderer.setAnimationLoop(null)
    await model.userData.rail?.ready
    const applied=buildings.userData.bases.filter(o=>o.aerialRoof)
    return {total:buildings.userData.bases.length,applied:applied.map(o=>o.id).sort()}
  })
  assert.equal(counts.total,byId.size)
  const expected=version==='before'?[]:Object.entries(read(src+'housing-roofs.json').buildings).filter(([,v])=>v.use).map(([id])=>id).sort()
  assert.deepEqual(counts.applied,expected)
  for(const view of work){
    const jpg=await page.evaluate(({x,z,width,R,C})=>{
      const {T,renderer,scene}=window.probe
      const cam=new T.OrthographicCamera(-width/2,width/2,width/3,-width/3,.1,250)
      cam.position.set(x,120,z)
      cam.up.set(-R,0,-C)
      cam.lookAt(x,0,z)
      cam.updateMatrixWorld()
      renderer.shadowMap.needsUpdate=true
      renderer.render(scene,cam)
      if(!renderer.info.render.triangles)throw Error('Empty')
      return renderer.domElement.toDataURL('image/jpeg',.93).split(',')[1]
    },{...view,C,R})
    fs.writeFileSync(root+view.key+'.jpg',Buffer.from(jpg,'base64'))
  }
  console.log({version,views:work.length,homes:counts.total,applied:expected.length})
})
