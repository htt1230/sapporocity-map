import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {browserTask,origin} from '../library/browser.mjs'

const phase=process.argv[2]??'test'
assert.ok(['before','after','test'].includes(phase))
const dir=phase==='test'?path.join(os.tmpdir(),'sapporocity-map-validation','asphalt'):'docs/asphalt/'+phase
fs.mkdirSync(dir,{recursive:true})
const cases=[
  ['noon','12:00',0],['backlight','06:15',0],['cloud','12:00',3],
  ['evening','17:10',1],['night','20:00',1],['rain','12:00',4]
]
// Test-only shader switches operate on the asphalt alone, before AO and ACES.
const hook=`
const diagnostic={value:0}
const orig=mats.road.onBeforeCompile
const program=mats.road.customProgramCacheKey()
mats.road.customProgramCacheKey=()=>program+'-diagnose'
mats.road.onBeforeCompile=function(shader){
  orig.call(this,shader)
  shader.uniforms.asphaltProbe=diagnostic
  shader.fragmentShader='uniform float asphaltProbe;\\n'+shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    'if(asphaltProbe==1.)outgoingLight=totalDiffuse;if(asphaltProbe==2.)outgoingLight=vec3(1.,0.,1.);\\n#include <opaque_fragment>')
}
mats.road.needsUpdate=true
select(0)
camera.position.set(-18,1.6,-1.85)
camera.lookAt(-8,0,-1.85)
camera.fov=53
camera.near=.025
camera.clearViewOffset()
camera.updateProjectionMatrix()
const scratch=document.createElement('canvas')
scratch.width=canvas.width;scratch.height=canvas.height
const ctx=scratch.getContext('2d',{willReadFrequently:true})
const image=()=>{ctx.drawImage(canvas,0,0);return ctx.getImageData(0,0,canvas.width,canvas.height).data}
let mask
function pass(value){
  diagnostic.value=value
  dirty=true
  renderFrame(previous)
  return image()
}
function meter(p){
  const a=[]
  for(const i of mask)a.push(.2126*p[i]+.7152*p[i+1]+.0722*p[i+2])
  a.sort((a,b)=>a-b)
  return [a.reduce((s,v)=>s+v,0)/a.length,a[Math.floor(a.length*.95)],a.filter(v=>v>=250).length].map(x=>+x.toFixed(2))
}
window.pavingShot=({time,preset,check,advance=0})=>{
  if(time){
    for(const [id,v] of [['date','2026-09-09'],['time',time],['preset',String(preset)]]){
      const el=document.getElementById(id)
      if(id==='preset')el.selectedIndex=preset;else el.value=v
      el.dispatchEvent(new Event('change'))
    }
    data.weather.speed=0
    settingsDirty=true
  }
  if(advance){sky.update(advance,true);settingsDirty=false}
  const full=pass(0)
  const jpg=scratch.toDataURL('image/jpeg',.96).split(',')[1]
  if(!mask){
    const p=pass(2)
    mask=[]
    for(let y=Math.floor(canvas.height*.45);y<canvas.height-2;y++)
      for(let x=2;x<canvas.width-2;x++){
        const i=(y*canvas.width+x)*4
        if(p[i]-p[i+1]>65 && p[i+2]-p[i+1]>65 && p[i]-full[i]>25)mask.push(i)
      }
    if(mask.length<10000)return {jpg,metrics:{mask:mask.length},debug:scratch.toDataURL('image/jpeg',.95).split(',')[1]}
  }
  const metrics={road:meter(full),roughness:mats.road.roughness,reflection:mats.road.userData.reflection?.value??mats.road.envMapIntensity,wet:mats.road.userData.water?.value,
    sun:sun.intensity,exposure:renderer.toneMappingExposure,mask:mask.length}
  if(check){
    metrics.diffuse= meter(pass(1))
    const exposure=renderer.toneMappingExposure
    renderer.toneMappingExposure=1
    metrics.unitExposure=meter(pass(0))
    renderer.toneMappingExposure=exposure
  }
  diagnostic.value=0
  return {jpg,metrics}
}
`
await browserTask(async page=>{
  page.setDefaultTimeout(420000)
  await page.setViewportSize({width:1080,height:640})
  page.on('pageerror',e=>console.error(e.message.slice(0,260)))
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(-450))})
  await page.route('**/main.js*',route=>route.fulfill({contentType:'text/javascript',
    body:fs.readFileSync('main.js','utf8').replace('renderer.setAnimationLoop(renderFrame)',()=>hook)}))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded',timeout:420000})
  await page.waitForFunction(()=>!!window.pavingShot)
  const report={}
  async function snap(key,args){
    const {jpg,metrics,debug}=await page.evaluate(args=>window.pavingShot(args),args)
    fs.writeFileSync(dir+'/'+key+'.jpg',Buffer.from(jpg,'base64'))
    if(debug){
      fs.writeFileSync(dir+'/probe.jpg',Buffer.from(debug,'base64'))
      throw Error('Mask '+metrics.mask)
    }
    report[key]=metrics
    fs.writeFileSync(dir+'/results.json',JSON.stringify(report,null,2)+'\n')
    console.log(key,JSON.stringify(metrics))
  }
  for(const [key,time,preset] of cases){
    if(key==='rain')await page.evaluate(()=>window.pavingShot({time:'12:00',preset:4}))
    await snap(key,{time,preset,check:['noon','backlight'].includes(key),advance:key==='rain'?15:0})
  }
  if(phase!=='before'){
    await snap('clearing',{time:'12:00',preset:0})
    await snap('drying',{advance:40})
    await snap('dry',{advance:90})
    assert.ok(report.clearing.roughness<report.drying.roughness&&report.drying.roughness<report.dry.roughness)
    assert.ok(Math.abs(report.noon.road[0]-report.dry.road[0])<.25)
    const baseline=JSON.parse(fs.readFileSync('docs/asphalt/before/results.json'))
    for(const [key] of cases){
      assert.equal(report[key].sun,baseline[key].sun)
      assert.equal(report[key].exposure,baseline[key].exposure)
      assert.ok(report[key].road[2]<report[key].mask*.001)
    }
    for(const key of ['noon','backlight']){
      const {road,diffuse}=report[key]
      assert.ok(road[0]-diffuse[0]<6)
      assert.ok(road[1]<baseline[key].road[1])
    }
    assert.ok(report.rain.reflection>report.noon.reflection)
    assert.ok(report.clearing.road[0]<report.drying.road[0] && report.drying.road[0]<report.dry.road[0])
  }
})
