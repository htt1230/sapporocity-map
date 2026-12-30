import fs from 'node:fs'
import {browserTask,origin} from '../library/browser.mjs'
await browserTask(async page=>{
  const c=await page.context().newCDPSession(page)
  await c.send('Profiler.enable')
  await c.send('Profiler.setSamplingInterval',{interval:3000})
  await page.route('**/main.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('main.js','utf8')
    .replace("await loadingStage('frame')","await loadingStage('frame');await window.startProfile()")
    .replace("finish()\n$('#loading')","await window.endProfile();finish()\n$('#loading')")}))
  await page.exposeFunction('startProfile',()=>c.send('Profiler.start'))
  await page.exposeFunction('endProfile',async()=>{
    const {profile:p}=await c.send('Profiler.stop')
    const tally={}
    for(const n of p.nodes){
      const f=n.callFrame
      const key=f.functionName+' '+f.url.split('/').at(-1)+' '+f.lineNumber
      tally[key]=(tally[key]??0)+n.hitCount
    }
    const top=Object.entries(tally).sort((a,b)=>b[1]-a[1]).slice(0,14)
    console.log(Math.round((p.endTime-p.startTime)/1000),top)
    fs.writeFileSync('docs/tasks/startup/first-frame.json',JSON.stringify({top,ms:(p.endTime-p.startTime)/1000}))
  })
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>document.querySelector('#loading').hidden||document.querySelector('.loading-error'),null,{timeout:360000})
})