import {context} from '../generated/frontage-context.js'

// Association indicates proximity only. Don't assign a garage, owner,
// opening or wall finish to these independently surveyed structures.
export function streetContext(fgd,profiles,manual,world){
  const homes=new Set(profiles.map(h=>h.id))
  const used=new Set([...homes,...Object.keys(manual)])
  const indices=new Set(profiles.map(h=>h.index))
  for(const {area} of world.parts)
    for(const info of area.fgd?.buildingInfo??[])if(info.plateau)used.add(info.plateau.id)
  const extras=[]
  for(const x of context){
    const ring=fgd.buildings[x.index]?.[0]
    if(!homes.has(x.near)||manual[x.near]||used.has(x.id)||indices.has(x.index)||
       ring?.length!==x.ring.length+1||x.ring.some(([a,b],i)=>Math.hypot(a-ring[i][0],b-ring[i][1])>.002))continue
    extras.push({id:x.id,index:x.index,anchor:x.anchor,target:x.target,height:x.height,contextOnly:true,paving:x.paving,
      aerialRoof:x.color?{color:x.color}:undefined})
    used.add(x.id)
    indices.add(x.index)
  }
  return extras
}
