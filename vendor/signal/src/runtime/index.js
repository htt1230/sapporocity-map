import {Lamp,timing,FLASH,transmit,position} from './response.js'
import * as T from '../../../../three.module.min.js'
import {getSpecs,getModel,opticalUnits} from '../catalog/index.js'
export {listModels,getModel,kinds,opticalUnits} from '../catalog/index.js'

const pool=new Map()
const choices={vehicle:['green','yellow','red','off','yellow-flash','red-flash'],pedestrian:['walk','walk-flash','stop','off'],arrow:['left','straight','right','off']}
export const statesFor=kind=>kind.directions?[...kind.directions,'off']:choices[kind.kind??kind]??choices.vehicle
function validate(record,state){
  const list=Array.isArray(state)?state:[state]
  if(!list.length||list.some(s=>!statesFor(record).includes(s))||Array.isArray(state)&&(record.kind!=='arrow'||list.includes('off')))throw RangeError('非対応の点灯状態 '+state)
  return list.slice()
}
const active=(states,name)=>states.includes(name)?1:states.includes(name+'-flash')?FLASH:0
function demand(states,channel){
  if(channel.face===undefined)return active(states,channel.name)
  if(states[0]==='off')return 0
  if(states[0].endsWith('-flash'))return channel.ped?0:active(states,channel.name)
  if(channel.ped)return Number(channel.name===(channel.face%2===0&&states[0]==='green'?'walk':'stop'))
  return Number(channel.name===(channel.face%2?'red':states[0]))
}
function responseSettings(values,spec){
  const byName={}
  for(const name of Object.keys(spec.units))byName[name]=timing(values,name)
  return byName
}
const checkTime=t=>{if(!Number.isFinite(t))throw RangeError('経過時間');return t}
async function acquire({modelId,lod=1,weathering=0,finish='standard',optics={},resolution}){
  const record=await getModel(modelId)
  if(!record.available)throw RangeError('3D未制作 '+modelId)
  if(![0,1,2].includes(lod)||!Number.isFinite(weathering)||weathering<0||weathering>1)throw RangeError('LOD / weathering')
  if(resolution!==undefined&&![128,256,512,768,1024,2048].includes(resolution))throw RangeError('resolution')
  const units=await opticalUnits(modelId)
  for(const [channel,donor] of Object.entries(optics)){
    const original=units[channel],swap=(await opticalUnits(donor))[channel]
    if(!Object.hasOwn(units,channel)||!swap||original.mm!==swap.mm||original.aperture!==swap.aperture)throw RangeError('異なる開口・灯色')
    units[channel]=swap
  }
  const key=JSON.stringify([modelId,lod,weathering,finish,resolution,optics])
  const [specs,{generate}]=await Promise.all([getSpecs(),import('../generators/head.js')])
  if(!pool.has(key))pool.set(key,{...generate(record,{...specs[modelId],units,lod,resolution},lod,weathering,finish),count:0})
  const base=pool.get(key)
  base.count++
  const release=()=>{
    if(--base.count)return
    for(const {geometry,material} of [...base.parts,...base.lenses]){
      geometry.dispose()
      new Set([material.map,material.bumpMap,material.emissiveMap]).forEach(t=>t?.dispose())
      material.dispose()
    }
    for(const bar of base.bars)bar.nodes.forEach(g=>g.dispose())
    pool.delete(key)
  }
  const object3D=new T.Group()
  object3D.name=modelId
  object3D.userData={modelId,lod,experimental:Object.keys(optics).length>0,optics,anchors:structuredClone(base.anchors)}
  return {record,spec:{...specs[modelId],units},base,object3D,release}
}
export async function createTrafficSignal(options){
  timing(options.timing)
  const {record,spec,base,object3D,release}=await acquire(options)
  let clock=0,values={...options.timing},settings=responseSettings(values,spec),moving=false
  const emitters=[]
  for(const {geometry,material} of base.parts)object3D.add(new T.Mesh(geometry,material))
  for(const {name,geometry,material,face,ped} of base.lenses){
    const mesh=new T.Mesh(geometry,material.clone())
    mesh.name=name
    object3D.add(mesh)
    emitters.push({name,mesh,face,ped,baseColor:material.emissive.clone(),bulb:spec.units[name].source==='電球'})
  }
  let current=[],disposed=false
  let remaining=spec.countdown??0
  const bars=base.bars.map(({i,k,nodes})=>{
    const mat=new T.MeshStandardMaterial({name:'経過表示',color:0x34413e,emissive:0x00ffbb})
    for(const g of nodes)object3D.add(new T.Mesh(g,mat))
    return {mat,i,k}
  })
  function setCountdown(level){
    if(!spec.countdown||!Number.isInteger(level)||level<0||level>spec.countdown)throw RangeError('経過表示')
    remaining=level
    updateBars()
  }
  function updateBars(){
    for(const {mat,i,k} of bars){
      const activeWindow=current[0]==='stop'?1:current[0]?.startsWith('walk')?0:-1
      mat.emissiveIntensity=i===activeWindow&&k>=spec.countdown-remaining?2:0
    }
  }
  const overrides=new Map()
  function command(seconds,initial=false){
    clock=checkTime(seconds)
    moving=false
    for(const e of emitters){
      const selected=overrides.get(e.face)
      const mode=selected?active(selected[e.ped?1:0],e.name):demand(current,e)
      if(initial)e.lamp=new Lamp(e.bulb,settings[e.name],mode,seconds)
      else e.lamp.command(mode,seconds,settings[e.name])
      transmit(e.mesh.material,e.baseColor,e.bulb,e.lamp.value)
      moving||=e.lamp.busy
    }
  }
  function setFace(index,vehicle,pedestrian,seconds=clock){
    if(!spec.faces||!Number.isInteger(index)||index<0||index>=spec.faces)throw RangeError('面番号')
    overrides.set(index,[validate(record,vehicle),validate({kind:'pedestrian'},pedestrian)])
    command(seconds)
  }
  function update(seconds=clock){
    clock=checkTime(seconds)
    if(!moving)return false
    let changed=false
    moving=false
    for(const e of emitters){
      if(!e.lamp.busy)continue
      const was=e.lamp.value,value=e.lamp.sample(seconds)
      moving||=e.lamp.busy
      if(value===was)continue
      transmit(e.mesh.material,e.baseColor,e.bulb,value)
      changed=true
    }
    return changed
  }
  function setState(state,seconds=clock){
    current=validate(record,state);overrides.clear();command(seconds);updateBars()
  }
  function setTiming(patch,seconds=clock){
    settings=responseSettings({...values,...patch},spec)
    values={...values,...patch}
    command(seconds)
  }
  async function exportGLB(){
    const {GLTFExporter}=await import('../../vendor/three/addons/exporters/GLTFExporter.js')
    const out=new T.Group()
    for(const mesh of object3D.children)out.add(mesh.clone())
    out.userData=object3D.userData
    return new GLTFExporter().parseAsync(out,{binary:true,onlyVisible:true})
  }
  function dispose(){
    if(disposed)return
    disposed=true
    object3D.removeFromParent()
    emitters.forEach(e=>e.mesh.material.dispose())
    bars.forEach(e=>e.mat.dispose())
    release()
  }
  try{current=validate(record,options.state??'off');command(clock,true);updateBars()}catch(e){dispose();throw e}
  return {object3D,record,spec,emitters,setState,setTiming,setFace,setCountdown,get countdown(){return remaining},update,dispose,exportGLB,get state(){return current.length>1?current.slice():current[0]},getAnchors:()=>structuredClone(base.anchors)}
}

// A batch owns one model, LOD and finish. Split city blocks into spatial batches.
export async function createSignalBatch(options,placements){
  if(!placements.length)throw RangeError('配置数が0です')
  const matrices=placements.map(p=>p.matrix??new T.Matrix4().makeRotationY(p.yaw||0).setPosition(...p.position))
  timing(options.timing)
  const {base,record,spec,object3D,release}=await acquire(options)
  let clock=0,values={...options.timing},settings=responseSettings(values,spec)
  const channels=[],owned=[],states=[],levels=placements.map(p=>p.countdown??spec.countdown)
  const add=(p,mat)=>{
    const mesh=new T.InstancedMesh(p.geometry,mat,placements.length)
    matrices.forEach((m,i)=>mesh.setMatrixAt(i,m))
    mesh.computeBoundingSphere()
    object3D.add(mesh)
    return mesh
  }
  for(const p of base.parts)add(p,p.material)
  // One channel per lens, with one float per signal and no hidden second draw.
  function channel(geometry,material,key){
    const on=new T.InstancedBufferAttribute(new Float32Array(placements.length),1)
    on.setUsage(T.DynamicDrawUsage)
    geometry.setAttribute('instanceLit',on)
    const bulb=key.name&&spec.units[key.name].source==='電球'
    material.customProgramCacheKey=()=>bulb?'bulb-lamp':'instant-lamp'
    const tint=bulb?'float cold = 1.0 - sqrt(vLit); totalEmissiveRadiance *= vec3(1.0+0.2*cold,1.0-0.68*cold,1.0-0.93*cold);':''
    material.onBeforeCompile=shader=>{
      shader.vertexShader='attribute float instanceLit; varying float vLit;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vLit=instanceLit;')
      shader.fragmentShader='varying float vLit;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance*=vLit;'+tint)
    }
    owned.push(geometry,material)
    channels.push({...key,on,bulb,lamps:bulb?new Array(placements.length):null})
    add({geometry},material)
  }
  for(const p of base.lenses){
    const material=p.material.clone()
    material.emissiveIntensity=material.userData.power
    channel(p.geometry.clone(),material,{name:p.name,face:p.face,ped:p.ped})
  }
  if(base.bars.length){
    const {mergeGeometries}=await import('../../vendor/three/addons/utils/BufferGeometryUtils.js')
    for(const bar of base.bars)channel(mergeGeometries(bar.nodes),new T.MeshStandardMaterial({color:0x34413e,emissive:0x00ffbb,emissiveIntensity:2}),{row:bar.i,k:bar.k})
  }
  const moving=new Set()
  function apply(i,time,command=false,initial=false){
    let busy=false,changed=false
    for(const c of channels){
      const mode=c.name?demand(states[i],c):Number((c.row===1?states[i][0]==='stop':states[i][0].startsWith('walk'))&&c.k>=spec.countdown-levels[i])
      const cfg=settings[c.name]
      let value
      if(c.bulb){
        if(initial)c.lamps[i]=new Lamp(true,cfg,mode,time)
        const lamp=c.lamps[i]
        value=command?lamp.command(mode,time,cfg):lamp.busy?lamp.sample(time):lamp.value
        busy||=lamp.busy
      }else{
        value=mode===FLASH?Number(position(cfg,time)<cfg.width):mode
        busy||=mode===FLASH
      }
      value=Math.fround(value)
      if(c.on.getX(i)===value)continue
      c.on.setX(i,value)
      c.on.needsUpdate=true
      changed=true
    }
    if(busy)moving.add(i)
    else moving.delete(i)
    return changed
  }
  function setState(i,state,time=clock){
    if(!Number.isInteger(i)||i<0||i>=placements.length)throw RangeError('index')
    clock=checkTime(time)
    states[i]=validate(record,state)
    apply(i,time,true)
  }
  function setTiming(patch,time=clock){
    settings=responseSettings({...values,...patch},spec)
    values={...values,...patch}
    clock=checkTime(time)
    for(let i=0;i<states.length;i++)apply(i,time,true)
  }
  function update(time){
    clock=checkTime(time)
    let changed=false
    for(const i of moving)if(apply(i,time))changed=true
    return changed
  }
  let disposed=false
  function dispose(){
    if(disposed)return
    disposed=true
    object3D.removeFromParent()
    object3D.children.forEach(m=>m.dispose())
    owned.forEach(m=>m.dispose())
    release()
  }
  try{placements.forEach((p,i)=>{states[i]=validate(record,p.state??options.state??'off');apply(i,clock,true,true)})}catch(e){dispose();throw e}
  function setCountdown(i,level){
    if(!states[i]||!spec.countdown||!Number.isInteger(level)||level<0||level>spec.countdown)throw RangeError('経過表示')
    levels[i]=level
    apply(i,clock)
  }
  return {object3D,setState,setTiming,setCountdown,update,dispose}
}
export function createSelections(){
  let ids=new Map()
  async function set(junction,modelId){
    if(!(await getModel(modelId)).available)throw RangeError(modelId)
    ids.set(String(junction),modelId)
  }
  return {set,get:id=>ids.get(String(id)),save:()=>JSON.stringify(Object.fromEntries(ids)),async restore(json){
    const parsed=JSON.parse(json)
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw TypeError('交差点マップ')
    const next=new Map(Object.entries(parsed))
    for(const id of next.values())if(!(await getModel(id)).available)throw RangeError(id)
    ids=next
  }}
}
