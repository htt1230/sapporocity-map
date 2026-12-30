import fs from 'node:fs'
import {browserTask,origin} from '../library/browser.mjs'
const dir='data/startup/'
fs.mkdirSync(dir,{recursive:true})
await browserTask(async page=>{
  page.setDefaultTimeout(420000)
  const parts=[]
  let key
  await page.addInitScript(()=>{window.bakeGround=async(hash,id,body)=>{
    const r=await fetch('/bake/'+hash+'/'+id,{method:'POST',body})
    if(!r.ok)throw Error('bake failed')
  }})
  await page.route('**/bake/**',route=>{
    const [hash,id]=route.request().url().split('/').slice(-2)
    if(!/^[a-f0-9]{64}$/.test(hash)||!/^[a-z0-9-]+$/.test(id)||key&&key!==hash)throw Error('invalid key')
    key=hash
    const bytes=route.request().postDataBuffer()
    parts.push(id)
    fs.writeFileSync(dir+hash.slice(0,16)+'-'+id+'.bin',bytes)
    console.log(id,bytes.length)
    return route.fulfill({status:200,body:'ok'})
  })
  page.on('console',m=>{if(m.text().includes('同期生成'))console.log(m.text().slice(0,350))})
  await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>document.querySelector('#loading').hidden||document.querySelector('.loading-error'))
  if(!await page.locator('#loading').isHidden())throw Error(await page.locator('#loading').innerText())
  const districts=JSON.parse(fs.readFileSync('data/areas/index.json','utf8'))
  if(!parts.includes('roads')||!parts.includes("yards")||parts.length!==districts.length+1)throw Error('Incomplete snapshot '+parts)
  fs.writeFileSync('src/generated/snapshot.js','export const snapshot='+JSON.stringify({key,parts:parts.sort()})+'\n')
})
