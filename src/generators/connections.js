import { alignment, dist, mix2, profile } from '../../alignment.js'
import { armAxis } from '../../model.js'
import { point } from '../../surface.js'
import { projectNorth } from '../../north-extension.js'
import { local } from '../geo.js'
import { connections } from '../../data/areas/takuhoku-7-2/connections.js'

// Register the detailed section at its existing transverse cut before
// generating the road, drain openings, lowered curbs and approach mesh.
function registerSections(data,indices){
  const arms=data.arms.map(a=>({...a,edges:[...a.edges],back:[...a.back]}))
  const corners=data.corners.map(c=>({...c,cut:[...c.cut]}))
  for(const index of indices){
    const arm=arms[index]
    if(arm.edit?.points||arm.edit?.width||arm.edit?.left!=null||arm.edit?.right!=null)continue
    const frame={p:point(index,0,arm.end),tangent:point(index,0,1)}
    for(const [j,side] of [-1,1].entries()){
      const h=data.boundaries(frame,side,Math.abs(arm.back[j]))
      if(!h||h.inner===h.outer) continue
      arm.edges[j]=side*h.inner.d
      // When the same straight curb segment reaches the start of the
      // detailed bend, use its intersection there as the bend's end point.
      const {path,s}=h.inner
      const k=path.chain.findIndex(v=>v>=s)
      if(k>0){
        const [a,b]=path.points.slice(k-1,k+1)
        const project=p=>p[0]*frame.tangent[0]+p[1]*frame.tangent[1]
        const t=(arm.start-project(a))/(project(b)-project(a))
        if(t>=0&&t<=1){
          const [x,z]=mix2(a,b,t)
          arm.edges[j]=z*frame.tangent[0]-x*frame.tangent[1]
        }
      }
      arm.back[j]=side*h.outer.d
      const corner=corners[j?index:(index+3)%4]
      const expected=point(index,arm.back[j],corner.cut[1-j])
      const vertex=h.outer.path.points.reduce((a,b)=>dist(b,expected)<dist(a,expected)?b:a)
      if(dist(vertex,expected)<arm.end-arm.start){
        const along=vertex[0]*frame.tangent[0]+vertex[1]*frame.tangent[1]
        if(along>arm.start&&along<arm.end) corner.cut[1-j]=along
      }
    }
  }
  return {arms,corners}
}

// Keep regulatory and editor records intact. Only the meshes have a single
// owner. Do not serialize the derived curves into the user's profile.
export function prepareConnections(area, data, plan = connections) {
  const owned = new Set(), arms = new Map(), branches = new Map()
  const ports = new Map(), cuts = new Map(), inherited = new Set()
  Object.defineProperty(data, 'connections', {
    configurable: true, value: { owned, arms, branches, ports, cuts, inherited },
  })
  if (area.code !== plan.code) return owned
  const roads = new Map(area.roads.map(r => [r.id, r]))
  for (const id of [...plan.connectors, ...(data.northExtension ? plan.north : [])])
    if (roads.has(id)) owned.add(id)

  const linked=plan.arms.filter(({roadId})=>roads.has(roadId)&&!roads.get(roadId).cutEnd)
  if(data.boundaries&&linked.length){
    const indices=linked.map(a=>a.index)
    if(data.northExtension) indices.push(0)
    data.connections.sections=registerSections(data,indices)
  }
  for (const { roadId, index } of plan.arms) {
    const road = roads.get(roadId)
    if (!road || road.cutEnd) continue
    const arm = data.connections.sections?.arms[index]??data.arms[index]
    const axis = armAxis({...data,arms:data.connections.sections?.arms??data.arms}, index, true)
    const node = road.points[0]
    const inset = road.width / 2 + Math.max(road.left, road.right) + 3
    const length = axis.nearest(local(node)) - inset
    if (length <= 0) continue
    const frame = axis.frame(length)
    const at = u => frame.offset(u - arm.center)
    const side = i => {
      const hit=data.boundaries?.(frame,i?1:-1,Math.abs(arm.back[i]-arm.center))
      return {inner:at(arm.edges[i]),outer:at(arm.back[i]),hit,amount:0,low:data.curb.low}
    }
    const paintReference=axis.paintReference?.(length)
    const paint=paintReference?.(length)
    const port = { road,paintReference,paint:paint&&{p:paint.p,t:paint.t.map(v=>-v)}, t: frame.tangent.map(v => -v), left: side(1), right: side(0),
      center: paint?.p??frame.p, at, axis, length, existing: true, lineWidth: data.markings.centerWidth }
    arms.set(index, port)
    inherited.add(roadId)
    if (!road.cutStart) ports.set(String(node), port)
  }

  if (data.northExtension) for (const { roadId, index } of plan.branches) {
    const road = roads.get(roadId)
    if (!road || road.cutEnd) continue
    const corridor = data.northExtension
    const [side,,,south,north] = corridor.branches[index]
    const [left,right] = (side ? [south,north] : [north,south]).map(p => projectNorth(corridor, p))
    let p = mix2(left, right, .5)
    const width = dist(left, right)
    const heading = [(left[1] - right[1]) / width, (right[0] - left[0]) / width]
    if(data.boundaries&&!road.manualGeometry){
      const frame={p,tangent:heading}
      const pair=[-1,1].map(side=>data.boundaries(frame,side,road.width/2))
      if(pair.every(Boolean)){
        const shift=(pair[1].outer.d-pair[0].outer.d)/2
        p=[p[0]-heading[1]*shift,p[1]+heading[0]*shift]
      }
    }
    // Fit outwards from the shared face, then restore the original station
    // direction so the regulation references and lateral signs do not flip.
    const points = road.points.slice(0, -1).reverse().map(local)
    if (dist(p,points.at(-1)) < .1) continue
    const reverse = alignment([p,...points], { start:p, heading, blend:12, tolerance:.36 })
    const L = reverse.length
    const axis = {
      length:L, point:s => reverse.point(L-s), nearest:q => L-reverse.nearest(q),
      frame(s) {
        if (s === L) return { p, tangent:heading.map(v => -v), offset:u => [p[0]+heading[1]*u,p[1]-heading[0]*u] }
        const f = reverse.frame(L-s)
        return { p:f.p, tangent:f.tangent.map(v => -v), offset:u => f.offset(-u) }
      },
    }
    // Very large manual edits may exceed the available taper length.
    const end = [width/2,0,0]
    const start = [road.width/2,road.left,road.right].map((v,i) =>
      Math.max(end[i]-L/10, Math.min(end[i]+L/10,v)))
    const f=axis.frame(L)
    const sides=[-1,1].map(side=>{
      const hit=data.boundaries?.(f,side,road.width/2+(side<0?road.left:road.right))
      if(hit) return {hit,inner:f.offset(side*hit.inner.d),outer:f.offset(side*hit.outer.d)}
    })
    const cut = { axis, profile:profile(start, [[0,L,end]]), left, right }
    if(!road.manualGeometry&&sides.every(Boolean)){
      cut.surveyed=sides
      ;[cut.left,cut.right]=sides.map(s=>s.inner)
    }
    cuts.set(roadId, cut)
    branches.set(index, cut)
  }
  return owned
}
