import fs from 'node:fs'
import assert from 'node:assert/strict'
import {browserTask,origin} from '../library/browser.mjs'
import {estimates} from '../../src/generated/roof-estimates.js'
import {roofReflectance} from '../../src/generators/roof-review.js'
const dir='docs/district/housing-roofs/'
const audit=JSON.parse(fs.readFileSync('data/areas/takuhoku-7-2/housing-roofs.json')).buildings
const views=JSON.parse(fs.readFileSync(dir+'views.json'))
const results={}
await browserTask(async page=>{
  page.setDefaultTimeout(60000)
  await page.setViewportSize({width:1280,height:880})
  await page.route('**/viewer.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('samples/housing/viewer.js','utf8')+
    '\nwindow.modelCheck={model,renderer,r};'}))
  for(const street of views){
    let first=true
    for(const no of street.ids){
      const uid=Object.keys(audit).find(k=>audit[k].no===no)
      if(!audit[uid]?.use)continue
      await page.goto(origin+'/samples/housing/'+no+'.html',{waitUntil:'domcontentloaded'})
      await page.waitForSelector('canvas[data-ready]')
      const roof=await page.evaluate(()=>{
        const {model,renderer,r}=window.modelCheck
        const geom=model.getObjectByName(r.profile.ridgeEstimate?'building':'block-building').geometry
        const colors=geom.getAttribute('color')
        return {id:r.id,variant:r.profile.ridgeEstimate?.sourceToken,opening:model.userData.openings.length,triangles:renderer.info.render.triangles,linear:Array.from(colors.array.slice(0,3))}
      })
      assert.equal(roof.id,uid)
      assert.equal(roof.variant,estimates[uid]?.sourceToken)
      assert.equal(roof.opening,0)
      assert(roof.triangles>0)
      const expected=roofReflectance(audit[uid].sample).toArray()
      assert(expected.every((n,i)=>Math.abs(n-roof.linear[i])<1e-6))
      results[no]=uid
      if(first){
        await page.click('[data-angle="4"]')
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
        await page.locator('canvas[data-ready]').first().screenshot({path:dir+'viewer/'+street.key+'.jpg',quality:82})
        first=false
      }
    }
    fs.writeFileSync(dir+'viewer.json',JSON.stringify(results))
  }
})
assert.equal(Object.keys(results).length,Object.values(audit).filter(b=>b.use).length)
console.log({individual:Object.keys(results).length})
