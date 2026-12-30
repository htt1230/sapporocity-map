import {checkJoins} from './joins.mjs'
import {curbDistance,surface,triangles,area,split} from '../../src/generators/ground.js'
import {local,distance} from '../../src/geo.js'
import {loadWorld,buildWorld,loadNetwork} from '../../src/world.js'
import {empty} from '../../src/area.js'
const bounds=p=>[0,1,0,1].map((k,i)=>(i<2?Math.min:Math.max)(...p.map(q=>q[k])))
const point=p=>p.slice(0,2).map(x=>+x.toFixed(3))
function intersects(index,tri){
  for(const {p} of index.nearby(bounds(tri))){
    let poly=tri
    for(let i=0;i<3&&poly.length>=3;i++)poly=split(poly,p[i],p[(i+1)%3])[0]
    if(area(poly)>1e-5)return true
  }
  return false
}
// Test exposed edges in the rendered triangle soup. Sample both sides of
// unmatched edges so a T junction isn't mistaken for a hole.
function checkWalkEnds(network,root,walk,rim,fail){
  const sides=new Map(), key=(x,z)=>Math.floor(x/4)+','+Math.floor(z/4)
  network.traverse(m=>{
    if(!m.isMesh||!m.name.endsWith('slab'))return
    const pos=m.geometry.attributes.position
    for(let i=0;i<pos.count;i+=3){
      const a=[i,i+1,i+2].map(j=>[pos.getX(j),pos.getZ(j),pos.getY(j)])
      const [x,z,u,v]=bounds(a)
      for(let q=Math.floor(x/4);q<=Math.floor(u/4);q++)for(let r=Math.floor(z/4);r<=Math.floor(v/4);r++){
        const k=q+','+r
        if(!sides.has(k))sides.set(k,[])
        sides.get(k).push(a)
      }
    }
  })
  function closed(x,z,y){
    for(const tri of sides.get(key(x,z))??[]){
      for(let i=0;i<3;i++){
        const a=tri[i],b=tri[(i+1)%3],dx=b[0]-a[0],dz=b[1]-a[1]
        const t=((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz)
        if(t>=0&&t<=1&&Math.hypot(a[0]+dx*t-x,a[1]+dz*t-z)<.001&&Math.abs(a[2]+(b[2]-a[2])*t-y)<.002)return true
      }
    }
    return false
  }
  // Compare at the shared edge, before probing outside it. A probe 0.5 mm
  // away may already lie on the bevel of a narrow return. Require an
  // opposing, collinear edge with matching heights at BOTH ends.
  function joined(a,b){
    const dx=b[0]-a[0],dz=b[1]-a[1],l=dx*dx+dz*dz
    for(const {p} of rim.nearby(bounds([a,b])))for(let i=0;i<3;i++){
      const u=p[i],v=p[(i+1)%3],sx=v[0]-u[0],sz=v[1]-u[1],n=sx*sx+sz*sz
      if(!n||sx*dx+sz*dz>=0)continue
      if(Math.abs(sx*dz-sz*dx)>1e-4*Math.sqrt(l*n))continue
      if([a,b].every(q=>{
        const t=((q[0]-u[0])*sx+(q[1]-u[1])*sz)/n
        return t>=0&&t<=1&&Math.hypot(q[0]-u[0]-sx*t,q[1]-u[1]-sz*t)<.00001&&
          Math.abs(q[2]-u[2]-(v[2]-u[2])*t)<.003
      }))return true
    }
    return false
  }
  const single=new Map()
  root.traverse(m=>{
    if(m.name!=='walk'||!m.isMesh)return
    triangles(m,p=>{
      for(let j=0;j<3;j++){
        const a=p[j],b=p[(j+1)%3],id=[a.join(','),b.join(',')].sort().join('/')
        if(!single.delete(id))single.set(id,[a,b])
      }
    })
  })
  for(const [a,b] of single.values()){
    const len=distance(a,b)
    if(len<.001)continue
    const [x,z,h]=a.map((v,i)=>(v+b[i])/2)
    if(closed(x,z,h))continue
    const d=Math.min(.0005,len*.05)/len
    const q=[x+(b[1]-a[1])*d,z-(b[0]-a[0])*d]
    const y=walk.at(...q)??rim.at(...q)
    if(y==null)fail('open-walk',[+x.toFixed(3),+z.toFixed(3)])
    else if(Math.abs(y-h)>.003&&!joined(a,b))fail('seam-height',[+x.toFixed(3),+z.toFixed(3)])
  }
}

import {auditStreetContacts} from './plateau-audit.mjs'

export async function audit({world,network,items,issues,ground}){
  const errors={},examples={},stats={},unknown={}
  function fail(k,p){
    errors[k]=(errors[k]??0)+1
    const a=examples[k]??=[]
    a.push(p)
  }
  const src=await loadWorld(await loadNetwork(),true)
  await Promise.all([...src.regions.keys()].map(id=>src.ensure(id)))
  const editor=buildWorld(src,empty())
  for(const k of ['roads','items']){
    const ids=new Set(world[k].map(r=>r.id))
    if(ids.size!==world[k].length)fail('duplicate',k)
    for(const r of editor[k])if(!ids.delete(r.id))fail('registration',r.id)
    for(const id of ids)fail('registration',id)
  }
  const contacts=auditStreetContacts(world,ground)
  stats.footprints=contacts.total
  for(const row of contacts.errors)fail('plateau-pavement',row)
  for(const row of contacts.existing)fail('fgd-pavement',row)
  const stops=world.regulations.filter(o=>o.type==='stop')
  stats.stops=stops.length
  stats.unknownStop=stops.filter(o=>!o.direction).length
  for(const r of stops.filter(r=>r.direction)){
    const sign=items.find(o=>o.modelId==='stop'&&o.sourceId===r.sourceId&&o.roadId===r.roadId)
    if(!sign||ground.road.at(...local([sign.lon,sign.lat]))!=null)fail('stop',r.id)
  }
  for(const i of issues)fail(i.code,i.id)
  const rim=surface(network,n=>/(^|-)(concrete|joint)$/.test(n))
  const road=surface(network,n=>/(^|-)road$/.test(n))
  const walk=surface(network,n=>/(^|-)walk$/.test(n))
  for(const i of items.filter(o=>o.kind==='pole')){
    const p=local([i.lon,i.lat])
    if(road.at(...p)!=null)fail('pole-road',i.id)
    if(i.groundY!=null&&ground.walk.at(...p)!=null&&Math.abs(ground.walk.at(...p)-i.groundY)>.01)fail('base-height',i.id)
  }
  const toe=curbDistance(network)
  const lids=surface(network,n=>/^drain-(iron|zinc)$/.test(n))
  stats.drains=network.userData.drainSeats.length
  for(const {id,center,t,d} of network.userData.drainSeats){
    for(const u of [-1,0,1])for(const v of [-1,1]){
      const a=u*d.width*.45,b=v*(d.length/2-.003)
      const x=center[0]+t[0]*b-t[1]*a,z=center[1]+t[1]*b+t[0]*a
      if(!(Math.abs(lids.at(x,z)-ground.road.at(x,z))<.002))fail('drain-height',id)
    }
  }
  // Include the retained side of a district cut, including the original road.
  checkWalkEnds(network,network,walk,rim,fail)
  // The front toe alone cannot detect a diagonal across a lot-side
  // terminal. Compare the entire return with the rendered pavement edges.
  function reaches(x,z){
    const d=.001
    for(const idx of [walk,rim]){
      if(idx.at(x,z)!=null)return true
      for(const {p} of idx.nearby([x-d,z-d,x+d,z+d]))for(let i=0;i<3;i++){
        const [a,b]=p[i],[c,e]=p[(i+1)%3],u=c-a,v=e-b
        const t=Math.max(0,Math.min(1,((x-a)*u+(z-b)*v)/(u*u+v*v||1)))
        if(Math.hypot(a+t*u-x,b+t*v-z)<=d)return true
      }
    }
    return false
  }
  const samples=[]
  for(const {area:a,id} of world.parts){
    const f=a.fgd
    const root=network.getObjectByName(a===world.primary?'district-roads':'district-'+id)
    if(!root||root.userData.surfaceMode!=='surveyed'){fail('no-faces',id);continue}
    unknown[id]=Object.fromEntries(Object.entries(f.unresolved).map(([k,v])=>[k,v.length]))
    unknown[id].ambiguous=root.userData.boundaryIssues.length
    let n=0,hit=0
    for(const [i,poly] of f.sidewalks.entries())for(const [j,line] of poly.entries()){
      for(let k=1;k<line.length;k++){
        if(!f.curbEdges[i][j][k-1]){
          const a=line[k-1],b=line[k],steps=Math.max(1,Math.ceil(distance(a,b)/.25))
          for(let l=0;l<=steps;l++){
            const x=a[0]+(b[0]-a[0])*l/steps,z=a[1]+(b[1]-a[1])*l/steps
            if(!reaches(x,z)){fail('lot-side-gap',point([x,z]));break}
          }
          continue
        }
        for(const p of [line[k-1],line[k]]){
          n++
          if(toe(p)>.05)fail('deviation',point(p))
          else hit++
        }
      }
    }
    stats[id]={hit,n}
    const keys=new Set()
    root.traverse(mesh=>{
      if(!mesh.isMesh)return
      const type=mesh.name
      triangles(mesh,tri=>{
        const p=point(tri[0])
        const key=tri.map(q=>q.join(',')).sort().join('|')
        if(keys.has(key))fail('duplicate-'+type,p)
        keys.add(key)
        if(type.endsWith('line')&&(intersects(rim,tri)||intersects(walk,tri)))fail('paint',p)
        if(type==='walk'){
          if(intersects(road,tri))fail('overlap',p)
          for(let i=0;i<3;i++){
            const a=tri[i],b=tri[(i+1)%3]
            if(Math.abs(a[2]-b[2])>.03+distance(a,b)*.2)fail('height',p)
          }
        }
      })
    })
    if(id==='takuhoku-7-8'){
      for(const ll of [[141.381101561,43.157188409],[141.384061871,43.158135284]]){
        const c=local(ll)
        const vertices=f.walk.flat().filter(p=>distance(p,c)<9)
        const matched=vertices.filter(p=>toe(p)<=.05)
        samples.push([vertices.length,matched.length])
        if(!vertices.length||matched.length!==vertices.length)fail('lost-curve',ll)
      }
    }
  }
  const joins=checkJoins(network)
  stats.joins=joins.stats
  for(const [k,n] of Object.entries(joins.errors)){
    errors['join-'+k]=n
    examples['join-'+k]=joins.examples[k]
  }
  stats.reference=samples
  return {stats,errors,examples,unknown}
}
