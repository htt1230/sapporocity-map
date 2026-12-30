import assert from 'node:assert/strict'
import fs from 'node:fs'
import {browserTask,origin} from '../library/browser.mjs'
import {estimates} from '../../src/generated/roof-estimates.js'
const dir='docs/district/roof-pilot/'
const read=file=>JSON.parse(fs.readFileSync(dir+file+'/shots.json'))
const before=read('framed-before'),after=read('framed-after')
assert.deepEqual(before.shots,after.shots)
assert.equal(before.summary.openings,after.summary.openings)
assert.equal(before.summary.total,after.summary.total)
const ids=Object.values(estimates).map(x=>x.no)
fs.mkdirSync(dir+'nadir',{recursive:true})
await browserTask(async page=>{
  page.on('pageerror',err=>console.error(err.message.slice(0,200)))
  page.setDefaultTimeout(30000)
  for(const no of ids){
    await page.goto(origin+'/samples/housing/'+no+'.html')
    await page.waitForSelector('canvas[data-ready]')
    assert.equal(await page.locator('a.primary').getAttribute('href'),'estimated/'+no+'.glb')
    const renders=await page.evaluate(async no=>{
      const T=await import('/three.module.min.js')
      const {GLTFLoader}=await import('/assets/models/vendor/GLTFLoader.js')
      const loader=new GLTFLoader(),renderer=new T.WebGLRenderer({antialias:true})
      renderer.setSize(256,256)
      const half=.4357*20,cam=new T.OrthographicCamera(-half,half,half,-half,.1,100)
      const rad=6.3*Math.PI/180
      cam.position.set(0,40,0)
      cam.up.set(-Math.sin(rad),0,-Math.cos(rad))
      cam.lookAt(0,0,0)
      const scene=new T.Scene(),light=new T.DirectionalLight(0xffffff,3.1)
      light.position.set(4,5,4)
      scene.add(light,new T.AmbientLight(0xffffff,1.22))
      scene.background=new T.Color('#252932')
      const result=[]
      for(const sub of ['glb','estimated']){
        const gltf=await loader.loadAsync(sub+'/'+no+'.glb')
        const group=gltf.scene
        const bounds=new T.Box3().setFromObject(group)
        if(bounds.isEmpty()||Math.abs(bounds.getCenter(new T.Vector3()).x)>1)throw Error(no+' GLB origin')
        scene.add(group)
        renderer.render(scene,cam)
        result.push({height:bounds.max.y,bytes:renderer.domElement.toDataURL().split(',')[1]})
        scene.remove(group)
      }
      renderer.dispose()
      return result
    },no)
    assert(Math.abs(renders[0].height-renders[1].height)<.001)
    for(const [i,image] of renders.entries())fs.writeFileSync(dir+'nadir/'+no+'-'+i+'.png',Buffer.from(image.bytes,'base64'))
    await page.locator('a[href$="?original=1"]').click()
    await page.waitForSelector('canvas[data-ready]')
    assert.equal(await page.locator('a.primary').getAttribute('href'),'glb/'+no+'.glb')
  }
  console.log({views:ids.length*2,decoded:ids.length*2,errors:0})
})
