// Bake only ground samples and references to existing house IDs. Never change the normal scene.
import {browserTask,origin} from '../library/browser.mjs'
import fs from 'node:fs'

import assert from 'node:assert/strict'

const folder='assets/snow/'
await browserTask(async page=>{
  page.setDefaultTimeout(360000)
  const inject=(file,fn)=>page.route('**/'+file+'*',route=>route.fulfill({
    contentType:'text/javascript',body:fn(fs.readFileSync(file,'utf8'))
  }))
  await inject('src/renderer/facilities.js',s=>s
    .replace('const contacts = utilityPole',';(window.snowPoles??=[]).push({item,kind:model.id,height,scale,yaw,xyz:placement.position.toArray()});const contacts = utilityPole')
    .replace('utilitySpan(span,',';(window.snowWires??=[]).push(item);utilitySpan(span,'))
  await inject('main.js',s=>s+'\nwindow.snowSource={model,world,data,buildings,streetHouses,houseOutline,terrain,area,renderer,review,T}')
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.snowSource)
  const config=await page.evaluate(()=>{
    const {T,model,renderer}=window.snowSource
    renderer.setAnimationLoop(null)
    model.updateWorldMatrix(true,true)
    const bounds=new T.Box3()
    model.traverse(m=>{
      if(!m.isMesh||!/(^|-)(road|asphalt|walk|sidewalk)$/.test(m.name))return
      if(!m.geometry.boundingBox)m.geometry.computeBoundingBox()
      bounds.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld))
    })
    bounds.expandByScalar(24)
    const x=Math.floor(bounds.min.x),z=Math.floor(bounds.min.z)
    return {x,z,w:5*(Math.ceil(bounds.max.x)-x),h:5*(Math.ceil(bounds.max.z)-z),step:.2}
  })
  console.log(config)
  assert(config.w>0&&config.h>0&&config.w*config.h<180000000)
  const data=await page.evaluate(async ({x,z,w,h,step})=>{
    const {model,world,data,buildings,streetHouses,houseOutline,terrain,area,renderer,review,T}=window.snowSource
    renderer.setAnimationLoop(null)
    model.updateWorldMatrix(true,true)
    const inside=(a,b,p=0)=>a>=x-p&&a<=x+w*step+p&&b>=z-p&&b<=z+h*step+p
    const houses=streetHouses.flatMap(row=>{
      const poly=houseOutline(area.fgd,row)
      if(!poly?.some(([a,b])=>inside(a,b,3)))return []
      return [{id:row.id,poly,ground:poly.map(([a,b])=>terrain.at(a,b))}]
    })
    const surroundings=[]
    for(const {area:part} of world.parts){
      if(part===world.primary||!part.fgd?.buildingInfo)continue
      part.fgd.buildings.forEach((rings,i)=>{
        const info=part.fgd.buildingInfo[i]
        const outline=info.plateau?.rings??rings
        if(outline[0].some(([a,b])=>inside(a,b,2)))surroundings.push({outline,height:info.height})
      })
    }
    const junction={signals:data.signals,utilities:{poles:[],wires:[]}}
    const poles=(window.snowPoles??[]).filter(({xyz:[a,,b]})=>inside(a,b,9))
    const wires=(window.snowWires??[]).filter(q=>[q.from,q.to].every(id=>poles.some(p=>p.item.id===id)))
    const grid=new Int16Array((w+1)*(h+1)),kind=new Uint8Array(grid.length)
    grid.fill(-32000)
    const pt=new T.Vector3(),layers={}
    model.traverse(m=>{
      if(!m.isMesh||m.isInstancedMesh)return
      const n=m.name
      const k=/(^|-)(road|asphalt)$/.test(n)?1:/(^|-)(walk|sidewalk)$/.test(n)?2:
        /(^|-)(slab|concrete|joint)$/.test(n)?3:/^yard-(parking|paving|concrete|entry)$/.test(n)?4:
        n==='meadow'||n.startsWith('yard-')?5:0
      if(!k)return
      const g=m.geometry,pos=g.attributes.position,idx=g.index
      if(!g.boundingBox)g.computeBoundingBox()
      const b=g.boundingBox.clone().applyMatrix4(m.matrixWorld)
      if(b.max.x<x||b.min.x>x+w*step||b.max.z<z||b.min.z>z+h*step)return
      function at(j){
        pt.fromBufferAttribute(pos,idx?idx.getX(j):j).applyMatrix4(m.matrixWorld)
        return [(pt.x-x)/step,(pt.z-z)/step,pt.y]
      }
      const end=Math.min(g.drawRange.start+g.drawRange.count,idx?.count??pos.count)
      for(let j=g.drawRange.start;j<end-2;j+=3){
        const [a,b,y]=at(j),[c,d,t]=at(j+1),[e,f,s]=at(j+2)
        const det=(c-a)*(f-b)-(e-a)*(d-b)
        if(Math.abs(det)<1e-7)continue
        const right=Math.min(w,Math.floor(Math.max(a,c,e))),bottom=Math.min(h,Math.floor(Math.max(b,d,f)))
        for(let v=Math.max(0,Math.ceil(Math.min(b,d,f)));v<=bottom;v++)
          for(let u=Math.max(0,Math.ceil(Math.min(a,c,e)));u<=right;u++){
            const r=((u-a)*(f-b)-(v-b)*(e-a))/det,q=((v-b)*(c-a)-(u-a)*(d-b))/det
            if(r< -1e-6||q< -1e-6||r+q>1.000001)continue
            const i=v*(w+1)+u,mm=Math.round(1000*(y+r*(t-y)+q*(s-y)))
            if(mm<grid[i]||mm>750)continue
            grid[i]=mm;kind[i]=k
            layers[n]=(layers[n]??0)+1
          }
      }
    })
    // Meadow stops at foundations. Mark these explicitly for a buried base.
    for(const {id,poly,ground} of houses){
      const ring=review.models[id]?.shape??poly
      const P=ring.map(([a,b])=>[(a-x)/step,(b-z)/step])
      const lo=Math.max(0,Math.floor(Math.min(...P.map(p=>p[1])))),hi=Math.min(h,Math.ceil(Math.max(...P.map(p=>p[1]))))
      for(let v=lo;v<=hi;v++){
        const cuts=[]
        P.forEach(([a,b],i)=>{
          const [c,d]=P[(i+1)%P.length]
          if((b>v)!==(d>v))cuts.push(a+(v-b)*(c-a)/(d-b))
        })
        cuts.sort((a,b)=>a-b)
        for(let j=0;j<cuts.length;j+=2)for(let u=Math.max(0,Math.ceil(cuts[j]));u<=Math.min(w,cuts[j+1]);u++){
          const i=v*(w+1)+u
          if(!kind[i]){kind[i]=6;grid[i]=Math.round(1000*ground[0])}
        }
      }
    }
    const bytes=new Uint8Array(kind.length*3)
    bytes.set(new Uint8Array(grid.buffer));bytes.set(kind,grid.byteLength)
    const compressed=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
    let binary=''
    for(let i=0;i<compressed.length;i+=8192)binary+=String.fromCharCode(...compressed.subarray(i,i+8192))
    return {junction,surroundings,houses,poles,wires,layers,payload:btoa(binary),missing:kind.filter(k=>!k).length}
  },config)
  const {junction,surroundings,houses,poles,wires,layers,payload,missing}=data
  console.log({blocks:surroundings.length,homes:houses.length,poles:poles.length,wires:wires.length,layers,missing})
  assert(houses.length>10&&layers.road&&layers.meadow&&missing<config.w*config.h)
  const release=JSON.parse(fs.readFileSync('data/areas/takuhoku-7-2/current.json')).release
  const bytes=Buffer.from(payload,'base64')
  fs.writeFileSync(folder+'district.bin',bytes)
  fs.writeFileSync(folder+'district.json',JSON.stringify({...config,release,junction,surroundings,houses,poles,wires}))
})
