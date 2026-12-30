import * as T from '../../three.module.min.js'
import { runtime } from '../signal-pack.js'

// The pack owns response curves, blinking, emitter materials and geometry.
const dimensions=new Map()
export async function dimensionsFor(api,id){
  if(!dimensions.has(id)){
    const probe=await api.createTrafficSignal({modelId:id,lod:2})
    try{
      dimensions.set(id,{anchors:probe.getAnchors(),countdown:probe.spec.countdown,multi:!!probe.spec.faces})
    }finally{probe.dispose()}
  }
  return dimensions.get(id)
}

function phase(settings, item, t) {
  const {green,blink,amber,clear,mode}=settings
  const walkEnd=green+blink, caution=walkEnd+.6, half=caution+amber+clear
  const angle=(item.approach??item.rotation??0)*Math.PI/180
  const axis=item.axis ?? Number(Math.abs(Math.sin(angle))>Math.abs(Math.cos(angle)))
  const active=(mode?mode-1:Math.floor(t/half)%2)===axis
  const s=mode?0:t%half
  const vehicle=!active?'red':s<caution?'green':s<caution+amber?'yellow':'red'
  const ped=!active||s>=walkEnd?'stop':s<green?'walk':'walk-flash'
  return {vehicle,ped,redElapsed:active?s-caution-amber:s+clear,remaining:active&&s<walkEnd?(walkEnd-s)/walkEnd:
    ((active?2:1)*half-s)/(2*half-walkEnd)}
}

export async function mountPack(group,entries,settings,legacyFactory) {
  const api=await runtime()
  const cells=new Map()
  const preview=!settings
  let disposed=false, dirty=false
  const black=new T.MeshStandardMaterial({color:0x64686c,roughness:.68})
  const links=[]
  function bridge(parent,from,to){
    const start=new T.Vector3(...from),end=new T.Vector3(...to)
    const length=start.distanceTo(end)
    if(length<.001)return
    const link=new T.Mesh(new T.CylinderGeometry(.022,.022,length,10),black)
    link.position.lerpVectors(start,end,.5)
    link.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),end.sub(start).normalize())
    parent.add(link)
    links.push(link)
  }
  for(const entry of entries){
    const {item,placement,scale,height,record}=entry
    const {anchors,countdown,multi}=await dimensionsFor(api,record.id)
    entry.countdown=countdown
    entry.multi=multi
    const arrow=record.kind==='arrow'
    const y=arrow?(entry.parent.bottom??height-.61*scale)-.045-anchors.top[1]*scale:height
    entry.y=y
    entry.bottom=y+anchors.bottom[1]*scale
    if(arrow) bridge(placement,[0,y+anchors.top[1]*scale,0],[0,entry.parent.bottom??height-.61*scale,0])
    else if(item.arm || item.post!==false){
      const anchor=item.arm?anchors.arm:(anchors.pole??anchors.arm)
      const ped=item.kind==='pedestrian'
      const start=item.arm
        ? [0,height+(ped ? .326 : .13),ped ? -.085 : -(item.mountZ??.246)]
        : [0,height,placement.userData.postZ]
      const end=[anchor[0]*scale,y+anchor[1]*scale,anchor[2]*scale]
      if(multi){
        const elbow=[0,end[1],start[2]]
        bridge(placement,start,elbow)
        bridge(placement,elbow,end)
      }else bridge(placement,start,end)
    }
    entry.matrix=placement.matrix.clone().multiply(new T.Matrix4().makeTranslation(0,y,0)).scale(new T.Vector3(scale,scale,scale))
    const key=[item.scope,item.control??'auto',Math.floor(placement.position.x/64),Math.floor(placement.position.z/64),record.id].join('/')
    if(!cells.has(key))cells.set(key,{entries:[],lod:-1})
    cells.get(key).entries.push(entry)
  }
  async function build(cell,lod) {
    const list=cell.entries, modelId=list[0].record.id
    const batched=lod>0&&list.length>1&&!list[0].multi
    const layer=new T.Group()
    layer.name='signal-pack/'+modelId
    const handles=[], rows=[], previous=[], levels=[]
    let batch, controller
    function dispose(){
      layer.removeFromParent()
      batch?.dispose()
      for(const handle of handles)handle.dispose()
    }
    try{
      if(batched){
        batch=await api.createSignalBatch({modelId,lod},list.map(e=>({matrix:e.matrix,state:'off'})))
        layer.add(batch.object3D)
      }else for(const e of list){
        const mount=new T.Group()
        mount.applyMatrix4(e.placement.matrix)
        mount.name=e.record.kind==='arrow'?e.item.arrowHead.id:e.item.id
        layer.add(mount)
        const useController=settings&&!e.countdown&&e.record.kind!=='arrow'&&(!e.item.control||e.item.control==='auto')
        const handle=await api.mountSignal(mount,{...e.item,modelId},useController?rows:[],{lod,height:e.y,scale:e.scale})
        handles.push(handle)
        if(useController)previous.push(null)
        else previous.push('')
      }
      if(rows.length)controller=api.createLibraryController({signals:settings},rows,{},legacyFactory)
    }catch(err){dispose();throw err}
    function update(t){
      let changed=controller?.(t)??false
      list.forEach((e,i)=>{
        if(previous[i]===null)return
        const {item,record}=e
        const p=settings?phase(settings,item,t):{vehicle:'green',ped:'walk',remaining:1}
        const manual=item.control&&item.control!=='auto'
        let state=manual?item.control:record.kind==='pedestrian'?p.ped:p.vehicle
        if(record.kind==='arrow'){
          const arrow=item.arrowHead
          // A surveyed arrow window starts at the parent's red onset.
          const timed=state==='red'&&!manual&&p.redElapsed>=arrow.start&&p.redElapsed<arrow.start+arrow.duration
          const on=arrow.control==='on'||(arrow.control==='auto'&&timed)
          state=on?arrow.direction:'off'
        }
        if(previous[i]!==state){
          if(state==='walk-flash'&&!manual){
            const half=settings.green+settings.blink+.6+settings.amber+settings.clear
            const timing={period:1/1.68,phase:-(Math.floor(t/half)*half+settings.green)}
            if(batch)batch.setTiming(timing,t)
            else handles[i].setTiming(timing,t)
          }
          if(batch)batch.setState(i,state,t)
          else handles[i].setState(state,t)
          previous[i]=state
          changed=true
        }
        if(e.countdown){
          const n=Math.ceil(e.countdown*T.MathUtils.clamp(p.remaining,0,1))
          if(levels[i]!==n){
            if(batch)batch.setCountdown(i,n)
            else handles[i].setCountdown(n)
            levels[i]=n
            changed=true
          }
        }
        if(!batch) changed=handles[i].update(t)||changed
      })
      return (batch?.update(t)||changed)
    }
    return {layer,update,dispose}
  }
  async function swap(cell,lod){
    cell.pending=true
    try {
      const next=await build(cell,lod)
      if(disposed){next.dispose();return}
      cell.current?.dispose()
      cell.current=next
      cell.lod=lod
      group.add(next.layer)
      dirty=true
    }finally{cell.pending=false}
  }
  group.userData.disposeSignals=()=>{
    if(disposed)return
    disposed=true
    for(const cell of cells.values())cell.current?.dispose()
    cells.clear()
    for(const link of links){link.removeFromParent();link.geometry.dispose()}
    black.dispose()
  }
  try{
    for(const cell of cells.values())await swap(cell,preview?0:1)
  }catch(error){group.userData.disposeSignals();throw error}
  const original=group.userData.signals
  group.userData.signals=(time,camera)=>{
    let changed=original(time)||dirty
    dirty=false
    if(disposed)return changed
    for(const cell of cells.values()){
      if(camera){
        let distance=Infinity
        for(const e of cell.entries)distance=Math.min(distance,camera.position.distanceTo(e.placement.position))
        const visible=distance<450
        if(cell.current.layer.visible!==visible)changed=true
        cell.current.layer.visible=visible
        if(!visible)continue
        const level=distance<(cell.lod===0?32:26)?0:distance<(cell.lod===1?108:95)?1:2
        if(!cell.pending&&cell.lod!==level&&level!==cell.failed)
          swap(cell,level).catch(error=>{cell.failed=level;console.error(cell.entries[0].record.id,error)})
      }
      changed=cell.current.update(time)||changed
    }
    return changed
  }
  group.userData.signals(0)
  if(preview)group.userData.signals(.25) // Let incandescent lenses warm up in still previews.
}
