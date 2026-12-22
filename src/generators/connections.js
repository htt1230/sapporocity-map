import { alignment, dist, mix2, profile } from '../../alignment.js'
import { armAxis } from '../../model.js'
import { projectNorth } from '../../north-extension.js'
import { local } from '../geo.js'
import { connections } from '../../data/areas/takuhoku-7-2/connections.js'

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

  for (const { roadId, index } of plan.arms) {
    const road = roads.get(roadId)
    if (!road || road.cutEnd) continue
    const arm = data.arms[index], axis = armAxis(data, index)
    const node = road.points[0]
    const inset = road.width / 2 + Math.max(road.left, road.right) + 3
    const length = axis.nearest(local(node)) - inset
    if (length <= 0) continue
    const frame = axis.frame(length)
    const at = u => frame.offset(u - arm.center)
    const side = i => ({ inner: at(arm.edges[i]), outer: at(arm.back[i]), amount: 0, low: data.curb.low })
    const port = { road, t: frame.tangent.map(v => -v), left: side(1), right: side(0),
      center: frame.p, at, length, existing: true, lineWidth: data.markings.centerWidth }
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
    const p = mix2(left, right, .5), width = dist(left, right)
    const heading = [(left[1] - right[1]) / width, (right[0] - left[0]) / width]
    // Fit outwards from the shared face, then restore the original station
    // direction so the regulation references and lateral signs do not flip.
    const points = road.points.slice(0, -1).reverse().map(local)
    if (dist(p,points.at(-1)) < .1) continue
    const reverse = alignment([p,...points], { start:p, heading, blend:12, tolerance:.36 })
    const L = reverse.length
    const axis = {
      length:L, point:s => reverse.point(L-s), nearest:q => L-reverse.nearest(q),
      frame(s) {
        if (s === L) return { p, tangent:heading.map(v => -v), offset:u => mix2(left,right,.5+u/width) }
        const f = reverse.frame(L-s)
        return { p:f.p, tangent:f.tangent.map(v => -v), offset:u => f.offset(-u) }
      },
    }
    // Very large manual edits may exceed the available taper length.
    const end = [width/2,0,0]
    const start = [road.width/2,road.left,road.right].map((v,i) =>
      Math.max(end[i]-L/10, Math.min(end[i]+L/10,v)))
    const cut = { axis, profile:profile(start, [[0,L,end]]), left, right }
    cuts.set(roadId, cut)
    branches.set(index, cut)
  }
  return owned
}
