import { junctionSignals } from '../barato-fukui-fixtures.js'

// Corner and approach directions were checked in the June 2024 panorama.
// Pole offsets and arm lengths are estimates from the crossing outlines.
export const stations = [
  [-5.36, -12.7, '拓北 7-2'],
  [11.65, -5.05, '拓北 7-3'],
  [4.92, 13.15, '拓北 6-3'],
  [-11.55, 5.27, '拓北 6-2'],
]

const pedestrianLayouts = ['split', 'paired', 'paired', 'paired']
export const signalFacing = { west: -Math.PI / 2, east: Math.PI / 2, south: 0 }
export const centralVehicleId = i => 'legacy:takuhoku:vehicle:' + i
export const northernVehicleId = i => 'legacy:himawari:vehicle:' + i
export const centralSpan = i => i % 2 ? 2.72 : 2.95

export function centralPedestrianMounts(i, layouts = pedestrianLayouts) {
  const paired = layouts[i] === 'paired'
  return {
    paired,
    mounts: [
      { x: paired ? -0.96 : -0.52, z: 0.13, angle: 0, axis: i % 2, id: 'legacy:takuhoku:pedestrian:' + i + ':0' },
      { x: paired ? -0.48 : 0.58, z: 0.03, angle: Math.PI / 2, axis: 1 - (i % 2), id: 'legacy:takuhoku:pedestrian:' + i + ':1' },
    ],
  }
}

function vehicle(id, mast, yaw, arm, axis, junction, postHeight, ground = 0) {
  return { id, mast, local: [arm, 0.246], yaw, axis, arm, junction, height: 6.18, postHeight, ground, kind: 'signal' }
}

export function legacySignals(layouts) {
  const records = []
  stations.forEach(([x, z], i) => {
    const mast = [x, z]
    const yaw = -i * Math.PI / 2
    records.push(vehicle(centralVehicleId(i), mast, yaw, centralSpan(i), i % 2, [0, 0], 7.95))
    for (const mount of centralPedestrianMounts(i, layouts).mounts) {
      const arm = mount.x * Math.cos(mount.angle) - mount.z * Math.sin(mount.angle)
      records.push({
        id: mount.id, mast, local: [mount.x, mount.z], mountYaw: yaw, yaw: yaw + mount.angle,
        axis: mount.axis, arm, junction: [0, 0], height: 3.33, postHeight: 7.95, ground: 0, kind: 'pedestrian',
      })
    }
  })
  junctionSignals.forEach(({ mast, approach, yaw = signalFacing[approach], span, phase, ground }, i) =>
    records.push(vehicle(northernVehicleId(i), mast, yaw, span, phase, [0, -313], 7.5, ground)))
  return records
}
