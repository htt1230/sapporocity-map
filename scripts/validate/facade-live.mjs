import fs from 'node:fs'
import assert from 'node:assert/strict'
import {browserTask,origin} from '../library/browser.mjs'

const phase=process.argv[2]
assert(['before','trial','after','queue'].includes(phase))
const area='takuhoku-7-2'
const base='docs/district/facade-review/'
const out=phase==='queue'?'survey/derived/'+area+'/visual-check/':base+phase+'/'
const selected={}
if(phase==='queue'){
  const read=k=>JSON.parse(fs.readFileSync('data/areas/'+area+'/'+k+'.json'))
  const queue=read('housing-visual-queue')
  assert.equal(queue.release,read('current').release)
  assert(process.argv.length>3,'Specify model view names or grouped camera IDs')
  for(const key of process.argv.slice(3)){
    assert(/^[a-z]+$|^\d+-W\d+$/.test(key))
    if(Object.hasOwn(queue.cameras,key))selected[key]=queue.cameras[key].camera
    else {
      assert(Object.hasOwn(queue.modelViews,key),'Unknown camera '+key)
      selected[key]=null
    }
  }
}
fs.mkdirSync(out,{recursive:true})
await browserTask(async page=>{
  page.setDefaultTimeout(420000)
  await page.setViewportSize({width:1180,height:576})
  await page.route('**/main.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('main.js','utf8')+
    '\nwindow.facade={renderer,scene,buildings,reviewView,survey,perspective,local,data,sky}'}))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.facade)
  const {stats,ids}=await page.evaluate(()=>{
    const {renderer,buildings,survey}=window.facade
    renderer.setAnimationLoop(null)
    renderer.setPixelRatio(1)
    renderer.setSize(1180,576,false)
    const stats={homes:buildings.userData.count,collapsed:{},glass:0,hash:2166136261}
    function hash(arr){
      for(const x of new Uint8Array(arr.buffer,arr.byteOffset,arr.byteLength))
        stats.hash=Math.imul(stats.hash^x,16777619)>>>0
    }
    buildings.traverse(m=>{
      if(!m.isMesh)return
      if(m.isInstancedMesh){
        if(m.name==='windows')stats.glass+=m.count
        if(['windows','facade','concrete-trim','timber','sheet-metal'].includes(m.name))hash(m.instanceMatrix.array)
        return
      }
      if(!['siding','masonry','foundation','stucco','building','roof-edge'].includes(m.name))return
      const {position:p,uv}=m.geometry.attributes
      hash(p.array)
      for(let i=0;i<p.count;i+=3){
        const cross=(a,x,y)=>(a[x](i+1)-a[x](i))*(a[y](i+2)-a[y](i))-(a[y](i+1)-a[y](i))*(a[x](i+2)-a[x](i))
        if(Math.abs(cross(uv,'getX','getY'))<1e-10 &&
          Math.hypot(cross(p,'getX','getY'),cross(p,'getY','getZ'),cross(p,'getZ','getX'))>1e-7)
          stats.collapsed[m.name]=(stats.collapsed[m.name]||0)+1
      }
    })
    return {stats,ids:Object.keys(survey.views).filter(k=>survey.views[k].coordinates)}
  })
  const keys=phase==='queue'?Object.keys(selected):[...ids,'bay-detail','porch-dusk']
  console.log(stats,keys.length)
  const cameras={}
  for(const key of keys){
    const {jpg,at}=await page.evaluate(({key,shot})=>{
      const {renderer,scene,buildings,reviewView,survey,perspective,local,data,sky}=window.facade
      const ref=survey.views[key.split('-')[0]]
      Object.assign(data.clock,{live:false,paused:true,date:'2026-06-15',time:key.endsWith('dusk')?'19:40':'14:30'})
      sky.setTime()
      sky.update(0,true)
      // Planned sidewalk cameras use horizontal FOV. Historical views use Three's vertical FOV.
      const [cx,cz]=shot?local([shot.lon,shot.lat]):local([...ref.coordinates].reverse())
      const rad=Math.PI/180,angle=shot?(shot.heading-6.3)*rad:0
      const [x,y,z]=shot?[cx+10*Math.sin(angle),1.6+10*Math.tan(7*rad),cz-10*Math.cos(angle)]:reviewView(ref)
      const view=perspective.clone()
      view.clearViewOffset()
      view.position.set(cx,shot?1.6:ref.eye,cz)
      view.lookAt(x,y,z)
      view.fov=shot?2*Math.atan(Math.tan(shot.horizontalFov*rad/2)*576/1180)/rad:ref.modelFov
      view.zoom=key.endsWith('detail')?2.2:1
      view.near=.02
      view.aspect=1180/576
      view.updateProjectionMatrix()
      view.updateMatrixWorld()
      buildings.userData.detail?.(view)
      renderer.shadowMap.needsUpdate=true
      renderer.render(scene,view)
      return {at:[...view.position.toArray(),x,y,z,view.fov,view.zoom,data.clock.time],
        jpg:renderer.domElement.toDataURL('image/jpeg',.96).split(',')[1]}
    },{key,shot:selected[key]})
    cameras[key]=at
    fs.writeFileSync(out+key+'.jpg',Buffer.from(jpg,'base64'))
  }
  if(phase==='queue'){
    assert.deepEqual(stats.collapsed,{})
    for(const [key,at] of Object.entries(cameras)){
      assert(at.slice(0,8).every(Number.isFinite))
      fs.writeFileSync(out+key+'.camera.json',JSON.stringify({key,at,source:'index.html',shot:selected[key]})+'\n')
    }
    return
  }
  fs.writeFileSync(out+'audit.json',JSON.stringify({stats,cameras},null,2)+'\n')
  if(phase!=='before'){
    const prev=JSON.parse(fs.readFileSync(base+'before/audit.json'))
    assert.deepEqual(cameras,prev.cameras)
    for(const k of ['homes','glass','hash'])assert.equal(stats[k],prev.stats[k],k)
    assert.deepEqual(stats.collapsed,{})
  }
})
