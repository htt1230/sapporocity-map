import fs from 'node:fs'
import assert from 'node:assert/strict'
import {estimates} from '../../src/generated/roof-estimates.js'
import {browserTask,origin} from '../library/browser.mjs'
import {roofReflectance} from '../../src/generators/roof-review.js'
const out='docs/district/roof-street-2/'
const read=key=>JSON.parse(fs.readFileSync(out+key+'.json'))
const shots=read('before/state').shots,metrics=read('metrics')
for(const stage of ['trial','after','final'])assert.deepEqual(read(stage+'/state').shots,shots)
await browserTask(async page=>{
  let checks=0
  await page.route('**/viewer.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('samples/housing/viewer.js','utf8')+
    '\nwindow.pairTest={model,r,renderer}'}))
  for(const {id,no} of shots.filter(x=>x.width)){
    const fit=estimates[id]
    assert(fit.paired.length===6)
    assert(metrics[no].final.mae<metrics[no].before.mae)
    for(const alt of [false,true]){
      await page.goto(origin+'/samples/housing/'+no+'.html'+(alt?'':'?original=1'))
      await page.waitForSelector('canvas[data-ready]')
      const path=(alt?'estimated/':'glb/')+no+'.glb'
      assert.equal(await page.locator('a.primary').getAttribute('href'),path)
      const result=await page.evaluate(async path=>{
        const {model,r,renderer}=pairTest
        const T=await import('/three.module.min.js')
        const {GLTFLoader}=await import('/assets/models/vendor/GLTFLoader.js')
        const {scene}=await new GLTFLoader().loadAsync(path)
        const bbox=object=>new T.Box3().setFromObject(object)
        const bounds=bbox(scene),live=bbox(model)
        const mesh=model.getObjectByName(r.profile.ridgeEstimate?'building':'block-building')
        return {id:r.id,drawn:renderer.info.render.triangles,openings:model.userData.openings.length,
          color:Array.from(mesh.geometry.attributes.color.array.slice(0,3)),token:r.profile.ridgeEstimate?.sourceToken,
          error:Math.max(bounds.min.distanceTo(live.min),bounds.max.distanceTo(live.max)),height:bounds.max.y}
      },path)
      assert.equal(result.id,id)
      assert.equal(result.token,alt?fit.sourceToken:undefined)
      assert.equal(result.openings,0)
      assert(result.drawn>0&&result.error<.001&&Math.abs(result.height-fit.height)<.001,JSON.stringify(result))
      assert(roofReflectance(fit.sample).toArray().every((v,i)=>Math.abs(v-result.color[i])<1e-6))
      await page.locator('canvas[data-ready]').first().screenshot({path:out+no+(alt?'-estimated':'-original')+'.jpg',quality:92})
      checks++
    }
  }
  assert.equal(checks,4)
  console.log({checks,errors:0})
})
