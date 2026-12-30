import fs from 'node:fs'
import {browserTask,origin} from '../library/browser.mjs'
import {candidatesFor} from './candidate-routes.mjs'
const out=process.env.SAPPORO_RAIL_OUTPUT||'survey/derived/face-candidates'
const folders=process.argv.slice(2),prefix=folders.length?'after':'before'
await browserTask(async page=>{
  page.setDefaultTimeout(300000)
  await page.setViewportSize({width:980,height:610})
  await candidatesFor(page,folders)
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,220))})
  page.on('pageerror',e=>console.error(e.message.slice(0,250)))
  await page.route('**/main.js*',route=>route.fulfill({contentType:'text/javascript',body:fs.readFileSync('main.js','utf8')+
    '\nwindow.checkScene={data,scene,camera,renderer,model,world,buildings,equipment,review,local,sky,redraw:()=>{dirty=true;renderFrame(performance.now())}};'}))
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.checkScene||document.querySelector('.loading-error'))
  await page.evaluate(async()=>{await window.checkScene?.model.userData.rail?.ready})
  const report=await page.evaluate(async()=>{
    if(!window.checkScene)throw Error(document.querySelector('#loading').innerText.slice(-300))
    const {renderer,scene,camera,model,world,buildings,equipment,review,local,sky}=window.checkScene
    renderer.setAnimationLoop(null)
    const count=root=>{let n=0;root?.traverse(o=>{if(o.isMesh)n++});return n}
    const report={roads:world.roads.length,items:{},houses:count(buildings),details:Object.keys(review?.models??{}).length,
      equipment:count(equipment),issues:model.userData.placementIssues,areas:{}}
    for(const i of world.items)report.items[i.kind]=(report.items[i.kind]??0)+1
    for(const {area,id} of world.parts){
      report.areas[id]={mode:model.getObjectByName(area===world.primary?'district-roads':'district-'+id)?.userData.surfaceMode,
        blocks:count(model.getObjectByName('blocks-'+id)),grass:count(model.getObjectByName('meadow-'+id))}
    }
    window.captureAt=(ll,look)=>{
      const [x,z]=local(ll)
      camera.clearViewOffset()
      camera.up.set(0,1,0)
      camera.near=.012
      camera.far=1200
      camera.fov=look[6]??58
      camera.updateProjectionMatrix()
      camera.position.set(x+look[0],look[1],z+look[2])
      camera.lookAt(x+look[3],look[5]??.01,z+look[4])
      camera.updateMatrixWorld()
      model.userData.detail?.(camera)
      sky.update(0,true)
      renderer.shadowMap.needsUpdate=true
      window.checkScene.redraw()
      if(!renderer.info.render.triangles)throw Error('Empty frame')
      return renderer.domElement.toDataURL('image/jpeg',.92).split(',')[1]
    }
    const {auditBlocks}=await import('/scripts/validate/plateau-audit.mjs')
    report.plateau=auditBlocks(model,world)
    const {checkJoins}=await import('/scripts/validate/joins.mjs')
    const fixtures=await fetch('/scripts/validate/issue-cases.json').then(r=>r.json())
    const checked=checkJoins(model,fixtures)
    if(Object.keys(checked.errors).length)throw Error(JSON.stringify(checked.examples))
    report.profiles=checked.stats.profiles
    const footways=world.parts.flatMap(({area})=>area.railway?.features??[]).filter(o=>o.kind==='crossing'&&o.approachLength)
    for(const c of footways){
      const [u,v]=c.points[0],angle=-(c.rotation??0)*Math.PI/180
      for(const i of world.items)if(i.kind==='pole'&&i.lon){
        const [x,z]=local([i.lon,i.lat]),dx=x-u,dz=z-v
        const a=dx*Math.cos(angle)+dz*Math.sin(angle),b=dz*Math.cos(angle)-dx*Math.sin(angle)
        if(Math.abs(a)<c.width/2+.195&&Math.abs(b)<c.approachLength)throw Error('pole across steps '+i.id)
      }
    }
    report.approachAdjustments=world.items.filter(o=>o.placementAdjustment==='railway-approach').length
    return report
  })
  fs.writeFileSync(out+'/'+prefix+'-scene.json',JSON.stringify(report,null,2))
  console.log(JSON.stringify({...report,issues:report.issues?.length,examples:report.issues?.slice(0,3)}))
  const views=[[[141.381101561,43.157188409],[0,1.65,1,5,-4]],[[141.384061871,43.158135284],[0,12,10,0,0]],[[141.380439,43.156854],[0,5,18,0,-5]]]
  if(report.areas['takuhoku-5'])views.push([await page.evaluate(()=>window.checkScene.world.roads.find(r=>r.scope==='takuhoku-5').points[0]),[12,35,35,0,0]])
  if(report.areas['takuhoku-5'])views.push([await page.evaluate(()=>{
    const rows=window.checkScene.world.roads.filter(r=>r.scope==='takuhoku-5')
    const mid=rows[Math.floor(rows.length/2)].points
    return mid[Math.floor(mid.length/2)]
  }),[22,30,16,0,0]])
  for(const [i,args] of views.entries()){
    const bytes=await page.evaluate(args=>window.captureAt(...args),args)
    fs.writeFileSync(out+'/'+prefix+'-'+i+'.jpg',Buffer.from(bytes,'base64'))
  }
  if(await page.evaluate(()=>window.checkScene.world.parts.some(p=>p.area.railway))){
    const controls=await page.evaluate(async()=>{
      const T=await import('/three.module.min.js')
      const {model,world}=window.checkScene
      const rail=model.userData.rail
      const foot=model.position.clone()
      model.getObjectByName('railway').traverse(mesh=>{
        if(!mesh.isInstancedMesh||mesh.name!=='rail-instance-concrete')return
        for(let i=0;i<mesh.count;i++){
          const a=mesh.instanceMatrix.array,b=i*16
          if(a[b+5]<5)continue
          foot.fromArray(a,b+12)
          if(rail.floor(foot.x,foot.z,-100)>-100)throw Error('pole on platform '+foot.toArray())
        }
      })
      if(!rail?.beds.length||!model.getObjectByName('rail-bed'))throw Error('missing railway mesh')
      let bedFaces=0
      model.getObjectByName('railway').traverse(mesh=>{
        if(mesh.name!=='rail-bed')return
        const m=mesh.material,n=mesh.geometry.attributes.normal
        if(!m.normalMap||m.normalMap.colorSpace!==T.NoColorSpace||m.normalScale.lengthSq()===0||
           m.shadowSide!==T.BackSide||!mesh.receiveShadow)throw Error('ballast shading')
        for(let i=0;i<n.count;i+=3){
          if(n.getY(i)<0)throw Error('inverted ballast '+mesh.geometry.attributes.position.getX(i))
          if(n.getY(i)>.5)bedFaces++
        }
      })
      if(!bedFaces)throw Error('missing upper ballast faces')
      const tops=[]
      model.updateMatrixWorld(true)
      model.traverse(m=>{
        if(!m.isMesh||m.isInstancedMesh||!m.visible)return
        if(m.name==='rail-steel'||m.name==='rail-concrete'||m.name==='rail-rubber'||m.name==='rail-wood')tops.push(m)
      })
      const ray=new T.Raycaster()
      const down=new T.Vector3(0,-1,0)
      let tested=0,deckChecks=0
      for(const {a,b,level} of rail.beds){
        if(!level||b.d-a.d<.02)continue
        const center=a.p.clone().lerp(b.p,.5)
        for(const offset of [0,-.566,.566]){
          const origin=center.clone().addScaledVector(a.n,offset)
          origin.y+=.2
          ray.set(origin,down)
          const hit=ray.intersectObjects(tops,false)[0]
          const expected=offset===0?.205:.2
          if(!hit||Math.abs(hit.distance-expected)>.002)throw Error('rail or panel level '+origin.toArray()+' '+hit?.distance)
          deckChecks++
        }
      }
      if(!deckChecks)throw Error('missing panel samples')
      for(const {area} of world.parts)for(const o of area.railway?.features??[]){
        if(o.kind!=='crossing')continue
        const c=rail.crossings.get(o.id)
        if(c.beam.length!==(o.type==='gated'?4:0)||c.lamps.length!==4||c.arms.length!==(o.type==='gated'?2:0))throw Error(o.id)
        c.setState({closed:1,warning:true});c.update(250)
        if(c.lamps.filter(([l])=>l.material.emissiveIntensity>0).length!==2||c.arms.some(([a])=>a.rotation.z!==0))throw Error('warning '+o.id)
        if(c.arrows.length&&c.arrows.filter(([l])=>l.material.emissiveIntensity>0).length!==c.arrows.length/2)throw Error('direction '+o.id)
        if(c.beam.filter(([l])=>l.material.emissiveIntensity>0).length!==c.beam.length/2)throw Error('beam '+o.id)
        c.setState({});c.update(0)
        if([...c.arrows,...c.beam,...c.lamps].some(([l])=>l.material.emissiveIntensity>0))throw Error('warning off '+o.id)
        if(c.arms.some(([arm,,tip])=>!tip||Math.abs(arm.rotation.z+tip.rotation.z)>.0001))throw Error('hinge '+o.id)
        const [x,z]=o.points[0],angle=-(o.rotation??0)*Math.PI/180
        const h=rail.floor(x,z,-100)
        if(h< -1||h>5)throw Error('crossing grade '+o.id)
        if(o.type==='pedestrian')for(const offset of [-1,0,1]){
          let previous=h
          for(let d=3.88;d<6.55;d+=.036){
            const y=rail.floor(x-d*Math.sin(angle)+offset*Math.cos(angle),z+d*Math.cos(angle)+offset*Math.sin(angle),-100)
            if(Math.abs(y-previous)>.15)throw Error('landing '+o.id)
            previous=y
          }
        }
        tested++
      }
      return {crossingControls:tested,deckChecks,bedFaces}
    })
    console.log(JSON.stringify(controls))
    // Grazing light between the two tracks reveals shadow-map striping.
    const ballastViews=await page.evaluate(()=>{
      const {beds}=window.checkScene.model.userData.rail
      const midpoint=x=>{
        const tracks=beds.filter(({a,b})=>a.p.x<=x&&b.p.x>x).map(({a,b})=>
          a.p.clone().lerp(b.p,(x-a.p.x)/(b.p.x-a.p.x)))
        return tracks.length===2?tracks[0].lerp(tracks[1],.5):null
      }
      const p=midpoint(118),q=midpoint(110)
      if(!p||!q)return {}
      const pose=(h,offset,down)=>[p.x,p.y+h,p.z+offset,q.x,q.z+offset,q.y+h-down,58]
      return {betweenTracks:pose(.05,-.19,1.35),stoneDetail:pose(.58,-.46,6)}
    })
    const shots={
      ...ballastViews,
      caution:[435.98,1.55,124.72,435.81,117.3,2.489,43],
      walkFront:[436.09,1.73,123.09,435.91,116.3,2.36,41],doorEast:[94.88,1.7,157.33,90,153,1.98,57],
      forecourt:[48,1.66,117.9,64.54,127.9,2.16,45],entranceEast:[102.34,1.78,160.8,87.63,153.4,3.92,51],
      gantry:[6.61,1.59,137.18,.54,144.3,3.73,51],pedestrian:[435.22,1.81,121.79,435.56,118,2.67,49],
      
      gateApproach:[9.95,1.51,137.6,3.21,145.1,3.69,52],gateFace:[-3.57,1.65,162.9,.33,155.9,3.8,52],
      armDetail:[8.45,1.65,141.1,6.07,143.33,1.9,55],eastAlert:[434.22,1.73,122.6,435.1,117.7,2.75,47],
      kosanReverse:[435.8,1.7,125,435.87,112,1.9,42],
      northPhoto:[52.53,1.84,112.47,64.1,126.8,2.56,41],
      southPhoto:[98.55,1.74,162.42,88,153,3.34,51],stairs:[80,1.74,164.2,88,153.1,5.1,52],
      southBoard:[88,2.55,159,86,155.3,2.54,45],
      platformOne:[73,3.01,149.41,125,144.88,2.7,59],platformTwo:[128,3.06,134.61,74,139.3,2.58,56],
      platforms:[97,3.1,142.92,118,134,2.33,54],stationAbove:[83,83,185,83,143,0,61],
      ballast:[-20,.45,148.73,-20.03,148.87,-.095,46],
      facade:[57,2.08,112.1,64.8,128,2.29],side:[50.7,1.87,111.5,64.9,130,2.45],
      southEntrance:[87,1.89,167.53,87,150,4.27],platformEast:[149.45,3.04,144.96,91,133.3,2.08],
      gate:[2,1.69,127,0,148,2.3],lateral:[-9.5,1.7,151,0,151,1.21],
      westDeck:[7.25,1.86,149.71,-17,151.48,1.37],walkDeck:[435.9,2.36,109.52,435.9,111.45,1.07],paving:[-4,1.31,146,0,149,.024],rock:[-19,.5,149,-18.67,149.34,-.17],
      line:[-34,1.65,151,24,146,1],detail:[-12,1,150.3,-10,149,0],
      overhead:[9,1.6,148,15,149,7],brackets:[-10,1.6,149,-16,151,7],
      north:[-1,1.7,135,-1,151,2],south:[-1,1.7,166,-1,151,2],
      above:[-1,30,152,-1,150,0],foot:[435,1.8,101,436,116,1.5],
      platform:[33,3.15,142,83,138,2.3],station:[58,2,119,64,131,2],
      night:[58,2,119,64,131,2],rain:[-1,1.7,135,-1,151,2]
    }
    const params={}
    for(const [name,pose] of Object.entries(shots)){
      const fov=pose[6]??(name==='side'?46:name==='gate'?47:name==='platformEast'?49:58)
      params[name]={position:pose.slice(0,3),target:[pose[3],pose[5],pose[4]],verticalFov:fov,
        ...(name==='caution'?{warning:true}:{}),time:name==='night'?'22:00':'12:00',weather:name==='rain'?'rain':'clear'}
      const bytes=await page.evaluate(async([name,[x,y,z,u,v,h],fov])=>{
        const {data,sky,model}=window.checkScene
        for(const c of model.userData.rail.crossings.values())c.setState({warning:name==='caution',direction:-1})
        Object.assign(data.clock,{paused:true,live:false,time:name==='night'?'22:00':'12:00'})
        sky.setTime()
        if(name==='rain'){
          Object.assign(data.weather,{preset:4,coverage:1,density:1.65})
          sky.update(1000,true)
        }
        return window.captureAt((await import('/src/geo.js')).geo([x,z]),[0,y,0,u-x,v-z,h,fov])
      },[name,pose,fov])
      fs.writeFileSync(out+'/rail-'+name+'.jpg',Buffer.from(bytes,'base64'))
    }
    fs.writeFileSync(out+'/rail-cameras.json',JSON.stringify({frame:'map XYZ metres',viewport:page.viewportSize(),shots:params},null,2))
    page.setDefaultTimeout(65000)
    await page.click('#report-open')
    await page.click('#issue-here')
    await page.click('#issue-image')
    await page.fill('#issue-reason','test issue')
    await page.locator('#issue').screenshot({path:out+'/issue.jpg'})
    await page.click('#issue-save')
    await page.waitForSelector('#issue',{state:'hidden'})
    await page.click('#walk')
    await page.keyboard.press('r')
    await page.waitForSelector('#issue-image')
    await page.click('#issue-toggle')
    await page.waitForSelector('#issue-list .issue-row')
    if(!(await page.textContent('#issue-list')).includes('test issue'))throw Error('Missing log')
  }
  if(folders.some(d=>{
    const id=JSON.parse(fs.readFileSync(d+'/roads.json')).code
    return report.areas[id]?.mode!=='surveyed'
  }))throw Error('Missing surveyed scene')
  if(!report.houses||!report.equipment||!report.details||report.issues?.length)process.exitCode=1
})
