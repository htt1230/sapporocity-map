import fs from 'node:fs'
import path from 'node:path'
import {origin} from '../library/browser.mjs'
export function candidateData(folders){
const registry=JSON.parse(fs.readFileSync('data/areas/index.json'))
const candidates=folders.map(p=>path.resolve(p))
const overrides=new Map()
for(const folder of candidates){
  const {code,name,boundary}=JSON.parse(fs.readFileSync(path.join(folder,'roads.json')))
  const item=registry.find(r=>r.id===code)
  if(!item){
    const directory=path.basename(folder)
    if(!/^[\w-]+$/.test(directory))throw Error('Invalid candidate directory')
    const x=boundary.map(p=>p[0]),y=boundary.map(p=>p[1])
    registry.push({id:code,name,directory,fgd:true,bounds:[Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)]})
  }
  const active=item??registry.at(-1)
  const rail=JSON.parse(fs.readFileSync(path.join(folder,'fgd.json'))).railway
  if(rail)active.railReplaces=rail.replaces
  overrides.set(active.directory,folder)
}
  return {registry,overrides}
}
export async function candidatesFor(page,folders){
  if(!folders.length)return
  const {registry,overrides}=candidateData(folders)
  await page.route('**/data/areas/**',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    const [,dir,file]=url.pathname.match(/\/areas\/([^/]+)\/(?:releases\/\w+\/)?([^/]+)$/)??[]
    if(url.pathname==='/data/areas/index.json')return route.fulfill({json:registry})
    if(!overrides.has(dir))return route.fallback()
    if(file==='current.json')return route.fulfill({json:{release:'0'.repeat(64)}})
    if(['fgd.json','traffic.json','roads.json'].includes(file))return route.fulfill({path:path.join(overrides.get(dir),file)})
    return route.fallback()
  })
}
