const {runReport}=require('./report.cjs')

runReport('browser', async ({generated, metrics, add})=>{
  const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict')
  const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
  const root=path.resolve(__dirname,'../..')
  const base='http://127.0.0.1:21307/'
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
    select, floor,
    view(values) { views.push(values); select(views.length - 1) },
    state() {
      return {
        connections:[data.connections.owned.size,data.connections.arms.size,data.connections.cuts.size],
        old:[!!data.eastArterial,!!data.westArterial,!!data.northExtension],
        override:area.signalOverrides.size, regenerated:rebuildVersion, current:model.uuid,
        signCount:equipment.children.filter(m=>m.userData.kind==='sign').length,
        signalIds:equipment.children.filter(m=>m.userData.kind==='signal').map(m=>m.name),
        meadow:!!model.getObjectByName('meadow'),
        edited:area.items.filter(o=>o.modelId==='vta').map(o=>o.id)
      }
    },
    walkSeam(){
      const route=new WalkingMotion(()=>1)
      const bounds={minX:-500,maxX:500,minZ:-500,maxZ:500}
      route.reset(-106,-3,floor)
      let lo=Infinity,hi=-Infinity
      for(let i=0;i<100;i++){
        route.update(.025,-10,0,false,floor,bounds)
        lo=Math.min(lo,route.y);hi=Math.max(hi,route.y)
      }
      return {x:route.x,lo,hi}
    }
  }
  `+'\nwindow.measure=()=>{const t=performance.now();data.display.ao=false;for(let i=0;i<5;i++){dirty=true;renderFrame(t+16*i)};renderer.getContext().finish();data.display.ao=true;return {ms:(performance.now()-t)/5,calls:renderer.info.render.calls,triangles:renderer.info.render.triangles}}'
      return route.fulfill({body,contentType:'text/javascript'})
    }
    await route.fulfill({path:file})
  })
  const shot=async name=>{if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'.jpg'),quality:88})}
  page.setDefaultTimeout(12000)
  await page.goto(base+'editor.html')
  metrics.editorState=await page.locator('#state').innerText()
  await shot('editor')
  await page.waitForSelector('#list button')
  const count=()=>page.locator('#list button').count(),n=await count()
  generated.editorFacilities=n
  await page.locator('#list button').filter({hasText:'車両信号'}).first().click()
  await page.waitForSelector('#preview img[src]')
  await shot('signal')
  await page.getByText('複製',{exact:true}).click()
  assert.equal(await count(),n+1)
  await page.locator('#undo').click()
  assert.equal(await count(),n)
  await page.locator('#redo').click()
  assert.equal(await count(),n+1)
  await page.getByText('削除',{exact:true}).click()
  assert.equal(await count(),n)
  await page.locator('#fit').click()
  await page.waitForTimeout(650)
  await page.locator('#addKind').selectOption('cover')
  await page.locator('#add').click()
  const node=await page.locator('.node').nth(6).boundingBox()
  await page.mouse.click(node.x+7,node.y+7)
  metrics.addedPosition={bounds:node,state:await page.locator('#state').innerText()}
  if(await count()===n){
    const road=page.locator('path.leaflet-interactive').first()
    await road.dispatchEvent('click')
  }
  assert.equal(await count(),n+1)
  await page.locator('#inspector select').nth(1).selectOption('確認済み')
  await page.locator('summary').click()
  await page.locator('#reload').click()
  assert.equal(await count(),n+1)
  await page.locator('#search').fill('確認済み')
  assert.equal(await count(),1)
  await page.locator('#search').fill('')
  await page.reload()
  await page.waitForSelector('#list button')
  assert.equal(await count(),n+1)
  await page.locator('#search').fill('確認済み')
  assert.equal(await count(),1)
  await page.locator('#list button').first().click()
  await page.getByText('削除',{exact:true}).click()
  await page.locator('#search').fill('')
  assert.equal(await count(),n)
  await page.locator('#fit').click()
  await page.locator('#border').click()
  assert.ok(await page.locator('.vertex').count()>3)
  await page.keyboard.press('Escape')
  await page.locator('path.leaflet-interactive').first().dispatchEvent('click',{clientX:372,clientY:310})
  await page.getByLabel('車道幅 m').fill('9.75')
  await page.getByLabel('車道幅 m').press('Tab')
  await page.locator('#undo').click()
  await page.locator('summary').click()
  const down=page.waitForEvent('download')
  await page.locator('#geojson').click()
  const saved=await down
  await page.locator('#file').setInputFiles(await saved.path())
  await page.waitForTimeout(180)
  assert.equal(await page.locator('#state').innerText(),'保存済み')
  assert.equal(await count(),n)

  await page.locator('#list button').filter({hasText:'車両信号'}).first().click()
  const modelChoice = page.locator('#inspector select').first()
  await modelChoice.selectOption('koito-flat')
  assert.equal(await modelChoice.inputValue(),'koito-flat')
  await modelChoice.selectOption('vta')
  assert.equal(await modelChoice.inputValue(),'vta')
  await page.locator('#preview img[src]').waitFor()
  await shot('edited')
  await page.locator('#open3').click()
  await page.waitForSelector('#loading[hidden], .loading-error',{state:'attached',timeout:90000})
  metrics.loadingNote=await page.locator('#loading-note').textContent()
  assert.equal(await page.locator('.loading-error').count(),0)
  page.setDefaultTimeout(60000)
  const info=await page.evaluate(()=>roadCheck.state())
  generated.signs=info.signCount
  metrics.initialState=info
  assert.deepEqual(info.connections,[6,1,3])
  assert.ok(info.old.every(Boolean)&&info.meadow)
  assert.equal(info.signCount,9)
  assert.equal(info.override,1)
  assert.equal(info.edited.length,1)
  assert.deepEqual(info.signalIds,info.edited)
  const route=await page.evaluate(()=>roadCheck.walkSeam())
  metrics.walk=route
  assert.ok(route.x<-130 && route.lo>=0 && route.hi<.15)
  async function view(name,values){
    await page.evaluate(v=>Array.isArray(v)?roadCheck.view(v):roadCheck.select(v),values)
    await page.waitForTimeout(850)
    await shot(name)
  }
  await view('district',13)
  metrics.frames=await page.evaluate(()=>window.measure())
  await view('junction',[0,.1,0,36,37,65])
  await view('legacy',0)
  metrics.junctionFrames=await page.evaluate(()=>window.measure())
  await view('top',14)
  await view('ground',[-117,1.3,-2.9,90,1,8])
  await view('curb',[-125,.1,-7.6,-66,19,5.5])
  await page.locator('#open').click()
  await page.locator('input[name="bevel"]').evaluate(i=>{i.value='0.01';i.dispatchEvent(new Event('input'))})
  await page.waitForFunction(id=>roadCheck.state().current!==id,info.current)
  assert.ok((await page.evaluate(()=>roadCheck.state())).meadow)
  await page.locator('#close').click()
  await view('lamp',5)
  await view('north',10)
  metrics.regeneratedState=await page.evaluate(()=>roadCheck.state())
  assert.deepEqual(errors,[])
  }finally{await browser.close()}
})
