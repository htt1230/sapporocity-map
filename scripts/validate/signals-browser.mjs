import assert from 'node:assert/strict'
import fs from 'node:fs'
import {browserTask,origin} from '../library/browser.mjs'
import {signalCatalog} from '../../src/signal-pack.js'
const ready=(await signalCatalog()).filter(r=>r.available)
const car=ready.find(r=>r.kind==='vertical'&&r.light==='LED')
const arrow=ready.find(r=>r.kind==='arrow')
const id='legacy:takuhoku:vehicle:0'
await browserTask(async page=>{
  page.setDefaultTimeout(30000)
  page.on('pageerror',e=>console.error(e.message.slice(0,180)))
  page.on('console',e=>{if(e.type()==='error')console.error(e.text().slice(-200))})
  const optical=new Set()
  page.on('request',r=>{if(r.url().includes('/data/optics/'))optical.add(r.url())})
  async function choose(){
    await page.waitForSelector('#list button')
    await page.fill('#search',id)
    await page.locator('#list button[data-item="'+id+'"]').click()
  }
  async function apply(row,kind){
    await page.click('#signal-pack summary')
    await page.selectOption('#pack-kind',{label:kind})
    await page.fill('#pack-id',row.id)
    await page.selectOption('#pack-model',row.id)
    await page.waitForSelector('#preview img[src]')
    await page.click('#pack-apply')
  }
  await page.goto(origin+'/editor.html')
  await choose()
  assert.equal(optical.size,0)
  await page.click('#signal-pack summary')
  await page.selectOption('#pack-stage',{label:'未制作'})
  assert.equal(await page.locator('#pack-model option:enabled').count(),0)
  assert((await page.locator('#pack-model option:disabled').count())>0)
  await page.selectOption('#pack-stage','')
  await page.click('#signal-pack summary')
  await apply(car,'車両用')
  await apply(arrow,'矢印灯器')
  const arrowControl=page.locator('#inspector label').filter({hasText:'矢印点灯'}).locator('select')
  await arrowControl.selectOption('auto')
  await page.locator('#inspector label').filter({hasText:'矢印点灯秒数'}).locator('input').fill('5')
  await page.locator('#inspector label').filter({hasText:'矢印点灯秒数'}).locator('input').press('Enter')
  await page.click('#save')
  await page.reload()
  await choose()
  await page.waitForSelector('#preview img[src]')
  assert.equal(optical.size,2)
  const result=await page.evaluate(async id=>{
    const {restore}=await import('/src/area.js')
    return restore().items[id]
  },id)
  assert(result.junctionId&&result.roadId)
  assert.equal(result.modelId,car.id)
  assert.equal(result.arrowHead.modelId,arrow.id)
  assert.equal(result.arrowHead.parentId,id)
  assert.equal(result.arrowHead.duration,5)
  // Keep index.html, the real storage, world, fixtures and renderer path.
  // Exclude pavement, housing and all unrelated district generation.
  await page.route('**/main.js',route=>{
    const src=fs.readFileSync('main.js','utf8')
      .replace(/const mats = await materials\([\s\S]*?const world=/,'const mats={concrete:new T.MeshStandardMaterial({map:new T.Texture()})};const world=')
      .replace(/await loadingStage\(42,[\s\S]*?const legacyIssues=/,'const firstGround=new T.Group();const legacyIssues=')
      .replace(/  \(x,z,radius,toward,id,roadId,verge\)=>\{[\s\S]*?  const equipment=await buildFacilities/, `
        )
        const items=area.items.filter(i=>i.id==='${id}')
        const network=firstGround
        const equipment=await buildFacilities`)
      .split('  network.userData.placementIssues=')[0]
    return route.fulfill({contentType:'text/javascript',body:src+`
      window.signalSettings=data.signals;window.signalCheck={equipment,items,area,scene,renderer,signals,T}
    `})
  })
  await page.goto(origin+'/index.html')
  await page.waitForFunction(()=>window.signalCheck)
  const check=await page.evaluate(async id=>{
    const {equipment:g,area,scene,signals,items,renderer,T}=window.signalCheck
    if(!area.signalOverrides.get(id)?.keepArm||items.length!==1)throw Error('legacy override')
    const item=items[0]
    const placement=g.getObjectByName(id)
    if(!placement)throw Error('no model')
    scene.add(g,new T.HemisphereLight(0xffffff,0xc8c8c8,1.8))
    const cam=new T.PerspectiveCamera(34,1.5,.05,120)
    const target=placement.position.clone().add(new T.Vector3(0,item.height-.3,0))
    cam.position.copy(target).add(new T.Vector3(.7,.1,4.5).applyQuaternion(placement.quaternion))
    cam.lookAt(target)
    const tick=t=>{signals(t);g.userData.signals(t,cam);renderer.render(scene,cam)}
    tick(1)
    await new Promise(r=>setTimeout(r,300))
    tick(2)
    const ids=[]
    g.traverse(m=>{if(m.userData.modelId)ids.push(m.userData.modelId)})
    document.body.replaceChildren(renderer.domElement)
    renderer.setSize(900,600)
    tick(3)
    window.view={tick,cam,item}
    return {ids,errors:renderer.getContext().getError(),unavailable:g.userData.unavailableModels.length}
  },id)
  assert.deepEqual(check.ids.sort(),[car.id,arrow.id].sort())
  assert.equal(check.errors+check.unavailable,0)
  fs.mkdirSync('survey/derived/road-check',{recursive:true})
  await page.screenshot({path:'survey/derived/road-check/signal.jpg',clip:{x:0,y:0,width:900,height:600}})
  const leak=await page.evaluate(async()=>{
    const {tick,cam,item}=window.view
    const {renderer,T,equipment:g}=window.signalCheck
    const {createTrafficSignal}=await import('/vendor/signal/src/runtime/index.js')
    const scene=new T.Scene()
    const memory=[]
    for(let i=0;i<4;i++){
      const handle=await createTrafficSignal({modelId:item.modelId,lod:2})
      scene.add(handle.object3D)
      const camera=new T.PerspectiveCamera(40,1,.01,20)
      camera.position.z=4
      renderer.render(scene,camera)
      handle.dispose()
      renderer.render(scene,camera)
      memory.push({...renderer.info.memory})
    }
    const {green,blink,amber}=window.signalSettings
    const red=green+blink+.6+amber
    tick(red+.1)
    tick(red+.6)
    const arrow=g.getObjectByName(item.arrowHead.modelId)
    const lit=()=>Math.max(...arrow.children.filter(m=>m.material?.emissiveMap||m.material?.emissive?.getHex()).map(m=>m.material.emissiveIntensity))
    const on=lit()
    tick(red+5.2)
    tick(red+5.9)
    const off=lit()
    if(!(on>off))throw Error('arrow '+on+' / '+off)
    return JSON.stringify(memory[0])!==JSON.stringify(memory.at(-1))
  })
  assert(!leak)
  console.log(JSON.stringify({restored:check.ids.length,loaded:optical.size,errors:0}))
})
