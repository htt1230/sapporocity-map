import fs from 'node:fs'
import {candidatesFor} from './candidate-routes.mjs'
import {browserTask,origin} from '../library/browser.mjs'
// Run the actual application entry point. Substitute only the old district:
// a previous small camera-window snapshot avoids rebuilding unrelated roads,
// houses and all the old signal heads for this regression.
await browserTask(async page=>{
  await candidatesFor(page,process.argv.slice(2))
  page.setDefaultTimeout(180000)
  page.on('pageerror',e=>console.error(e.message))
  page.on('console',e=>{if(e.type()==='error')console.error(e.text().slice(0,150))})
  const file='survey/derived/road-check/junction/mesh.json'
  const prior=[]
  if(fs.existsSync(file)){
    for(const [key,faces] of Object.entries(JSON.parse(fs.readFileSync(file)).faces)){
      const positions=[]
      for(const face of faces)if(face.some(([x,z])=>x< -294||z< -165))
        for(const [x,z,y] of face)positions.push(x,y,z)
      if(positions.length)prior.push([key.split(':')[1],positions])
    }
  }
  await page.route('**/main.js',route=>{
    const source=fs.readFileSync('main.js','utf8')
      .replace('const area=world.renderArea',`const area={...world.renderArea,items:world.renderArea.items.filter(o=>o.scope==='takuhoku-7-8')}`)
      .replace('const meshSteps = buildSteps(data, mats)',`
        function* fixture(){
          const g=new T.Group()
          for(const [key,points] of ${JSON.stringify(prior)}){
            const geo=new T.BufferGeometry()
            geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
            geo.computeVertexNormals()
            const part=new T.Mesh(geo,new T.MeshBasicMaterial({color:0x575754,side:T.DoubleSide}))
            part.name=key
            g.add(part)
          }
          return g
        }
        const meshSteps=fixture()`)
      .replace(/const housing = [\s\S]*?const primarySurvey/, 'const housing=null;const primarySurvey')
      .replace(': area.fgd?.buildings.length ? blocks(area.fgd) : null',': null')
      .replace('const streets=buildRoads(area,mats,data)','const streets=new T.Group()')
      .replace(/const \{ contacts, updateStreetLights[\s\S]*?let meadow/, `
        const signFace=new T.MeshPhysicalMaterial()
        signFace.userData.retro={value:0}
        const contacts=new Map(),updateStreetLights=()=>{},signals=()=>false,guidePosition=new T.Vector3()
        let meadow`)
      .replace('meadow=buildMeadow(area,network,mats,0,buildings?.visible?buildings:null,terrain)','meadow=new T.Group()')
    return route.fulfill({contentType:'text/javascript',body:source})
  })
  await page.setViewportSize({width:1050,height:620})
  await page.goto(origin+'/index.html#districts',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>document.querySelector('.loading-error')||document.querySelector('#loading')?.hidden)
  const result=await page.evaluate(()=>[document.querySelector('#loading').hidden,document.querySelector('nav [aria-pressed=true]')?.textContent])
  if(!result[0]||result[1]!=='拓北7・8条')throw Error(JSON.stringify(result))
  await page.screenshot({path:'survey/derived/road-check/expansion-index.jpg'})
  console.log('index check',result,prior.length)
})
