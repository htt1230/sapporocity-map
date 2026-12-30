// Diagnose the normal Maps viewer. No image capture, tile retrieval or facade extraction.
// Never promote a successful UI or GPU probe to an observation of a house.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const root='data/areas/takuhoku-7-2/'
const read=name=>JSON.parse(fs.readFileSync(root+name+'.json'))
const plan=read('housing-resume'),shots=read('housing-shots'),survey=read('housing-survey')
assert.equal(shots.release,plan.release)
// For houses without a sidewalk camera, offer a search seed along the
// assigned street chord. This is neither a walkable point nor a surveyed wall.
function streetSeed([a,b],house){
  const k=Math.cos(house.lat*Math.PI/180)
  const dx=(b[0]-a[0])*k,dy=b[1]-a[1]
  const t=Math.min(1,Math.max(0,((house.lon-a[0])*k*dx+(house.lat-a[1])*dy)/(dx*dx+dy*dy)))
  const lon=a[0]+t*(b[0]-a[0]),lat=a[1]+t*dy
  const heading=(360+Math.atan2((house.lon-lon)*k,house.lat-lat)*180/Math.PI)%360
  assert([lon,lat,heading].every(Number.isFinite))
  return {lon,lat,heading,horizontalFov:90}
}
const houses=new Map()
for(const [index,{street,group,ends}] of shots.routes.entries()){
  const route=String(index+1).padStart(2,'0')
  for(const house of group){
    const {no,id,walls}=house
    assert.equal(plan.buildings[no].id,id)
    assert(plan.streetQueue[street].some(b=>b.no===no)&&!houses.has(no))
    const main=survey.buildings[id]?.primaryView
    const known=survey.views[main]
    const locations=Object.entries(walls).filter(([,w])=>Number.isFinite(w.lat)&&Number.isFinite(w.lon))
    houses.set(no,{route,known,locations,seed:streetSeed(ends,house)})
  }
}
assert.equal(houses.size,Object.keys(plan.buildings).length)
const args=process.argv.slice(2)
const opt=k=>args.find(a=>a.startsWith('--'+k+'='))?.split('=')[1]
const no=opt('house')
if(!no){
  const route=opt('route')
  const group=[...houses].filter(([,h])=>!route||route===h.route)
  assert(group.length,'Unknown route')
  const summary={total:group.length,reference:0,proposed:0,streetSeedOnly:0}
  for(const [n,{known,locations}] of group){
    const kind=known?'reference':locations.length?'proposed':'streetSeedOnly'
    summary[kind]++
    if(route)console.log(n,kind,locations.map(([k])=>k).join(','))
  }
  console.log(summary)
  process.exit(0)
}
const {route,known,locations,seed}=houses.get(no)??{}
assert(route,'Unknown house')
const wall=opt('wall')
const entry=wall?locations.find(([k])=>k===wall):locations[0]??['street-seed',seed]
const ref=wall?undefined:known
assert(ref||entry,'No camera candidate. Check the street plan manually.')
const w=entry?.[1]
const url=ref?new URL(ref.url):new URL('https://www.google.com/maps/@?api=1&map_action=pano')
assert(url.origin==='https://www.google.com'&&url.pathname.startsWith('/maps/'))
if(!ref){
  url.searchParams.set('viewpoint',[w.lat,w.lon].join(','))
  url.searchParams.set('heading',w.heading)
  url.searchParams.set('pitch','0')
  url.searchParams.set('fov',w.horizontalFov)
}
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
const b=await chromium.launch({channel:'chrome',headless:false,args:['--window-size=1080,780']})
try{
  const p=await b.newPage({locale:'ja-JP',viewport:{width:1180,height:676}})
  const started=Date.now()
  let images=0,click=false
  const errors={}
  const fail=k=>errors[k]=(errors[k]||0)+1
  p.on('response',r=>{
    if(new URL(r.url()).hostname!=='streetviewpixels-pa.clients6.google.com')return
    if(r.status()>=400)fail(r.status())
    else if(r.ok()&&r.headers()['content-type']?.startsWith('image/'))images++
  })
  p.on('requestfailed',r=>{
    if(new URL(r.url()).hostname==='streetviewpixels-pa.clients6.google.com')fail(r.failure()?.errorText)
  })
  const date=p.getByText(/撮影日[:：]/).first()
  await p.goto(url.href,{waitUntil:'domcontentloaded',timeout:45000})
  await p.bringToFront()
  if(!await date.waitFor({timeout:16000}).then(()=>true,()=>false)){
    if(await p.evaluate(()=>document.elementFromPoint(589,280)?.tagName==='CANVAS')){
      await p.mouse.click(589,280)
      click=true
      await date.waitFor({timeout:55000}).catch(()=>{})
    }
  }
  await p.waitForTimeout(7500)
  async function state(){
    const {capture,visible,empty}=await p.evaluate(()=>{
      const text=document.body.innerText
      return {capture:text.match(/撮影日[:：]\s*(\d{4}年\s*\d+月)/)?.[1]??null,
        visible:document.visibilityState==='visible'&&[...document.querySelectorAll('canvas')].some(c=>
          c.getBoundingClientRect().width>600&&c.height>300&&getComputedStyle(c).visibility==='visible'),
        empty:text.includes('画像がありません')}
    })
    const m=new URL(p.url()).pathname.match(/@([-\d.]+),([-\d.]+),[\d.]+a,([\d.]+)y,([\d.]+)h,([\d.]+)t/)
    const camera=m?m.slice(1).map(Number):null
    const target=ref?.coordinates??[w.lat,w.lon]
    const offset=camera?Math.round(111320*Math.hypot(camera[0]-target[0],(camera[1]-target[1])*Math.cos(target[0]*Math.PI/180))):null
    const expected=ref?.heading??w.heading
    const match=!!camera&&Math.abs((camera[3]-expected+540)%360-180)<5&&offset<=(ref?3:25)&&(!ref||p.url().includes(ref.pano))
    const ready=!!(match&&capture&&visible&&!empty&&images>0&&!errors[403])
    return {no,route,view:ref?'reference':entry[0],elapsedSec:Math.round((Date.now()-started)/100)/10,
      click,camera,offsetMetres:offset,capture,images,errors,empty,visible,readyForVisualReview:ready,houseConfirmed:false}
  }
  const initial=await state()
  console.log(JSON.stringify(initial))
  if(initial.readyForVisualReview&&args.includes('--gpu')){
    // Installed only after the map has settled. Does not read pixels or texture contents.
    await p.evaluate(()=>{
      window.gpuChecks=[]
      for(const canvas of document.querySelectorAll('canvas')){
        if(canvas.width<700)continue
        const gl=canvas.getContext('webgl2')||canvas.getContext('webgl')
        if(!gl)continue
        const count={api:gl.constructor.name,draws:0,textured:0,uploads:0,lost:gl.isContextLost()}
        window.gpuChecks.push(count)
        for(const method of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced','texImage2D','texSubImage2D']){
          const fn=gl[method]
          if(!fn)continue
          gl[method]=function(...params){
            const ret=fn.apply(this,params)
            if(method.startsWith('draw')){
              count.draws++
              if(gl.getParameter(gl.TEXTURE_BINDING_2D))count.textured++
            }else count.uploads++
            return ret
          }
        }
      }
    })
    await p.mouse.move(660,310)
    await p.mouse.down()
    await p.mouse.move(610,312,{steps:15})
    await p.mouse.up()
    await p.waitForTimeout(1500)
    await p.keyboard.press('Equal')
    await p.waitForTimeout(3800)
    const gpu=await p.evaluate(()=>window.gpuChecks)
    const final=await state()
    console.log(JSON.stringify({gpu,cameraAfter:final.camera,imagesAfter:final.images}))
    if(!gpu.some(g=>g.textured>0&&!g.lost))process.exitCode=2
  }
  if(!initial.readyForVisualReview)process.exitCode=2
  else if(!args.includes('--gpu')){
    console.log('目視確認後、調査ウィンドウを閉じてください。調査台帳は自動更新しません。')
    if(!p.isClosed())await p.waitForEvent('close',{timeout:0})
  }
}finally{await b.close()}
