import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
export const origin='http://127.0.0.1:21308'
export async function browserTask(fn){
  const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright')
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
  try{
    const page=await browser.newPage({viewport:{width:1440,height:930},acceptDownloads:true})
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    page.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(-380))})
    page.setDefaultTimeout(120000)
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url())
      if(url.origin!==origin)return route.abort()
      if(url.pathname==='/render')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Batch</title>'})
      const file=path.resolve(decodeURIComponent(url.pathname.slice(1)))
      if(!file.startsWith(process.cwd()+path.sep)||!fs.existsSync(file))return route.abort()
      return route.fulfill({path:file})
    })
    await fn(page)
    if(errors.length)throw Error(errors[0])
  }finally{await browser.close()}
}
