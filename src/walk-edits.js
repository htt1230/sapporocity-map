import { local } from './geo.js'

export function validWalkFeatures(data){
  if(data?.type!=='FeatureCollection'||!Array.isArray(data.features)) return []
  return data.features.filter(f=>{
    const coordinates=f?.geometry?.coordinates
    return ['curb','lot_border'].includes(f?.properties?._layer) &&
      f?.geometry?.type==='LineString' && Array.isArray(coordinates)&&coordinates.length>=2 &&
      coordinates.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&
        Math.abs(p[0])<=180&&Math.abs(p[1])<=90)
  })
}

const key=code=>'roadmodule:walk-boundaries:'+code
export function loadWalkEdits(code,storage){
  try{return validWalkFeatures(JSON.parse((storage??globalThis.localStorage)?.getItem(key(code))))}
  catch{return []}
}
export function saveWalkEdits(code,features,storage=globalThis.localStorage){
  storage.setItem(key(code),JSON.stringify({type:'FeatureCollection',features:validWalkFeatures({
    type:'FeatureCollection',features,
  })}))
}
export function applyWalkEdits(data,features){
  if(!features.length) return data
  const manualEdge=[...data.manualEdge??[]],manualWalk=[...data.manualWalk??[]]
  for(const f of features){
    const lines=f.properties._layer==='curb'?manualWalk:manualEdge
    const line=f.geometry.coordinates.map(local)
    if(lines.some(l=>JSON.stringify(l)===JSON.stringify(line))) continue
    lines.unshift(line)
  }
  return {...data,manualEdge,manualWalk}
}
