// Measured on the production scene, before culling. IDs are retained per
// pair of ExtrudeGeometry groups so validation cannot mistake tiles for houses.
export function auditBlocks(model,world){
  const seen=new Set(),used=new Set(),errors=[],stats={buildings:0,plateau:0,solidFootprints:0,tiles:0}
  for(const {area,id} of world.parts){
    if(!area.fgd?.buildingInfo)continue
    const root=model.getObjectByName('blocks-'+id)
    const records=new Map(area.fgd.buildingInfo.map((b,i)=>[b.fid,[b,i]]))
    if(!root||records.size!==area.fgd.buildingInfo.length)throw Error('Missing or duplicate district buildings '+id)
    const missing=new Set(records.keys())
    for(const mesh of root.children){
      const {buildingIds:ids,plateauIds}=mesh.userData
      const {groups,attributes:{position:p}}=mesh.geometry
      stats.tiles++
      if(groups.length!==ids.length*2)throw Error('Missing caps '+id)
      ids.forEach((fid,i)=>{
        const [b,n]=records.get(fid),m=b.plateau
        if(!missing.delete(fid)||seen.has(fid))errors.push(['duplicate',fid])
        seen.add(fid)
        if(m){
          if(used.has(m.id)||m.id!==plateauIds[i])errors.push(['duplicate-or-wrong-model',fid])
          used.add(m.id)
          stats.plateau++
          if(m.rings)stats.solidFootprints++
        }
        stats.buildings++
        const rings=m?.rings??area.fgd.buildings[n]
        const v=rings.flat(),level=mesh.userData.groundLevels[i]
        const base=mesh.position.y
        if(!Number.isFinite(base)||base>level+.00001||level-base>.01001)errors.push(['ground',fid])
        const a=groups[2*i],bSide=groups[2*i+1]
        let top=-Infinity,bottom=Infinity
        for(let j=a.start;j<bSide.start+bSide.count;j++){
          const x=p.getX(j),z=p.getZ(j)
          if(!v.some(([u,t])=>Math.abs(x-u)<.001&&Math.abs(z-t)<.001)){
            errors.push(['position',fid]);break
          }
          top=Math.max(top,p.getY(j))
          bottom=Math.min(bottom,p.getY(j))
        }
        if(!(Math.abs(bottom)<.0001&&Math.abs(top-b.height)<.001))errors.push(['rise',fid])
      })
    }
    if(missing.size)errors.push(['missing',id,missing.size])
  }
  if(errors.length)throw Error(JSON.stringify([errors.length,errors.slice(0,5)]))
  return stats
}

// Inspect actual pavement triangles, including pre-existing FGD footprints.
export function auditStreetContacts(world,ground){
  const errors=[],existing=[]
  let total=0
  function contact(rings){
    for(const ring of rings)for(let i=1;i<ring.length;i++){
      const [x,z]=ring[i-1],[u,v]=ring[i],n=Math.ceil(Math.hypot(x-u,z-v)/.05)
      for(let j=0;j<n;j++){
        const a=x+(u-x)*j/n,b=z+(v-z)*j/n
        if(ground.road.at(a,b)!=null||ground.walk.at(a,b)!=null)return [a,b]
      }
    }
  }
  for(const {area} of world.parts){
    const f=area.fgd
    if(!f?.buildingInfo)continue
    f.buildingInfo.forEach((b,i)=>{
      const src=f.buildings[i]
      total++
      const p=contact(b.plateau?.rings??src)
      if(p)(b.plateau?.rings&&!contact(src)?errors:existing).push([b.fid,...p.map(n=>+n.toFixed(3))])
    })
  }
  return {total,errors,existing}
}
