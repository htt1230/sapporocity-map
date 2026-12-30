const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
const fs=require('node:fs'), path=require('node:path')
const root=path.resolve(__dirname,'../..')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const out=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(require('node:os').tmpdir(),'junction-'))
const district='data/areas/takuhoku-7-2'
const {release}=JSON.parse(fs.readFileSync(path.join(root,district,'current.json')))
const base='http://127.0.0.1:21307/'
const views={cross:[-119,0,-135,33,40,23],inner:[-120,0,-46,0,90,28],inner2:[-120,0,-179,0,90,30],inner3:[-42,0,-134,0,90,28],east:[-121,0,-2,0,90,36],west:[-314,0,-5,0,90,36],branch:[-18,0,-43,0,90,34],overview:[-217.3,0,-2,0,90,32],driver:[-218,1.1,-3.8,-90,2,15]}
// The correction sits between the cuts, reversed relative to its host.
// A one-sided widening must not move the dashed center marking.
async function checkBoundaryInputs(){
  const {boundaries,trace}=await import('../../src/generators/fgd.js')
  const {buildRoads}=await import('../../src/generators/roads.js')
  const {geo}=await import('../../src/geo.js')
  const {triangles}=await import('../../src/generators/ground.js')
  const fgd={
    edge:[[[0,-8],[50,-8]],[[0,8],[50,8]]],
    walk:[[[0,-4],[50,-4]],[[0,4],[50,4]]],
    manualWalk:[[[30,4],[28,6],[22,6],[20,4]]],
  }
  const query=boundaries(fgd)
  const at=x=>query({p:[x,0],tangent:[1,0]},1,8).inner
  assert.equal(at(25).d,6)
  assert.equal(trace(at(15),at(35))(.5)[1],6)
  const road={id:'test',width:8,left:4,right:4,centerLine:true,points:[[0,0],[50,0]].map(geo)}
  const result=buildRoads({roads:[road]},{},{boundaries:query})
  const center=result.getObjectByName('center-line')
  assert.ok(center)
  triangles(center,p=>assert.ok(p.every(([x,z])=>Math.abs(z)<=.07501)))
  let reached=false
  triangles(result.getObjectByName('road'),p=>{if(p.some(([x,z])=>x>22&&x<28&&z>5.99))reached=true})
  assert.ok(reached)
}

async function run(){
  await checkBoundaryInputs()
  fs.mkdirSync(out,{recursive:true})
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
  try{
    const page=await browser.newPage({viewport:{width:1240,height:850}})
    const errors=[],loaded=[],missing=[]
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    page.on('pageerror',e=>{errors.push(e.message)})
    await page.route('**/*',route=>{
      const u=new URL(route.request().url())
      if(u.origin!==new URL(base).origin)return route.abort()
      const file=path.resolve(root,decodeURIComponent(u.pathname.slice(1))||'index.html')
      if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){missing.push(u.pathname);return route.abort()}
      if(/\/(roads|fgd|traffic)\.json$/.test(u.pathname))loaded.push(u.pathname)
      if(file===path.join(root,'main.js')){
        let source=fs.readFileSync(file,'utf8')
        if(process.env.ROAD_ONLY)source=source
          .replace('const housing = area.fgd?.buildings.length && district.housing','const housing = false')
          .replace(': area.fgd?.buildings.length ? blocks(area.fgd) : null',': null')
        if(process.env.ROAD_ONLY)assert.ok(source.includes('const housing = false')&&!source.includes('? blocks(area.fgd)'))
        return route.fulfill({contentType:'text/javascript',body:source+`
        window.junctionCheck={
          eachMesh(visit){model.traverse(o=>{if(o.isMesh)visit(o)})},
          view(v){views.push(v);select(views.length-1)},
          meshes(){
            const faces={}
            model.updateMatrixWorld(true)
            model.traverseVisible(o=>{
              if(!o.isMesh||!/(^|-)(road|walk|concrete|joint|line)$/.test(o.name)||o.name.startsWith('drain-'))return
              const {index,attributes:{position:p}}=o.geometry
              const key=(o.parent.name==='district-roads'?'district:':'existing:')+o.name
              const v=new T.Vector3()
              for(let i=0;i<(index?.count??p.count);i+=3){
                const tri=[]
                for(let k=i;k<i+3;k++){
                  v.fromBufferAttribute(p,index?index.getX(k):k).applyMatrix4(o.matrixWorld)
                  tri.push([v.x,v.z,v.y])
                }
                if(![[-119,-135],[-217,-2],[-121,-2],[-120,-46],[-120,-179],[-42,-134],[-18,-43],[-314,-5]].some(([x,z])=>
                  !tri.every(q=>q[0]<x-17)&&!tri.every(q=>q[0]>x+17)&&!tri.every(q=>q[1]<z-14)&&!tri.every(q=>q[1]>z+14)))continue
                ;(faces[key]??=[]).push(tri)
              }
            })
            return {faces,width:data.curb.width,drainCuts:model.userData.drainSeats.map(d=>d.ring)}
          }
        }
      `})
      }
      return route.fulfill({path:file})
    })
    await page.goto(base+'index.html?roadDebug')
    await page.waitForFunction(()=>document.querySelector(".loading-error")||window.junctionCheck&&document.querySelector('#loading').hidden,null,{timeout:process.env.ROAD_ONLY?420000:150000})
    if(await page.locator('.loading-error').count())throw Error(await page.locator('#loading').innerText())
    assert.deepEqual(loaded.sort(),['fgd','roads','traffic'].map(k=>'/'+district+'/releases/'+release+'/'+k+'.json'))
    const controls=await page.evaluate(()=>{
      const inputs=document.querySelectorAll('#road-debug input')
      for(const el of inputs){
        const before=[]
        junctionCheck.eachMesh(o=>before.push([o,o.visible]))
        el.click()
        const hidden=before.filter(([o,v])=>v&&!o.visible)
        const pattern={road:/(^|-)road$/,walk:/(^|-)walk$/,curb:/(^|-)(concrete|joint)$/,center:/center-line$/}[el.name]
        if(!hidden.length||hidden.some(([o])=>!pattern.test(o.name))||
           before.some(([o,v])=>v&&pattern.test(o.name)&&o.visible)) throw Error(el.name)
        el.click()
        if(before.some(([o,v])=>o.visible!==v))throw Error('visibility not restored')
      }
      document.querySelector('#road-debug').hidden=true
      document.querySelector('#road-debug').style.display='none'
      return inputs.length
    })
    assert.equal(controls,4)
    for(const [name,v] of Object.entries(process.env.ROAD_ONLY?{overview:views.overview,driver:views.driver,east:views.east,grate:[-15.45,0,-4.5,20,56,1.4]}:views)){
      await page.evaluate(v=>junctionCheck.view(v),v)
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
      await page.screenshot({path:path.join(out,name+'.jpg'),quality:94})
    }
    const snapshot=await page.evaluate(()=>JSON.stringify(junctionCheck.meshes()))
    fs.writeFileSync(path.join(out,'mesh.json'),snapshot)
    assert.equal(errors.length+missing.length,0)
    assert.ok(!Object.keys(JSON.parse(snapshot).faces).some(n=>n.includes('survey-')))
  }finally{await browser.close()}
  const result=execFileSync(process.env.PYTHON||'python3',['scripts/validate/junction_mesh.py',out],{cwd:root,encoding:'utf8'})
  const summary=JSON.parse(result)
  console.log(JSON.stringify({windows:summary.windows,errors:summary.errors,byType:summary.byType,controls:4}))
  if(summary.errors)process.exitCode=1
}
run().catch(e=>{console.error(e.message.slice(0,350));process.exitCode=1})
