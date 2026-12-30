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
      const body=fs.readFileSync(file,'utf8').replace("  await loadingStage('drains')","  window.busPlacement=items.filter(i=>i.kind==='busStop').map(i=>({y:i.groundY,mesh:surfaces.walk.at(...local([i.lon,i.lat])),issues:issues.filter(e=>e.id===i.id)}))\n  await loadingStage('drains')")+`
  window.roadCheck = {
    face(id,side){
      const stop=equipment.getObjectByName(id)
      const label=stop.getObjectByName('bus-stop-name')
      const center=stop.localToWorld(new T.Vector3(0,1.055,0))
      camera.position.copy(stop.localToWorld(new T.Vector3(0,1.16,side*3.8)))
      camera.lookAt(center)
      camera.updateMatrixWorld()
      renderer.render(scene,camera)
      return {image:renderer.domElement.toDataURL('image/jpeg',.96),y:stop.position.y,opposed:stop.getObjectsByProperty('name','bus-stop-name').every(m=>Math.sign(m.position.z)===Math.sign(Math.cos(m.rotation.y))),canvas:label.material.map.image.width}
    },
    select, floor,
    view(values) { views.push(values); select(views.length - 1) },
    state() {
      return {
        connections:[data.connections.owned.size,data.connections.arms.size,data.connections.cuts.size],
        old:[!!data.eastArterial,!!data.westArterial,!!data.northExtension],
        override:area.signalOverrides.size, regenerated:rebuildVersion, current:model.uuid,
        signCount:equipment.children.filter(m=>m.userData.kind==='sign').length,
        busStops:area.items.filter(o=>o.kind==='busStop').map(({id,stopName,stopNameRoman})=>({id,stopName,stopNameRoman,labels:equipment.getObjectByName(id)?.getObjectsByProperty('name','bus-stop-name').length??0})),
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
  const shot=async name=>{if(process.env.SHOTS&&(!process.env.BUS_ONLY||name.startsWith('bus-')))await page.screenshot({path:path.join(process.env.SHOTS,name+'.jpg'),quality:88})}
  page.setDefaultTimeout(60000)
  await page.goto(base+'editor.html')
  metrics.editorState=await page.locator('#state').innerText()
  await shot('editor')
  await page.waitForSelector('#list button')
  await page.waitForFunction(()=>document.querySelector('#state').textContent.includes('自動保存'))
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(()=>document.querySelector('#state').textContent!=='地区を読み込み中')
  await page.waitForTimeout(1600)
  const count=()=>page.locator('#count').innerText().then(Number),n=await count()
  generated.editorFacilities=n
  if(!process.env.BUS_ONLY){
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
  await page.locator('#map').dblclick()
  await page.waitForTimeout(650)
  await page.locator('#addKind').selectOption('cover')
  await page.locator('#add').click()
  await page.locator('.leaflet-container').first().dblclick()
  await page.waitForTimeout(650)
  const node=await page.locator('.node').first().boundingBox()
  await page.mouse.click(node.x+7,node.y+7)
  metrics.addedPosition={bounds:node,state:await page.locator('#state').innerText()}
  if(await count()===n){
    const road=page.locator('path.leaflet-interactive').first()
    await road.dispatchEvent('click')
  }
  assert.equal(await count(),n+1)
  await page.locator('#inspector select').nth(1).selectOption('確認済み')
  await page.locator('summary').filter({hasText:'入出力'}).click()
  await page.locator('#reload').click()
  assert.equal(await count(),n+1)
  await page.locator('#search').fill('確認済み')
  assert.equal(await count(),1)
  await page.locator('#search').fill('')
  await page.reload()
  await page.waitForFunction(expected=>Number(document.querySelector('#count').innerText)===expected,n+1)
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
  await page.locator('summary').filter({hasText:'入出力'}).click()
  const down=page.waitForEvent('download')
  await page.locator('#geojson').click()
  const saved=await down
  await page.locator('#file').setInputFiles(await saved.path())
  await page.waitForTimeout(180)
  assert.equal(await page.locator('#state').innerText(),'保存済み')
  assert.equal(await count(),n)

  // Add a named bus stop through the existing map editor, then verify
  // the saved fields and the two readable name planes in the 3D viewer.
  }
  await page.locator('#list button').filter({hasText:'電柱'}).first().click()
  await page.locator('#addKind').selectOption('busStop')
  await page.locator('#add').click()
  await page.locator('.pin.chosen').click()
  assert.equal(await count(),n+1)
  await page.getByLabel('停留所名（日本語）').fill('拓北7条2丁目')
  await page.getByLabel('停留所名（日本語）').press('Tab')
  await page.getByLabel('ローマ字表記（空欄可）').fill('Takuhoku 7 jo 2 chome')
  await page.getByLabel('ローマ字表記（空欄可）').press('Tab')
  await page.locator('#preview img[src]').waitFor()
  const lat=page.getByLabel('緯度',{exact:true})
  const moved=(Number(await lat.inputValue())+.000069).toFixed(7)
  await lat.fill(moved)
  await lat.press('Tab')
  const lon=page.getByLabel('経度',{exact:true})
  await lon.fill((Number(await lon.inputValue())+.00018).toFixed(7))
  await lon.press('Tab')
  const angle=page.getByLabel('方位角 °')
  await angle.fill('95')
  await angle.press('Tab')
  await page.getByText('削除',{exact:true}).click()
  assert.equal(await count(),n)
  await page.locator('#undo').click()
  assert.equal(await count(),n+1)
  await page.locator('#redo').click()
  assert.equal(await count(),n)
  await page.locator('#undo').click()
  await page.locator('#search').fill('Takuhoku 7 jo')
  await page.locator('#list button').filter({hasText:'バス停'}).first().click()
  await page.locator('#preview img[src]').waitFor()
  await shot('bus-stop')
  await page.locator('#search').fill('')
  if(!await page.locator('#json').isVisible())await page.locator('summary').filter({hasText:'入出力'}).click()
  const jsonFile=page.waitForEvent('download')
  await page.locator('#json').click()
  const patch=JSON.parse(fs.readFileSync(await (await jsonFile).path(),'utf8'))
  assert.ok(JSON.stringify(patch).includes('Takuhoku 7 jo 2 chome'))
  const file=page.waitForEvent('download')
  await page.locator('#geojson').click()
  const geo=await file
  await page.getByText('削除',{exact:true}).click()
  assert.equal(await count(),n)
  await page.locator('#file').setInputFiles({name:'bus.geojson',mimeType:'application/geo+json',buffer:fs.readFileSync(await geo.path())})
  await page.waitForFunction(expected=>Number(document.querySelector('#count').innerText)===expected,n+1)
  await page.reload()
  await page.waitForFunction(expected=>Number(document.querySelector('#count').innerText)===expected,n+1)
  await page.locator('#search').fill('Takuhoku 7 jo')
  assert.equal(await count(),1)
  await page.locator('#list button').first().click()
  assert.equal(await page.getByLabel('停留所名（日本語）').inputValue(),'拓北7条2丁目')
  assert.equal(await page.getByLabel('ローマ字表記（空欄可）').inputValue(),'Takuhoku 7 jo 2 chome')
  await page.locator('#search').fill('')

  if(!process.env.BUS_ONLY){
  await page.locator('#list button').filter({hasText:'車両信号'}).first().click()
  const modelChoice = page.locator('#inspector select').first()
  await modelChoice.selectOption('koito-flat')
  assert.equal(await modelChoice.inputValue(),'koito-flat')
  await modelChoice.selectOption('vta')
  assert.equal(await modelChoice.inputValue(),'vta')
  await page.locator('#preview img[src]').waitFor()
  await shot('edited')
  }
  await page.locator('#open3').click()
  await page.waitForSelector('#loading[hidden], .loading-error',{state:'attached',timeout:320000})
  metrics.loadingNote=await page.locator('#loading-note').textContent()
  assert.equal(await page.locator('.loading-error').count(),0)
  page.setDefaultTimeout(60000)
  const info=await page.evaluate(()=>roadCheck.state())
  generated.signs=info.signCount
  metrics.initialState=info
  if(!process.env.BUS_ONLY)assert.deepEqual(info.connections,[6,1,3])
  assert.ok(info.old.every(Boolean)&&info.meadow)
  if(!process.env.BUS_ONLY)assert.ok(info.signCount>0)
  assert.equal(info.busStops.length,1)
  assert.equal(info.busStops[0].stopName,'拓北7条2丁目')
  assert.equal(info.busStops[0].stopNameRoman,'Takuhoku 7 jo 2 chome')
  assert.equal(info.busStops[0].labels,2)
  const pose=await page.evaluate(()=>new URLSearchParams(location.search).get("focus")===roadCheck.state().busStops[0].id)
  assert.ok(pose)
  await shot('bus-world')
  const [baseCheck]=await page.evaluate(()=>window.busPlacement)
  metrics.stopBase=baseCheck
  generated.busStops=info.busStops.length
  for(const side of [1,-1]){
    const check=await page.evaluate(([id,side])=>roadCheck.face(id,side),[info.busStops[0].id,side])
    assert.ok(check.opposed&&check.canvas>0)
    assert.equal(check.y,baseCheck.y)
    if(process.env.SHOTS)fs.writeFileSync(path.join(process.env.SHOTS,side===1?'bus-front.jpg':'bus-back.jpg'),Buffer.from(check.image.split(',')[1],'base64'))
  }
  assert.ok(baseCheck.mesh>0)
  assert.equal(baseCheck.y,baseCheck.mesh)
  assert.deepEqual(baseCheck.issues,[])
  if(process.env.BUS_ONLY){ assert.deepEqual(errors,[]);return }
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
