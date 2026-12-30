import fs from 'node:fs'
import assert from 'node:assert/strict'
import {browserTask,origin} from '../library/browser.mjs'
import {context} from '../../src/generated/frontage-context.js'
const phase=process.argv[2]
assert(['before','after','trial'].includes(phase))
const out='docs/district/street-context/'+phase
fs.mkdirSync(out,{recursive:true})
const shots=context.map(({id,camera:[u,v],target:[x,z],nearNo:no,height})=>({
  id,no,at:[u,1.65,v],target:[x,height*.58+.55,z],hfov:94
}))
// Move along the road to see the apron instead of filling the view with the near wall.
for(const shot of shots){
  const paving=context.find(b=>b.id===shot.id).paving
  if(!paving)continue
  const west=Math.min(...paving.flat().map(p=>p[0]))
  shot.at[0]=west
  shot.target[0]=(west+shot.target[0])/2
  shot.target[2]-=1.5
  shot.hfov=100
}
const test=JSON.parse(fs.readFileSync('samples/housing/data/090.json'))
const [x,z]=test.origin
shots.push({id:test.id,no:'090',at:[x-5,1.65,z+14],target:[x,3.65,z],hfov:84})
await browserTask(async page=>{
  page.setDefaultTimeout(360000)
  await page.setViewportSize({width:832,height:520})
  await page.route('**/main.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('main.js','utf8')+
    '\nwindow.liveTest={renderer,camera,buildings,world,terrain,scene,T,draw(){dirty=true;renderFrame(performance.now())}}'}))
  if(phase==='before'){
    await page.route('**/generated/frontage-context.js',r=>r.fulfill({contentType:'text/javascript',body:'export const context=[]'}))
    await page.route('**/generated/roof-estimates.js',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('src/generated/roof-estimates.js','utf8')+'\ndelete estimates['+JSON.stringify(test.id)+']'}))
  }
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.liveTest||document.querySelector('.loading-error'))
  const summary=await page.evaluate(()=>{
    if(!window.liveTest)throw Error(document.querySelector('#loading').innerText.slice(-200))
    const {renderer,buildings}=liveTest
    renderer.setAnimationLoop(null)
    const {bases,count,openings}=buildings.userData
    const extra=buildings.userData.contextBases||[]
    const conflicts=[]
    const seen=new Set()
    liveTest.world.parts.forEach(({area})=>area.fgd?.buildingInfo?.forEach(item=>seen.add(item.plateau?.id)))
    for(const b of extra){
      const y=b.shape.reduce((s,p)=>s+liveTest.terrain.at(...p),0)/b.shape.length
      if(Math.abs(b.y-y)>.001||seen.has(b.id)||!buildings.userData.blocked(...b.target))conflicts.push(b.id)
    }
    return {paving:buildings.userData.sites.paving.length,extra:extra.map(b=>b.id),conflicts,total:bases.length,count,openings:openings.length,visible:buildings.visible,estimates:bases.filter(b=>b.ridgeEstimate).map(b=>b.id)}
  })
  console.log(summary.total,summary.count,summary.openings,summary.visible,summary.estimates.length)
  assert.equal(summary.total,133)
  assert(summary.visible)
  assert.deepEqual(summary.conflicts,[])
  assert.equal(summary.openings,31)
  assert.equal(summary.estimates.includes(test.id),phase!=='before')
  assert.deepEqual(summary.extra.sort(),phase==='before'?[]:context.map(c=>c.id).sort())
  if(phase!=='before'){
    const baseline=JSON.parse(fs.readFileSync('docs/district/street-context/before/shots.json'))
    assert.deepEqual(shots,baseline.shots)
    assert.equal(summary.paving,baseline.summary.paving+context.flatMap(b=>b.paving??[]).length)
  }
  for(const shot of shots){
    const bytes=await page.evaluate(({at,target,hfov})=>{
      const {renderer,camera,draw}=liveTest
      camera.near=.035
      camera.far=3000
      camera.zoom=1
      camera.clearViewOffset()
      camera.fov=360/Math.PI*Math.atan(Math.tan(hfov*Math.PI/360)/camera.aspect)
      camera.position.set(...at)
      camera.lookAt(...target)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      renderer.shadowMap.needsUpdate=true
      draw()
      if(!renderer.info.render.triangles)throw Error('empty render')
      return renderer.domElement.toDataURL('image/jpeg',.92).split(',')[1]
    },shot)
    fs.writeFileSync(out+'/'+shot.no+'.jpg',Buffer.from(bytes,'base64'))
  }
  if(phase==='after'){
    for(const shot of shots){
      const [x,z]=shot.no==='090'?test.origin:context.find(b=>b.id===shot.id).target
      const bytes=await page.evaluate(([x,z])=>{
        const {T,renderer,scene}=liveTest
        const half=26*.4357,a=6.3*Math.PI/180
        const camera=new T.OrthographicCamera(-half,half,half,-half,.1,70)
        camera.position.set(x,40,z)
        camera.up.set(-Math.sin(a),0,-Math.cos(a))
        camera.lookAt(x,0,z)
        renderer.setPixelRatio(1)
        renderer.setSize(260,260,false)
        renderer.render(scene,camera)
        return renderer.domElement.toDataURL('image/png').split(',')[1]
      },[x,z])
      fs.writeFileSync(out+'/'+shot.no+'-nadir.png',Buffer.from(bytes,'base64'))
      shot.nadir={x,z,angle:6.3,span:52*.4357}
    }
  }
  fs.writeFileSync(out+'/shots.json',JSON.stringify({summary,shots},null,2))
})
