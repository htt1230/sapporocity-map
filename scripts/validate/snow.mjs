import {browserTask,origin} from '../library/browser.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const dest=process.env.SNOW_SHOTS
if(dest)fs.mkdirSync(dest,{recursive:true})
await browserTask(async page=>{
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message.slice(0,200)))
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(-390))})
  page.on('requestfailed',r=>errors.push(r.url()))
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
  await page.setViewportSize({width:1180,height:736})
// Capture the final vertex heights in the browser, including the actual wheel lanes.
  await page.route('**/src/snow/winter.js',route=>route.fulfill({contentType:'text/javascript',
    body:fs.readFileSync('src/snow/winter.js','utf8').replace('antialias:true','antialias:true,preserveDrawingBuffer:true').replace('  const look=', '  window.winterQA={field,t,caps,renderer,camera}; const look=')}))
  await page.goto(origin+'/snow.html')
  await page.waitForFunction(()=>document.querySelector('canvas[data-ready]')||document.querySelector('#load').textContent.includes('失敗'),null,{timeout:60000})
  assert.ok(await page.locator('canvas[data-ready]').count(),await page.locator('#load').textContent())
  const hashes=[],checks=[]
  const pause=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))))
  async function shoot(name){
    await pause()
    if(dest){
      const pose=await page.evaluate(()=>{
        const {camera,renderer}=window.winterQA
        return {xyz:camera.position.toArray(),orientation:camera.quaternion.toArray(),verticalFOV:camera.fov,triangles:renderer.info.render.triangles}
      })
      assert.ok(pose.xyz.every(x=>Number.isFinite(x)&&Math.abs(x)<500),name+' camera')
      fs.writeFileSync(dest+'/'+name+'.json',JSON.stringify(pose))
    }
    const buf=await page.screenshot({type:'jpeg',quality:91})
    if(dest)fs.writeFileSync(dest+'/'+name+'.jpg',buf)
    hashes.push(buf.length)
  }
  const range=(id,value)=>page.locator('#'+id).evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input'))},value)
  await shoot('start')
  await page.evaluate(()=>{
    const {field,t}=window.winterQA
    // Check roads far beyond the original winter cut and both sides of a tile seam.
    for(const [x,z] of [[-2203,19.4],[.2,997],[600.2,1],[-99.8,-319.8]]){
      if(t.kind[t.index(x,z)]!==1||!Number.isFinite(field.at(x,z)))throw Error('Missing road '+[x,z])
    }
    const x=t.x+Math.round((-236-t.x)/40)*40
    const left=field.tileAt(x-1,-91),right=field.tileAt(x+1,-91)
    for(let z=-110;z<=-82;z+=.2){
      if(Math.abs(left.at(x,z)-right.at(x,z))>.001)throw Error('Snow seam '+[x,z])
    }
  })
  await page.addStyleTag({content:'#show{display:none!important}'})
  await range('rate',0)
  for(const [id,name] of ['fresh','tracks','plowed','hauled','ice','rotary'].entries()){
    await page.click('[data-mode="'+id+'"]')
    await page.keyboard.press('h')
    await shoot(name)
    const result=await page.evaluate(()=>{
      const {field,caps}=window.winterQA

      let shoulders=0,shoulderDepth=0,lanes=0,depthIn=0,depthOut=0,borders=0
      let road=0,num=0,hi=0,lo=Infinity
      let chunks=0
      for(const tile of field.tiles.values()){
        const t=tile.local
        chunks+=tile.clods.count
        const {position:a,wheel}=tile.geometry.attributes
        for(let i=0;i<a.count;i++){
        const depth=a.getY(i)-t.heights[i]
        if(!Number.isFinite(depth))throw Error('invalid depth')
        if(t.kind[i]===1){
          road+=depth;num++
          if(wheel.getZ(i)>.95){
            const offset=wheel.getY(i)
            if(Math.abs(offset)<.08){depthIn+=depth;lanes++}
            if(Math.abs(Math.abs(offset)-.34)<.045){shoulderDepth+=depth;shoulders++}
            if(offset<-.54){depthOut+=depth;borders++}
          }
        }
        lo=Math.min(lo,depth);hi=Math.max(hi,depth)
      }
      }
      return {ridge:shoulderDepth/shoulders-depthOut/borders,groove:depthOut/borders-depthIn/lanes,road:road/num,lo,hi,chunks,roof:caps.visible}
    })
    assert.ok(result.lo>=-1e-5&&result.roof)
    checks.push(result)

    await page.keyboard.press('h')
  }
  const [fresh,ruts,bank,haul,frozen,rotary]=checks
  assert.ok(rotary.hi>haul.hi&&rotary.hi<bank.hi&&rotary.chunks>0)
  assert.ok(ruts.groove>.01&&ruts.groove<.07)
  assert.ok(frozen.road<haul.road&&frozen.chunks>0)
  assert.ok(fresh.road>ruts.road&&bank.hi>haul.hi&&bank.hi>fresh.hi&&haul.road<bank.road)
  assert.ok(!fresh.chunks&&!ruts.chunks&&bank.chunks>0&&haul.chunks>0)
  for(const result of [ruts,bank,haul,rotary]){
    assert.ok(result.ridge>.004&&result.groove>.01,JSON.stringify(result))
  }
  console.log('ridge cm',Math.round(ruts.ridge*1000)/10)
  console.log('rut depth cm',Math.round(ruts.groove*1000)/10)
  console.log('peak cm',checks.map(q=>Math.round(q.hi*100)))
  await page.click('[data-mode="2"]')
  await page.evaluate(()=>{
    const {t,field}=window.winterQA
    for(const [x,z] of [[0,0],[-3,-24],[0,27],[-30,-2],[26,0],[-120.6,-17],[-229,-91]]){
      const i=t.index(x,z)
      if(t.kind[i]!==1||field.at(x,z)-t.height(i)>.4)
        throw Error('Road missing or blocked '+[x,z])
    }
  })
  for(const view of ['junction','side','home','bank','sky','surface']){
    await page.click('[data-view="'+view+'"]')
    await page.keyboard.press('h')
    await shoot(view)
    await page.keyboard.press('h')
  }
  await page.click('[data-mode="1"]')
  await page.keyboard.press('h')
  await shoot('rut-close')
  await page.keyboard.press('h')
  await page.click('[data-mode="4"]')
  await page.keyboard.press('h')
  await shoot('ice-close')
  await page.keyboard.press('h')
  await page.click('[data-mode="2"]')
  await page.click('[data-view="street"]')
  await range('depth',0);await shoot('bare')
  assert.ok(await page.evaluate(()=>{
    const {field,caps,t}=window.winterQA
    return !caps.visible&&[...field.tiles.values()].every(tile=>!tile.clods.count&&tile.local.heights.every((h,i)=>tile.geometry.attributes.position.getY(i)===h))
  }))
  await range('rate',98);await page.check('#grow');await page.selectOption('#weather','gray')
  await page.keyboard.down('w');await page.waitForTimeout(1500);await page.keyboard.up('w')
  await shoot('storm')
  await page.waitForFunction(()=>parseFloat(document.querySelector('#extra').textContent.slice(1))>0)
  await page.click('#reset')
  await page.selectOption('#weather','sunset')
  await range('depth',100);await shoot('evening')
  await page.setViewportSize({width:390,height:720})
  await page.click('#toggle')
  await shoot('mobile')
  await page.click('#toggle')
  await page.click('#reset')
  assert.equal(await page.inputValue('#depth'),'45')
  assert.equal(await page.isChecked('#grow'),false)
  assert(new Set(hashes.slice(1,7)).size===6&&Math.min(...hashes)>12000)
  assert.deepEqual(errors,[])
  console.log('snow views',hashes.length)
})