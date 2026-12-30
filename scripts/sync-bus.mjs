// Run from the map or from a checkout with the vehicle project alongside it.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
const map=fileURLToPath(new URL('../',import.meta.url))
const vehicle=process.env.CHUO_BUS_VEHICLE||path.resolve(map,'../chuo-bus-vehicle')
const base=path.join(map,'bus')
const current=path.join(base,'current.json')
const json=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const local=name=>{assert(/^[\w.\-/]+$/.test(name)&&!name.startsWith('/')&&!name.includes('..'),name);return name}
const prev=fs.existsSync(current)?json(current):null
const folder=v=>path.join(base,'releases',local(v))
function verify(root,record){
 const read=file=>fs.readFileSync(path.join(root,local(file)),'utf8')
 const manifest=json(path.join(root,'manifest.json'))
 const {files}=manifest
 assert.equal(manifest.version,record.version)
 assert(manifest.api===1&&manifest.compatibility.host===1&&manifest.compatibility.schema===1&&manifest.compatibility.three.includes(180))
 assert(['public','local'].includes(manifest.channel))
 assert(/export const apiVersion=1\b/.test(read('vehicle.mjs')))
 assert.equal('1.'+hash(JSON.stringify({files,channel:manifest.channel,compatibility:manifest.compatibility})).slice(0,24),record.version)
 for(const [name,sha] of Object.entries(files)){
  const f=path.join(root,local(name))
  assert.equal(hash(fs.readFileSync(f)),sha,name)
  if(!name.endsWith('.mjs'))continue
  for(const [,dep] of read(name).matchAll(/(?:from\s*|import\s*\(?)['"]([^'"]+)['"]/g)){
   assert(dep.startsWith('./')&&files[path.posix.join(path.posix.dirname(name),dep)],name+' -> '+dep)
  }
 }
 for(const name of ['session','input','cockpit','vehicle','optics','suspension','camera','sound'])assert(files[name+'.mjs'],name+' missing')
 const catalog=JSON.parse(read('catalog.json'))
 assert.deepEqual(manifest.vehicles,catalog)
 assert(catalog.every(c=>c.status==='accepted'||(manifest.channel==='local'&&c.status==='draft')))
 const ids=new Set()
 for(const {id,version,status,file} of catalog){
  assert(!ids.has(id));ids.add(id)
  const s=JSON.parse(read(file))
  assert(s.id===id&&s.version===version&&s.status===status&&s.schema===1&&s.lighting,id)
  for(const k of ['mid','near','far','detail']){
   const name=local(s.lod[k].replace(/^\.\//,''))
   assert(files[name]&&fs.statSync(path.join(root,name)).size===s.sizes[k],id+' '+k)
  }
  if(s.audio)for(const [key,index] of [['bank','manifest.json'],['tones','tones.json']]){
   if(!s.audio[key])continue
   const dir=local(s.audio[key].replace(/^\.\//,''))
   for(const clip of JSON.parse(read(dir+index)).clips){
    for(const part of key==='bank'?['raw','in','out','id']:['raw','in','out']){
     if(clip[part])assert(files[dir+'media/'+clip[part]+'.js'],clip[part])
    }
   }
  }
 }
 assert(catalog.some(c=>c.status==='accepted'))
 console.log(record.version,Object.keys(files).length,catalog.map(r=>r.id+'-'+r.version+' '+r.status).join(', '))
}
if(process.argv.includes('--check')){
 assert(prev,'Run sync-bus first')
 verify(folder(prev.version),prev)
}else{
 fs.mkdirSync(path.join(base,'releases'),{recursive:true})
 const stage=fs.mkdtempSync(path.join(base,'stage-'))
 const old=prev&&folder(prev.version)
 const prior=old&&fs.existsSync(path.join(old,'manifest.json'))?json(path.join(old,'manifest.json')).files:{}
 let reused=0,copied=0
 function stageAsset(name,key,src){
  const dst=path.join(stage,local(name))
  fs.mkdirSync(path.dirname(dst),{recursive:true})
  if(prior[name]===key){
   const from=path.join(old,name)
   if(fs.existsSync(from)&&hash(fs.readFileSync(from))===key){
    // Only link immutable releases within this cache, never live vehicle sources.
    try{fs.linkSync(from,dst);reused++;return}catch(e){
     if(!['EPERM','ENOSYS','EOPNOTSUPP','ENOTSUP','EXDEV','EACCES','EMLINK','EINVAL'].includes(e.code))throw e
    }
   }
  }
  fs.copyFileSync(src,dst,fs.constants.COPYFILE_FICLONE)
  copied++
 }
 try{
  const source=process.argv.find(v=>v.startsWith('--source='))?.slice(9)
  if(source){
   const dir=path.resolve(source)
   const m=json(path.join(dir,'manifest.json'))
   verify(dir,m)
   if(!fs.existsSync(folder(m.version)))for(const [name,key] of Object.entries(m.files))stageAsset(name,key,path.join(dir,name))
   fs.writeFileSync(path.join(stage,'manifest.json'),JSON.stringify(m))
  }else{
   process.chdir(vehicle)
   process.env.CHUO_MAP_DRAFTS='1'
   process.env.SAPPOROCITY_MAP=map
   if(process.argv.includes('--build')){
    execFileSync(process.execPath,['scripts/vehicle-link.cjs','build'],{stdio:'inherit'})
   }
   const req=createRequire(path.resolve('scripts/vehicle-link.cjs'))
   const {current:head,object}=req('./vehicle-server.cjs')
   const {checkVersion}=req('./vehicle-link.cjs')
   assert(head(),'Run with --build first')
   const m=await checkVersion(head().version)
   if(!fs.existsSync(folder(m.version))){
    for(const [name,key] of Object.entries(m.files))stageAsset(name,key,object(key))
   }
   fs.writeFileSync(path.join(stage,'manifest.json'),JSON.stringify(m))
  }
  const {version,channel,compatibility,vehicles,api,three}=json(path.join(stage,'manifest.json'))
  const record={version,api,channel,compatibility,vehicles,three}
  assert(/^1\.[0-9a-f]{24}$/.test(version)&&api===1&&compatibility.host===1&&compatibility.three.includes(180))
  if(!fs.existsSync(folder(version))){
   verify(stage,record)
   fs.renameSync(stage,folder(version))
  }else verify(folder(version),record)
  if(prev?.version!==version){
   const tmp=current+'.'+process.pid
   fs.writeFileSync(tmp,JSON.stringify(record))
   try{
    for(let i=0;;i++){
     if((fs.existsSync(current)?json(current).version:undefined)!==prev?.version)throw Error('Concurrent static sync')
     try{fs.renameSync(tmp,current);break}catch(e){
      // Windows shares may reject MoveFileEx(REPLACE_EXISTING) even after
      // retries. ReplaceFile keeps a recoverable copy of the verified pointer.
      if(process.platform==='win32'&&prev&&i===3&&['EPERM','EACCES'].includes(e.code)){
       execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
        "$ErrorActionPreference='Stop'; [IO.File]::Replace($env:BUS_NEW,$env:BUS_HEAD,$env:BUS_SAVE)"],
        {windowsHide:true,env:{...process.env,BUS_HEAD:current,BUS_NEW:tmp,BUS_SAVE:current+'.previous'}})
       break
      }
      if(!['EPERM','EBUSY','EACCES'].includes(e.code)||i>=8)throw e
      await wait(100*(i+1))
     }
    }
   }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
  }
  console.log({reused,copied})
 }finally{
  if(path.dirname(stage)===base&&path.basename(stage).startsWith('stage-'))fs.rmSync(stage,{recursive:true,force:true})
 }
}
