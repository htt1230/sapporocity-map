// Approximate stations in metres from the Himawari-dori cuts identify the
// branch mouths. These are hypotheses, not a signal inventory.
// The 2025 route sheet attests a signal at Route 231 before reconstruction.
// All mast locations, head types and phases are estimates, including there.
const sites = {
  west: [
    { station: 454, site: 'west-454', evidence: 'estimated' },
    { station: 863, site: 'west-863', evidence: 'estimated' },
    { station: 1788, site: 'west-1788', evidence: 'estimated' },
    { station: 2353, site: 'barato-231', evidence: 'recorded-2025-layout-estimated', confirmed: true },
  ],
  east: [
    { station: 87, site: 'east-87', evidence: 'estimated' },
    { station: 255, site: 'east-255', evidence: 'estimated' },
    { station: 422, site: 'ainosato-loop-west', evidence: 'estimated' },
  ],
}

const move = ([x, z], [dx, dz], d) => [x + dx * d, z + dz * d]
const midpoint = (a, b) => a.map((n, i) => (n + b[i]) / 2)

// Three.js mast +Z faces the approaching traffic, +X carries the arm.
// Use the road frame even where the western section bends towards the river.
export function arterialSignals({ axis, sign, width, edges, length, missing, branches }) {
  const result = []
  const plan = sign < 0 ? sites.west : sites.east
  for (const site of plan) {
    const mouths = branches.filter(({ a, b }) => a <= site.station && b >= site.station)
    if (!mouths.length) continue
    const start = Math.min(...mouths.map(b => b.a))
    const end = Math.max(...mouths.map(b => b.b))
    const center = (start + end) / 2
    const atVerge = (s, side, setback) => {
      const [dx, dz] = axis.frame(s).tangent
      const mast = move(edges(s)[side], [-dz, dx], sign * (side ? 1 : -1) * setback)
      const bare = missing.some(([a, b]) => s >= a && s <= b) ||
        mouths.some(m => m.side === side && s >= m.a && s <= m.b)
      return { mast, ground: bare ? -0.44 : 0 }
    }

    // Through traffic sees a far-side head above its own half of the road.
    // At the western model cut there is no sidewalk beyond the junction.
    for (const side of [0, 1]) {
      const direction = sign * (side ? -1 : 1)
      const s = direction > 0 ? Math.min(end + 2.2, length - 0.35) : start - 2.2
      const [dx, dz] = axis.frame(s).tangent
      const setback = s < end && s > start ? 1.8 : 0.8
      result.push({
        ...site, ...atVerge(s, side, setback), phase: 1,
        approach: side ? 'east' : 'west',
        yaw: Math.atan2(-direction * dx, -direction * dz),
        span: Math.min(6.2, width(s)[side] / 2 + setback),
      })
    }

    for (const { side, tips, a, b } of mouths) {
      const [x, z] = axis.point((a + b) / 2)
      const [u, v] = midpoint(...tips)
      const yaw = Math.atan2(u - x, v - z)
      const arm = [Math.cos(yaw), -Math.sin(yaw)]
      const opposite = mouths.find(m => m.side !== side)
      let support, span
      if (opposite) {
        // Stand clear of the curved opening on the opposite branch. The
        // current branch cuts model pavement only, so extend the base to grade.
        const [p, q] = opposite.tips
        const across = (q[0] - p[0]) * arm[0] + (q[1] - p[1]) * arm[1]
        const outside = move(across > 0 ? p : q, arm, -1.4)
        support = { mast: move(outside, [Math.sin(yaw), Math.cos(yaw)], 0.8), ground: -0.44 }
        span = Math.max(2.8, 1.4 + Math.abs(across) / 4)
      } else {
        // T junction: use the continuous verge across from the side road.
        span = 3.8
        support = atVerge(center + sign * (side ? -1 : 1) * (span + 2), 1 - side, 0.8)
      }
      result.push({ ...site, ...support, phase: 0, approach: side ? 'south' : 'north', yaw, span })
    }
  }
  return result
}

// Estimated pedestrian pairs for the painted crossings only. A crosswalk
// over the arterial runs in phase 0, one over a side road in phase 1.
// None of the head types, locations or timings have been surveyed.
export const himawariCrossings = [
  { phase: 0, ends: [{ mast: [-11.5, -323.1] }, { mast: [-11.5, -302.7] }] },
  { phase: 0, ends: [{ mast: [13.8, -323.1] }, { mast: [13.8, -302.7] }] },
  { phase: 1, ends: [{ mast: [-6.5, -298.9] }, { mast: [7.9, -298.9] }] },
]

export function arterialCrossings({ axis, sign, width, missing }, vehicles) {
  const at = (s, side, setback = 0.8) => ({
    mast: axis.frame(s).offset(sign * (side ? 1 : -1) * (width(s)[side] + setback)),
    ground: setback > width(s)[side + 2] || missing.some(([a, b]) => s > a && s < b) ? -0.44 : 0,
  })
  const pairs = []
  // Reuse the through-traffic mast at a corner where it already stands.
  for (const vehicle of vehicles) {
    if (vehicle.phase !== 1 || !['west-454', 'ainosato-loop-west'].includes(vehicle.site)) continue
    const opposite = vehicle.approach === 'west' ? 1 : 0
    pairs.push({ phase: 0, ends: [vehicle, at(axis.nearest(vehicle.mast), opposite)] })
  }
  if (sign > 0) {
    pairs.push({ phase: 0, ends: [at(77.5, 0), at(81, 1)] })
    // Beyond the radiused corners of the two Ainosato branch openings.
    for (const side of [0, 1]) {
      pairs.push({ phase: 1, ends: [at(411, side, 5), at(432, side, 5)] })
    }
  }
  return pairs
}
