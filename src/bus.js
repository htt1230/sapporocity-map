import * as T from '../three.module.min.js'
import {GLTFLoader} from '../assets/models/vendor/GLTFLoader.js'

// This host owns terrain, weather and rendering. The pinned package owns the
// whole bus session, including its input listeners and camera.
export function installBus(scene,renderer,floor,blocked,host){
  const base=new URL('../bus/',import.meta.url)
  let session,version,polling=false,deferred=false
  function defer(){
    if(!deferred)session.pending()
    deferred=true
  }
  const status=document.createElement('button')
  status.style.cssText='position:fixed;right:14px;top:72px;z-index:4;background:#153049;color:white;padding:10px'
  status.textContent='バスの接続を確認中…'
  document.body.append(status)
  async function get(url){
    const res=await fetch(url,{cache:'no-store'})
    if(!res.ok)throw Error('HTTP '+res.status)
    return res.json()
  }
  async function update(){
    if(polling)return
    polling=true
    try{
      const next=(await get(new URL('current.json',base))).version
      if(version&&next===version){
        if(deferred)session.pending(false)
        deferred=false
        return
      }
      if(!/^1\.[0-9a-f]{24}$/.test(next))throw Error('パッケージの形式が違います')
      if(session?.busy){defer();return}
      const folder=new URL('releases/'+next+'/',base)
      const m=await get(new URL('manifest.json',folder))
      if(m.version!==next||m.api!==1||m.compatibility.host!==1||
         !m.compatibility.three.includes(Number(T.REVISION)))throw Error('未対応のバージョン')
      const local=['localhost','127.0.0.1'].includes(location.hostname)
      if(m.channel!=='public'&&(!local||m.channel!=='local'))throw Error('公開未承認')
      const {files,channel,compatibility}=m
      const bytes=new TextEncoder().encode(JSON.stringify({files,channel,compatibility}))
      const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
      const id='1.'+Array.from(hash.slice(0,12),v=>v.toString(16).padStart(2,'0')).join('')
      if(id!==next||compatibility.schema!==1||!files['session.mjs']||!files['vehicle.mjs'])throw Error('マニフェスト不一致')
      const catalog=await get(new URL('catalog.json',folder))
      if(JSON.stringify(catalog)!==JSON.stringify(m.vehicles)||!catalog.some(v=>v.status==='accepted')||
         (channel==='public'&&catalog.some(v=>v.status!=='accepted')))throw Error('車両台帳不一致')
      const [{installBus:mount},{apiVersion}]=await Promise.all(['session','vehicle'].map(name=>import(new URL(name+'.mjs',folder))))
      if(apiVersion!==m.api||typeof mount!=='function')throw Error('車両API不一致')
      if(session?.busy){defer();return}
      const opened=session?.opened
      const replacement=mount(T,GLTFLoader,scene,renderer,floor,blocked,{...host,release:next,
        allowDraft:local&&m.channel==='local'&&new URLSearchParams(location.search).get('draft')==='1'})
      session?.dispose()
      session=replacement
      deferred=false
      version=next
      if(opened)session.open()
      status.hidden=true
    }catch(e){
      status.textContent='バス連携を再試行　'+e.message
      if(!session)status.hidden=false
    }finally{polling=false}
  }
  status.onclick=update
  update()
  setInterval(update,3000)
  const drive=dt=>session?.(dt)??false
  for(const name of ['leave','measure','releaseInput'])drive[name]=(...args)=>session?.[name](...args)
  Object.defineProperty(drive,'camera',{get:()=>session?.camera})
  return drive
}
