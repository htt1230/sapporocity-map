import fs from 'node:fs'
import assert from 'node:assert/strict'
import {browserTask,origin} from '../library/browser.mjs'
import {estimates} from '../../src/generated/roof-estimates.js'
import {local} from '../../src/geo.js'
const phase=process.argv[2]
assert(['before','after','trial'].includes(phase))
const out='docs/district/roof-pilot/framed-'+phase
fs.mkdirSync(out,{recursive:true})
const shots=[]
for(const no of ['073','100','081','063','101','102','131']){
  const {origin:[x,z],id,profile,front}=JSON.parse(fs.readFileSync('samples/housing/data/'+no+'.json'))
  const [[a,b],[c,d]]=front
  const length=Math.hypot(a-c,b-d)
  let [u,v]=[x+14*(d-b)/length,z-14*(c-a)/length]
  if(no==='073'){
    const row=fs.readFileSync('docs/district/housing-roofs/shots.csv','utf8').split('\n').find(l=>l.includes(id)&&l.includes('W1')).split(',')
    ;[u,v]=local([+row[8],+row[7]])
  }
  shots.push({no,id,at:[u,1.65,v],target:[x,profile.height*.51,z],hfov:Math.max(74,Math.ceil(360/Math.PI*Math.atan(1.6*(profile.height*.5+1)/Math.max(5,Math.hypot(u-x,v-z)-length*.56))))})
}
await browserTask(async page=>{
  page.setDefaultTimeout(360000)
  await page.setViewportSize({width:832,height:520})
  await page.route('**/main.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('main.js','utf8')+
    '\nwindow.liveTest={renderer,camera,buildings,draw(){dirty=true;renderFrame(performance.now())}}'}))
  if(phase==='before')await page.route('**/src/generated/roof-estimates.js*',r=>r.fulfill({contentType:'text/javascript',body:'export const estimates = {}'}))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.liveTest||document.querySelector('.loading-error'))
  const summary=await page.evaluate(()=>{
    if(!window.liveTest)throw Error(document.querySelector('#loading').innerText.slice(-200))
    const {renderer,buildings}=liveTest
    renderer.setAnimationLoop(null)
    const {bases,count,openings}=buildings.userData
    return {total:bases.length,count,openings:openings.length,visible:buildings.visible,estimates:bases.filter(b=>b.ridgeEstimate).map(b=>b.id)}
  })
  console.log(summary.total,summary.count,summary.openings,summary.visible,summary.estimates.length)
  assert.equal(summary.total,133)
  assert(summary.visible)
  if(phase!=='before')assert.deepEqual(summary.estimates.sort(),[...shots.filter(s=>s.no!=='102').map(s=>s.id),JSON.parse(fs.readFileSync('samples/housing/data/090.json')).id,
    ...Object.keys(estimates).filter(id=>estimates[id].paired)].sort())
  else assert.equal(summary.estimates.length,0)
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
  fs.writeFileSync(out+'/shots.json',JSON.stringify({summary,shots},null,2))
})
