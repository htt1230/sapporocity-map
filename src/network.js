import { connections } from '../data/areas/takuhoku-7-2/connections.js'
import { armAxis } from '../model.js'
import { alignment } from '../alignment.js'
import { local, geo } from './geo.js'

export const district = {
  id: connections.code,
  fgd:true,
  housing:'housing.json',
  roofReview:'housing-roofs.json',
  survey:'housing-survey.json',
  reviewed:'housing-approved.json',
  sites:'residential-sites.json',
  cover:'land-cover.json',
  streetView:[-104.6,2.95,-52.47,-5,-8,9],
  path: new URL('../data/areas/takuhoku-7-2/', import.meta.url),
  connections
}
export const fixedApproaches = new Set([
  ...connections.north, ...connections.connectors, ...connections.arms.map(a => a.roadId)
])
// Suppress inferred poles only where the existing feeder layout takes precedence.
export const surveyedUtilities = new Set(connections.north)

// Keep the lateral offsets from the imported centreline, but place the
// candidates in the same frame as the inherited, reversed approach.
// Apply before manual overrides so authored WGS84 positions stay authoritative.
export function registerEquipment(roads, generated, junction) {
  if (!junction?.vectors) return
  for (const {roadId, index} of connections.arms) {
    const road = roads.find(r => r.id === roadId)
    if (!road) continue
    const source = alignment(road.points.map(local), {tolerance:.36, blend:12})
    const target = armAxis(junction, index)
    for (const item of generated) {
      if (item.roadId !== roadId || ['signal','pedestrian','wire'].includes(item.kind)) continue
      const p = local([item.lon,item.lat])
      const from = source.frame(source.nearest(p))
      const to = target.frame(target.nearest(from.p))
      const sign = Math.sign(from.tangent[0]*to.tangent[0] + from.tangent[1]*to.tangent[1])
      const lateral = (p[1]-from.p[1])*from.tangent[0] - (p[0]-from.p[0])*from.tangent[1]
      const q = to.offset(sign*lateral)
      if (Math.hypot(q[0]-p[0],q[1]-p[1]) > 3) continue
      ;[item.lon,item.lat] = geo(q)
    }
  }
}
