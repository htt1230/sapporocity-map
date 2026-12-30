import fs from 'node:fs'
import assert from 'node:assert/strict'
import {browserTask,origin} from '../library/browser.mjs'

// Exercise the viewer's real movement and loop on a small level floor.
// A fixed animation clock makes FPS and probe counts deterministic.
const source=fs.readFileSync('main.js','utf8')
const part=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)))
const harness=`
import * as T from './three.module.min.js'
import {WalkingMotion} from './walking.js'
import {walkSurface} from './src/walk-surface.js'
import {frameLog} from './src/frame-log.js'
const camera=new T.PerspectiveCamera(), scene=new T.Scene()
scene.fog=new T.FogExp2()
const renderer=new T.WebGLRenderer(),sun=new T.DirectionalLight()
renderer.setSize(320,180)
document.querySelector('main').append(renderer.domElement)
document.querySelector('#loading').hidden=true
const road=new T.Mesh(new T.PlaneGeometry(200,200).rotateX(-Math.PI/2), new T.MeshBasicMaterial())
scene.add(road)
const sampleFloor=walkSurface(road,-.44)
${part('function floor(x, z)', 'let drag = null')}
const motion=new WalkingMotion(()=>0),keys=new Set(['KeyW'])
motion.reset(0,0,floor)
const data={arms:Array(4).fill({end:50}),display:{headBob:true,headBobAmount:1},extension:{meters:10}}
const terminalZ=-20,eastX=30,westX=-30,roadExtent={min:{x:-50,y:-50},max:{x:50,y:50}}
const blocked=()=>false,axes=()=>{},signals=()=>false,buildings=null,solarAltitude=0,radius=5
const sky={fogDensity:0,update:()=>false}
const model={userData:{detail(){}}},equipment={userData:{signals,updateStreetLights(){}}}
let fastMode=false,walkYaw=0,walkPitch=0,walkZoomFov=70,sprintWeight=0,stepWeight=0,stepPhase=0
let jumpRequested=false,settingsDirty=false,walking=true,dirty=false
${part('function walkFloor','function axes')}
${part('let previous = 0, monitor','await loadingStage(90')}
monitor=frameLog(document.querySelector('#fps'))
let time=1000
window.run=(mode,n)=>{
  walking=mode!=='idle'
  document.body.classList.toggle('walking',walking)
  if(mode==='fall')motion.fallTime=0
  if(mode==='sprint')keys.add('ShiftLeft')
  for(let i=0;i<n;i++)renderFrame(time+=20)
}
`
await browserTask(async page=>{
  await page.route('**/index.html',route=>route.fulfill({contentType:'text/html',
    body:fs.readFileSync('index.html','utf8').replace(/<script type="module">[\s\S]*?<\/script>/,'<script type="module">'+harness+'</script>')}))
  await page.goto(origin+'/index.html')
  const tick=(mode,n)=>page.evaluate(([mode,n])=>window.run(mode,n),[mode,n])
  await tick('walk',51)
  assert.equal(await page.textContent('#fps strong'),'50.0 FPS')
  assert.match(await page.textContent('#fps span'),/歩行/)
  await tick('sprint',12)
  await tick('fall',32)
  assert.match(await page.textContent('#fps span'),/転倒/)
  await tick('idle',65)
  assert.equal(await page.textContent('#fps strong'),'待機')
  const save=async()=>{
    const event=page.waitForEvent('download')
    await page.click('#fps button')
    const file=await event
    const csv=fs.readFileSync(await file.path(),'utf8').trim().split('\r\n')
    return csv.slice(1).map(row=>row.split(','))
  }
  const rows=await save()
  for(const [name,floor,blocked] of [['歩行',3,2],['ダッシュ',3,2],['滑走',1,2],['転倒',0,0]]){
    const r=rows.find(r=>r[1]===name)
    assert(r,name)
    assert.equal(+r[9],floor,name)
    assert.equal(+r[11],blocked,name)
    assert.equal(r.length,20)
  }
  await page.reload()
  assert.deepEqual(await save(),rows)
  console.log(JSON.stringify({modes:new Set(rows.map(r=>r[1])).size,rows:rows.length,errors:0}))
})
