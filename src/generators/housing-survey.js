import {geo,local} from '../geo.js'

export const states = ['未調査','資料取得済み','外観解析済み','個別モデリング済み','比較検証済み','資料不足']

// Match directed endpoints, never an old FGD array index or an unverified neighbouring house.
const same=(a,b)=>a && b && Math.hypot(a[0]-b[0],a[1]-b[1])<.002
export function outline(fgd, profile) {
  const ring = (profile.supplement??fgd.buildings[profile.index])?.[0]?.slice(0, -1)
  if (!ring || !same(ring[0],profile.anchor)) return null
  const area = ring.reduce((sum,[x,z],i) => {
    const [u,v] = ring[(i+1)%ring.length]
    return sum + x*v-z*u
  },0)
  return area < 0 ? [ring[0], ...ring.slice(1).reverse()] : ring
}

export function resolveSurvey(fgd,housing,survey,originalSites) {
  const entries={},models={},issues=[]
  // Keep infrastructure separate from private lots. Do not import inferred yards.
  const sites={poles:originalSites?.poles??[],spans:originalSites?.spans??[]}
  const kinds=['plants','garages','ports','fences','paving','gravel','entry','soil','concrete','parking','garden','grass']
  for(const name of kinds) sites[name]=[]
  for(const h of housing.houses){
    const ring=outline(fgd,h)
    const record=survey?.buildings?.[h.id]
    const prior=housing.observations?.[h.id]
    const entry=entries[h.id]={
      index:h.index,coordinates:geo(h.anchor),height:h.height,floors:h.floors,
      roofSample:h.roof,outline:ring,status:prior?'資料取得済み':'未調査',
      archivedSource:prior?.survey??null,walls:{}
    }
    if(!ring){issues.push(h.id);entry.status='資料不足';continue}
    ring.forEach((a,i)=>entry.walls['W'+i]={edge:[a,ring[(i+1)%ring.length]],status:'未調査'})
    if(!record)continue
    const edges=Object.entries(record.walls)
    const order=edges.map(([,w])=>ring.findIndex((a,i)=>same(a,w.edge[0])&&same(ring[(i+1)%ring.length],w.edge[1])))
    if(order.includes(-1)||new Set(order).size!==ring.length||edges.length!==ring.length||
       !survey.views[record.primaryView] || !['個別モデリング済み','比較検証済み'].includes(record.status)){
      issues.push(h.id);entry.status='資料不足';continue
    }
    entry.walls={}
    const facades={},shape=ring.map(p=>p.slice())
    for(const [n,[key,wall]] of edges.entries()){
      const i=order[n]
      entry.walls[key]={edge:wall.edge,status:wall.status,source:wall.source??null,
        openings:wall.windows?.length??null}
      if(wall.source && survey.views[wall.source] && ['個別モデリング済み','比較検証済み'].includes(wall.status))
        facades[i]=wall
      // Optional measured/estimated offsets are stored in the survey's original vertex order.
      const k=record.referenceRing.findIndex(a=>same(a,ring[i]))
      if(record.profile.offsets?.[k])shape[i]=ring[i].map((v,j)=>v+record.profile.offsets[k][j])
    }
    models[h.id]={...record.profile,shape,facades}
    entry.status=record.status
    entry.primaryView=record.primaryView
    entry.height=record.profile.height??h.height
    entry.floors=record.profile.floors??h.floors
    if(!record.site?.source?.every(id=>survey.views[id])) continue
    for(const name of kinds)for(const item of record.site[name]??[]){
      if(!['plants','garages','ports','fences'].includes(name)){
        const [x,z,u,v]=item
        sites[name].push([[x,z],[u,z],[u,v]],[[x,z],[u,v],[x,v]])
      }else sites[name].push(item)
    }
  }
  sites.outlines=Object.fromEntries(Object.entries(models).map(([id,m])=>[id,m.shape]))
  return {entries,models,sites,issues}
}

// The Maps angle is a reference. The model's vertical FOV is calibrated per image.
export function reviewView(ref) {
  const [x,z]=local([...ref.coordinates].reverse())
  const az=6.3-ref.heading, r=Math.PI/180, d=10, c=d*Math.cos(ref.pitch*r)
  return [x-c*Math.sin(az*r),ref.eye+d*Math.sin(ref.pitch*r),z-c*Math.cos(az*r),az,-ref.pitch,d]
}

// Local images stay in survey/. The publication contains only reviewed wall
// parameters and opaque source keys. Author corrections always take priority.
export function mergeReviewed(survey,approved){
  if(!survey||!approved)return survey
  const result=structuredClone(survey)
  for(const [id,addition] of Object.entries(approved.buildings)){
    const record=result.buildings[id]
    if(record?.status==='比較検証済み')continue
    if(!record)result.buildings[id]=addition
    else for(const [key,wall] of Object.entries(addition.walls)){
      const old=record.walls[key]
      if(wall.source && old && !old.source && ['資料不足','未調査'].includes(old.status))
        record.walls[key]=wall
    }
    for(const wall of Object.values(addition.walls)){
      if(wall.source && approved.views[wall.source])result.views[wall.source]??=approved.views[wall.source]
    }
  }
  return result
}
