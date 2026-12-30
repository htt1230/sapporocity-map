import {browserTask,origin} from '../library/browser.mjs'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
await browserTask(async page=>{
  const dir=origin+'/samples/housing/'
  const shot=async name=>page.screenshot({path:path.join(os.tmpdir(),'library-'+name+'.jpg'),quality:85})
  const files=[]
  page.on('request',req=>files.push(req.url()))
  page.on('pageerror',err=>console.error((err.stack??err.message).slice(0,450)))
  await page.goto(dir+'index.html')
  await page.waitForSelector('.card')
  const count=()=>page.locator('.card').count()
  const catalog=JSON.parse(fs.readFileSync('samples/housing/catalog.json'))
  const total=catalog.length
  assert.equal(await count(),total)
  await page.waitForFunction(()=>[...document.querySelectorAll('img')].slice(0,4).every(i=>i.naturalWidth>0))
  await shot('list')
  assert.ok(!files.some(f=>/\.glb|three\.module|data\/\d+\.json/.test(f)))
  for(const key of ['roof','finish','paint','floors','status']){
    await page.selectOption('[name='+key+']',{index:1})
    assert.ok(await count()>0)
    await page.click('button[type=reset]')
    await page.waitForFunction(n=>document.querySelectorAll('.card').length===n,total)
  }
  await page.fill('[name=q]','家屋132')
  assert.equal(await count(),1)
  await page.click('button[type=reset]')
  await page.locator('.card').first().click()
  await page.waitForSelector('canvas[data-ready]')
  await shot('detail')
  const snaps=new Set()
  for(let i=0;i<6;i++){
    await page.click('[data-angle="'+i+'"]')
    await page.waitForTimeout(200)
    snaps.add((await page.locator('canvas').screenshot()).toString('base64'))
  }
  assert.equal(snaps.size,6)
  await page.locator('summary').click()
  await page.check('#solid')
  await page.uncheck('#solid')
  await page.locator('summary').click()
  await page.check('#wire')
  await page.click('#plus')
  await page.click('#minus')
  await page.fill('#date','2026-12-15')
  await page.fill('#time','19:10')
  await page.selectOption('#preset','3')
  await page.uncheck('#wire')
  await page.click('#fit')
  await shot('night')
  await page.locator('[data-view]').first().click()
  // A test thumbnail only checks the local image channel. No real photo is uploaded.
  await page.setInputFiles('#file','samples/housing/thumb/001.png')
  await page.waitForFunction(()=>document.querySelector('#photo').naturalWidth>0)
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('a.primary')])
  assert.equal(download.suggestedFilename(),'house-001.glb')
  await page.setViewportSize({width:390,height:844})
  await page.goto(dir+'132.html')
  await page.waitForSelector('canvas[data-ready]')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await shot('mobile')
  // Decode embedded textures as well as geometry, one GLB at a time.
  const decoded=await page.evaluate(async numbers=>{
    const {GLTFLoader}=await import('/assets/models/vendor/GLTFLoader.js')
    const loader=new GLTFLoader()
    let ok=0
    for(const no of numbers){
      const gltf=await loader.loadAsync('glb/'+no+'.glb')
      let meshes=0
      const images=new Set()
      gltf.scene.traverse(m=>{
        if(!m.isMesh)return
        meshes++
        for(const t of Object.values(m.material))if(t?.isTexture){
          if(!t.image.width)throw Error('Empty embedded image')
          images.add(t.image)
          t.dispose()
        }
        m.material.dispose()
        m.geometry.dispose()
      })
      for(const image of images)image.close?.()
      if(meshes)ok++
    }
    return ok
  },catalog.map(r=>r.no))
  assert.equal(decoded,total)
  console.log(JSON.stringify({decoded,cards:total,filters:5,views:snaps.size,download:true,comparisonInput:true,mobile:true}))
})
