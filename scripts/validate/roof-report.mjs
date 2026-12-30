import fs from 'node:fs'
import assert from 'node:assert/strict'
import {browserTask,origin} from '../library/browser.mjs'
import {roofReflectance} from '../../src/generators/roof-review.js'
const dir='docs/district/housing-roofs/'
const read=p=>JSON.parse(fs.readFileSync(p))
const homes=read('data/areas/takuhoku-7-2/housing-resume.json')
const data=read('data/areas/takuhoku-7-2/housing-roofs.json')
const checks=read(dir+'after/comparison.json')
const viewers=read(dir+'viewer.json')
let reviewed=0
for(const [no,b] of Object.entries(homes.buildings)){
  const a=data.buildings[b.id],model=read('samples/housing/data/'+no+'.json')
  assert.equal(!!a?.use,!!model.profile.aerialRoof,no)
  if(!a?.use)continue
  assert.equal(viewers[no],b.id)
  assert(b.roofReview.linked)
  const f=fs.readFileSync('samples/housing/'+model.model)
  const end=20+f.readUInt32LE(12), glb=JSON.parse(f.subarray(20,end))
  const cap=glb.meshes[0].primitives.find(p=>glb.materials[p.material].name==='block-building')
  const attr=glb.accessors[cap.attributes.COLOR_0]
  const offset=end+8+glb.bufferViews[attr.bufferView].byteOffset
  const col=roofReflectance(a.sample).toArray()
  for(let i=0;i<3*attr.count;i++)assert(Math.abs(f.readFloatLE(offset+i*4)-col[i%3])<1e-6,no)
  assert(checks[no].difference[1]<checks[no].difference[0],no)
  reviewed++
}
await browserTask(async page=>{
  await page.goto(origin+'/'+dir+'index.html')
  const n=await page.locator('#street option').count()
  assert.equal(n,Object.keys(homes.streetQueue).length)
  let houses=0,walls=0
  for(let i=0;i<n;i++){
    await page.selectOption('#street',{index:i})
    houses+=await page.locator('article').count()
    walls+=await page.locator('.row').count()
    await page.evaluate(()=>Promise.all([...document.images].map(im=>im.decode())))
  }
  assert.equal(houses,homes.counts.listed)
  assert.equal(walls,homes.counts.missingWalls)
  await page.fill('#query','124')
  await page.press('#query','Enter')
  await page.waitForSelector('#b124.active')
  await page.evaluate(()=>Promise.all([...document.images].map(im=>im.decode())))
  await page.screenshot({path:dir+'example.jpg',quality:90})
  await page.setViewportSize({width:375,height:780})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  console.log({reviewed,houses,walls,views:n})
})
