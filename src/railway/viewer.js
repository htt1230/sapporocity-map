import * as T from '../../three.module.min.js'
import {surveyedRail} from './observations.js'
import {railway} from './track.js'
import {activeDistrictPath} from '../district-release.js'

import {materials} from './materials.js'
const shared=materials(),sharedSet=new Set(Object.values(shared))
const sharedTextures=new Set([...sharedSet].flatMap(m=>Object.values(m).filter(t=>t?.isTexture)))
const $=s=>document.getElementById(s)
const canvas=$('view'),renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true})
renderer.setPixelRatio(Math.min(devicePixelRatio,2))
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFSoftShadowMap
const scene=new T.Scene(), camera=new T.PerspectiveCamera(38,1,.008,420)
const hemi=new T.HemisphereLight(0xf7fbff,0xd2c9ba,1.67)
const sun=new T.DirectionalLight(0xfff4e5,2.43)
sun.castShadow=true
sun.shadow.mapSize.set(2048,2048)
sun.shadow.normalBias=.004
sun.shadow.bias=-.00008
const ground=new T.Mesh(new T.PlaneGeometry(180,180),new T.ShadowMaterial({opacity:.17}))
ground.rotation.x=-Math.PI/2
ground.receiveShadow=true
scene.add(hemi,sun,sun.target,ground)
const target=new T.Vector3()
let yaw,pitch,r,root,current,night=false,rain=false,warning=false,dirty=true,request=0
const views=[
  ['running','レール・締結装置',['rail','tie'],[0,-.092,.521],1.13,.49,2.23,'軌間 1,067 mm　50N 参考断面。現地のレール規格は未確認'],
  ['tie','PC枕木',['tie'],[0,-.172,0],3.8,.59,1.24,'推定断面　支持座・レールパッド・板ばね・六角ナット'],
  ['ballast','バラスト道床',['rail','gravel','tie'],[.37,-.18,0],3.7,.48,2.59,'砕石の粒度・色と枕木間隔は推定。近景のみ立体の砕石を表示'],
  ['alarm','踏切警報機',['warning'],[0,2.12,0],10.57,.081,.32,'加藤作場踏切　警報灯・方向表示器・非常ボタン。型式未確認'],
  ['arm','遮断機',['arm'],[-3.14,3.98,0],19.2,.15,.28,'加藤作場踏切　駆動箱と遮断棒。スライダーで開閉'],
  ['post','架線柱',['mast'],[0,3.7,0],19,.17,.49,'複線の門型支持構造　柱と梁は推定寸法'],
  ['wire','架線設備',['mast'],[0,6.31,0],7.5,-.16,1.19,'トロリ線・吊架線・ハンガー・碍子。架線高は推定'],
  ['gate','高さ制限門',['crossing'],[0,2.27,5.3],24,.137,.37,'加藤作場踏切　制限高 4.5 m・斜線塗装・門上警報灯'],
  ['platform','ホーム',['platform','rail','gravel','tie'],[0,2.01,3.48],15,.23,2.54,'相対式ホームの一部　上屋・駅名標・点状ブロック・ベンチ'],
  ['station','駅舎 北口',['station'],[0,2.04,0],32,.129,Math.PI+.46,'拓北駅　外観写真と外周データを参照。開口寸法と裏面は推定'],
  ['south','駅舎 南口・跨線橋',['station','passage'],[4,4,0],38,.19,.37,'南口と連絡階段　写真照合中の概略配置'],
  ['kato','加藤作場踏切',['crossing','arm','warning','rail','gravel','tie','deck'],[0,2.13,0],33,.41,Math.PI+.173,'車道・歩行帯の分割舗装。機器の位置と幅は推定'],
  ['cantilever','片持式架線柱',['mast'],[0,4.75,-2],15.8,.16,.89,'加藤作場西側　個別ブラケット支持。径間と碍子寸法は推定'],
  ['warningSquare','興産社の警報機',['warning'],[0,2.1,0],8,.09,.21,'吊下式灯器・スピーカー・上下二段の方向表示'],
  ['plate','門上の警戒表示',['crossing'],[-3.32,5.02,5.43],5.39,.062,.22,'黄地の文字板、警標と制限高の位置を比較'],
  ['deck','踏切舗装',['rail','deck'],[.23,0,.1],5,.68,1.71,'加藤作場　ゴム状の歩行帯と明色のパネル。材質は推定'],
  ['notice','歩行者用注意板',['crossing'],[2,1.56,5.4],3.76,.1,.48,'興産社　制限高、警報時の注意、逆三角のとまれ'],
  ['tactile','点字ブロック',['platform'],[1,1.12,2.39],1.68,.64,2.39,'点状と線状のブロック、端部の白線と舗装'],
  ['name','ホーム駅名標',['platform'],[5,2.99,5.02],3.8,.043,Math.PI+.15,'緑帯・駅番号・隣接駅の表記'],
  ['board','南口案内板',['station'],[-.35,2.51,4.12],3.17,.04,.24,'南口　日英表記の案内板と金属外装'],
  ['kosan','興産社踏切',['crossing','warning','rail','gravel','tie','deck'],[0,1.53,0],20,.23,.38,'歩行者用　木調の踏板・階段・スロープ・方向表示器']
]
const pad=n=>String(n).padStart(2,'0')
function resize(){
  renderer.setSize(canvas.clientWidth,canvas.clientHeight,false)
  camera.aspect=canvas.clientWidth/canvas.clientHeight
  camera.updateProjectionMatrix();dirty=true
}
new ResizeObserver(resize).observe(canvas)
function pose(){
  const [,,,center,distance,p,a]=current
  target.fromArray(center)
  r=distance/Math.min(camera.aspect,1)
  yaw=a;pitch=p
  dirty=true
}
function controls(){
  for(const [k,v] of [['night',night],['rain',rain],['flash',warning]])$(k).setAttribute('aria-pressed',v)
  document.body.classList.toggle('dim',night)
  hemi.intensity=night?.37:1.67;sun.intensity=night?.24:2.43
  const closed=+$('move').querySelector('input').value/100
  for(const c of root?.userData.crossings.values()??[])c.setState({warning,closed})
  dirty=true
}
function draw(time){
  if(root&&(dirty||warning)){
    camera.position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(r).add(target)
    camera.lookAt(target)
    root.userData.update(camera,time,night,rain?.92:0)
    renderer.render(scene,camera);dirty=false
  }
  requestAnimationFrame(draw)
}
function free(g){
  scene.remove(g)
  const used=new Set()
  g.traverse(m=>{
    if(!m.isMesh)return
    if(m.isInstancedMesh)m.dispose()
    used.add(m.geometry)
    if(!sharedSet.has(m.material)&&!m.material.userData.wait){
      used.add(m.material)
      for(const x of Object.values(m.material))if(x?.isTexture&&!sharedTextures.has(x))used.add(x)
    }
  })
  for(const o of used)o.dispose()
}
function sample(record,id){
  const platform=['platform','name','tactile'].includes(id),foot=['kosan','notice'].includes(id)
  const single=platform||['running','tie','ballast'].includes(id)
  const feat=[],length=id==='wire'?14:id==='tie'?.3:12
  const key=kind=>record.features.find(o=>o.kind===kind)
  const add=(kind,x,z,extra={})=>feat.push({...(extra.id?extra:key(kind)),points:[[x,z]],rotation:0,...extra})
  for(const z of single?[0]:[-2.02,2.02])add('track',0,z,{points:[[-length,z],[length,z]]})
  if(['post','wire','cantilever'].includes(id))for(const x of id==='wire'?[-13,0,13]:[0])add('mast',x,0,{type:x<0||id==='cantilever'?'cantilever':'portal',width:5.45})
  if(id==='warningSquare'){
    const o=record.features.find(o=>o.kind==='warning'&&o.signalCase==='square')
    add('warning',0,0,{...o,rotation:0,points:[[0,0]],side:1})
  }
  if(id==='alarm')add('warning',0,0,{side:1})
  if(id==='arm')add('arm',0,0,{side:1,sweep:1})
  if(['gate','kato','kosan','deck','plate','notice'].includes(id)){
    const c=record.features.find(o=>o.kind==='crossing'&&o.type===(foot?'pedestrian':'gated'))
    add('crossing',0,0,{...c,points:[[0,0]],rotation:0,gateOnly:id==='gate'||id==='plate'})
    if(id==='kato'||id==='kosan')for(const o of record.features.filter(f=>f.parent===c.id)){
      const x=(c.width/2+.15)*o.side*(id==='kosan'||c.approach==='left'?-1:1)
      add(o.kind,x,o.side*(id==='kosan'?4.9:o.kind==='arm'?6.07:6.45),{...o,rotation:0,points:[[x,o.side*(id==='kosan'?4.9:o.kind==='arm'?6.07:6.45)]]})
    }
  }
  if(id==='board')add('station',0,0,{...record.features.find(o=>o.type==='south'),points:[[0,0]],rotation:0,apron:null})
  if(id==='station')add('station',0,0,{apron:[[-9.7,-8.3],[9.7,-8.3]]})
  if(id==='south'){
    add('station',9.2,7.22,{...record.features.find(o=>o.type==='south'),rotation:0,points:[[9.2,7.22]],apron:[[-6,4.98],[6,4.8]]})
    add('passage',0,0,{stationName:record.features.find(o=>o.type==='south').stationName})
  }
  if(platform)add('platform',0,0,{points:[[-12,0],[12,0]],roof:[-9,11],side:1,openFrom:null,exitX:1,destination:'札幌方面'})
  return {...record,features:feat,heightProfile:[[-40,0],[40,0]]}
}
async function show(i,record){
  const token=++request
  current=views[i]
  const [id,name,parts,center,distance,,,detail]=current
  history.replaceState(null,'','#'+id)
  document.body.dataset.ready=''
  $('name').textContent=name
  $('seq').textContent='MODEL '+pad(i+1)+'　/　'+pad(views.length)
  $('detail').textContent=detail
  $('status').textContent='素材を読み込んでいます'
  document.querySelectorAll('nav button').forEach((b,j)=>b.setAttribute('aria-pressed',i===j))
  if(root)free(root)
  root=null
  $('move').hidden=!parts.includes('arm')
  $('flash').hidden=!parts.includes('warning')&&!parts.includes('crossing')
  warning=false
  $('move').querySelector('input').value=0
  const g=railway(new T.Group(),{parts:[{area:{railway:sample(record,id)}}]}, {railMaterials:shared},parts)
  await g.userData.ready
  if(token!==request){free(g);return}
  root=g;scene.add(root)
  ground.position.y=({kosan:-1.12,gate:0,arm:0,alarm:0,post:0,wire:0,tie:-.346,running:-.346,station:-.355})[id]??-.55
  const span=Math.max(3,distance)
  Object.assign(sun.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:.1,far:120})
  sun.shadow.camera.updateProjectionMatrix()
  sun.target.position.fromArray(center)
  sun.position.set(-19,28,id==='station'?-17:16).add(sun.target.position)
  controls();pose()
  $('status').textContent=''
  document.body.dataset.ready=id
}
$('reset').onclick=pose
$('top').onclick=()=>{pitch=1.569;dirty=true}
$('night').onclick=()=>{night=!night;controls()}
$('rain').onclick=()=>{rain=!rain;controls()}
$('flash').onclick=()=>{warning=!warning;controls()}
$('move').oninput=controls
canvas.onwheel=e=>{e.preventDefault();r=T.MathUtils.clamp(r*Math.exp(.001*e.deltaY),.16,100);dirty=true}
canvas.oncontextmenu=e=>e.preventDefault()
canvas.onpointerdown=e=>canvas.setPointerCapture(e.pointerId)
canvas.onpointermove=e=>{
  if(!canvas.hasPointerCapture(e.pointerId))return
  if(e.buttons===2||e.shiftKey){
    const v=r*.71/canvas.clientHeight
    target.add(new T.Vector3(-e.movementX*v,e.movementY*v,0).applyQuaternion(camera.quaternion))
  }else{yaw-=e.movementX*.008;pitch=T.MathUtils.clamp(pitch+e.movementY*.008,-1.55,1.55)}
  dirty=true
}
try{
  const registry=await (await fetch('data/areas/index.json')).json()
  const district=registry.find(r=>r.railReplaces)
  const url=await activeDistrictPath(new URL('data/areas/'+district.directory+'/',location.href))
  const {railway:raw}=await (await fetch(new URL('fgd.json',url))).json()
  const record=surveyedRail(raw)
  for(const [i,[id,name]] of views.entries()){
    const button=document.createElement('button'),n=document.createElement('span')
    n.textContent=pad(i+1);button.append(n,name)
    button.onclick=()=>show(i,record).catch(failed)
    document.querySelector('nav').append(button)
  }
  resize();requestAnimationFrame(draw)
  await show(Math.max(0,views.findIndex(([id])=>location.hash==='#'+id)),record)
}catch(e){failed(e)}
function failed(e){$('status').textContent='読み込みに失敗しました。'+e.message;console.error(e)}
