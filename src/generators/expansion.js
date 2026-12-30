import * as T from '../../three.module.min.js'
import {local} from '../geo.js'
import {buildRoads} from './roads.js'
import {boundaries,blocks} from './fgd.js'
import {siteTerrain} from './site-terrain.js'
import {buildMeadow} from './meadow.js'
import {surface,subtractSurface,cross,polygonTriangles,faceIndex} from './ground.js'

export function extendRoads(network,{area,id},mats,curb){
  const extra=buildRoads(area,{...mats,grass:null},{curb,boundaries:area.fgd&&boundaries(area.fgd)})
  extra.name='district-'+id
  joinDistrict(network,extra,area)
  return extra
}

export function joinDistrict(network,extra,area){
  if(!area&&extra.userData.surfaceMode!=='surveyed'){network.add(extra);return}
  // The surveyed district owns its complete footprint. Cutting it into
  // legacy sections deletes the actual curve and leaves fragmented kerbs.
  if(extra.userData.surfaceMode==='surveyed'){
    const mask=surface(extra,n=>/^(walk|road|concrete|joint)$/.test(n))
    // Positive pavement coverage alone cannot evict an old approach
    // protruding into a surveyed lot. Reserve the land side as well.
    const f=area?.fgd??extra.userData.frontage
    if(f){
      const land=lotMask(f)
      if(land)subtractSurface(network,land,n=>/(^|-)(walk|road|concrete|joint|slab)$/.test(n),true,
        mesh=>mesh.parent?.userData.surfaceMode!=='surveyed')
    }
    subtractSurface(network,mask,n=>/(^|-)(walk|road|concrete|joint|slab)$/.test(n),true)
    network.add(extra)
    return extra
  }
  if(network.children.length){
    // An entering carriageway may open a previously capped walk. The old
    // asphalt and all its equipment retain ownership on the overlap.
    const windows=new Set(),key=(x,z)=>Math.floor(x/16)+','+Math.floor(z/16)
    for(const r of area?.roads??[])for(const q of [r.points[0],r.points.at(-1)]){
      const [x,z]=local(q)
      for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)windows.add(key(x+16*i,z+16*j))
    }
    const contact=p=>!area||p.some(([x,z])=>windows.has(key(x,z)))
    const mouths=surface(extra,n=>n==='road',contact)
    if(area)subtractSurface(network,mouths,n=>/(^|-)(walk|concrete|joint|slab)$/.test(n))
    const prior=surface(network,n=>/(^|-)(road|walk|concrete|joint|slab|void)$/.test(n),contact)
    subtractSurface(extra,prior,()=>true,extra.userData.surfaceMode==='surveyed')
  }
  network.add(extra)
  return extra
}

function lotMask(f){
  const key=([x,z])=>Math.round(x*1000)+','+Math.round(z*1000)
  const back=new Set()
  for(const [i,poly] of f.sidewalks.entries())for(const [j,r] of poly.entries()){
    const flags=f.curbEdges[i][j]
    for(let k=0;k<flags.length;k++)if(!flags[k]&&!flags.at(k-1))back.add(key(r[k]))
  }
  const faces=[]
  for(const ring of f.edge){
    if(ring.length<4||key(ring[0])!==key(ring.at(-1))||!ring.some(p=>back.has(key(p))))continue
    for(const t of polygonTriangles([ring])){
      const tri=t.map(([x,z])=>[x,z,0])
      if(Math.abs(cross(...tri))>1e-7)faces.push(cross(...tri)>0?tri:tri.reverse())
    }
  }
  return faces.length?faceIndex(faces):null
}

export const massMaterial=new T.MeshStandardMaterial({color:0xe9eaeb,roughness:.95})
function buildingTiles(fgd,field){
  const tiles=new Map(),group=new T.Group()
  fgd.buildings.forEach((rings,i)=>{
    const info=fgd.buildingInfo[i]
    // Retain the newer BldA for lookup, clipping and the editor.
    rings=info.plateau?.rings??rings
    const [x,z]=rings[0][0]
    const level=Math.min(...rings[0].map(p=>field.at(...p)))
    const y=Math.floor(level*100)/100
    const key=[Math.floor(x/96),Math.floor(z/96),y].join('/')
    if(!tiles.has(key))tiles.set(key,{heights:[],levels:[],y,buildings:[],ids:[],sources:[]})
    const tile=tiles.get(key)
    tile.heights.push(info.height)
    tile.levels.push(level)
    tile.sources.push(info.plateau?.id??null)
    tile.buildings.push(rings)
    tile.ids.push(info.fid)
  })
  for(const tile of tiles.values()){
    const mesh=blocks(tile,massMaterial)
    mesh.position.y=tile.y
    mesh.userData.buildingIds=tile.ids
    mesh.userData.plateauIds=tile.sources
    mesh.userData.groundLevels=tile.levels
    group.add(mesh)
  }
  return group
}

export function finishDistrict(network,{id,area},mats,items){
  if(!area.fgd?.buildingInfo)return
  const terrain=siteTerrain(area,network)
  const field={at:(x,z)=>terrain.at(x,z)-.04}
  for(const item of items)if(item.scope===id&&item.verge&&item.groundY==null)
    item.groundY=field.at(...local([item.lon,item.lat]))
  const blocks=buildingTiles(area.fgd,field)
  const meadow=buildMeadow(area,network,mats,0,blocks,field)
  blocks.name='blocks-'+id
  meadow.name='meadow-'+id
  network.add(blocks,meadow)
  return {blocks,meadow,field}
}
