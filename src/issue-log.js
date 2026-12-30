import {issueArchive} from './issue-archive.js'
import { Raycaster, Vector2, Vector3 } from '../three.module.min.js'
import { geo, local, bearing } from './geo.js'

const $=id=>document.getElementById('issue-'+id)
const round=n=>Math.round(n*1000)/1000
function locationOf({x,y,z}){
  const [lon,lat]=geo([x,z])
  return {lat,lon,x:round(x),y:round(y),z:round(z)}
}

// Nearest route is a search hint. At a junction it need not own the picked mesh.
function nearest(world,{x,z}){
  let result, best=Infinity
  for(const road of world.roads){
    let a=local(road.points[0]),station=0
    for(let i=1;i<road.points.length;i++){
      const b=local(road.points[i]),dx=b[0]-a[0],dz=b[1]-a[1]
      const length=Math.hypot(dx,dz)
      const t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(length*length||1)))
      const d=Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz)
      if(d<best){
        best=d
        result={roadId:road.id,districtId:road.scope,district:world.names.get(road.scope),
          distanceM:round(d),stationM:round(station+t*length)}
      }
      station+=length
      a=b
    }
  }
  return result
}

function pick(camera,roots,u,v){
  const ray=new Raycaster()
  ray.setFromCamera(new Vector2(u*2-1,1-v*2),camera)
  ray.far=camera.far
  const candidates=[]
  for(const root of roots)root?.traverseVisible(o=>{
    if(o.isMesh&&o.material?.visible!==false)candidates.push(o)
  })
  const hit=ray.intersectObjects(candidates,false)[0]
  if(!hit)return null
  const names=[]
  for(let o=hit.object;o;o=o.parent)if(o.name)names.unshift(o.name)
  const mesh=hit.object
  let source
  for(let o=mesh;o;o=o.parent)if(o.userData.generator){source=o.userData.generator;break}
  return {point:locationOf(hit.point),mesh:names,instance:hit.instanceId,
    meshId:mesh.uuid,face:hit.faceIndex,generator:source??null}
}

let database
function openLog(){
  return database??=new Promise((resolve,reject)=>{
    const req=indexedDB.open('sapporocity-issues',1)
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('reports',{keyPath:'id'})
      req.result.createObjectStore('images')
    }
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
async function persist(row,image){
  const db=await openLog()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['reports','images'],'readwrite')
    tx.oncomplete=resolve
    tx.onabort=()=>reject(tx.error)
    tx.objectStore('reports').add(row)
    if(image)tx.objectStore('images').add(image,row.id)
  })
}
async function read(id){
  const db=await openLog(),name=id?'images':'reports'
  const store=db.transaction(name).objectStore(name)
  return new Promise((resolve,reject)=>{
    const req=id?store.get(id):store.getAll()
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
const json=row=>new Blob([JSON.stringify(row,null,2)],{type:'application/json'})
function download(name,blob){
  const a=document.createElement('a')
  a.download=name
  a.href=URL.createObjectURL(blob)
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
async function write(folder,name,blob){
  const file=await folder.getFileHandle(name,{create:true})
  const stream=await file.createWritable()
  await stream.write(blob)
  await stream.close()
}

export function issueLog({world,capture,pause,resume}){
  const dialog=document.getElementById('issue'),open=document.getElementById('report-open')
  const toast=document.getElementById('report-toast')
  let shot,folder,timer,saving=false
  function notice(text){
    toast.textContent=text
    toast.hidden=false
    clearTimeout(timer)
    timer=setTimeout(()=>toast.hidden=true,4500)
  }
  function select(u,v){
    const foot=u==null
    const hit=foot?null:pick(shot.camera,shot.roots,u,v)
    const point=hit?.point??locationOf(shot.foot)
    const kind=foot?'foot':hit?'mesh':'no-hit'
    const route=nearest(world,point)
    shot.record.target={kind,meshId:null,generator:null,...hit,point,roadId:route?.roadId??null,nearestRoad:route,
      screen:foot?null:{u,v}}
    $('pin').hidden=foot
    if(!foot)Object.assign($('pin').style,{left:u*100+'%',top:v*100+'%'})
    $('place').textContent=(foot?'足元':hit?'指定点':'対象なし・足元を記録')+'　'+
      (route?.district??'')+'　'+point.lat.toFixed(7)+', '+point.lon.toFixed(7)
  }
  $('image').onclick=e=>{
    const rect=e.target.getBoundingClientRect()
    select((e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height)
  }
  $('here').onclick=()=>select(null,null)
  function begin(){
    if(dialog.open)return
    $('form').reset()
    $('history').hidden=true
    $('form').hidden=false
    $('toggle').textContent='記録一覧'
    $('title').textContent='問題を記録'
    $('message').textContent=''
    const capturedAt=new Date().toISOString()
    pause()
    dialog.showModal()
    try{
      shot=capture()
      const {camera,canvas,context}=shot
      const dir=camera.getWorldDirection(new Vector3())
      const id='sapporocity-issue-'+capturedAt.replace(/[:.]/g,'-')+'-'+crypto.getRandomValues(new Uint32Array(1))[0].toString(16)
      shot.record={version:2,id,capturedAt,status:'open',fixedVersion:null,regression:{status:'pending'},...context,
        camera:{position:locationOf(camera.position),direction:dir.toArray(),quaternion:camera.quaternion.toArray(),
          headingDeg:round(bearing([0,0],[dir.x,dir.z])),projection:camera.type,
          fovDeg:camera.isPerspectiveCamera?camera.fov:null,projectionMatrix:camera.projectionMatrix.toArray(),
          viewport:[canvas.width,canvas.height]}}
      const copy=document.createElement('canvas')
      const scale=Math.min(1,1440/Math.max(canvas.width,canvas.height))
      copy.width=Math.max(1,Math.round(canvas.width*scale))
      copy.height=Math.max(1,Math.round(canvas.height*scale))
      copy.getContext('2d').drawImage(canvas,0,0,copy.width,copy.height)
      $('image').src=copy.toDataURL('image/jpeg',.91)
      shot.image=new Promise(resolve=>copy.toBlob(resolve,'image/jpeg',.91))
      select(.5,.5)
      $('reason').focus()
    }catch(e){
      console.error(e)
      dialog.close()
      notice('画面を取得できませんでした。もう一度お試しください。')
    }
  }
  open.hidden=false
  open.onclick=begin
  window.addEventListener('keydown',e=>{
    if(e.code!=='KeyR'||e.repeat||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||
       dialog.open||e.target.closest?.('textarea,input,select,[contenteditable]'))return
    e.preventDefault()
    begin()
  })
  dialog.oncancel=e=>{if(saving)e.preventDefault()}
  $('close').onclick=()=>dialog.close()
  dialog.onclose=()=>{
    $('image').removeAttribute('src')
    shot=null
    resume()
  }
  if(window.showDirectoryPicker){
    $('folder').hidden=false
    $('folder').onclick=async()=>{
      try{
        folder=await window.showDirectoryPicker({mode:'readwrite',id:'map-issues'})
        $('storage').textContent='ブラウザ ＋ '+folder.name+' フォルダー'
        $('message').textContent=''
      }catch(e){
        if(e.name!=='AbortError')$('message').textContent='保存先を選択できませんでした。'
      }
    }
  }
  function busy(value){
    saving=value
    for(const el of dialog.querySelectorAll('button,textarea,select'))el.disabled=value
    $('save').textContent=value?'保存中…':'記録する'
  }
  $('form').onsubmit=async e=>{
    e.preventDefault()
    const reason=$('reason').value.trim()
    if(saving||!reason){$('reason').focus();return}
    busy(true)
    const image=await shot.image
    const row={...shot.record,category:$('category').value,reason}
    if(!image){
      busy(false)
      $('message').textContent='画像を取得できませんでした。画面を開き直してください。'
      return
    }
    row.image=row.id+'.jpg'
    let localOK=false,fileOK=false
    try{await persist(row,image);localOK=true}catch{}
    if(folder){
      try{
        if(image)await write(folder,row.image,image)
        await write(folder,row.id+'.json',json(row))
        fileOK=true
      }catch{}
    }
    busy(false)
    if(!localOK&&!fileOK){
      $('message').textContent='保存できませんでした。保存先を変更するか、JSONをダウンロードしてください。'
      $('message').append(action('JSON ↓',()=>download(row.id+'.json',json(row))))
      if(image)$('message').append(action('画像 ↓',()=>download(row.image,image)))
      return
    }
    notice(!localOK?'フォルダーのみ保存しました':folder&&!fileOK?'フォルダーに書き込めず、ブラウザのみに保存しました':
      fileOK?'ブラウザとフォルダーに記録しました':'ブラウザに記録しました。記録一覧から出力できます。')
    dialog.close()
  }
  function action(label,fn){
    const button=document.createElement('button')
    button.type='button'
    button.textContent=label
    button.onclick=fn
    return button
  }
  $('toggle').onclick=async()=>{
    const history=$('history').hidden
    $('history').hidden=!history
    $('form').hidden=history
    $('title').textContent=history?'記録一覧':'問題を記録'
    $('toggle').textContent=history?'記録に戻る':'記録一覧'
    if(!history)return
    $('list').replaceChildren()
    $('count').textContent='読込中…'
    $('archive').disabled=true
    $('all').disabled=true
    try{
      const rows=(await read()).reverse()
      // Only attach results for an identical capture. Keep the original report
      // and the browser user's own workflow status intact.
      if(rows.length){
        const audit=await fetch(new URL('../docs/road-regression/issues/after/audit.json',import.meta.url),
          {cache:'no-store',signal:AbortSignal.timeout(2500)}).then(r=>r.ok?r.json():null).catch(()=>null)
        for(const row of rows){
          const test=audit?.reports?.[row.id]
          if(test&&test.roadId===row.target.roadId)row.regression=test
        }
      }
      $('count').textContent=rows.length+' 件'
      $('archive').disabled=$('all').disabled=!rows.length
      $('archive').onclick=async()=>{
        $('archive').disabled=true
        let missing=0
        async function* entries(){
          for(const row of rows){
            const image=await read(row.id)
            if(image)yield [row.id+'.jpg',image]
            else missing++
            yield [row.id+'.json',json({...row,image:image?row.id+'.jpg':null})]
          }
        }
        try{
          download('sapporocity-issues-'+Date.now()+'.zip',await issueArchive(entries()))
          $('count').textContent=rows.length+' 件　画像不足 '+missing+' 件'
        }catch(e){$('count').textContent='出力失敗 '+e.message}
        finally{$('archive').disabled=false}
      }
      $('all').onclick=()=>download('sapporocity-issues-'+Date.now()+'.json',json(rows))
      for(const row of rows){
        const item=document.createElement('article'),bar=document.createElement('div')
        const when=document.createElement('small'),p=document.createElement('p')
        const {point,nearestRoad}=row.target
        when.textContent=new Date(row.capturedAt).toLocaleString('ja-JP')+'　'+row.category
        p.textContent=row.reason
        const result=row.regression
        if(result?.status==='pass'||result?.status==='fail')
          when.textContent+='　回帰検査 '+(result.status==='pass'?'合格':'不合格')+' '+(result.fixedVersion??'')
        bar.className='issue-row'
        const at=document.createElement('span')
        at.textContent=(nearestRoad?.district??'')+'　'+point.lat.toFixed(7)+', '+point.lon.toFixed(7)
        bar.append(at,action('JSON ↓',()=>download(row.id+'.json',json(row))))
        if(row.image)bar.append(action('画像 ↓',async()=>download(row.image,await read(row.id))))
        const status=document.createElement('select'),version=document.createElement('input')
        status.setAttribute('aria-label','修正状況')
        for(const [code,text] of [['open','未対応'],['review','確認中'],['fixed','修正済み']])
          status.add(new Option(text,code))
        status.value=row.status??'open'
        version.placeholder='修正バージョン'
        version.value=row.fixedVersion??''
        version.setAttribute('aria-label',version.placeholder)
        const update=action('状況を保存',async()=>{
          if(status.value==='fixed'&&!version.value.trim()){version.focus();return}
          update.disabled=true
          try{
            const next={...row,status:status.value,fixedVersion:status.value==='fixed'?version.value.trim():null}
            const db=await openLog()
            await new Promise((ok,fail)=>{
              const tx=db.transaction('reports','readwrite')
              tx.oncomplete=ok
              tx.onabort=()=>fail(tx.error)
              tx.objectStore('reports').put(next)
            })
            Object.assign(row,next)
            if(folder){
              const img=await read(row.id)
              if(img)await write(folder,row.id+'.jpg',img)
              await write(folder,row.id+'.json',json(row))
            }
            update.textContent='保存済み'
          }catch{update.textContent='保存先を確認'}
          finally{update.disabled=false}
        })
        const controls=document.createElement('div')
        controls.className='issue-row'
        controls.append(status,version,update)
        item.append(when,p,bar,controls)
        $('list').append(item)
      }
    }catch{$('count').textContent='ブラウザの保存領域を開けませんでした'}
  }
}
