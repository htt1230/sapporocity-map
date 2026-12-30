import assert from 'node:assert/strict'
import fs from 'node:fs'
import {browserTask,origin} from '../library/browser.mjs'

await browserTask(async page=>{
  page.setDefaultTimeout(420000)
  await page.setViewportSize({width:960,height:600})
  await page.route('**/main.js*',route=>route.fulfill({contentType:'text/javascript',
    body:fs.readFileSync('main.js','utf8')+
      '\nwindow.lotCheck={renderer,scene,data,apply,get cover(){return meadow},get plants(){return vegetation}}'}))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.lotCheck)
  const result=await page.evaluate(async()=>{
    const T=await import('/three.module.min.js')
    const app=window.lotCheck
    app.renderer.setAnimationLoop(null)
    const ray=new T.Raycaster(),hits=[],m=new T.Matrix4()
    ray.ray.direction.set(0,-1,0)
    function check(){
      const lot=app.cover.getObjectByName('meadow')
      let bad=0,grass=0,roots=0
      function contact(x,z,y){
        hits.length=0
        ray.ray.origin.set(x,100,z)
        lot.raycast(ray,hits)
        if(!hits.length||Math.abs(hits[0].point.y-y)>.002)bad++
      }
      for(const {x,z,bottom} of app.plants.userData.supports){
        contact(x,z,bottom+.03)
        roots++
      }
      for(const o of app.plants.children)if(o.name==='wild grass'){
        for(let i=0;i<o.count;i++){
          o.getMatrixAt(i,m)
          contact(m.elements[12],m.elements[14],m.elements[13]+.007)
          grass++
        }
      }
      return {roots,grass,bad,groups:app.scene.children.filter(o=>o.name==='Aerial planting').length,
        mapped:lot.material.userData.aerial,...app.cover.userData.mapCover}
    }
    const before=check()
    app.data.display.buildings=false
    app.apply()
    const cleared=!app.plants&&!app.scene.getObjectByName('Aerial planting')
    app.data.display.buildings=true
    app.apply()
    return {before,cleared,after:check()}
  })
  assert(result.cleared)
  assert.deepEqual(result.before,result.after)
  const {roots,trees,shrubs,grass,herbs,bad,groups,mapped}=result.after
  assert(roots>0&&grass>0&&mapped)
  assert.equal(groups,1)
  assert.equal(bad,0)
  assert.equal(roots,trees+shrubs)
  assert.equal(grass,herbs)
  console.log('Ground cover',result.after,'toggle OK')
})
