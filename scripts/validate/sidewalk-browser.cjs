const {runReport}=require('./report.cjs')

runReport('sidewalk-browser', async ({generated, add})=>{
  const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict')
  const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
  const root=path.resolve(__dirname,'../..')
  const base='http://127.0.0.1:21307/'
  const {legacyPoleIssue,placePole}=await import('../../src/generators/placement.js')
  const {vergeContinuation}=await import('../../barato-fukui-fixtures.js')
  const layout={
    missing:[[10,20]],
    sign:1,
    axis:{frame:()=>({tangent:[1,0]})},
    edges:s=>[[s,0],[s,6],[s,-2],[s,8]],
  }
  const ground={
    road:{at:(_,z)=>z>=0&&z<=6?0:undefined,nearby:()=>[]},
    walk:{at:(x,z)=>x>=20&&z>=-2&&z<=0?.17:undefined},
    paint:{at:()=>undefined,nearby:()=>[]},
  }
  const side='west'
  const setback=vergeContinuation[side].vergeSetback
  // At station 25 the sidewalk exists, but this pole is outside of it.
  const outsideWalk=[25,-2-setback*4]
  assert.equal(placePole(outsideWalk,.2,ground,{toward:[0,1]}),undefined)
  assert.equal(legacyPoleIssue(outsideWalk,ground,{layout,side,station:25}),'pole-outside-walk')
  assert.equal(legacyPoleIssue([25,-2-setback],ground,{layout,side,station:25}),'pole-outside-walk')
  assert.equal(legacyPoleIssue([15,-2-setback*2],ground,{layout,side,station:15}),'pole-outside-walk')
  assert.equal(legacyPoleIssue([15,-2-setback],ground,{layout,side,station:15}),undefined)
  assert.equal(legacyPoleIssue([15,1],ground,{layout,side,station:15}),'pole-on-road')

  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
  const errors=[]
  try{
  const page=await browser.newPage({viewport:{width:1380,height:820}})
  page.on('pageerror',e=>{errors.push(e.message);add('error','page-error',{message:e.message,stack:e.stack})})
  page.on('console',m=>{if(m.type()==='error')add('warning','browser-console',{message:m.text()})})
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url())
    if(u.origin!==new URL(base).origin)return route.abort()
    const file=path.resolve(root,decodeURIComponent(u.pathname.slice(1))||'index.html')
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){add('warning','missing-resource',{file});return route.abort()}
    if(file.endsWith(path.sep+'main.js')){
      const body=fs.readFileSync(file,'utf8')+`
  window.roadCheck = {
    select,
    view(values) { views.push(values); select(views.length - 1) },
    inspect(){
      return {
        issues:model.userData.placementIssues,
        meadow:!!model.getObjectByName('meadow'),
        sidewalk:!!model.getObjectByName('district-roads')?.getObjectByName('walk')&&!model.getObjectByName('survey-walk'),
        buildings:!!buildings,
        lamps:equipment.getObjectsByProperty('isSpotLight',true).map(l=>l.intensity),
        manualWalkCount:area.fgd?.manualWalk.length??0,
        modelId:model.uuid
      }
    },
    daylight(altitude) {
      data.street.operation=0;
      updateLights(altitude);
    }
  }
  `

      return route.fulfill({body,contentType:'text/javascript'})
    }
    await route.fulfill({path:file})
  })

  await page.goto(base+'scraping/viewer_boundary.html')
  await page.waitForFunction(()=>document.querySelector('#fileName').textContent.includes('自動読込済'))
  const map=page.locator('canvas')
  await page.locator('[data-mode=curb]').click()
  await map.click({position:{x:180,y:150}})
  await map.click({position:{x:205,y:160}})
  await page.click('#finishLineBtn')
  assert.match(await page.locator('#fileName').textContent(),/補正保存済み/)
  await page.reload()
  await page.waitForFunction(()=>document.querySelector('#fileName').textContent.includes('自動読込済'))
  const saved=await page.evaluate(async()=>{
    const {loadWalkEdits}=await import('/src/walk-edits.js')
    return loadWalkEdits('01102160702').length
  })
  assert.equal(saved,1)
  await page.goto(base+'index.html')
  await page.waitForFunction(()=>!!window.roadCheck,null,{timeout:120000})
  assert.equal(await page.evaluate(()=>roadCheck.inspect().manualWalkCount),1)
  await page.evaluate(()=>localStorage.removeItem('roadmodule:walk-boundaries:01102160702'))
  await page.goto(base+'index.html')
  await page.waitForFunction(()=>!!window.roadCheck,null,{timeout:120000})
  await page.waitForSelector('#loading[hidden]',{state:'attached',timeout:120000})
  const current=await page.evaluate(()=>roadCheck.inspect())
  assert.ok(current.meadow&&current.sidewalk&&current.buildings,JSON.stringify(current))
  assert.ok(current.lamps.length)
  await page.evaluate(()=>roadCheck.daylight(-.2))
  assert.ok((await page.evaluate(()=>roadCheck.inspect())).lamps.every(n=>n>0))
  await page.evaluate(()=>roadCheck.daylight(.5))
  assert.ok((await page.evaluate(()=>roadCheck.inspect())).lamps.every(n=>n===0))
  const legacy=current.issues.filter(o=>o.id?.startsWith('legacy-pole'))
  assert.equal(legacy.filter(o=>o.code==='pole-on-road').length,0)
  Object.assign(generated, { editedBoundaries: saved, poleLights: current.lamps.length })
  for(const issue of current.issues) add('warning',issue.code,issue)
  for(const [name,view] of [['overview',14],['driver',[-130,1.25,-3.0,90,0,8]]]){
    await page.evaluate(v=>Array.isArray(v)?roadCheck.view(v):roadCheck.select(v),view)
    await page.waitForTimeout(850)
    if(process.env.SHOTS) await page.screenshot({path:path.join(process.env.SHOTS,'sidewalk-'+name+'.jpg'),quality:90})
  }
  await page.locator('#open').click()
  await page.locator('input[name="bevel"]').evaluate(i=>{i.value='0.01';i.dispatchEvent(new Event('input'))})
  await page.waitForFunction(id=>roadCheck.inspect().modelId!==id,current.modelId,{timeout:120000})
  assert.ok((await page.evaluate(()=>roadCheck.inspect())).meadow)
  assert.deepEqual(errors,[])

  }finally{await browser.close()}
})
