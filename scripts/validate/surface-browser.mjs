import fs from 'node:fs'
import path from 'node:path'
import {browserTask,origin} from '../library/browser.mjs'
const out='survey/derived/face-candidates'
import {candidatesFor} from './candidate-routes.mjs'
fs.mkdirSync(out,{recursive:true})
await browserTask(async page=>{
  await candidatesFor(page,process.argv.slice(2))
  await page.goto(origin+'/render')
  const result=await page.evaluate(async()=>{
    const {inspectWorld}=await import('/src/generators/inspect-world.js')
    const {audit}=await import('/scripts/validate/surface-audit.mjs')
    const {materials}=await import('/materials.js')
    const {local}=await import('/src/geo.js')
    const T=await import('/three.module.min.js')
    const scene=new T.Scene(),renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
    renderer.setSize(880,540)
    document.body.style.margin='0'
    document.body.appendChild(renderer.domElement)
    const sample=await inspectWorld(undefined,materials)
    scene.add(sample.network,new T.HemisphereLight(0xfdfdff,0xffe8dd,1.65))
    const light=new T.DirectionalLight(0xfff6ed,2)
    light.position.set(-5,7,5)
    scene.add(light)
    scene.background=new T.Color(0x8899aa)
    window.shot=(j,view)=>{
      const [x,z]=local([[141.381101561,43.157188409],[141.384061871,43.158135284],[141.380439,43.156854]][j])
      const c=new T.PerspectiveCamera(55,880/540,.04,300)
      c.position.set(x,view?1.65:24,z+(view?1:.01))
      c.lookAt(x+(view?5:0),0,z-(view?4:0))
      renderer.render(scene,c)
      if(!renderer.info.render.triangles)throw Error('Empty road preview')
    }
    window.shot(0,0)
    return audit(sample)
  })
  for(let j=0;j<3;j++)for(let view=0;view<2;view++){
    await page.evaluate(([j,v])=>window.shot(j,v),[j,view])
    await page.locator('canvas').first().screenshot({path:out+'/junction-'+j+'-'+view+'.jpg'})
  }
  fs.writeFileSync(out+'/audit.json',JSON.stringify(result,null,2))
  console.log(JSON.stringify({...result,examples:Object.fromEntries(Object.entries(result.examples).map(([k,list])=>[k,list.slice(0,3)]))}))
  if(Object.keys(result.errors).length)process.exitCode=1
})
