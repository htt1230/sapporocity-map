import fs from 'node:fs'
import {candidatesFor} from './candidate-routes.mjs'
import {browserTask,origin} from '../library/browser.mjs'
import assert from 'node:assert/strict'
await browserTask(async page=>{
  await candidatesFor(page,process.argv.slice(2))
  page.setDefaultTimeout(180000)
  const id='takuhoku-7-8'
  page.on('pageerror',e=>console.error(e.message))
  await page.goto(origin+'/editor.html')
  async function choose(){
    await page.selectOption('#district',id)
    await page.waitForFunction(()=>Number(document.getElementById('count').textContent)>900)
    await page.fill('#search','マンホール')
  }
  await choose()
  const first=page.locator('#list button').first()
  const key=await first.getAttribute('title')
  await first.click()
  await page.locator('#inspector button.danger').first().click()
  await page.click('#save')
  await page.reload()
  await choose()
  assert.notEqual(await first.getAttribute('title'),key)
  const count=await page.locator('#count').textContent()
  const ok=await page.evaluate(async({id,key})=>{
    const {loadNetwork,loadWorld,buildWorld}=await import('/src/world.js')
    const {restore}=await import('/src/area.js')
    const world=buildWorld(await loadWorld(await loadNetwork()),restore())
    return !world.renderArea.items.some(o=>o.id===key)&&world.renderArea.items.filter(o=>o.scope===id&&o.kind==='cover').length
  },{id,key})
  assert.equal(ok,Number(count))
  // Return to the baseline through the same JSON import path used for sharing.
  const baseline=await page.evaluate(async()=> (await import('/src/area.js')).empty())
  await page.setInputFiles('#file',{name:'baseline.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(baseline))})
  await page.waitForFunction(n=>Number(document.querySelector('#count').textContent)===n,ok+1)
  await page.click('#fit')
  await page.fill('#search','')
  await page.selectOption('#district',id)
  await page.waitForTimeout(500)
  await page.screenshot({path:'survey/derived/road-check/expansion-editor.jpg'})
  console.log('editor reload and 3D input',ok)
})
