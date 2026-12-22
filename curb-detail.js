import * as T from './three.module.min.js'

// Use a separate stream per block so edits to one drain cannot move other plants.
function randomStream(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

export function curbDetails(k, segment, total, stations, plant) {
  const chips = []
  for (let start = 0, index = 0; start < total; start += k.length, index++) {
    const length = Math.min(k.length, total - start)
    if (length < 0.22) continue
    const seed =
      Math.imul(k.pattern ?? 1, 73856093) ^ Math.imul(segment, 19349663) ^ Math.imul(index, 83492791)
    const random = randomStream(seed)
    const chipped = random() * 100 < k.chips
    const grassy = random() * 100 < k.grass
    const nearEnd = random() < 0.5
    const position = nearEnd ? length - 0.09 : 0.09 + random() * (length - 0.18)
    if (chipped) {
      const radius = 0.027 + random() * 0.059
      const depth = 0.009 + random() * 0.028
      const profile = [0, 0.22, 0.74, 0.53, 1, 0.73, 0.19, 0]
      for (let n = 0; n < profile.length; n++) {
        const d = start + position + radius * ((2 * n) / (profile.length - 1) - 1)
        stations.push(d)
        chips.push({ d, depth: depth * profile[n] * (0.78 + random() * 0.38) })
      }
    }
    if (grassy) {
      const blades = randomStream(seed ^ 0x87f9ce15)
      const distance = start + (blades() < 0.62 ? length - 0.085 : position)
      plant(distance, blades, false, 1)
    }
    // Short, discontinuous runs at the back edge, independent of gutter weeds.
    const seam = randomStream(seed ^ 0xabcd7012)
    if (seam() * 100 < (k.walkGrass ?? 0)) {
      const center = start + 0.09 + seam() * (length - 0.18)
      const count = 1 + Math.floor(seam() ** 1.4 * 5)
      for (let n = 0; n < count; n++) {
        const d = center + (n - (count - 1) / 2) * (0.055 + seam() * 0.055)
        if (d < start + 0.035 || d > start + length - 0.035) continue
        plant(d, randomStream(seed ^ Math.imul(n + 1, 73428767)), true, 0.4 + seam() * 0.56)
      }
    }
  }

  // Interpolate at any existing mesh stations which lie within a chipped edge.
  let next = 0
  return (d) => {
    while (next < chips.length && chips[next].d < d) next++
    if (next === 0 || next === chips.length) return 0
    const a = chips[next - 1],
      b = chips[next]
    return T.MathUtils.lerp(a.depth, b.depth, (d - a.d) / (b.d - a.d))
  }
}

// Local axes are along the gutter and out towards the road. Each leaf narrows
// to a point, curves under its weight and becomes lighter away from its root.
const vegetation = [
  { height: 1, spread: 1, broad: 0.18, dry: 0.32, hue: 0.19, width: 1 },
  { height: 1.25, spread: 0.9, broad: 0.02, dry: 0.12, hue: 0.22, width: 0.75 },
  { height: 0.62, spread: 1.4, broad: 0.94, dry: 0.09, hue: 0.24, width: 1.9 },
  { height: 0.89, spread: 1.15, broad: 0.05, dry: 0.96, hue: 0.18, width: 0.85 },
]

// Grow interrupted arcs around the actual base collar. Raycast the sidewalk
// alone so the roots follow the crossfall and never land in the roadway.
export function poleGrass(layer, walk, bases, settings) {
  if (!walk || !settings.poleGrass) return
  const ray = new T.Raycaster()
  ray.ray.direction.set(0, -1, 0)
  for (const { x, z, radius } of bases) {
    const seed = Math.imul(Math.round(x * 100), 73856093) ^
      Math.imul(Math.round(z * 100), 19349663) ^ Math.imul(settings.pattern, 83492791)
    const random = randomStream(seed)
    const start = random() * Math.PI * 2
    const count = Math.round(2 * Math.PI * radius / 0.082)
    for (let n = 0; n < count; n++) {
      const angle = start + (n + random() * 0.38) * 2 * Math.PI / count
      const patch = 0.5 + 0.32 * Math.cos(angle - start) + 0.18 * Math.cos(3 * (angle - start))
      if (random() * 100 >= settings.poleGrass * (0.32 + patch)) continue
      const nx = Math.cos(angle), nz = Math.sin(angle)
      const px = x + nx * (radius + 0.006), pz = z + nz * (radius + 0.006)
      ray.ray.origin.set(px, 1, pz)
      const hit = ray.intersectObject(walk, false)[0]
      if (!hit) continue
      const leaves = randomStream(seed ^ Math.imul(n + 1, 2654435761))
      tuft(layer, [px, pz, hit.point.y], [nx, nz], leaves, settings, 0.62 + patch * 0.7)
    }
  }
}

export function tuft(layer, origin, outward, random, settings = {}, scale = 1) {
  const variety = settings.grassKind || (origin[2] > 0 ? Math.floor(random() ** 2 * vegetation.length) : 0)
  const kind = vegetation[variety] ?? vegetation[0]
  const heightScale = scale * (settings.grassHeight ?? 100) / 100
  const density = scale * (settings.grassDensity ?? 100) / 100
  const [nx, nz] = outward
  const point = (u, v, y) => [origin[0] + nz * u + nx * v, (origin[2] ?? 0) + y, origin[1] - nx * u + nz * v]
  const height = (0.056 + random() ** 1.6 * 0.155) * kind.height * heightScale
  const spread = (0.025 + random() * 0.058) * kind.spread * scale
  const count = Math.round((21 + 225 * height / heightScale) * density * (kind.broad > 0.9 ? 0.5 : 1))
  const dry = kind.dry > 0.9 ? 0.95 : random() * kind.dry
  function vertex(p, color, shade) {
    layer.positions.push(...p)
    layer.colors.push(color.r * shade, color.g * shade, color.b * shade)
    layer.uv.push(0, 0)
  }
  // A narrow, broken strip of soil anchors the blades at pavement level.
  const soil = new T.Color(0x51412c)
  let previous = point(-spread * 1.48, 0, 0.001)
  for (let j = 1; j <= 20; j++) {
    const u = spread * 1.48 * (j / 10 - 1)
    const edge = point(u, Math.sin((Math.PI * j) / 20) * (0.008 + random() * 0.015), 0.0016)
    const root = point(u, -0.001, 0.0028)
    vertex(previous, soil, 0.91)
    vertex(root, soil, 0.44)
    vertex(edge, soil, 1.24)
    vertex(previous, soil, 0.91)
    vertex(point(u - spread * 0.148, -0.001, 0.0028), soil, 0.46)
    vertex(root, soil, 0.44)
    previous = edge
  }
  for (let i = 0; i < count; i++) {
    const color = new T.Color().setHSL(
      random() < dry ? 0.092 + random() * 0.045 : kind.hue + random() * 0.06,
      0.45 + random() * 0.32,
      (kind.dry > 0.9 ? 0.24 : 0.095) + random() * 0.17,
    )
    const root = (random() * 2 - 1) * spread
    const lean = random() * 2 - 1
    const reach = height * (0.17 + random() * 0.74)
    const rise = height * (0.45 + random() * 0.65)
    const bend = 0.15 + random() * 0.59
    const broad = random() < kind.broad
    const width = (broad ? 0.006 + random() * 0.006 : 0.0012 + random() * 0.0021) * kind.width
    const twist = random() * Math.PI
    const base = 0.002 + random() * 0.007
    let left, right
    for (let j = 0; j <= 4; j++) {
      const t = j / 4
      const u = root + lean * reach * t ** 1.4
      const v = base + (1 - Math.abs(lean)) * reach * t * t
      const y = rise * t * (1.35 - bend * t) - 0.001
      const w = width * (broad ? Math.sin(t * Math.PI) + 0.09 * (1 - t) : 1 - t ** 1.6)
      const du = Math.cos(twist + t) * w
      const dv = Math.sin(twist + t) * w
      const a = point(u - du, v - dv, y)
      const b = point(u + du, v + dv, y)
      if (j > 0) {
        const shade = 0.25 + t * 0.84
        vertex(left, color, shade - 0.21)
        vertex(right, color, shade - 0.21)
        vertex(a, color, shade)
        if (j < 4) {
          vertex(a, color, shade)
          vertex(right, color, shade - 0.21)
          vertex(b, color, shade)
        }
      }
      left = a
      right = b
    }
  }
}
