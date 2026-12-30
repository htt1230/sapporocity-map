import {unpack} from './mesh-transfer.js'

import {signature,encode,readPack} from './ground-pack.js'
async function job(input,mats,report,key){
  const id=input.part?.id??'roads'
  if(!window.bakeGround){
    try{
      const pack=await readPack(key,id)
      if(pack){
        report(id==='roads'?'paint':'green',id+' ・事前生成')
        return {group:unpack(pack.tree,mats),levels:pack.levels}
      }
    }catch(e){ console.warn('事前生成データを再構築',e) }
  }
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./ground-worker.js',import.meta.url),{type:'module'})
    worker.onerror=e=>{worker.terminate();reject(Error(e.message||'Worker failed'))}
    worker.onmessage=async ({data})=>{
      if(data.progress)return report(...data.progress)
      worker.terminate()
      try{
        if(data.failure)throw Error(data.failure)
        if(window.bakeGround)await window.bakeGround(key,id,await encode(data))
        resolve({group:unpack(data.tree,mats),levels:data.levels})
      }catch(e){reject(e)}
    }
    try{worker.postMessage(input)}catch(e){worker.terminate();reject(e)}
  })
}
export function initialGround({data,cache,regions,traffic},patch,mats,report,defaults){
  const source={data,cache,traffic,compiled:new Map(),regions:new Map([...regions].map(([id,r])=>[id,{name:r.name}]))}
  // The settings panel persists these independently of the surveyed meshes.
  // Normalise both copies for the digest only. Geometry inputs and edits stay live.
  const visual={}
  for(const k of ['clock','weather','display'])visual[k]={...data[k],...defaults?.[k]}
  const keyCache=new Map([...cache].map(([id,r])=>[id,{...r,junction:{...r.junction,...visual}}]))
  const hash=signature({...source,data:{...data,...visual},cache:keyCache},patch)
  return hash.then(async key=>{
    const {group}=await job({source,patch},mats,report,key)
    group.startupKey=key
    return group
  }).catch(e=>{console.warn('道路の同期生成へ',e);return null})
}
export async function surroundings(network,parts,mats,items,report,fallback){
  network.updateMatrixWorld(true)
  const meshes=[]
  network.traverse(o=>{
    if(!o.isMesh||(o.userData.rail?!['rail-apron','rail-rubber','rail-bed'].includes(o.name):
      !/(?:^|-)(?:road|walk|concrete|joint|slab|building|void|rail-bed)$/.test(o.name)))return
    meshes.push({name:o.name,rail:!!o.userData.rail,position:o.geometry.attributes.position.array,
      index:o.geometry.index?.array,matrix:o.matrixWorld.toArray()})
  })
  const focus=new URLSearchParams(location.search).get('focus')
  const queue=parts.filter(p=>p.area.fgd?.buildingInfo)
  if(focus)queue.sort((a,b)=>Number(b.area.roads.some(r=>r.id===focus))-Number(a.area.roads.some(r=>r.id===focus)))
  const total=queue.length
  let done=0
  async function run(){
    while(queue.length){
      const part=queue.shift(),{id,area:{boundary,fgd}}=part
      report('green',id,done,total)
      const local=items.filter(i=>i.scope===id&&i.verge&&i.groundY==null)
      try{
        const {buildings,buildingInfo,surfaceVersion}=fgd
        const {group,levels}=await job({meshes,covers:network.userData.coverFootprints,
          part:{id,area:{boundary,fgd:{buildings,buildingInfo,surfaceVersion}}},items:local},mats,report,network.startupKey)
        const ys=new Map(levels)
        for(const i of local)i.groundY=ys.get(i.id)
        network.add(...group.children.slice())
      }catch(e){console.warn('地表の同期生成へ',id,e);fallback(network,part,mats,items)}
      report('green',id,++done,total)
    }
  }
  await Promise.all([run(),run()])
}

// A primary meadow also depends on the verified yard polygons and the active
// building mask. Never reuse a terrain cut after switching that mask.
export async function initialMeadow(network,buildings,terrain,mats,inputs,create){
  const key=network.startupKey
  if(!key)return create()
  const sig=await signature({data:inputs,regions:new Map()},!!buildings?.visible)
  const palette={...mats}
  for(const [k,v] of Object.entries(buildings?.userData.surfaces??{}))palette['yard-'+k]=v
  if(!window.bakeGround){
    try{
      const pack=await readPack(key,'yards')
      if(pack?.sig===sig){
        const group=unpack(pack.tree,palette)
        group.userData.terrain=terrain
        return group
      }
    }catch(e){console.warn('敷地を再構築',e)}
  }
  const group=create()
  if(window.bakeGround){
    const {pack}=await import('./mesh-transfer.js')
    await window.bakeGround(key,'yards',await encode({tree:pack(group,palette),sig}))
  }
  return group

}
