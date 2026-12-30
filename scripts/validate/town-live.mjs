// Render the released map, with no registry override. Survey candidates
// are camera plans only. They do not change housing verification status.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {browserTask,origin} from '../library/browser.mjs'
import {local,bearing} from '../../src/geo.js'
const id=process.argv[2],route=process.argv[3]
if(!/^[a-z0-9-]+$/.test(id)||!/^\d{2}$/.test(route))throw Error('district and two digit survey route required')
const out='docs/tasks/startup/'+id+'/live'
fs.mkdirSync(out,{recursive:true})
const data=JSON.parse(fs.readFileSync('data/areas/'+id+'/current.json'))
const roads=JSON.parse(fs.readFileSync('data/areas/'+id+'/releases/'+data.release+'/roads.json')).roads
const homes=JSON.parse(fs.readFileSync('data/areas/takuhoku-7-2/housing-resume.json')).buildings
const points=roads.flatMap(r=>r.points.map(local))
const xs=points.map(p=>p[0]),zs=points.map(p=>p[1])
const center=v=>(Math.min(...v)+Math.max(...v))/2
const x=center(xs),z=center(zs)
const [a,b]=roads.map(r=>r.points.slice(0,2).map(local)).sort(([a,b],[c,d])=>Math.hypot(c[0]-d[0],c[1]-d[1])-Math.hypot(a[0]-b[0],a[1]-b[1]))[0]
const shots=[
  {name:'towns',at:[x,Math.max(...zs)-Math.min(...zs)+110,z+.01],target:[x,0,z]},
  {name:'street',at:[(a[0]+b[0])/2,1.62,(a[1]+b[1])/2],target:[b[0],.5,b[1]]},
  {name:'junction',at:[0,62,-305],target:[0,0,-313]},
  {name:'verge',at:[17,1.6,-318],target:[46,.4,-321]}
]
const planned=fs.readFileSync('docs/district/housing-roofs/shots.csv','utf8').trim().split(/\r?\n/).slice(1)
for(const line of planned){
  const [r,road,house,key,wall,,,lat,lon,heading,fov,distance]=line.split(',')
  if(r!==route||!lat||!lon)continue
  const no=house.slice(-3)
  assert.equal(homes[no].id,key)
  if(!homes[no].missing.includes(wall))continue
  const [u,v]=local([+lon,+lat])
  const angle=(+heading-bearing([0,0],[0,-1]))*Math.PI/180
  shots.push({name:'route-'+r+'-'+no+'-'+wall,road,key,wall,lat:+lat,lon:+lon,heading:+heading,hfov:+fov,
    at:[u,1.65,v],target:[u+Math.sin(angle)*distance,3,v-Math.cos(angle)*distance],verified:false})
}
await browserTask(async page=>{
  const packs=new Set()
  page.on('response',r=>{if(r.ok()&&r.url().endsWith('.bin'))packs.add(r.url().split('/').at(-1))})
  page.setDefaultTimeout(360000)
  await page.setViewportSize({width:960,height:600})
  await page.route('**/main.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('main.js','utf8')+
    '\nwindow.liveTest={renderer,camera,world,model,draw(){dirty=true;renderFrame(performance.now())}}'}))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.liveTest||document.querySelector('.loading-error'))
  const summary=await page.evaluate(id=>{
    if(!window.liveTest)throw Error(document.querySelector('#loading').innerText.slice(-200))
    const {renderer,model,world}=liveTest
    renderer.setAnimationLoop(null)
    const item=world.parts.find(o=>o.id===id)
    const group=model.getObjectByName('district-'+id)
    return {mode:group?.userData.surfaceMode,roads:item?.area.roads.length,issues:model.userData.placementIssues.length}
  },id)
  assert.equal(summary.roads,roads.length)
  assert.equal(summary.mode,'surveyed')
  assert.equal(summary.issues,0)
  for(const shot of shots){
    const bytes=await page.evaluate(({at,target,hfov})=>{
      const {renderer,camera,draw}=liveTest
      camera.near=.035
      camera.far=3000
      camera.zoom=1
      camera.clearViewOffset()
      camera.fov=hfov?360/Math.PI*Math.atan(Math.tan(hfov*Math.PI/360)/camera.aspect):55
      camera.position.set(...at)
      camera.lookAt(...target)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      renderer.shadowMap.needsUpdate=true
      draw()
      if(!renderer.info.render.triangles)throw Error('empty render')
      return renderer.domElement.toDataURL('image/jpeg',.91).split(',')[1]
    },shot)
    fs.writeFileSync(out+'/'+shot.name+'.jpg',Buffer.from(bytes,'base64'))
  }
  fs.writeFileSync(out+'/shots.json',JSON.stringify({data,summary,packs:[...packs],shots},null,2))
  console.log({...summary,packs:packs.size,shots:shots.length})
})
