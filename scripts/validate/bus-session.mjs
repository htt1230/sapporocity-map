// Local browser regression. No debug globals in production builds.
import {createRequire} from 'node:module'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'../../../chuo-bus-vehicle/output/lab26/node_modules/playwright-core')
const base=process.env.MAP_URL||'http://127.0.0.1:3002'
const dir='survey/derived/browser-temp/'
fs.mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const errors=[]
try{
 const v=(await (await fetch(base+'/bus/current.json')).json()).version
 const pkg=base+'/bus/releases/'+v+'/'
 const rows=await (await fetch(pkg+'catalog.json')).json()
 const checks=await browser.newPage()
 await checks.goto(base+'/bus/current.json')
 await checks.evaluate(async({pkg,rows})=>{
  const assert=(ok,label)=>{if(!ok)throw Error(label||'binding mismatch')}
  assert.deepEqual=(a,b)=>assert(JSON.stringify(a)===JSON.stringify(b))
  // Exercise the actual package profiles and dispatch table for every catalog entry.
  const {lampDynamics}=await import(pkg+'lamps.mjs')
  const {createDrivingInput}=await import(pkg+'input.mjs')
  for(const row of rows){
   const spec=await (await fetch(pkg+row.file)).json()
   const lamp=lampDynamics(spec)
   lamp.step(1,{})
   lamp.step(.01,{head:true,destination:true})
   if(lamp.profile.head.source==='halogen'&&lamp.profile.destination.source==='led'){
    assert(lamp.flux.head>0&&lamp.flux.head<lamp.flux.destination,row.id+' lamp rise')
    lamp.step(1,{head:true,destination:true})
    lamp.step(.02,{})
    assert(lamp.flux.destination<lamp.flux.head&&lamp.flux.head<1,row.id+' lamp decay')
   }
   const shifts=[],pressed=[],events=[]
   const stub={capabilities:{kneeling:row.id==='3644'},state:{gear:2,lights:{},doorTargets:{},kneeling:{}},
    controls:x=>pressed.push(x),digitalInput(){},shift:g=>shifts.push(g),requestStop:()=>events.push('bell'),
    door:()=>true,kneel:()=>true,display(){}}
   const input=createDrivingInput(stub,{onAction:k=>events.push(k)})
   input.setDriving(true)
   for(const {key} of input.bindings){
    input.setDriving(true)
    assert(input.handle({type:'keydown',key}),row.id+' key '+key)
    input.handle({type:'keyup',key})
   }
   assert.deepEqual(shifts.sort((a,b)=>a-b),[-1,0,1,3])
   assert(pressed.some(x=>x.aux)&&events.includes('bell')&&events.includes('wiper'))
   input.dispose()
  }
  console.log('PASS dispatch & lighting',rows.length)
 },{pkg,rows})
 await checks.close()
 console.log('PASS dispatch & lighting',rows.length)
 let ui
 for(const kind of process.argv.slice(2).length?process.argv.slice(2):['preview','index','snow']){
  const p=await browser.newPage({viewport:{width:1180,height:760}})
  p.setDefaultTimeout(140000)
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  p.on('response',r=>{if(r.status()>=400&&r.url().includes('/bus/'))console.error(r.status(),r.url())})
  await p.routeWebSocket('**/*',()=>{})
  await p.route('**/vehicle.mjs',async route=>{
   const response=await route.fetch()
   await route.fulfill({response,body:(await response.text()).replace('const doppler=listener?', 'const doppler=window.observedDoppler=listener?')})
  })
  await p.route('**/session.mjs',async route=>{
   const response=await route.fetch()
   await route.fulfill({response,body:(await response.text()).replace(/return drive\s*}/,'return window.testDrive=drive\n}').replace('bus=next','bus=next;window.viewsQA={get input(){return controls.input},get contact(){return lastContact},get lock(){return player.locked}}')})
  })
  const snap=async name=>p.screenshot({path:dir+'bus-'+kind+'-'+name+'.jpg',type:'jpeg',quality:88})
  const tick=async(n=3)=>p.evaluate(async n=>{while(n-->0)await new Promise(requestAnimationFrame)},n)
  const press=async k=>{await p.keyboard.press(k);await tick(2)}
  await p.goto(kind==='preview'?pkg+'drive.html?draft=1':base+'/'+kind+'.html?bus=1&draft=1',{waitUntil:'domcontentloaded'})
  const panel=p.locator('#bus-panel')
  await panel.waitFor()
  if(kind!=='preview')await panel.locator(':scope > button').click()
  const select=panel.locator('.bus-actions select')
  await panel.locator('.bus-actions button:first-of-type:enabled').waitFor()
  assert.deepEqual(await select.locator('option').evaluateAll(os=>os.map(o=>o.value)),rows.map(r=>r.file))
  console.log(kind,v)
  for(const item of (kind==='index'?rows:rows.slice(0,1))){
   await select.selectOption(item.file)
   await panel.locator('.bus-actions button:first-of-type').click()
   await panel.locator('.vehicle-controls').waitFor()
   await tick(item===rows[0]?40:5)
   const state=()=>p.evaluate(()=>{
    const d=window.testDrive,b=d.vehicle,s=b.state,c=d.camera,x=window.viewsQA
    return {pose:[...c.position.toArray(),...c.quaternion.toArray(),c.fov],id:b.spec.id,park:s.park,run:s.run,head:s.lights.head,v:s.v,
     doppler:window.observedDoppler,high:s.lights.high,front:s.doorTargets.front,walk:x.input.walking,lock:x.lock,contact:x.contact?.samples,kneel:s.kneeling.locked,lod:b.lod,
     flux:s.lighting.flux.head,stats:document.querySelector('.bus-status span').textContent}
   })
   const initial=await state()
   console.log(item.id,initial.stats,initial.contact)
   assert.equal(initial.id,item.id)
   assert(initial.park&&Object.keys(initial.contact).length===4)
   const knee=item.id==='3644'
   assert.equal(await panel.locator('[data-action=kneel]').evaluate(b=>!b.hidden),knee)
   if(knee){await press('k');assert((await state()).kneel);await press('k');await tick(32)}
   if(item===rows[0]){
    const current=await panel.locator('.vehicle-controls').evaluate(el=>[el.innerText,window.viewsQA.input.bindings])
    if(ui)assert.deepEqual(ui,current)
    ui=current
    await snap('board')
    const tabs=panel.locator('.tabs49 button')
    await tabs.nth(1).click()
    await panel.locator('[data-action=audio]').click()
    await p.waitForFunction(()=>testDrive.vehicle.sound?.status().layers.length>0)
    await snap('lights')
    await tabs.nth(2).click()
    await tabs.nth(3).click()
    await tabs.nth(0).click()
    await press('o');await press('l');await press('9')
    const walk=await state()
    assert(walk.walk&&walk.park&&walk.front&&walk.head&&walk.run)
    await p.keyboard.down('d');await tick(7);await p.keyboard.up('d')
    await p.mouse.move(400,400);await p.mouse.down();await p.mouse.move(438,398,{steps:4});await p.mouse.up()
    await tick()
    assert.notDeepEqual((await state()).pose,walk.pose)
    await snap('walk')
    await press('0')
    const fixed=await state()
    await press('o');await tick(24)
    assert(!(await state()).walk)
    await press('Space')
    await p.keyboard.down('w')
    try{await p.waitForFunction(()=>testDrive.vehicle.state.v>.2,null,{timeout:30000});await tick(6)}
    finally{await p.keyboard.up('w')}
    await press('9')
    const moving=await state()
    assert.deepEqual(moving.pose,fixed.pose)
    assert(!moving.walk&&moving.lock)
    console.log('pin',moving.v,moving.stats,moving.doppler)
    assert(Number.isFinite(moving.doppler)&&moving.doppler!==1,'moving source Doppler')
    await snap('pin')
    await press('0');await press('Tab')
    await p.waitForFunction(()=>testDrive.vehicle.lod==='near')
    await snap('cab')
    await press('Space')
    await p.waitForFunction(()=>Math.abs(testDrive.vehicle.state.v)<.03)
    await press('Tab')
    if(kind==='index'){
     for(const time of ['12:00','22:00']){
      await p.locator('#time').evaluate((e,time)=>{
       e.value=time
       for(const evt of ['input','change'])e.dispatchEvent(new Event(evt,{bubbles:true}))
      },time)
      await tick(14)
      await snap(time==='12:00'?'day':'night')
     }
    }
    await press('g');await tick(6)
    assert((await state()).high)
    await snap('high')
    await press('g');await tick(15)
    assert(!(await state()).high)
    await snap('off')
    if(kind==='preview'){
     for(const [key,name] of [['f','fog'],['t','position'],['y','cabin'],['ArrowLeft','sigL'],['ArrowRight','sigR'],['z','hazard'],['x','sign'],['m','middle'],['i','run']]){
      const button=panel.locator('[data-action="'+name+'"]')
      const before=await button.getAttribute('aria-pressed')
      await press(key)
      assert.notEqual(await button.getAttribute('aria-pressed'),before,name)
      await press(key)
     }
     for(const key of ['a','s','d','c']){
      await p.keyboard.down(key)
      await tick()
      const pressed=await p.evaluate(k=>document.querySelector('[data-action="'+viewsQA.input.bindings.find(x=>x.key===k).action+'"]').getAttribute('aria-pressed'),key)
      await p.keyboard.up(key)
      assert.equal(pressed,'true',key)
     }
     await press('h')
     assert(!await select.isVisible())
     await press('h')
     assert(await select.isVisible())
    }
   }else{
    await press('l');await tick(5)
    assert((await state()).flux>0)
    await snap(item.id)
   }
   await press('Escape')
   await panel.locator('.vehicle-controls').waitFor({state:'detached'})
  }
  await p.close()
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
