import fs from 'node:fs'
import {browserTask,origin} from '../library/browser.mjs'
import {candidatesFor} from './candidate-routes.mjs'
const version=process.argv[2]??'after'
if(!/^[a-zA-Z0-9_-]+$/.test(version))throw Error('Invalid version')
const dir='docs/road-regression/issues/'+version
fs.mkdirSync(dir,{recursive:true})
const fixtures=JSON.parse(fs.readFileSync('scripts/validate/issue-cases.json'))
const reports=new Map(fixtures.map(l=>[l.id,l]))
for(const name of (fs.existsSync('log')?fs.readdirSync('log'):[]).filter(n=>/^sapporocity-issues?-.*\.json$/.test(n))){
  for(const l of [JSON.parse(fs.readFileSync('log/'+name))].flat())reports.set(l.id,{...l,...reports.get(l.id)})
}
const logs=[...reports.values()].sort((a,b)=>a.capturedAt.localeCompare(b.capturedAt))
if(logs.some(l=>!/^sapporocity-issue-[a-zA-Z0-9-]+$/.test(l.id)))throw Error('Invalid issue ID')
if(!logs.length)throw Error('Missing issue logs')
await browserTask(async page=>{
  page.setDefaultTimeout(300000)
  await candidatesFor(page,process.argv.slice(3))
  await page.setViewportSize({width:960,height:410})
  await page.route('**/main.js*',r=>r.fulfill({contentType:'text/javascript',body:fs.readFileSync('main.js','utf8')+
    '\nwindow.probe={T,model,renderer,scene,camera,sky,data,world,redraw(){dirty=true;renderFrame(performance.now())}};'}))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.probe||document.querySelector('.loading-error'))
  await page.evaluate(async()=>{
    if(!window.probe)throw Error(document.querySelector('#loading').innerText)
    const {renderer,model}=window.probe
    renderer.setAnimationLoop(null)
    await model.userData.rail?.ready
    await document.fonts.ready
  })
  const hits={}
  for(const l of logs){
    if(version==='before'&&fs.existsSync(dir+'/'+l.id+'.jpg'))continue
    const [w,h]=l.camera.viewport
    await page.setViewportSize({width:960,height:Math.round(h*960/w)})
    const {jpg,hit}=await page.evaluate(l=>{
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
      const {T,model}=window.probe
      const ray=new T.Raycaster(),pin=l.target.point
      const aim=l.target.screen
      if(aim)ray.setFromCamera({x:aim.u*2-1,y:1-aim.v*2},camera)
      else ray.set(new T.Vector3(pin.x,pin.y+3,pin.z),new T.Vector3(0,-1,0))
      const layers=[]
      model.traverseVisible(o=>{
        if(o.isMesh&&/(^|-)(walk|road|joint|concrete|slab|meadow|line)$/.test(o.name))layers.push(o)
      })
      const first=ray.intersectObjects(layers,false)[0]
      const hit=first?{mesh:first.object.name,face:first.faceIndex,
        point:first.point.toArray().map(n=>+n.toFixed(4)),original:l.target.meshId??null}:null
      return {jpg:renderer.domElement.toDataURL('image/jpeg',.94).split(',')[1],hit}
    },l)
    hits[l.id]=hit
    fs.writeFileSync(dir+'/'+l.id+'.jpg',Buffer.from(jpg,'base64'))
  }
  const result=await page.evaluate(async cases=>{
    const {checkJoins}=await import('/scripts/validate/joins.mjs')
    return checkJoins(window.probe.model,cases)
  },logs)
  for(const [id,row] of Object.entries(result.reports)){
    row.replay=hits[id]??null
    if(row.check&&!row.replay&&version!=='before'){
      row.status='fail'
      result.errors.missingTarget=(result.errors.missingTarget??0)+1
      ;(result.examples.missingTarget??=[]).push(id)
    }
  }
  fs.writeFileSync(dir+'/audit.json',JSON.stringify(result,null,2))
  console.log(JSON.stringify({views:logs.length,stats:result.stats,errors:result.errors,examples:result.examples}))
  if(Object.keys(result.errors).length&&version!=='before')process.exitCode=1
  if(version!=='before')for(const l of logs){
    const before='docs/road-regression/issues/before/'+l.id+'.jpg'
    if(!fs.existsSync(before))continue
    const bytes=await page.evaluate(async sources=>{
      const frames=await Promise.all(sources.map(async src=>{
        const im=new Image()
        im.src='data:image/jpeg;base64,'+src
        await im.decode()
        return im
      }))
      const el=document.createElement('canvas')
      el.width=frames[0].width*2
      el.height=frames[0].height+36
      const ctx=el.getContext('2d')
      ctx.fillStyle='#162936'
      ctx.fillRect(0,0,el.width,el.height)
      ctx.fillStyle='white'
      ctx.font='18px sans-serif'
      frames.forEach((im,i)=>{
        ctx.fillText(i?'AFTER':'BEFORE',i*im.width+16,24)
        ctx.drawImage(im,i*im.width,36)
      })
      return el.toDataURL('image/jpeg',.94).split(',')[1]
    },[before,dir+'/'+l.id+'.jpg'].map(n=>fs.readFileSync(n).toString('base64')))
    fs.writeFileSync(dir+'/pair-'+l.id+'.jpg',Buffer.from(bytes,'base64'))
  }
  // The browserTask context is disposable and contains no user reports.
  for(const reason of ['test A','test B']){
    await page.evaluate(reason=>{
      document.getElementById('report-open').click()
      document.getElementById('issue-reason').value=reason
      document.getElementById('issue-form').requestSubmit()
    },reason)
    await page.waitForFunction(()=>!document.getElementById('issue').open)
  }
  await page.evaluate(()=>{
    document.getElementById('report-open').click()
    document.getElementById('issue-toggle').click()
  })
  await page.waitForFunction(()=>document.querySelectorAll('#issue-list article').length===2)
  await page.evaluate(()=>{
    const row=document.querySelector('#issue-list article')
    row.querySelector('select').value='fixed'
    row.querySelector('input').value='test'
    row.lastElementChild.querySelector('button').click()
  })
  await page.waitForFunction(()=>document.querySelector('#issue-list article:last-of-type')&&
    document.querySelector('#issue-list article').lastElementChild.querySelector('button').textContent==='保存済み')
  const download=page.waitForEvent('download')
  await page.evaluate(()=>document.getElementById('issue-archive').click())
  const archive=fs.readFileSync(await (await download).path()),files=new Map()
  for(let p=0;archive.readUInt32LE(p)===0x04034b50;){
    const size=archive.readUInt32LE(p+18),start=p+30+archive.readUInt16LE(p+26)
    files.set(archive.toString('utf8',p+30,start),archive.subarray(start,start+size))
    p=start+size
  }
  if(files.size!==4)throw Error('Incomplete archive')
  const rows=[...files].filter(([name])=>name.endsWith('.json')).map(([,body])=>JSON.parse(body))
  if(!rows.some(r=>r.fixedVersion==='test')||!rows.every(r=>files.get(r.image)?.readUInt16BE(0)===0xffd8&&r.camera.projectionMatrix.length===16))
    throw Error('Missing issue metadata or JPEG')
  console.log({archivedReports:rows.length})
})
