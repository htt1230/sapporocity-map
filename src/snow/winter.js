import * as T from '../../three.module.min.js'
import {townData,roofSnow,snowflakes} from './town.js'
import {snowDistrict} from './district.js'
import {snowMaterials} from './surface.js'

const $=id=>document.getElementById(id)
const {clamp,degToRad}=T.MathUtils
const modes=[
  '降りたての柔らかい雪。敷地や道をふんわり覆います。',
  '走行で踏み固められた路面。中央に二筋の轍が残ります。',
  '両脇に雪を寄せ、車の通り道を確保。',
  '路肩の雪を運び出し、雪山の切り跡と圧雪を残します。',
  '日中に融けた路面が再び凍った状態。車道と駐車場に薄い氷と残雪が混じります。',
  'ロータリーで部分的に雪を搬出。削った断面と、取り残した雪の塊が交互に残ります。'
]
const weather={
  day:[0x4f87c7,0xd6e7f5,0xfff3e1,3.12,1.72,29,25,23,35,88],
  gray:[0x8594a3,0xd2dbe5,0xe4eaf2,.51,2.05,32,29,17,14,60],
  sunset:[0x4c6e99,0xffccab,0xffac70,1.9,1.04,-46,13,18,25,88]
}
const views={
  junction:[-3.3,1.69,-24,1,2.95,4,62],
  side:[-120.6,1.69,-17,-120.6,1.5,-83,57],
  street:[-236,1.69,-91.6,-190,1.12,-90.6,60],
  home:[-232.71,2.48,-94.2,-224.7,3.45,-81.67,49],
  surface:[-229,1.31,-91.15,-227.8,0,-91.15,59],
  bank:[-211,.83,-89.54,-205,.47,-88.42,57],
  sky:[-116,125,-51,-116,0,-56,79]
}
async function start(){
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'})
  const canvas=renderer.domElement
  $('world').append(canvas)
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6))
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=.969
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate=false
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.045,280)
  const sun=new T.DirectionalLight(),ambient=new T.HemisphereLight(0xd1e4ff,0xb2c9ef)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048)
  Object.assign(sun.shadow.camera,{left:-43,right:43,top:43,bottom:-43,near:.3,far:158})
  sun.shadow.normalBias=.025;sun.shadow.bias=-.00019
  scene.add(sun,sun.target,ambient)
  const top=new T.Color(),horizon=new T.Color()
  scene.fog=new T.Fog(horizon)
  const sky=new T.Mesh(new T.SphereGeometry(274,40,20),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{top:{value:top},edge:{value:horizon}},
    vertexShader:'varying float v;void main(){v=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`uniform vec3 top,edge;varying float v;
    void main(){
      gl_FragColor=vec4(mix(edge,top,smoothstep(.01,.63,v)),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }))
  scene.add(sky)
  const [t,mats]=await Promise.all([townData(),snowMaterials()])
  const field=snowDistrict(t,mats),caps=roofSnow(t,mats.roof),flakes=snowflakes()
  // Winter foliage retains the surveyed silhouettes with muted leaf colour.
  const foliage=[]
  t.blocks.traverse(o=>{
    if(o.name!=='foliage')return
    const c=o.geometry.attributes.color
    foliage.push({c,source:c.array.slice(),pos:o.geometry.attributes.position})
  })
  scene.add(t.blocks,t.services,field.ground,field.clods,caps,flakes)
  const localObjects=[]
  for(const object of t.services.children){
    const bounds=new T.Box3().setFromObject(object)
    if(!bounds.isEmpty())localObjects.push({object,bounds})
  }
  const state={mode:2,base:45,rate:38,wind:1,extra:0,view:'street'}
  const look=new T.Vector3(),keys=new Set(),dir=new T.Vector3(),center=new T.Vector3()
  let yaw,pitch,radius,eye,pressed=null,dirty=true,elapsed=0,refresh=true
  let drive
  const busMode=new URLSearchParams(location.search).get('bus')==='1'
  if(busMode){
    const link=document.querySelector('a[href="snow.html?bus=1"]')
    link.href='index.html?bus=1'
    link.textContent='通常版でバスを運転 ↗'
    const {installBus}=await import('../bus.js')
    const posts=t.poles.map(({xyz})=>new T.Vector3().fromArray(xyz))
    drive=installBus(scene,renderer,field.at,(x,z)=>t.blocks.userData.blocked(x,z)||
      x<t.x||z<t.z||x>t.x+t.w*t.step||z>t.z+t.h*t.step,{
      canDrive:()=>true,posts:()=>posts,ground:()=>field.ground,pavement:[mats.ground],
      weather:()=>({dusk:$('weather').value==='sunset'?.72:.1,wetness:state.mode===4?.78:.08}),
      refresh(driving){
        keys.clear()
        pressed=null
        if(driving)panel(false)
        sky.position.copy(drive?.camera?.position??camera.position)
        shadow()
      }
    })
  }
  function shadow(){
    const [blue,edge,direct,power,fill,x,y,z,near,far]=weather[$('weather').value]
    top.setHex(blue);horizon.setHex(edge)
    scene.fog.color.copy(horizon)
    const overview=!drive?.camera&&state.view==='sky'
    scene.fog.near=overview?106:near
    scene.fog.far=overview?Math.max(130,camera.position.y+46):far
    sun.color.setHex(direct);sun.intensity=power;ambient.intensity=fill
    center.copy(drive?.camera?.position??(overview?look:camera.position)).setY(0)
    sun.target.position.copy(center)
    sun.position.set(x,y,z).normalize().multiplyScalar(77).add(center)
    renderer.shadowMap.needsUpdate=true;refresh=true
  }
  function resize(){
    renderer.setSize(innerWidth,innerHeight,false)
    camera.aspect=innerWidth/innerHeight
    camera.updateProjectionMatrix();refresh=true
  }
  function orient(){
    dir.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch))
    if(state.view==='sky'){camera.position.copy(look).addScaledVector(dir,-radius);shadow()}
    else look.copy(camera.position).add(dir)
    camera.lookAt(look);sky.position.copy(camera.position);refresh=true
  }
  function select(key){
    drive?.leave()
    state.view=key
    const [x,y,z,a,b,c,fov]=views[key]
    camera.position.set(x,y,z);look.set(a,b,c)
    radius=camera.position.distanceTo(look)
    dir.subVectors(look,camera.position).normalize()
    yaw=Math.atan2(dir.x,-dir.z);pitch=Math.asin(dir.y)
    eye=y;camera.fov=fov;camera.updateProjectionMatrix()
    $('guide').textContent=key==='sky'?'ドラッグで回転　/　WASD で移動　/　ホイールでズーム':'ドラッグで視点移動　/　WASD で歩行　/　ホイールで拡大'
    for(const el of document.querySelectorAll('[data-view]'))el.setAttribute('aria-pressed',el.dataset.view===key)
    orient();shadow()
  }
  function updateControls(){
    $('note').textContent=modes[state.mode]
    $('rateOut').textContent=state.rate===0?'停止':state.rate<30?'小雪':state.rate<65?'雪':'大雪'
    $('windOut').textContent=state.wind+' m/s'
    $('depthOut').textContent=state.base+' cm'
    $('extra').textContent='＋'+state.extra.toFixed(1)+' cm'
    for(const el of document.querySelectorAll('[data-mode]'))el.setAttribute('aria-pressed',+el.dataset.mode===state.mode)
    refresh=true
  }
  function panel(on){
    $('settings').hidden=!on
    $('toggle').textContent=on?'−':'+'
    $('toggle').setAttribute('aria-expanded',on)
  }
  function hide(hidden){
    document.body.classList.toggle('clean',hidden);$('show').hidden=!hidden
  }
  for(const el of document.querySelectorAll('[data-mode]'))el.onclick=()=>{
    if(state.mode===+el.dataset.mode)return
    state.mode=+el.dataset.mode
    state.base=Math.min(100,Math.round(state.base+state.extra))
    $('depth').value=state.base
    state.extra=0;dirty=true;updateControls()
  }
  for(const el of document.querySelectorAll('[data-view]'))el.onclick=()=>select(el.dataset.view)
  for(const [id,key] of [['depth','base'],['wind','wind'],['rate','rate']]){
    $(id).oninput=()=>{
      state[key]=+$(id).value
      if(key==='base'){dirty=true;state.extra=0}
      updateControls()
    }
  }
  $('weather').onchange=shadow
  $('toggle').onclick=()=>panel($('settings').hidden)
  $('reset').onclick=()=>{
    $('weather').value='day';$('grow').checked=false
    $('depth').value=45;$('rate').value=38;$('wind').value=1
    Object.assign(state,{base:45,rate:38,wind:1,mode:2,extra:0})
    dirty=true;updateControls();select('street')
  }
  $('hide').onclick=()=>hide(true);$('show').onclick=()=>hide(false)
  canvas.onpointerdown=e=>{pressed=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)}
  canvas.onlostpointercapture=()=>pressed=null
  canvas.onpointermove=e=>{
    if(!pressed)return
    yaw+=(e.clientX-pressed[0])*.004
    pitch=clamp(pitch+(pressed[1]-e.clientY)*.004,-1.55,state.view==='sky'?-.15:1.45)
    pressed=[e.clientX,e.clientY];orient()
  }
  canvas.onwheel=e=>{
    e.preventDefault()
    if(state.view==='sky')radius=clamp(radius*Math.exp(e.deltaY*.001),7,134)
    else{camera.fov=clamp(camera.fov+e.deltaY*.025,22,90);camera.updateProjectionMatrix()}
    orient()
  }
  addEventListener('keydown',e=>{
    if(drive?.camera||e.target.closest?.('input,textarea,select'))return
    if(e.code==='KeyH'&&!e.repeat)hide($('show').hidden)
    if(!e.ctrlKey&&!e.metaKey&&!e.altKey)keys.add(e.code)
  })
  addEventListener('keyup',e=>keys.delete(e.code))
  addEventListener('blur',()=>{keys.clear();drive?.releaseInput()})
  addEventListener('resize',resize);resize()
  panel(innerWidth>790&&innerHeight>690)
  updateControls();select('street')
  let prev=performance.now(),last=0
  function frame(now){
    const dt=clamp((now-prev)*.001,0,.16);prev=now
    if($('grow').checked&&state.rate>0&&state.base+state.extra<100){
      state.extra=Math.min(100-state.base,state.extra+dt*state.rate*.006)
      if(state.extra-last>=.25||state.extra+state.base>=100){dirty=true;updateControls()}
    }
    if(!state.rate||!$('grow').checked){
      if(state.extra!==last)dirty=true
    }
    if(dirty){
      field.update(state.mode,state.base*.01,state.extra*.01)
      caps.userData.setDepth((state.base+state.extra)*.01)
      const amount=Math.min(1,(state.base+state.extra)/32)
      for(const {c,source,pos} of foliage){
        for(let i=0;i<c.count;i++){
          const y=pos.getY(i)
          const tint=amount*T.MathUtils.smoothstep(y+.22*Math.sin(9*pos.getX(i)+3*pos.getZ(i)),.43,1.38)
          for(let k=0;k<3;k++)c.array[3*i+k]=source[3*i+k]*(1-amount*.62)+tint*(.6+k*.052)
        }
        c.needsUpdate=true
      }
      dirty=false;last=state.extra;updateControls();shadow()
    }
    const fly=state.view==='sky',at=fly?look:camera.position
    const forward=+keys.has('KeyW')-keys.has('KeyS'),right=+keys.has('KeyD')-keys.has('KeyA')
    const driving=drive?.(dt)
    if(!driving&&(forward||right)){
      const d=dt*(fly?14:keys.has('ShiftLeft')?4.4:1.72)/Math.hypot(forward,right)
      const x=clamp(at.x+(forward*Math.sin(yaw)+right*Math.cos(yaw))*d,t.x+6,t.x+t.w*t.step-6)
      const z=clamp(at.z+(right*Math.sin(yaw)-forward*Math.cos(yaw))*d,t.z+6,t.z+t.h*t.step-6)
      if(fly||!t.blocks.userData.blocked(x,at.z))at.x=x
      if(fly||!t.blocks.userData.blocked(at.x,z))at.z=z
      if(center.distanceToSquared(at)>144)shadow()
      orient()
    }
    if(!driving&&!fly){
      const y=eye+field.at(at.x,at.z)
      if(Math.abs(y-at.y)>.0005){
        at.y=mixHeight(at.y,y,dt);orient()
      }
    }
    flakes.userData.update(dt,state.rate*.01,state.wind,canvas.height)
    if(driving||refresh||state.rate){
      const active=drive?.camera??camera
      const focus=driving?active.position:at
      if(driving){
        sky.position.copy(focus)
        if(center.distanceToSquared(focus)>144)shadow()
      }
      const range=scene.fog.far
      field.follow(fly&&!driving?camera.position:focus,fly&&!driving?Math.sqrt(Math.max(0,range**2-camera.position.y**2)):range)
      for(const {object,bounds} of localObjects)
        object.visible=bounds.distanceToPoint(active.position)<range+20
      t.blocks.userData.detail?.(active)
      if(field.nearCamera(active))renderer.shadowMap.needsUpdate=true
      renderer.render(scene,active)
      if(driving)drive.measure(renderer.info.render.triangles)
      refresh=false
    }
    if(!$('load').hidden){
      $('load').hidden=true;canvas.dataset.ready='true'
    }
  }
  function mixHeight(y,target,dt){return y+(target-y)*(1-Math.exp(-16*dt))}
  frame(prev);renderer.setAnimationLoop(frame)
}
start().catch(e=>{console.error(e);$('load').textContent='読み込み失敗　'+e.message})
