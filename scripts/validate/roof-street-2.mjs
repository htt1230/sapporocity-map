import fs from 'node:fs'
import assert from 'node:assert/strict'
import {browserTask,origin} from '../library/browser.mjs'
import {estimates} from '../../src/generated/roof-estimates.js'

const phase=process.argv[2]
assert(['before','trial','after','final'].includes(phase))
const dir='docs/district/roof-street-2/',out=dir+phase+'/'
fs.mkdirSync(out,{recursive:true})
const shots=[]
const targets=['116','067']
for(const no of targets){
  const {origin:[x,z],id,profile,front}=JSON.parse(fs.readFileSync('samples/housing/data/'+no+'.json'))
  const [[a,b],[c,d]]=front
  const len=Math.hypot(a-c,b-d)
  const u=(d-b)/len,v=-(c-a)/len
  shots.push({no,id,key:no,at:[x+u*13,1.65,z+v*13],target:[x,profile.height*.51,z],fov:59})
  shots.push({no,id,key:no+'-side',at:[x+u*12-v*7,2.1,z+v*12+u*7],target:[x,profile.height*.53,z],fov:56})
  shots.push({no,id,key:no+'-north',at:[x,55,z],target:[x,0,z],width:.4357*40})
}
if(phase!=='before')assert.deepEqual(shots,JSON.parse(fs.readFileSync(dir+'before/state.json')).shots)
await browserTask(async page=>{
  page.setDefaultTimeout(360000)
  await page.setViewportSize({width:832,height:520})
  await page.route('**/main.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('main.js','utf8')+
    '\nwindow.inspection={renderer,scene,T,buildings,sky,data}'}))
  if(phase==='before')await page.route('**/generated/roof-estimates.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('src/generated/roof-estimates.js','utf8')+'\nfor(const [k,v] of Object.entries(estimates))if(v.paired)delete estimates[k]'}))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.inspection)
  const summary=await page.evaluate(()=>{
    const {renderer,buildings,sky,data}=inspection
    renderer.setAnimationLoop(null)
    renderer.setPixelRatio(1)
    Object.assign(data.clock,{live:false,paused:true,time:'09:30',date:'2026-06-15'})
    sky.setTime()
    sky.update(0,true)
    const {bases,count,openings}=buildings.userData
    return {count,openings:openings.length,visible:buildings.visible,estimates:bases.filter(b=>b.ridgeEstimate).map(b=>b.id).sort()}
  })
  assert.equal(summary.count,133)
  assert.equal(summary.openings,31)
  assert(summary.visible)
  const active=Object.keys(estimates).filter(k=>phase!=='before'||!estimates[k].paired).sort()
  assert.deepEqual(summary.estimates,active)
  for(const s of shots){
    assert.equal(active.includes(s.id),phase!=='before')
    const bytes=await page.evaluate(({width,at,target,fov})=>{
      const {T,renderer,scene,buildings}=inspection
      const camera=width?new T.OrthographicCamera(-width/2,width/2,width/2,-width/2,.1,500):new T.PerspectiveCamera(fov,1.6,.03,1200)
      if(width){const rad=6.3*Math.PI/180;camera.up.set(-Math.sin(rad),0,-Math.cos(rad))}
      renderer.setSize(width?360:832,width?360:520,false)
      camera.position.set(...at)
      camera.lookAt(...target)
      camera.updateMatrixWorld()
      buildings.userData.detail(camera)
      renderer.shadowMap.needsUpdate=true
      renderer.render(scene,camera)
      if(!renderer.info.render.triangles)throw Error('empty render')
      return renderer.domElement.toDataURL('image/jpeg',.96).split(',')[1]
    },s)
    fs.writeFileSync(out+s.key+'.jpg',Buffer.from(bytes,'base64'))
  }
  fs.writeFileSync(out+'state.json',JSON.stringify({summary,shots},null,2))
  console.log(phase,summary.count,summary.openings,summary.estimates.length,shots.length)
})
