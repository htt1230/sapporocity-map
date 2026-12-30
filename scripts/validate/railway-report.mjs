// Run only after a successful full-scene validation. The two licensed
// source photos are already local. This command does not acquire images.
import {browserTask,origin} from '../library/browser.mjs'
import fs from 'node:fs'
const out='docs/railway',captures=process.env.SAPPORO_RAIL_OUTPUT||'survey/derived/face-candidates'
const files=[...new Set([...fs.readFileSync(out+'/index.html','utf8').matchAll(/src="after-([a-zA-Z]+)\.jpg"/g)].map(m=>m[1]))]
const baseline=process.env.SAPPORO_RAIL_BASELINE
const camera=JSON.parse(fs.readFileSync(captures+'/rail-cameras.json','utf8'))
const required=[...fs.readFileSync(out+'/index.html','utf8').matchAll(/src="initial-([a-zA-Z]+)\.jpg"/g)].map(m=>m[1])
if(baseline){
  const before=JSON.parse(fs.readFileSync(baseline+'/rail-cameras.json','utf8'))
  for(const id of required){
    if(!before.shots[id]||JSON.stringify(before.shots[id])!==JSON.stringify(camera.shots[id])||
      JSON.stringify(camera.viewport)!==JSON.stringify(before.viewport))throw Error('changed camera '+id)
  }
  for(const id of required)fs.copyFileSync(baseline+'/rail-'+id+'.jpg',out+'/initial-'+id+'.jpg')
}
for(const name of files)if(!camera.shots[name])throw Error('missing camera '+name)
fs.copyFileSync(captures+'/rail-cameras.json',out+'/rail-cameras.json')
for(const name of files){
  fs.copyFileSync(captures+'/rail-'+name+'.jpg',out+'/after-'+name+'.jpg')
}
await browserTask(async page=>{
  await page.setViewportSize({width:1360,height:822})
  await page.goto(origin+'/docs/railway/index.html')
  await page.evaluate(async()=>Promise.all([...document.images].map(img=>img.decode())))
  for(const k of ['station','platform'])await page.locator('#'+k).screenshot({path:out+'/compare-'+k+'.jpg',quality:94})
  const views=await page.locator('#pose option').count()
  if(!views)throw Error('missing comparison menu')
  for(let i=0;i<views;i++){
    await page.selectOption('#pose',{index:i})
    await page.locator('#output').evaluate(async img=>{await img.decode();if(!img.naturalWidth)throw Error(img.src)})
  }
  await page.setInputFiles('#photo',out+'/platform-ref.jpg')
  await page.locator('#source').evaluate(async img=>{await img.decode();if(!img.src.startsWith('blob:'))throw Error('local photo')})
  console.log(JSON.stringify({views,renders:files.length,comparisons:2,pairs:required.length}))
})
