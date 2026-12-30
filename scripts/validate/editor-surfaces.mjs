import fs from 'node:fs'
import assert from 'node:assert/strict'
import {browserTask,origin} from '../library/browser.mjs'
import {candidatesFor} from './candidate-routes.mjs'
const folders=process.argv.slice(2)
const codes=folders.map(d=>JSON.parse(fs.readFileSync(d+'/roads.json')).code)
const out='survey/derived/face-candidates'
await browserTask(async page=>{
  await candidatesFor(page,folders)
  page.on('pageerror',e=>console.error(e.message.slice(0,180)))
  await page.route('**/src/editor/editor.js',route=>route.fulfill({contentType:'text/javascript',
    body:fs.readFileSync('src/editor/editor.js','utf8')+'\nwindow.testEdit={choose,select,patchRoad,storeItem,get:()=>({area,world,source,patch})}'}))
  await page.route('**/viewer_boundary.html*',route=>route.fulfill({contentType:'text/html',
    body:fs.readFileSync('scraping/viewer_boundary.html','utf8').replace('    function finishDrawingLine()',`
    window.traceTest=points=>{mode='curb';drawingPoints=points;finishDrawingLine();return fileNameEl.textContent}
    function finishDrawingLine()`)}))
  for(const id of codes){
    await page.goto(origin+'/scraping/viewer_boundary.html?area='+id)
    await page.waitForFunction(()=>window.traceTest&&document.querySelector('#district').value)
    const result=await page.evaluate(async id=>{
      const {loadNetwork,loadWorld}=await import('/src/world.js')
      const {loadWalkEdits}=await import('/src/walk-edits.js')
      const {geo,distance}=await import('/src/geo.js')
      const src=await loadWorld(await loadNetwork(),true)
      await src.ensure(id)
      const f=src.cache.get(id).base.fgd
      let path
      for(const [i,r] of f.sidewalks.entries())for(const [j,a] of r[0].entries()){
        const b=r[0][j+1]
        if(!b||!f.curbEdges[i][0][j]||distance(a,b)<10)continue
        path=[.25,.5,.75].map(t=>a.map((v,k)=>v+(b[k]-v)*t))
        path[1][0]+=.05*(a[1]-b[1])/distance(a,b)
        path[1][1]+=.05*(b[0]-a[0])/distance(a,b)
        break
      }
      const message=window.traceTest(path.map(geo))
      const good=loadWalkEdits(id)
      window.traceTest([[141,43],[141,43.001]])
      return {ok:good.length===1&&JSON.stringify(good)===JSON.stringify(loadWalkEdits(id))&&!!localStorage.getItem('roadmodule:walk-pending:'+id),message}
    },id)
    assert.ok(result.ok,id+' '+result.message)
  }
  await page.goto(origin+'/editor.html')
  await page.waitForFunction(()=>window.testEdit)
  const checks=[]
  for(const id of codes){
    const results=await page.evaluate(async id=>{
      const {choose,get,patchRoad,storeItem,select}=window.testEdit
      await choose(id)
      const {area}=get()
      const rail=get().world.parts.find(p=>p.id===id)?.area.railway
      if(rail){
        const menu=document.querySelector('#rail-menu')
        if(menu.hidden||+menu.dataset.count!==rail.features.length)throw Error('rail registration')
        menu.open=true
        menu.querySelector('select').value='mast'
        menu.querySelector('button').click()
        document.querySelector('#rail-edit button').click()
        if(get().world.parts.find(p=>p.id===id).area.railway.features.length!==rail.features.length+1)throw Error('rail save')
        document.querySelector('#undo').click()
      }
      const road=area.roads.find(r=>r.left&&r.right&&r.width<10&&!r.cutStart&&!r.cutEnd)??area.roads[0]
      const width=road.width+.1
      patchRoad(road.id,{width})
      if(get().area.roads.find(o=>o.id===road.id).width!==width)throw Error('width '+document.getElementById('state').textContent)
      const moves=[]
      const roadsOnly=get().source.cache.get(id).base.roadsOnly
      if(roadsOnly&&area.items.some(o=>['pole','wire','signal','pedestrian','sign'].includes(o.kind)&&!o.native))
        throw Error('Unrequested equipment in road-only district '+id)
      for(const kind of roadsOnly?['drain','grass']:['pole','drain']){
        const item=area.items.find(o=>o.kind===kind&&!o.native)
        if(!item)throw Error('missing '+kind)
        const lon=item.lon+.0000001
        storeItem(item,{lon})
        moves.push([item.id,lon])
      }
      const cover=area.items.find(o=>o.kind==='cover')
      select('item',cover.id)
      document.querySelector('#inspector button.danger').click()
      document.getElementById('undo').click()
      if(!get().world.items.some(o=>o.id===cover.id))throw Error('undo')
      document.getElementById('redo').click()
      return {id,removed:cover.id,road:road.id,width,moves}
    },id)
    checks.push(results)
  }
  const signal=await page.evaluate(async()=>{
    const {get,choose,storeItem}=window.testEdit
    await choose('')
    const head=get().world.items.find(o=>o.kind==='signal')
    storeItem(head,{control:'red'})
    document.querySelector('#save').click()
    return head.id
  })
  await page.reload()
  await page.waitForFunction(()=>window.testEdit)
  const result=await page.evaluate(async({checks,signal})=>{
    const {get,choose}=window.testEdit
    const {buildRoads}=await import('/src/generators/roads.js')
    const {boundaries}=await import('/src/generators/fgd.js')
    const {restore}=await import('/src/area.js')
    const {buildWorld,loadWorld,loadNetwork}=await import('/src/world.js')
    const w=buildWorld(await loadWorld(await loadNetwork()),restore())
    const errors=[]
    for(const v of checks){
      await choose(v.id)
      for(const a of [get().world,w]){
        if(a.items.some(o=>o.id===v.removed))errors.push(v.removed)
        if(a.roads.find(r=>r.id===v.road)?.width!==v.width)errors.push(v.road)
        for(const [id,lon] of v.moves)if(a.items.find(o=>o.id===id)?.lon!==lon)errors.push(id)
      }
      const area=w.parts.find(p=>p.id===v.id).area
      const m=buildRoads(area,{},area===w.primary?w.data:{boundaries:boundaries(area.fgd)})
      if(m.userData.surfaceMode!=='surveyed'||area.fgd.pending.length)errors.push([v.id,area.fgd.pending])
      if(m.children.filter(o=>o.name==='walk').length!==1)errors.push('duplicate '+v.id)
      m.traverse(o=>o.geometry?.dispose())
    }
    if(w.items.find(o=>o.id===signal)?.control!=='red')errors.push(signal)
    return {districts:checks.length,errors}
  },{checks,signal})
  console.log(JSON.stringify(result))
  fs.writeFileSync(out+'/editor-check.json',JSON.stringify(result))
  assert.equal(result.errors.length,0)
})
