import fs from 'node:fs'
import {candidatesFor} from './candidate-routes.mjs'
import {browserTask,origin} from '../library/browser.mjs'
const dir='survey/derived/road-check'
fs.mkdirSync(dir,{recursive:true})
await browserTask(async page=>{
  await candidatesFor(page,process.argv.slice(2))
  page.setDefaultTimeout(180000)
  page.on('console',e=>{if(e.text().startsWith('check')||e.type()==='error'||e.type()==='warning')console.log(e.text().slice(0,170))})
  await page.goto(origin+'/render')
  const result=await page.evaluate(async()=>{
    const T=await import('/three.module.min.js')
    const {loadNetwork,loadWorld,buildWorld}=await import('/src/world.js')
    const {empty,readPatch,asGeoJSON}=await import('/src/area.js')
    const {materials}=await import('/materials.js')
    const {extendRoads,finishDistrict}=await import('/src/generators/expansion.js')
    const {inspectGround,planFacilities}=await import('/src/generators/placement.js')
    const {trimMarkings,surface}=await import('/src/generators/ground.js')
    const {installDrains}=await import('/src/generators/drainage.js')
    const {buildFacilities}=await import('/src/renderer/facilities.js')
    const {local}=await import('/src/geo.js')
    const src=await loadWorld(await loadNetwork())
    const w=buildWorld(src,empty())
    const part=w.parts.find(p=>p.id==='takuhoku-7-8'),{area,id}=part
    const rows=w.items.filter(o=>o.scope===id)
    const counts=rows.reduce((a,i)=>(a[i.kind]=(a[i.kind]??0)+1,a),{})
    console.log('check',JSON.stringify(counts))
    const mats=await materials(w.data),network=new T.Group()
    const extra=extendRoads(network,part,mats,w.data.curb)
    console.log('check vertices',extra.children.reduce((s,m)=>s+m.geometry.attributes.position.count,0)); trimMarkings(network)
    const ground=inspectGround(network)
    const {items,issues}=planFacilities({...area,items:rows},ground)
    installDrains(network,items,ground,mats,issues)
    console.log('check seats',network.userData.drainSeats.length,issues.length,JSON.stringify(issues.slice(0,2)))
    const {tileDetails}=await import('/src/detail-culling.js')
    tileDetails(extra)
    const {blocks,meadow}=finishDistrict(network,part,mats,items)
    console.log('check tiles',blocks.children.length)
    const equipment=await buildFacilities(items.filter(i=>i.kind!=='drain'),network,mats,w.data.signals)
    const scene=new T.Scene()
    const sun=new T.DirectionalLight(0xfff6e9,2.7)
    sun.position.set(4,7,3)
    scene.background=new T.Color(0xb6ccdc)
    scene.add(network,equipment,sun,new T.HemisphereLight(0xe0eeff,0xb9aa96,1.55))
    const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
    renderer.setSize(1100,650)
    renderer.toneMapping=T.ACESFilmicToneMapping
    window.shot=([eye,look])=>{
      const camera=new T.PerspectiveCamera(49,1100/650,.04,1550)
      camera.position.fromArray(eye)
      camera.lookAt(...look)
      renderer.render(scene,camera)
      renderer.getContext().finish()
      if(renderer.getContext().isContextLost()||renderer.getContext().getError())throw Error('WebGL draw error')
      return renderer.domElement.toDataURL('image/jpeg',.91).split(',')[1]
    }
    const grass={at:(x,z)=>{const ray=new T.Raycaster(new T.Vector3(x,2,z),new T.Vector3(0,-1,0));return ray.intersectObject(meadow)[0]?.point.y}}
    const asphalt=surface(network,n=>/(^|-)road$/.test(n))
    const seats=network.userData.drainSeats
    const covered=seats.filter(({center:p})=>grass.at(...p)!=null||asphalt.at(...p)!=null)
    const poles=items.filter(i=>i.kind==='pole'&&ground.road.at(...local([i.lon,i.lat]))!=null)
    for(const item of items.filter(i=>i.kind==='pole')){
      const q=local([item.lon,item.lat])
      const height=ground.walk.at(...q)??grass.at(...q)
      const support=equipment.getObjectByName(item.id)
      if(!support||height==null||Math.abs(support.position.y-height)>.025)
        issues.push({id:item.id,code:'pole-height',point:q,y:height,base:support?.position.y})
    }
    const n=blocks.children.reduce((s,b)=>s+b.userData.buildingIds.length,0)
    const {center:[x,z]}=seats.find(s=>s.center[0]>300)??seats[0]
    return {n,roads:area.roads.length,seats:seats.length,covered:covered.length,poles:poles.length,issues,views:{
      overview:[[49,785,-150],[49,0,-151]],east:[[517,2,-86],[597,1,-86]],west:[[-420,105,-69],[-420,0,-122]],drain:[[x,1.4,z+1],[x,0,z]]}}
  })
  const {views,issues,...counts}=result
  console.log(JSON.stringify({...counts,issues:issues.length,exceptions:issues.slice(0,4)}))
  fs.writeFileSync(dir+'/expansion-issues.json',JSON.stringify(issues))
  for(const [name,view] of Object.entries(views)){
    const data=await page.evaluate(v=>window.shot(v),view)
    if(data.length<9000)throw Error("Empty view "+name)
    fs.writeFileSync(dir+'/expansion-'+name+'.jpg',Buffer.from(data,'base64'))
  }
  if(counts.covered||counts.poles||issues.length)throw Error('district anomalies '+issues.length)
})
