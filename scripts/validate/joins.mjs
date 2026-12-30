import {surface,triangles,area,split} from '../../src/generators/ground.js'

const xy=p=>p.slice(0,2).map(x=>+x.toFixed(3))
function overlap(index,p){
  const xs=p.map(q=>q[0]),zs=p.map(q=>q[1])
  for(const {p:t} of index.nearby([Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)])){
    let q=p
    for(let k=0;k<3&&q.length>=3;k++)q=split(q,t[k],t[(k+1)%3],0,1e-12)[0]
    if(area(q)>1e-5)return true
  }
  return false
}

// Inspect the final triangle edges, including clipped legacy approaches.
// Probe both sides of transitions at sub-metre intervals.
export function checkJoins(network,logs=[]){
  const errors={},examples={},reports={},stats={stations:0,openings:0,profiles:0,maxStep:0}
  function fail(k,p){
    errors[k]=(errors[k]??0)+1
    const a=examples[k]??=[]
    if(a.length<3)a.push(p)
  }
  // The railway and building groups also contain local-space 'concrete'
  // meshes. Only road layers are world-metre surfaces in this registry.
  const decks={traverse:fn=>{
    for(const child of network.children){
      if(child.isMesh)fn(child)
      else if(child.userData.surfaceMode)child.traverse(fn)
    }
  }}
  const road=surface(decks,n=>/(^|-)road$/.test(n))
  const walk=surface(decks,n=>/(^|-)(walk|concrete|joint)$/.test(n))
  const surveyed=network.children.filter(o=>o.userData.surfaceMode==='surveyed')
  // Audit the entire boundary of every published face, including
  // surveyed-to-surveyed transitions without a legacy neighbour.
  const drainage=surface(decks,n=>n.startsWith('drain-'))
  stats.boundarySamples=0
  const covered=(x,z)=>road.at(x,z)!=null||walk.at(x,z)!=null||drainage.at(x,z)!=null
  for(const o of surveyed){
    const f=o.userData.frontage
    if(!f){fail('no-frontage',o.name);continue}
    for(const layer of ['carriageways','sidewalks','medians'])for(const poly of f[layer])for(const ring of poly){
      for(let i=1;i<ring.length;i++){
        const [a,b]=ring[i-1],dx=ring[i][0]-a,dz=ring[i][1]-b
        const n=Math.ceil(Math.hypot(dx,dz)/.4)
        for(let j=0;j<n;j++){
          const x=a+dx*(j+.5)/n,z=b+dz*(j+.5)/n
          stats.boundarySamples++
          // Original doubles are on the exact contour. Allow 1 mm
          // for conversion to metre-space GPU vertex buffers.
          if(!covered(x,z)&&!covered(x+.001,z)&&!covered(x-.001,z)&&
             !covered(x,z+.001)&&!covered(x,z-.001))fail('ground-gap',xy([x,z]))
        }
      }
    }
  }
  const regions={traverse:fn=>surveyed.forEach(o=>o.traverse(fn))}
  const fgd=surface(regions,n=>n==='road')
  for(const o of surveyed){
    for(const [a,b,c,d] of o.userData.frontage?.openings??[]){
      stats.openings++
      for(const t of [.1,.5,.9])for(let i=0;i<=20;i++){
        const p=a.map((x,j)=>(x*(1-t)+b[j]*t)*(1-i/20)+(d[j]*(1-t)+c[j]*t)*i/20)
        if(road.at(...p)==null||walk.at(...p)!=null)fail('blocked',xy(p))
      }
    }
  }
  decks.traverse(o=>{
    if(!o.isMesh||o.parent.userData.surfaceMode==='surveyed')return
    if(/(^|-)line$/.test(o.name)){
      triangles(o,t=>{if(overlap(walk,t))fail('paint',xy(t[0]))})
      return
    }
    if(!/(^|-)road$/.test(o.name))return
    triangles(o,t=>{
      if(overlap(fgd,t))fail('double-road',xy(t[0]))
      if(overlap(walk,t))fail('walk-over-road',xy(t[0]))
      for(let k=0;k<3;k++){
        const a=t[k],b=t[(k+1)%3],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)
        if(len<.001)continue
        const n=Math.ceil(len/.4)
        for(let i=0;i<n;i++){
          const u=(i+.5)/n,x=a[0]+dx*u,z=a[1]+dz*u
          const h=fgd.at(x+.001*dz/len,z-.001*dx/len)
          if(h==null)continue
          const diff=Math.abs(a[2]+(b[2]-a[2])*u-h)
          stats.stations++
          stats.maxStep=Math.max(stats.maxStep,diff)
          if(diff>.003)fail('road-step',[...xy([x,z]),+diff.toFixed(4)])
        }
      }
    })
  })
  // Fixed log probes supplement the all-district scan. Positions for
  // features away from the pin are ray hits in the original screenshot.
  const grass=logs.some(l=>l.check==='lot')?surface(network,n=>n==='meadow'):null
  for(const l of logs){
    const before=JSON.stringify(errors)
    const {x,z}=l.target.point
    if(l.check==='frontage'){
      // Follow the observed transverse section in the saved view. Positions
      // are relative to the pin. Pin, curb and outer edge are distinct.
      let prior
      for(let i=-12;i<=16;i++){
        const u=x+i
        let toe,back,last
        for(let j=-120;j<=450;j++){
          const v=z+j*.02,y=walk.at(u,v)
          if(y==null){if(toe!=null)break;continue}
          toe??=v
          if(v-toe>.5&&last!=null&&Math.abs(y-last)>.003)fail('walk-seam',xy([u,v]))
          last=y
          back=v
        }
        if(toe==null||Math.abs(back-toe-l.referenceWidth)>.05)fail('walk-width',xy([u,z]))
        if(prior!=null&&Math.abs(prior-toe)>.05)fail('verge-kink',xy([u,z]))
        prior=toe
      }
    }
    if(l.check==='grade'){
      for(const axis of [0,1]){
        let prev
        for(let k=-60;k<=60;k++){
          const q=[x+(axis?0:k/20),z+(axis?k/20:0)]
          const y=road.at(...q)
          if(y!=null&&prev!=null&&Math.abs(y-prev)>.005)fail('grade',xy(q))
          prev=y
        }
      }
    }
    if(l.check==='kerb'){
      let prev
      for(let k=-20;k<=20;k++){
        const u=x+k*.1
        let edge
        for(let j=-40;j<=40;j++)if(walk.at(u,z+j*.05)!=null){edge=z+j*.05;break}
        if(edge==null||prev!=null&&Math.abs(edge-prev)>.1)fail('kerb',xy([u,z]))
        prev=edge
      }
    }
    if(l.check==='street'&&(road.at(x,z)==null||walk.at(x,z)!=null))fail('blocked',xy([x,z]))
    if(l.check==='lot'){
      const p=l.probe
      if(road.at(...p)!=null||grass.at(...p)==null)fail('lot-residue',p)
    }
    reports[l.id]={check:l.check??null,status:!l.check?'pending':before===JSON.stringify(errors)?'pass':'fail',
      fixedVersion:l.fixedVersion??null,roadId:l.target.roadId}
    if(l.check)stats.profiles++
  }
  return {stats,errors,examples,reports}
}
