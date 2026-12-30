import {Lamp,timing,FLASH,transmit} from './response.js'
import {createTrafficSignal,listModels} from './index.js'

export async function facilityModels(){
  return (await listModels({available:true})).map(r=>({
    id:r.id,kind:r.kind==='pedestrian'?'pedestrian':'signal',
    name:[r.maker,r.product,r.code].join(' '),manufacturer:r.maker,model:r.product,
    orientation:r.kind==='vertical'||r.kind==='pedestrian'?'vertical':'horizontal'
  }))
}
export function yawFor(item,modelNorth=0){
  return (180+modelNorth-(item.rotation??0))*Math.PI/180
}
export async function mountSignal(placement,item,lenses,{lod=1,height=item.height??(item.kind==='pedestrian'?3.6:5.1),scale=item.scale??1}={}){
  const signal=await createTrafficSignal({modelId:item.modelId,lod})
  const ped=signal.record.kind==='pedestrian'
  if(ped!==(item.kind==='pedestrian')){signal.dispose();throw RangeError('灯器分類')}
  const angle=(item.approach??item.rotation??0)*Math.PI/180
  const axis=item.axis??Number(Math.abs(Math.sin(angle))>Math.abs(Math.cos(angle)))
  signal.object3D.position.y=height
  signal.object3D.scale.setScalar(scale)
  placement.add(signal.object3D)
  const rows=[]
  if(signal.record.kind!=='arrow')for(const channel of signal.emitters){
    const {name,mesh,face,ped:isWalk}=channel
    const walk=ped||!!isWalk
    const i=(walk?['stop','walk']:['red','yellow','green']).indexOf(name)
    const row={channel,lens:mesh.material,axis:face%2?1-axis:axis,ped:walk,i}
    rows.push(row)
    lenses.push(row)
  }
  return {...signal,dispose(){
    for(const row of rows){const idx=lenses.indexOf(row);if(idx>=0)lenses.splice(idx,1)}
    signal.dispose()
  }}
}

// Adapter for the map's two-axis controller. Feed only the other lamps to
// the original controller, so its easing never filters these outputs twice.
export function createLibraryController(data,lenses,buttons,legacyFactory){
  const others=lenses.filter(row=>!row.channel)
  if(others.length&&!legacyFactory)throw Error('既存灯器のコントローラが必要です')
  const legacy=others.length?legacyFactory(data,others,buttons):null
  const lamps=lenses.filter(row=>row.channel).map(row=>({...row,driver:null,last:-1,normal:timing({},row.channel.name)}))
  let phaseStart,blink
  return time=>{
    let changed=legacy?.(time)??false
    const s=data.signals
    buttons.visible=s.buttons
    const stop=s.green+s.blink,yellow=stop+.6,half=yellow+s.amber+s.clear
    const part=s.mode?0:Math.floor(time/half)
    const axis=s.mode?s.mode-1:part%2
    const phase=s.mode?0:time-part*half
    if(phaseStart!==part*half+s.green){
      phaseStart=part*half+s.green
      blink=timing({period:1/1.68,phase:-phaseStart},'walk')
    }
    for(const row of lamps){
      const active=axis===row.axis
      const index=row.ped?(active&&phase<stop?1:0):(!active||phase>=yellow+s.amber?0:phase<yellow?2:1)
      const target=row.i!==index?0:row.ped&&index===1&&phase>=s.green?FLASH:1
      const cfg=target===FLASH?blink:row.normal
      if(!row.driver)row.driver=new Lamp(row.channel.bulb,cfg,target,time)
      if(row.driver.mode===target&&row.driver.t===cfg&&!row.driver.busy&&row.last>=0)continue
      const level=row.driver.command(target,time,cfg)
      if(row.last===level)continue
      row.last=level
      transmit(row.lens,row.channel.baseColor,row.channel.bulb,level)
      changed=true
    }
    return changed
  }
}
