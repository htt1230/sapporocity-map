import {browserTask,origin} from '../library/browser.mjs'
import fs from 'node:fs'
const out=process.env.SAPPORO_RAIL_OUTPUT||'survey/derived/face-candidates'
fs.mkdirSync(out,{recursive:true})
await browserTask(async page=>{
  page.on('pageerror',err=>console.error(err.message))
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(-280))})
  await page.setViewportSize({width:1090,height:720})
  await page.route('**/src/railway/viewer.js',route=>route.fulfill({contentType:'text/javascript',
    body:fs.readFileSync('src/railway/viewer.js','utf8').replace('const g=railway(', 'window.qa=()=>({root,record:sample(record,id)});const g=railway(')}))
  await page.goto(origin+'/railway.html')
  const ids='running tie ballast alarm arm post wire gate platform station south kato cantilever warningSquare plate deck notice tactile name board kosan'.split(' ')
  const frame=()=>page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))))
  for(const [i,id] of ids.entries()){
    if(i)await page.locator('nav button').nth(i).click()
    await page.waitForFunction(id=>document.body.dataset.ready===id,id,{timeout:30000})
    if(['alarm','kato','gate','kosan','warningSquare'].includes(id))await page.click('#flash')
    if(id==='arm')await page.locator('#move input').evaluate(o=>{o.value=70;o.dispatchEvent(new Event('input',{bubbles:true}))})
    await frame()
    await page.evaluate(id=>{
      const {root,record}=window.qa()
      let triangles=0,pc=0
      root.traverse(o=>{
        if(!o.isMesh)return
        const n=o.isInstancedMesh?o.count:1
        triangles+=n*(o.geometry.index??o.geometry.attributes.position).count/3
        if(o.name==='rail-instance-pc')pc+=n
      })
      if(!triangles||!Number.isFinite(triangles))throw Error('empty '+id)
      if(id==='tie'&&pc!==1)throw Error('tie count '+pc)
      if(id==='platform'&&!record.features.some(o=>o.legend))throw Error('missing legend')
      if(id==='kosan'&&record.features.some(o=>o.crossbuck||o.beamCross||o.kind==='arm'))throw Error('mixed crossings')
      if(id==='arm'&&Math.abs(Math.abs([...root.userData.crossings.values()][0].arms[0][0].rotation.z)-.447)>.001)throw Error('arm rotation')
      if(id==='warningSquare'||id==='kosan'){
        const alarm=[...root.userData.crossings.values()][0]
        if(!alarm.arrows.length||alarm.arms.length)throw Error('pedestrian crossing equipment')
        for(const direction of [-1,1]){
          alarm.setState({warning:true,direction})
          if(!alarm.arrows.every(([l,s])=>(l.material.emissiveIntensity>0)===(s===direction)))throw Error('arrow direction')
        }
      }
      if(id==='deck'&&!['concrete','rubber','steel'].every(k=>root.getObjectByName('rail-'+k)))throw Error('missing panel')
      if(id==='ballast'){
        const m=root.getObjectByName('rail-bed').material
        if(!m.map||!m.normalMap||!m.roughnessMap||!m.aoMap||!root.getObjectByName('ballast-grains').count)throw Error('ballast')
      }
    },id)
    const buf=await page.screenshot({path:out+'/part-'+id+'.jpg',quality:89})
    if(buf.length<12000)throw Error('empty preview '+id)
  }
  for(const key of ['night','rain','top','reset'])await page.click('#'+key)
  await page.mouse.move(640,400);await page.mouse.down();await page.mouse.move(760,360);await page.mouse.up()
  await page.mouse.wheel(0,-380);await frame()
  await page.screenshot({path:out+'/part-night.jpg',quality:87})
  console.log(JSON.stringify({previews:ids.length,controls:8}))
  await page.route('**/src/editor/editor.js',route=>route.fulfill({contentType:'text/javascript',
    body:fs.readFileSync('src/editor/editor.js','utf8')+'\nwindow.railTest={choose,parts:()=>world.parts}'}))
  await page.goto(origin+'/editor.html')
  await page.waitForFunction(()=>window.railTest)
  const rows=await page.evaluate(async()=>{
    const {parts,choose}=window.railTest
    const district=parts().find(d=>d.area.railway)
    await choose(district.id)
    const features=()=>parts().find(d=>d.id===district.id).area.railway.features
    const menu=document.querySelector('#rail-menu'),count=features().length
    if(menu.hidden||+menu.dataset.count!==count||!menu.querySelector('a[href="./railway.html"]'))throw Error('registration')
    menu.open=true
    menu.querySelector('select').value='mast'
    menu.querySelector('button').click()
    document.querySelector('#rail-edit button').click()
    if(features().length!==count+1)throw Error('add')
    document.querySelector('#undo').click()
    if(features().length!==count)throw Error('undo')
    return count
  })
  console.log(JSON.stringify({editor:rows}))

})
