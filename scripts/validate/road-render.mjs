import fs from 'node:fs'
import {browserTask,origin} from '../library/browser.mjs'

const out=process.argv[2]??'survey/derived/road-check'
fs.mkdirSync(out,{recursive:true})
await browserTask(async page=>{
  await page.goto(origin+'/render')
  const views=await page.evaluate(async()=>{
    const T=await import('/three.module.min.js')
    const {district}=await import('/scripts/validate/road-fixture.mjs')
    const {materials}=await import('/materials.js')
    const {ground,meadow,mats,data}=await district(k=>fetch('/'+k+'.json').then(r=>r.json()),d=>materials(d))
    const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
    renderer.setSize(960,600)
    renderer.toneMapping=T.ACESFilmicToneMapping
    const scene=new T.Scene()
    const sun=new T.DirectionalLight(0xfff6e9,2.7)
    sun.position.set(4,7,3)
    scene.background=new T.Color(0xb6ccdc)
    scene.add(ground,meadow,sun,new T.HemisphereLight(0xe0eeff,0xb9aa96,1.55))
    const camera=new T.PerspectiveCamera(46,1.6,.008,380)
    window.shot=([eye,look])=>{
      camera.position.fromArray(eye)
      camera.lookAt(...look)
      renderer.render(scene,camera)
      return renderer.domElement.toDataURL('image/jpeg',.94).split(',')[1]
    }
    const {point}=await import('/surface.js')
    const [i,s,d]=data.drains.points[0],arm=(data.connections.sections?.arms??data.arms)[i]
    const [x,z]=point(i,arm.edges[s>0?1:0]-s*(data.drains.offset+data.drains.width/2),d)
    const {center:[a,b],t:[u,v]}=ground.userData.drainSeats[0]
    const mat=ground.getObjectByName('drain-iron')
    if(!mat.material.map||!mat.material.vertexColors||!mat.geometry.attributes.color||
       !mat.geometry.attributes.normal||mat.material!==mats.iron)throw Error('drain material')
    return {
      'junction-drain':[[x+.42,.84,z+.9],[x,0,z]],
      'district-drain':[[a-.9*v+.31*u,.63,b+.9*u+.31*v],[a,0,b]],
      'center-driver':[[-232,1.48,-3.4],[-132,0,-1]],
      'center-overhead':[[-217,38,-2.001],[-217,0,-2]],
    }
  })
  for(const [key,view] of Object.entries(views)){
    const data=await page.evaluate(view=>window.shot(view),view)
    fs.writeFileSync(out+'/'+key+'.jpg',Buffer.from(data,'base64'))
  }
  console.log(JSON.stringify({renders:Object.keys(views).length}))
})
