import fs from 'node:fs'
import {browserTask,origin} from '../library/browser.mjs'
const tag=process.argv[2]
if(!/^[a-z0-9-]+$/.test(tag))throw Error('missing run label')
const out='docs/tasks/startup/'
fs.mkdirSync(out,{recursive:true})
if(tag==='before'&&fs.existsSync(out+tag+'.json'))throw Error('Baseline retained')
await browserTask(async page=>{
  page.setDefaultTimeout(360000)
  await page.setViewportSize({width:960,height:600})
  page.on('console',m=>{if(m.text().includes('同期生成')||m.type()==='error')console.log(m.text().slice(0,250))})
  if(tag==='settings')await page.addInitScript(()=>localStorage.setItem('roadmodule:takuhoku:settings',
    JSON.stringify({version:1,settings:{clock:{time:'18:22'},display:{headBob:false}}})))
  const cdp=await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  await page.addInitScript(()=>{
    window.slow=[]
    new PerformanceObserver(list=>list.getEntries().forEach(e=>slow.push([Math.round(e.startTime),Math.round(e.duration)]))).observe({type:'longtask',buffered:true})
    performance.setResourceTimingBufferSize(5000)
  })
  await page.route('**/main.js*',r=>{
    let s=fs.readFileSync('main.js','utf8')
    for(const [i,key] of ['let data=await','const mats =','const world=','const meshSteps','let firstGround=','const firstGround=','let buildings =','let firstSurfaces=','const { contacts','let {model,equipment}', 'const wear=', 'sky.update(0, true)',"$('#loading').hidden"].entries()){
      if(s.includes(key))s=s.replace(key,'performance.mark("stage'+i+'");\n'+key)
    }
    for(const [i,k] of ['  const streets=buildRoads','  joinDistrict(network','    extendRoads(network','  if(world.parts.some','  editedMarkings','  trimMarkings','let terrain=','  const {items,issues}=plan','  installDrains','  const rail=railway','  for(const part of world.parts)if','  const detail=world.parts','  const equipment=await','  meadow=buildMeadow','  sampleFloor = walkSurface','apply()\nsettingsDirty','renderFrame(performance.now())\nawait'].entries()){
      if(s.includes(k))s=s.replace(k,'performance.mark("detail'+i+'");\n'+k)
    }
    return r.fulfill({contentType:'text/javascript',body:s+'\nwindow.probe={renderer,camera,scene,draw(){dirty=true;renderFrame(performance.now())}}'})
  })
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.probe||document.querySelector('.loading-error'))
  const stat=await page.evaluate(async()=>{
    if(!window.probe)throw Error(document.querySelector('#loading').innerText)
    const {renderer,camera,draw}=probe
    const ready=performance.now()
    const startup=JSON.parse(localStorage.getItem('sapporo.startup.v1'))
    if(!startup||Object.values(startup.stages).some(s=>!['完了','スキップ'].includes(s.state)))throw Error('Incomplete loading stages')
    renderer.setAnimationLoop(null)
    const gl=renderer.getContext()
    const gpu=gl.getExtension('WEBGL_debug_renderer_info')
    renderer.info.autoReset=false
    const frames=[]
    let last=performance.now()
    for(let i=0;i<9;i++){
      await new Promise(requestAnimationFrame)
      renderer.info.reset(); draw()
      const t=performance.now()
      frames.push(Math.round(t-last));last=t
    }
    const marks=performance.getEntriesByType('mark').map(e=>[e.name,Math.round(e.startTime)])
    const lt=slow.filter(e=>e[0]<ready)
    return {startup,ready:Math.round(ready),first:Math.round(performance.getEntriesByName('stage12')[0]?.startTime??ready),
      longTasks:lt.length,max:Math.max(0,...lt.map(e=>e[1])),blocking:lt.reduce((a,e)=>a+e[1]-50,0),
      fps:+(8000/frames.slice(1).reduce((a,b)=>a+b)).toFixed(2),p95:Math.max(...frames.slice(1)),calls:renderer.info.render.calls,
      triangles:renderer.info.render.triangles,resources:renderer.info.memory,eye:camera.position.toArray(),
      gpu:gpu&&gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL),marks,slow:lt,frames}
  })
  if(tag==='settings'&&!await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.endsWith('-roads.bin'))))
    throw Error('Visual preferences invalidated the road cache')
  const {metrics}=await cdp.send('Performance.getMetrics')
  stat.heapMB=Math.round(metrics.find(m=>m.name==='JSHeapUsedSize').value/1048576)
  await page.screenshot({path:out+tag+'.jpg',quality:88})
  await cdp.send('HeapProfiler.collectGarbage')
  const gc=await cdp.send('Performance.getMetrics')
  stat.retainedMB=Math.round(gc.metrics.find(m=>m.name==='JSHeapUsedSize').value/1048576)
  fs.writeFileSync(out+tag+'.json',JSON.stringify(stat,null,2))
  const {marks,slow,frames,startup,...summary}=stat
  console.log(summary,marks.filter(([k])=>/^(stage|detail)/.test(k)),slow.sort((a,b)=>b[1]-a[1]).slice(0,6))

})
