import * as T from '../../three.module.min.js'
import {atmosphere,presets} from '../../atmosphere.js'
import {reviewView} from '../../src/generators/housing-survey.js'
import {streetProfile} from '../../src/generators/roof-estimate.js'
import {houseModel,frontAngle} from './model.js'
import {header,$,icon,roof,finish,badge,address} from './common.js'

header(true)
const no=document.body.dataset.house
const r=await fetch('data/'+no+'.json').then(res=>res.json())
const manual=r.survey?.buildings[r.id], p=manual?.profile
const candidate=streetProfile(r.profile,r.shape,manual)
if(!new URLSearchParams(location.search).has('original'))r.profile=candidate
const estimated=r.profile.ridgeEstimate
const revision=manual&&!estimated ? (await fetch('facade-revisions.json').then(res=>res.json()))[r.id] : null
const refs=Object.entries(r.survey?.views??{}).filter(([,v])=>v.coordinates&&v.url)
const unknown='未確認'
const paint=c=>/^#[0-9a-f]{6}$/i.test(c)?'<i class="color" style="background:'+c+'"></i>'+c:unknown
const count=k=>manual?.site?.[k]?.length||unknown
const builtIn=Object.values(manual?.walls??{}).reduce((sum,w)=>sum+(w.shutters?.length||0)+(w.garage?w.garage.dividers.length-1:0),0)
const cells=data=>Object.entries(data).map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')
const doors=Object.values(manual?.walls??{}).some(w=>w.doors?.length||w.entrance||w.timberEntry||w.vestibule||w.porch)
const m=n=>n.toFixed(2)+' m'
$('viewer').innerHTML=`
<div class="intro"><div><div class="eyebrow">${icon('pin')}${address(r.area)}</div>
  <h1>${r.label} ${badge(r)}</h1></div>
  <a class="primary" download="house-${no}${estimated?'-estimated':''}.glb" href="${estimated?`estimated/${no}.glb`:revision??r.model}">${icon('download')}${estimated?'推定版GLB':revision?'外観修正版GLB':'GLBをダウンロード'}</a>
  ${revision?`<a href="${r.model}" download="house-${no}-original.glb">元のGLB</a>`:''}
</div>
<div class="workspace">
 <section class="studio">
   <div class="tools">
    <div id="angles">${['立体','正面','右側面','背面','俯瞰','左側面'].map((v,i)=>'<button data-angle="'+i+'">'+v+'</button>').join('')}</div>
    <label><input id="wire" type="checkbox"> ワイヤーフレーム</label>
    <button id="compare" aria-pressed="false">${icon('photo')}写真比較</button>
   </div>
   <div id="panes">
     <div id="stage"><div class="hint">ドラッグで回転　ホイールで拡大縮小</div>
       <div class="zoom"><button id="plus" aria-label="拡大">＋</button><button id="minus" aria-label="縮小">−</button>
       <button id="fit" aria-label="初期視点">${icon('reset')}</button><button id="full" aria-label="全画面">${icon('expand')}</button></div>
     </div>
     <div id="reference" hidden><img alt="選択した参照写真" id="photo" hidden>
       <div id="instructions">${icon('photo')}<b>照合する実写を選択</b><p>保存・利用が許可された画像を<br>端末内で表示します。</p></div>
       <label class="upload">画像を選ぶ<input id="file" type="file" accept="image/jpeg,image/png,image/webp"></label>
     </div>
   </div>
   <div class="weather"><label>日付<input id="date" type="date" min="1900-01-01" max="2099-12-31"></label>
    <label>時刻（日本時間）<input id="time" type="time"></label>
    <label>天候<select id="preset">${['快晴','晴れ','薄曇り','曇り','雨','霧'].map((w,i)=>'<option value="'+i+'">'+w+'</option>').join('')}</select></label>
    <output id="solar"></output>
   </div>
 </section>
 <aside>
   <h2>${icon('cube')}モデル情報</h2>
   <p class="notice">${manual?'外観記録を反映した壁面　'+r.observed+' / '+r.walls+' 面':'外観資料が不足しています。外周と高さによる暫定形状です。'}${r.review==='要修正'?'　要修正':''}</p>
    ${candidate.ridgeEstimate?`<p class="note">${estimated?'推定屋根':'元の形状'}を表示中。国土地理院の航空写真（加工）の明暗に基づく仮説です。棟・勾配・軒・外壁・開口部は未確認。<a href="${no}.html${estimated?'?original=1':''}">${estimated?'元の形状':'推定屋根'}に切り替え</a></p>`:''}
    ${r.profile.aerialRoof&&!estimated?'<p class="note">国土地理院の航空写真で照合した屋根の参考色を反映。屋根の勾配・材質と外壁は未確認です。</p>':''}
   <dl class="facts">${cells({'階数':r.floors+'階建て','間口 × 奥行':m(r.size[0])+' × '+m(r.size[1]),'モデル高':m(r.size[2]),'計測高':r.profile.height?m(r.profile.height):unknown,
    'LOD1上下差':r.solid?.height?m(r.solid.height):unknown,
    '屋根形状':roof(r.roof),'屋根参考色':paint(p?.roof||r.roofSample),'外壁材':finish(r.finish),'外壁色':paint(r.paint),
    '反映した窓':r.openingCount==null?unknown:r.openingCount+'か所','玄関':doors?'一部記録あり':unknown,
    '車庫 / カーポート':(builtIn||count('garages'))+' / '+count('ports')})}</dl>
   <p class="note">間口・奥行は基準面に沿った外周寸法です。玄関が未確認の場合、正面は観察用の基準方向です。</p>
   <a class="text-link" href="data/${no}.json" download>${icon('download')}生成データ（JSON）</a>
 </aside>
</div>
<section class="details">
 <h2>壁面別の確認状況</h2>
 <div class="wallgrid">${Object.entries(r.check.walls).map(([k,w])=>{
   const a=manual?.walls[k]
   return '<div><b>'+k+'　'+w.heading+'°</b><span>'+w.status+'</span><small>'+(a?.windows?.length?'反映した窓 '+a.windows.length+'か所':'開口の全数未確認')+'</small></div>'
 }).join('')}</div>
 <details><summary>マテリアルと元の立体形状</summary>
   <div id="materials" class="wallgrid"></div>
   ${r.solid?`<p class="note">PLATEAU LOD1 高さ ${m(r.solid.height)}　モデルとの高さの差 ${m(Math.abs(r.sourceCheck.heightDelta))}　国土地理院の元外周との重なり ${(100*r.sourceCheck.footprintIoU).toFixed(1)}%（交差面積 / 合併面積）</p>
   <label><input type="checkbox" id="solid"> LOD1 の輪郭を重ねる</label>
   <p class="note">原形の底を地面に合わせます。LOD1 は簡易形状です。${r.sourceCheck.modifiedFootprint?'現在の住宅には個別の外周補正があります。':''}</p>`:''}
 </details>
 <h2>調査資料と照合</h2>
 ${manual?.estimates?`<p>${manual.photoReview?.scope??''}</p><p>${manual.observed}</p><p>推定　${manual.estimates}</p><p>未確認　${manual.unknown}</p>`:''}
 <div class="refs">${refs.map(([k,v])=>`<article><strong>${v.captureDate}　方位 ${Number(v.heading.toFixed(1))}°${v.cameraStatus?'（推定）':''}</strong>
   <p>${v.comparison?.feature??''}</p><p>${v.comparison?.difference??''}</p>
   <button data-view="${k}">撮影視点へ</button> <a href="${v.url}" target="_blank" rel="noopener">${v.originalCoordinates?'旧記録の参照地点':v.sourceType?'外観写真の掲載元':'ストリートビュー'} ↗</a></article>`).join('')||
   '<p>壁面に対応する実写は未登録です。写真比較から手元の画像を選べます。</p>'}</div>
 <dl class="facts sources">${cells({'PLATEAU':r.id,'国土地理院 BldA':r.gsi.fid+' ／ '+r.gsi.gmlId,
 '外周中心':r.location.lat.toFixed(7)+'°, '+r.location.lon.toFixed(7)+'°',
 '屋根色の元資料':'<a target="_blank" rel="noopener" href="'+r.sources.orthophoto+'">国土地理院 全国最新写真 ↗</a>'})}</dl>
</section><footer>住宅外形　国土地理院 基盤地図情報　／　属性　国土交通省 PLATEAU 札幌市 2020年度</footer>`

const scene=new T.Scene(),model=houseModel(r)
scene.add(model)
const matNames={siding:'外壁',stucco:'塗り壁',masonry:'レンガ調',building:'屋根',windows:'ガラス',foundation:'基礎',
  unsurveyed:'暫定外壁','block-building':'暫定屋根',facade:'建具','sheet-metal':'板金',timber:'木部','concrete-trim':'コンクリート'}
const materialTypes=new Map()
model.traverse(o=>{if(o.isMesh&&matNames[o.name])materialTypes.set(o.name,o.material)})
$('materials').innerHTML=[...materialTypes].map(([key,v])=>
  `<div><b>${matNames[key]}</b><span>粗さ ${v.roughness.toFixed(2)}</span><small>金属度 ${v.metalness.toFixed(2)}${v.normalMap?'・法線あり':''}</small></div>`).join('')
if(r.solid){
  const vertices=[]
  const low=Math.min(...r.solid.faces.flat().map(v=>v[1]))
  for(const face of r.solid.faces)for(let i=1;i<face.length;i++){
    for(const [x,y,z] of [face[i-1],face[i]])vertices.push(x-r.origin[0],y-low,z-r.origin[1])
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  const lines=new T.LineSegments(g,new T.LineBasicMaterial({color:0x00836b,depthTest:false,transparent:true,opacity:.8}))
  lines.renderOrder=10
  lines.visible=false
  scene.add(lines)
  $('solid').onchange=()=>{lines.visible=$('solid').checked;dirty=true}
}
const renderer=new T.WebGLRenderer({antialias:true})
renderer.setPixelRatio(Math.min(devicePixelRatio,2))
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFSoftShadowMap
renderer.toneMapping=T.ACESFilmicToneMapping
const canvas=renderer.domElement
$('stage').prepend(canvas)
const camera=new T.PerspectiveCamera(40,1,.025,1500)
const plane=new T.Mesh(new T.PlaneGeometry(1800,1800,90,90),new T.MeshStandardMaterial({color:0xa0b092,roughness:.98,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:4}))
plane.rotation.x=-Math.PI/2
// Offset only the depth test. The observation ground stays on the lot datum.
plane.position.y=0
plane.receiveShadow=true
const sun=new T.DirectionalLight()
sun.castShadow=true
Object.assign(sun.shadow.camera,{left:-28,right:28,top:28,bottom:-28,near:1,far:140})
sun.shadow.camera.updateProjectionMatrix()
sun.shadow.mapSize.set(2048,2048)
sun.shadow.normalBias=.012
sun.shadow.bias=-.00005
scene.add(plane,sun,sun.target)
const clock={date:'2026-06-21',time:'13:00',paused:true,live:false}
const weather={preset:1,wind:245,velocity:4,speed:1,simple:false}
const config={center:[r.location.lat,r.location.lon],bearing:6.3,clock,weather}
const sky=atmosphere(renderer,scene,config,{},sun,plane,null,alt=>{
  model.userData.surfaces.glass.userData.dusk.value=1-T.MathUtils.smoothstep(alt,-.12,.03)
})
let dirty=true
function updateSky(){
  const preset=weather.preset
  const [coverage,density,base,depth,kind]=presets[preset]
  Object.assign(weather,{coverage,density,base,depth,kind})
  sky.setTime()
  sky.update(0,true)
  scene.fog.density=sky.fogDensity
  plane.material.roughness=preset===4?.59:.98
  dirty=true
}
for(const k of ['date','time']){
  $(k).value=clock[k]
  $(k).onchange=()=>{if($(k).value&&$(k).checkValidity()){clock[k]=$(k).value;updateSky()}}
}
$('preset').value=weather.preset
$('preset').onchange=()=>{weather.preset=Number($('preset').value);updateSky()}
updateSky()
const center=new T.Vector3(0,r.height*.46,0)
let yaw,elevation,distance,mode=0
function pose(){
  const d=distance*Math.cos(elevation)
  camera.position.set(d*Math.sin(yaw),distance*Math.sin(elevation),d*Math.cos(yaw)).add(center)
  camera.near=Math.max(.025,distance/120)
  camera.lookAt(center)
  camera.updateProjectionMatrix()
  dirty=true
}
function select(i){
  mode=i
  document.querySelectorAll('[data-angle]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.angle===i))
}
function angle(i){
  select(i)
  center.set(0,r.height*.46,0)
  yaw=frontAngle(r)+[-.55,0,Math.PI/2,Math.PI,0,-Math.PI/2][i]
  elevation=[.32,.015,.015,.015,Math.PI/2-.00001,.015][i]
  camera.fov=40
  const cameraAxis=new T.Vector3(Math.sin(yaw)*Math.cos(elevation),Math.sin(elevation),Math.cos(yaw)*Math.cos(elevation))
  const right=new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw))
  const up=cameraAxis.clone().cross(right)
  const slope=Math.tan(T.MathUtils.degToRad(camera.fov/2))
  // Fit actual vertices, including fence corners, rather than the building's box.
  distance=0
  const pos=new T.Vector3(),matrix=new T.Matrix4()
  model.traverse(o=>{
    if(!o.isMesh||o.name==='ground-occlusion')return
    const vertices=o.geometry.attributes.position
    for(let n=0;n<(o.isInstancedMesh?o.count:1);n++){
      if(o.isInstancedMesh){o.getMatrixAt(n,matrix);matrix.premultiply(o.matrixWorld)}
      else matrix.copy(o.matrixWorld)
      for(let j=0;j<vertices.count;j++){
        pos.fromBufferAttribute(vertices,j).applyMatrix4(matrix).sub(center)
        const w=Math.abs(pos.dot(right))/camera.aspect,h=Math.abs(pos.dot(up))
        distance=Math.max(distance,pos.dot(cameraAxis)+1.23*Math.max(w,h)/slope)
      }
    }
  })
  pose()
}
function resize(){
  const {clientWidth:w,clientHeight:h}=$('stage')
  if(!w||!h)return
  renderer.setSize(w,h,false)
  camera.aspect=w/h
  if(mode>=0)angle(mode)
  else pose()
}
new ResizeObserver(resize).observe($('stage'))
resize()
function zoom(scale){
  select(-1)
  distance=T.MathUtils.clamp(distance*scale,.8,150)
  pose()
}
let drag
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY]}
canvas.onlostpointercapture=()=>drag=null
canvas.onpointermove=e=>{
  if(!drag)return
  select(-1)
  yaw-=(e.clientX-drag[0])*.008
  elevation=T.MathUtils.clamp(elevation+(e.clientY-drag[1])*.007,-.1,Math.PI/2-.0001)
  drag=[e.clientX,e.clientY]
  pose()
}
canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(e.deltaY*.001)) }
$('plus').onclick=()=>zoom(.82)
$('minus').onclick=()=>zoom(1.22)
$('fit').onclick=()=>angle(0)
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('panes').requestFullscreen()
$('wire').onchange=()=>{
  model.traverse(o=>{if(o.isMesh)o.material.wireframe=$('wire').checked})
  dirty=true
}
function compare(on){
  $('reference').hidden=!on
  $('compare').setAttribute('aria-pressed',on)
  resize()
}
$('compare').onclick=()=>compare($('reference').hidden)
let objectURL
$('file').onchange=()=>{
  const f=$('file').files[0]
  if(!f)return
  if(objectURL)URL.revokeObjectURL(objectURL)
  $('photo').src=objectURL=URL.createObjectURL(f)
  $('instructions').hidden=true
  $('photo').hidden=false
}
document.querySelectorAll('[data-angle]').forEach(b=>b.onclick=()=>angle(+b.dataset.angle))
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{
  compare(true)
  select(-1)
  const ref=r.survey.views[b.dataset.view]
  const [x,y,z,az,el,d]=reviewView(ref)
  center.set(x-r.origin[0],y,z-r.origin[1])
  yaw=T.MathUtils.degToRad(az)
  elevation=T.MathUtils.degToRad(el)
  camera.fov=ref.modelFov
  distance=d
  pose()
  $('panes').scrollIntoView({block:'center'})
})
let last=0
renderer.setAnimationLoop(t=>{
  const dt=Math.min(.1,(t-last)/1000)
  last=t
  if(!sky.update(dt,false)&&!dirty)return
  renderer.render(scene,camera)
  dirty=false
  canvas.dataset.ready='1'
})
