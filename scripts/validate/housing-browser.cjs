const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict')
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
const root=process.cwd(), base='http://127.0.0.1:21307/'
;(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
try {
 const output=process.env.SHOTS||require('node:os').tmpdir()
 fs.mkdirSync(output,{recursive:true})
 const page=await browser.newPage({viewport:{width:1180,height:676}})
 page.setDefaultTimeout(480000)
 const errors=[]
 page.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,300))})
 page.on('console',m=>{if(m.type()==='error'){errors.push(m.text().slice(-440));console.log(m.text().slice(-440))}})
 await page.route('**/*',async route=>{
   const u=new URL(route.request().url())
   const file=path.resolve(root,decodeURIComponent(u.pathname.slice(1))||'index.html')
   if(u.origin!==new URL(base).origin || !file.startsWith(root+path.sep)||!fs.existsSync(file))return route.abort()
   if(file===path.join(root,'main.js')){
     const body=fs.readFileSync(file,'utf8')+`
     window.resCheck={
       state:()=>[buildings.userData.count,buildings.visible,walking,...camera.position.toArray(),floor(-119.8,-69)],
       show:(...p)=>{views.push(p);select(views.length-1);camera.fov=65;camera.updateProjectionMatrix();dirty=true},
       weather(k){
         document.querySelector('#preset').selectedIndex=k
         document.querySelector('#preset').dispatchEvent(new Event('change'))
         document.querySelector('#time').value=k?'19:30':'14:30'
         document.querySelector('#time').dispatchEvent(new Event('change'))
         dirty=true
       },
       select,
       project({id,wall,camera:ref,rise,aspect:ratio}){
         const [x,y,z]=reviewView(ref)
         const base=buildings.userData.bases.find(v=>v.id===id)
         const {edge}=review.entries[id].walls[wall]
         const i=review.entries[id].outline.findIndex(([u,v])=>Math.hypot(u-edge[0][0],v-edge[0][1])<.002)
         const a=base.shape[i], b=base.shape[(i+1)%base.shape.length]
         const view=perspective.clone()
         view.clearViewOffset()
         const [cx,cz]=local([...ref.coordinates].reverse())
         view.position.set(cx,ref.eye,cz)
         view.lookAt(x,y,z)
         view.fov=ref.modelFov
         view.near=.02
         view.aspect=ratio
         view.updateProjectionMatrix()
         view.updateMatrixWorld()
         const canvas=renderer.domElement, w=canvas.width, h=canvas.height
         renderer.setSize(1100,Math.round(1100/ratio),false)
         buildings.userData.detail?.(view)
         renderer.render(scene,view)
         function pixel([px,pz],dy){
           const v=new T.Vector3(px,base.y+dy,pz).project(view)
           if(Math.abs(v.z)>1)return [-1,-1]
           return [(v.x+1)*canvas.width/2,(1-v.y)*canvas.height/2]
         }
         const quad=[pixel(b,rise),pixel(a,rise),pixel(a,0),pixel(b,0)]
         const jpeg=canvas.toDataURL('image/jpeg',.95).split(',')[1]
         renderer.setSize(w/renderer.getPixelRatio(),h/renderer.getPixelRatio(),false)
         return {quad,jpeg}
       },
       jpeg(){
         renderer.render(scene,camera)
         return renderer.domElement.toDataURL('image/jpeg',.94).split(',')[1]
       },
       compare(k){
         const ref=survey.views[k]
         views[street]=reviewView(ref)
         select(street)
         camera.fov=ref.modelFov
         orbit()
         camera.updateProjectionMatrix()
         return [buildings.userData.openings.length,review.issues,camera.position.toArray()]
       },
       dusk:()=>buildings.userData.surfaces.glass.userData.dusk.value
     }`
     return route.fulfill({body,contentType:'text/javascript'})
   }
   return route.fulfill({path:file})
 })
 await page.goto(base+'index.html?photo=south#housing',{waitUntil:'domcontentloaded',timeout:480000})
 await page.waitForFunction(()=>window.resCheck)
 if(process.env.HOUSING_JOBS){
   const jobs=JSON.parse(fs.readFileSync(process.env.HOUSING_JOBS))
   for(const job of jobs){
     assert.match(job.key,/^[a-f0-9]{64}$/)
     const {quad,jpeg}=await page.evaluate(q=>resCheck.project(q),job)
     fs.writeFileSync(path.join(output,job.key+'.jpg'),Buffer.from(jpeg,'base64'))
     fs.writeFileSync(path.join(output,job.key+'.json'),JSON.stringify({quad}))
   }
   assert.deepEqual(errors,[])
   return
 }
 const shot=async name=>{await page.waitForTimeout(1300);await page.screenshot({path:path.join(output,name+'.jpg'),quality:90})}
 console.log('start',await page.evaluate(()=>resCheck.state()))

 const prefix=process.env.LABEL||'review'
 assert.deepEqual(await page.evaluate(()=>resCheck.state().slice(0,2)),[JSON.parse(fs.readFileSync('data/areas/takuhoku-7-2/housing.json')).houses.length,true])
 assert.equal(await page.evaluate(()=>resCheck.dusk()),0)
 assert.ok(await page.locator('#housing-progress').isVisible())
 const survey=JSON.parse(fs.readFileSync('data/areas/takuhoku-7-2/housing-survey.json'))
 for(const key of Object.keys(survey.views)){
    const [count,issues,position]=await page.evaluate(k=>resCheck.compare(k),key)
    assert.deepEqual(issues,[])
    assert.ok(count>=31)
    console.log(key,position)
    await page.waitForTimeout(1050)
    const jpeg=await page.evaluate(()=>resCheck.jpeg())
    fs.writeFileSync(path.join(output,prefix+'-'+key+'.jpg'),Buffer.from(jpeg,'base64'))
 }
 await page.evaluate(()=>{resCheck.select(15);resCheck.weather(3)})
 await shot(prefix+'-weather')
 assert.ok(await page.evaluate(()=>resCheck.dusk())>.9)
 await page.evaluate(()=>{resCheck.weather(0);resCheck.select(15)})
 await page.click('#walk')
 await page.waitForFunction(()=>resCheck.state()[2])
 const origin=await page.evaluate(()=>resCheck.state().slice(3,6))
 await page.keyboard.down('w')
 await page.waitForFunction(([x,y,z])=>{
   const now=resCheck.state()
   return Math.hypot(now[3]-x,now[5]-z)>.05
 },origin)
 await page.keyboard.up('w')
 await page.evaluate(()=>document.exitPointerLock())
 await page.evaluate(()=>document.querySelector('input[name=buildings]').click())
 await page.waitForFunction(()=>!resCheck.state()[1])
 assert.deepEqual(errors,[])
 console.log('Housing views, dusk, walking and visibility verified')
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
