import fs from 'node:fs'
import {browserTask,origin} from '../library/browser.mjs'
import {candidatesFor} from './candidate-routes.mjs'
import {geo} from '../../src/geo.js'
const dir=process.argv[2],read=k=>JSON.parse(fs.readFileSync(dir+'/'+k+'.json'))
const {code,roads,towns}=read('roads'),f=read('fgd')
if(!/^[a-z0-9-]+$/.test(code))throw Error('Invalid district')
const report='docs/tasks/startup/'+code
fs.mkdirSync(report,{recursive:true})
const length=l=>l.slice(1).reduce((s,[x,y],i)=>s+Math.hypot(x-l[i][0],y-l[i][1]),0)
const unresolved=Object.entries(f.unresolved).flatMap(([reason,paths])=>paths.map((p,i)=>({
  reason,i,metres:+length(p).toFixed(3),start:geo(p[0]),end:geo(p.at(-1)),point:p[p.length>>1]
}))).sort((a,b)=>b.metres-a.metres)
fs.writeFileSync(report+'/review.json',JSON.stringify({code,towns,roads:roads.length,unresolved},null,2))
await browserTask(async page=>{
  await candidatesFor(page,[dir])
  await page.setViewportSize({width:1000,height:640})
  await page.route('**/main.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('main.js','utf8')+`
window.inspectCandidate={model,world,camera,renderer,local,T,draw(){dirty=true;renderFrame(performance.now())}}`}))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.inspectCandidate||document.querySelector('.loading-error'),null,{timeout:420000})
  const summary=await page.evaluate(id=>{
    if(!window.inspectCandidate)throw Error(document.querySelector('#loading').innerText.slice(-240))
    const {model,world,renderer,camera,T,local,draw}=inspectCandidate
    renderer.setAnimationLoop(null)
    const item=world.parts.find(o=>o.id===id)
    const group=model.getObjectByName('district-'+id)
    if(group?.userData.surfaceMode!=='surveyed'||!group.userData.frontage)throw Error('Missing FGD')
    const issue=model.userData.placementIssues
    const bounds=new T.Box3().setFromObject(group),center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3())
    const region=world.items.filter(i=>i.scope===id)
    const items={}
    for(const i of region)items[i.kind]=(items[i.kind]??0)+1
    const mid=item.area.roads.filter(r=>r.points.length>1).map(r=>{
      const a=local(r.points[0]),b=local(r.points[1])
      return {a,b,d:Math.hypot(a[0]-b[0],a[1]-b[1])}
    }).sort((a,b)=>b.d-a.d)[0]
    window.inspectCandidate.shot=p=>{
      camera.fov=55
      camera.near=.035
      camera.far=3000
      camera.clearViewOffset()
      camera.zoom=1
      if(!p){
        camera.position.copy(center).add(new T.Vector3(0,Math.max(size.x/camera.aspect,size.z)*1.16,.01))
        camera.lookAt(center)
      }else if(p==='street'){
        const [x,z]=mid.a.map((v,k)=>(v+mid.b[k])*.5)
        camera.position.set(x,1.62,z)
        camera.lookAt(x+(mid.b[0]-mid.a[0])*12/mid.d,0,z+(mid.b[1]-mid.a[1])*12/mid.d)
      }else{
        camera.position.set(p[0],65,p[1]+12)
        camera.lookAt(p[0],0,p[1])
      }
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      draw()
    }
    return {roads:item.area.roads.length,items,issueCount:issue.length,examples:issue.slice(0,4)}
  },code)
  const prior=report+'/before/review.json'
  const old=fs.existsSync(prior)?JSON.parse(fs.readFileSync(prior)).unresolved:[]
  for(const [name,p] of [['overview',null],['street','street'],...['edge','missing'].map(k=>[k,(old.find(o=>o.reason===k)??unresolved.find(o=>o.reason===k))?.point])]){
    if(p===undefined)continue
    await page.evaluate(p=>window.inspectCandidate.shot(p),p)
    await page.screenshot({path:report+'/'+name+'.jpg',quality:90})
  }
  fs.writeFileSync(report+'/preview.json',JSON.stringify(summary,null,2))
  console.log(summary)
  if(summary.issueCount||summary.roads!==roads.length)process.exitCode=1
})
