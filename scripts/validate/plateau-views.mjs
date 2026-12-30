import fs from 'node:fs'
import {browserTask,origin} from '../library/browser.mjs'
const version=process.argv[2]??'after'
const fixtures=JSON.parse(fs.readFileSync('scripts/validate/issue-cases.json'))
const reports=new Map(fixtures.map(l=>[l.id,l]))
if(!/^[a-zA-Z0-9_-]+$/.test(version))throw Error('Invalid version')
const dir='docs/district/plateau/'+version
if(version==='before'&&fs.existsSync(dir+'/north.jpg'))throw Error('Preserved baseline. Choose a new label.')
fs.mkdirSync(dir,{recursive:true})
for(const name of (fs.existsSync('log')?fs.readdirSync('log'):[]).filter(n=>/^sapporocity-issues?-.*\.json$/.test(n))){
  for(const l of [JSON.parse(fs.readFileSync('log/'+name))].flat())reports.set(l.id,l)
}
const logs=[...reports.values()].sort((a,b)=>a.capturedAt.localeCompare(b.capturedAt))
if(logs.some(l=>!/^sapporocity-issue-[a-zA-Z0-9-]+$/.test(l.id)))throw Error('Invalid issue ID')
if(!logs.length)throw Error('Missing issue logs')
await browserTask(async page=>{
  page.setDefaultTimeout(300000)
  await page.setViewportSize({width:960,height:410})
  await page.route('**/main.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('main.js','utf8')+
    '\nwindow.probe={T,model,renderer,scene,camera,sky,data,world,housing,buildings,redraw(){dirty=true;renderFrame(performance.now())}};'}))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.probe||document.querySelector('.loading-error'))
  await page.evaluate(async()=>{
    if(!window.probe)throw Error(document.querySelector('#loading').innerText)
    const {renderer,model}=window.probe
    renderer.setAnimationLoop(null)
    await model.userData.rail?.ready
    await document.fonts.ready
  })
  const checks=await page.evaluate(async()=>{
    const {model,world}=window.probe
    const {auditBlocks}=await import('/scripts/validate/plateau-audit.mjs')
    const stats=auditBlocks(model,world)
    const {housing,buildings}=window.probe
    const homes=buildings.userData.bases
    if(homes.length!==housing.houses.length||new Set(homes.map(b=>b.id)).size!==homes.length)throw Error('House count mismatch')
    const {surface}=await import('/src/generators/ground.js')
    const streets=surface(model,n=>/(^|-)(road|walk|joint)$/.test(n))
    const extras=[]
    for(const h of housing.houses.filter(h=>h.supplement)){
      const {shape,height,y}=homes.find(home=>home.id===h.id)
      if(!Number.isFinite(y)||height!==h.height)throw Error(h.id+' height')
      for(let i=0;i<shape.length;i++){
        const [x,z]=shape[i], [u,v]=shape[(i+1)%shape.length]
        const n=Math.ceil(Math.hypot(x-u,z-v)/.02)
        for(let j=0;j<n;j++)if(streets.at(x+(u-x)*j/n,z+(v-z)*j/n)!=null)throw Error(h.id+' pavement intrusion')
      }
      const [x,z]=shape.reduce((a,p)=>a.map((v,j)=>v+p[j]/shape.length),[0,0])
      extras.push(['supplement-'+h.id,[x+23,y+21,z+11],[x,y+height/2,z]])
    }
    return {...stats,homes:homes.length,extras}
  })
  fs.writeFileSync(dir+'/audit.json',JSON.stringify(checks,null,2))
  console.log({...checks,extras:checks.extras.length})
  if(version!=='before'&&!checks.plateau)throw Error('No PLATEAU data loaded')
  for(const l of logs){
    if(!l.id.endsWith('89eedef6'))continue
    const [w,h]=l.camera.viewport
    await page.setViewportSize({width:960,height:Math.round(h*960/w)})
    const jpg=await page.evaluate(l=>{
      const {renderer,camera,sky,data,redraw}=window.probe
      Object.assign(data.clock,l.clock,{paused:true,live:false})
      Object.assign(data.weather,l.weather)
      Object.assign(data.display,l.display)
      sky.setTime()
      sky.update(0,true)
      camera.position.copy(l.camera.position)
      camera.quaternion.fromArray(l.camera.quaternion)
      camera.fov=l.camera.fovDeg
      camera.projectionMatrix.fromArray(l.camera.projectionMatrix)
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      camera.updateMatrixWorld()
      renderer.shadowMap.needsUpdate=true
      redraw()
      if(!renderer.info.render.triangles)throw Error('empty')
      return renderer.domElement.toDataURL('image/jpeg',.94).split(',')[1]
    },l)
    fs.writeFileSync(dir+'/'+l.id+'.jpg',Buffer.from(jpg,'base64'))
  }
  for(const [id,eye,aim] of [
    ...checks.extras,
    ['frontage',[-3,25,-242],[-5,0,-249]],
    ['north',[-170,65,-320],[-100,2,-170]],
    ['homes',[-242,45,-28],[-165,1,-90]],
    ['street',[-119.8,1.65,-69],[-185,2,-69]],
    ['south',[-184,60,255],[-65,1,175]]
  ]){
    const img=await page.evaluate(({eye,aim})=>{
      const {camera,redraw,renderer}=window.probe
      camera.position.fromArray(eye)
      camera.lookAt(...aim)
      camera.fov=57
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      renderer.shadowMap.needsUpdate=true
      redraw()
      return renderer.domElement.toDataURL('image/jpeg',.94).split(',')[1]
    },{eye,aim})
    fs.writeFileSync(dir+'/'+id+'.jpg',Buffer.from(img,'base64'))
  }
  console.log({views:6+checks.extras.length})
})
