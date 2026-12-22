import * as T from './three.module.min.js'

export const mix = (a, b, t) => a + (b - a) * t
export const clamp = (t) => Math.max(0, Math.min(1, t))
export function point(i, u, d) {
  return [
    [u, -d],
    [d, u],
    [-u, d],
    [-d, -u],
  ][i]
}
export function section(arm, d) {
  const rows = arm.profile
  const i = rows.findIndex((row) => row[0] >= d)
  if (i < 1) return rows[i === 0 ? 0 : rows.length - 1]
  const a = rows[i - 1],
    b = rows[i]
  return a.map((v, k) => mix(v, b[k], (d - a[0]) / (b[0] - a[0])))
}

// World-space coordinates keep the aggregate size constant through curves and ramps.
class Strip {
  positions = []
  uv = []
  colors = []
  triangle(a, b, c, tint) {
    if ((b[2] - a[2]) * (c[0] - a[0]) < (b[0] - a[0]) * (c[2] - a[2])) [b, c] = [c, b]
    for (const p of [a, b, c]) {
      this.positions.push(...p)
      this.uv.push((p[0] + (this.vertical ? p[1] : 0)) / 4, (p[2] + (this.vertical ? p[1] : 0)) / 4)
      const light = tint
      this.colors.push(light, light, light)
    }
  }
  quad(a, b, c, d, tint = 1) {
    this.triangle(a, b, c, tint)
    this.triangle(c, d, a, tint)
  }
  mesh(mat) {
    const g = new T.BufferGeometry()
    for (const [key, data, n] of [
      ['position', this.positions, 3],
      ['uv', this.uv, 2],
      ['color', this.colors, 3],
    ])
      g.setAttribute(key, new T.Float32BufferAttribute(data, n))
    g.computeVertexNormals()
    const obj = new T.Mesh(g, mat)
    obj.receiveShadow = true
    return obj
  }
}

export function pavement(base, seed) {
  const size = 1024,
    count = size * size
  const grain = new Float32Array(count)
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < count; i++) grain[i] = random() ** 2
  const noise = new Float32Array(count)
  for (const sizeOfCell of [4, 16, 64, 128, 256]) {
    const cells = size / sizeOfCell
    const values = Float32Array.from({ length: cells * cells }, () => random() - 0.5)
    const sample = (x, y) => values[(y % cells) * cells + (x % cells)]
    for (let i = 0; i < count; i++) {
      const u = (i % size) / sizeOfCell,
        v = (i >> 10) / sizeOfCell
      const x = Math.floor(u),
        y = Math.floor(v)
      noise[i] += mix(
        mix(sample(x, y), sample(x + 1, y), u - x),
        mix(sample(x, y + 1), sample(x + 1, y + 1), u - x),
        v - y,
      )
    }
  }
  const maps = Array.from({ length: 4 }, () => new Uint8Array(count * 4))
  for (let i = 0; i < count; i++) {
    const h = grain[i],
      dx = grain[(i + 1) % count] - h,
      dy = grain[(i + size) % count] - h
    const v = base + 73 * (h - 0.34) + 14 * (random() - 0.5) + 10 * noise[i]
    maps[0].set([v + 2, v + 1, v, 255], 4 * i)
    maps[1].set([128 - 62 * dx, 128 - 62 * dy, 240, 255], 4 * i)
    maps[2].set([255, 245 - h * 55, 255, 255], 4 * i)
    maps[3].set([207 + 48 * h, 255, 255, 255], 4 * i)
  }
  const [map, normalMap, roughnessMap, aoMap] = maps.map((bytes) => {
    const t = new T.DataTexture(bytes, size, size)
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.magFilter = T.LinearFilter
    t.minFilter = T.LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = 4
    t.needsUpdate = true
    return t
  })
  map.colorSpace = T.SRGBColorSpace
  return new T.MeshStandardMaterial({
    map,
    normalMap,
    roughnessMap,
    aoMap,
    vertexColors: true,
    side: T.DoubleSide,
  })
}

export function terrain(data, mats) {
  const { arms, grade, curb: k, paint: m, crossingRamp: ramp } = data
  const layers = Object.fromEntries(
    ['road', 'walk', 'curb', 'paint', 'tactile', 'repair'].map((n) => [n, new Strip()]),
  )
  const { road, walk, curb, paint, tactile, repair } = layers
  curb.vertical = true
  const vertex = ([x, z], h = 0) => [x, h + grade.long * z, z]
  const join = (strip, a, b, tint) => strip.quad(a[0], a[1], b[1], b[0], tint)
  function edge(at, drop, ramp) {
    const h = mix(k.height, drop.low, drop.t)
    const bevel = Math.min(k.bevel, h * 0.5)
    const top = (r, lift = 0) => {
      const s = r - k.width
      const back = k.walk + 0.014 * s
      const low = mix(drop.low, k.walk + 0.014 * ramp, clamp(s / ramp)) + 0.014 * Math.max(0, s - ramp)
      return vertex(at(r), mix(back, low, drop.t) + lift)
    }
    return {
      at,
      rim: [
        vertex(at(0)),
        vertex(at(0), h - bevel),
        vertex(at(bevel), h),
        vertex(at(k.width - bevel), h),
        top(k.width),
      ],
      top,
    }
  }
  function sidewalk(a, b, widthA, widthB, dist, joint, warning) {
    const tint = joint ? 0.24 : 1 - k.wear * (0.5 + 0.5 * Math.sin(Math.floor(dist / k.length) * 421))
    for (let j = 0; j < 4; j++) join(curb, a.rim.slice(j), b.rim.slice(j), tint)
    const row = (e, w) => [e.top(k.width), e.top(1), e.top(2), e.top(3), e.top(w)]
    const left = row(a, widthA),
      right = row(b, widthB)
    for (let j = 0; j < 4; j++) join(walk, left.slice(j), right.slice(j), 0.92 + 0.06 * Math.sin(dist * 0.7))
    walk.quad(
      a.top(widthA),
      b.top(widthB),
      vertex(b.at(widthB + 0.9), -0.015),
      vertex(a.at(widthA + 0.9), -0.015),
    )
    const band = (e, r, s) => [e.top(r, 0.009), e.top(s, 0.009)]
    join(tactile, band(a, 2.35, 2.65), band(b, 2.35, 2.65))
    if (warning) {
      join(tactile, band(a, 0.42, 1.02), band(b, 0.42, 1.02))
      if (warning === 2) join(tactile, band(a, 1.02, 2.35), band(b, 1.02, 2.35))
    }
  }
  function sample(length, step) {
    const list = [0, length]
    for (let d = step; d < length; d += step) list.push(d)
    for (let d = k.length; d < length; d += k.length) list.push(d, d - k.joint)
    return list.sort((a, b) => a - b)
  }
  arms.forEach((arm, i) => {
    const start = arm.profile[0][0],
      end = arm.profile.at(-1)[0]
    const at = (u, d) => point(i, u, d)
    const row = (d) => {
      const [, l, r, w, mid] = section(arm, d)
      const { surface } = rowSurface(d)
      const side = (s) => {
        let drop = { t: 0, low: k.height },
          slopeRun = 2
        for (const [sign, a, b, blend, low, run] of [
          [s, start, arm.cross + 2.1, ramp.blend, ramp.low, ramp.run],
          ...arm.cuts,
        ]) {
          if (sign !== s) continue
          const t = clamp(1 - Math.max(a - d, d - b, 0) / blend)
          if (t > drop.t) {
            drop = { t, low }
            slopeRun = run
          }
        }
        return edge((off) => at((s < 0 ? l : r) + s * off, d), drop, slopeRun)
      }
      return { d, l, r, w, mid, surface, sides: [side(-1), side(1)] }
    }
    function profile(p) {
      const { l, r, surface } = p
      return [l, l + 0.42, l + 1, (l + r) / 2, r - 1, r - 0.42, r].map((u) => surface(u))
    }
    let prev = row(start)
    const first = profile(prev)
    for (let j = 1; j < first.length; j++) road.triangle([0, 0.15, 0], first[j - 1], first[j], 1)
    for (const delta of sample(end - start, 0.5).slice(1)) {
      const next = row(start + delta)
      if (next.d - prev.d < 1e-6) continue
      const a = profile(prev),
        b = profile(next)
      for (let j = 0; j < 6; j++)
        join(
          road,
          a.slice(j),
          b.slice(j),
          [0.57, 0.79, 1, 1, 0.79, 0.57][j] * (0.97 + 0.03 * Math.sin(delta * 0.4)),
        )
      const gap = Math.abs((prev.d + next.d) / 2 - arm.cross)
      for (let j = 0; j < 2; j++)
        sidewalk(
          prev.sides[j],
          next.sides[j],
          prev.w,
          next.w,
          delta,
          next.d - prev.d <= k.joint + 0.00001,
          gap < 0.24 ? 2 : gap < 1.8 ? 1 : 0,
        )
      prev = next
    }
    // A quadratic fillet connects the two surveyed curb tangents. Offset both
    // tangents before interpolation so every sidewalk strip shares its endpoints.
    const nextArm = arms[(i + 1) % 4]
    const [d0, , u0, w0] = arm.profile[0],
      [d1, u1, , w1] = nextArm.profile[0]
    const length = Math.hypot(d1 - u0, d0 + u1) * 1.13
    function corner(t) {
      const path = (o) => at(u0 + o + (d1 - u0 - o) * t * t, -u1 + o + (d0 + u1 - o) * (1 - t) ** 2)
      return edge(path, { t: clamp(1 - (Math.min(t, 1 - t) * length) / ramp.blend), low: ramp.low }, ramp.run)
    }
    let last = corner(0),
      width = w0,
      prior = 0
    for (const d of sample(length, length / k.segments).slice(1)) {
      const current = corner(d / length),
        w = mix(w0, w1, d / length)
      road.triangle([0, 0.15, 0], last.rim[0], current.rim[0], 0.94)
      sidewalk(last, current, width, w, d, d - prior <= k.joint + 0.00001, false)
      last = current
      width = w
      prior = d
    }
    function band(from, to, bounds, strip = paint, tint = 1, lift = 0.007) {
      function line(d) {
        const p = rowSurface(d)
        return bounds(p, d).map((u) => p.surface(u, lift))
      }
      let a = line(from)
      for (let d = from; d < to; d += 0.65) {
        const b = line(Math.min(to, d + 0.65))
        join(strip, a, b, tint)
        a = b
      }
    }
    function rowSurface(d) {
      const [, l, r, , mid] = section(arm, d)
      return {
        l,
        r,
        mid,
        surface: (u, h = 0) => {
          const margin = Math.min(u - l, r - u)
          return vertex(at(u, d), grade.cross * margin + grade.gutter * Math.min(0.42, margin) + h)
        },
      }
    }
    const line = (a, b, get, width = m.line, strip = paint, tint = 1) =>
      band(
        a,
        b,
        (p, d) => {
          const u = get(p, d)
          return [u - width / 2, u + width / 2]
        },
        strip,
        tint,
        strip === repair ? 0.003 : 0.007,
      )
    for (let u = arm.profile[0][1] + 0.65; u + m.stripe < arm.profile[0][2] - 0.56; u += m.period)
      band(start, start + m.depth, () => [u, u + m.stripe], paint, 0.78 + 0.17 * Math.sin(u * 17))
    // Split transverse paint at crown and gutter breaks.
    const p = rowSurface(arm.stop)
    for (const [a, b] of [
      [p.mid, (p.l + p.r) / 2],
      [(p.l + p.r) / 2, p.r - 0.42],
    ])
      band(arm.stop, arm.stop + m.stop, () => [a, b])
    for (const side of [-1, 1]) {
      line(arm.stop, end, (q) => (side < 0 ? q.l + 0.65 : q.r - 0.65))
      const count = arm.lanes[side > 0 ? 1 : 0]
      for (let j = 0; j < count; j++) {
        const lane = (q, d, offset = 0) => {
          const f = clamp((d - m.taper[0]) / (m.taper[1] - m.taper[0]))
          const countNow = side > 0 ? mix(count, arm.lanes[0], f) : count
          const fraction = Math.max(0, 1 - (j + offset) / countNow)
          return mix(q.mid, side < 0 ? q.l + 0.45 : q.r - 0.45, fraction)
        }
        if (j > 0) {
          const limit = side > 0 && j >= arm.lanes[0] ? m.taper[1] : end
          for (let d = arm.stop; d < limit; d += 10)
            line(d, Math.min(limit, d + (d < arm.stop + 20 ? 10 : 5)), lane)
        }
        for (const wheel of [0.28, 0.72])
          line(
            arm.stop + 0.6,
            side > 0 && j >= arm.lanes[0] ? m.taper[0] : end,
            (q, d) => lane(q, d, wheel),
            0.32,
            repair,
            0.97,
          )
        if (side > 0)
          for (const dist of m.arrows) {
            const d = arm.stop + dist,
              u = lane(rowSurface(d), d, 0.5)
            const arrow = (dir) => {
              if (!dir) {
                line(d - 1, d + 2, () => u, 0.18)
                band(d - 2.4, d - 1, (_, v) => [u - (v - d + 2.4) * 0.33, u + (v - d + 2.4) * 0.33])
              } else {
                line(d - 0.5, d + 2, () => u, 0.18)
                band(d - 0.6, d - 0.38, () => [u, u + dir * 0.78])
                band(d - 0.99, d - 0.01, (_, v) => [
                  u + dir * 0.64,
                  u + dir * (1.42 - 1.6 * Math.abs(v - d + 0.5)),
                ])
              }
            }
            if (j < count - 1) arrow(0)
            if (j === 0) arrow(1)
            if (j === count - 1) arrow(-1)
          }
      }
    }
    if (arm.median) {
      const [from, to, width] = arm.median
      const crossSection = (d) => {
        const p = rowSurface(d)
        const w = width * 0.5 * Math.min(1, 0.3 + Math.min(d - from, to - d) * 2)
        return [
          p.surface(p.mid - w),
          p.surface(p.mid - w, 0.14),
          p.surface(p.mid + w, 0.14),
          p.surface(p.mid + w),
        ]
      }
      let a = crossSection(from)
      curb.quad(...a)
      for (let d = from; d < to; d += 0.5) {
        const b = crossSection(Math.min(to, d + 0.5))
        for (let j = 0; j < 3; j++) join(curb, a.slice(j), b.slice(j), 0.84)
        a = b
      }
      curb.quad(...a)
      for (const s of [-1, 1]) line(from, to, (q) => q.mid + s * (width / 2 + 0.17), 0.14)
      if (to < end) line(to, end, (q) => q.mid, 0.21)
    } else line(arm.stop, end, (q) => q.mid, 0.21)
    for (let d = m.taper[0]; d < m.taper[1]; d += 2)
      line(
        d,
        d + 1.1,
        (q, v) => q.mid - 0.2 - (v - d) * Math.sin((Math.PI * (d - m.taper[0])) / (m.taper[1] - m.taper[0])),
        0.18,
      )
    for (let d = 33; d < end - 5; d += 29) {
      band(d, d + 3, () => [-5.5, -3.2], repair, 0.66)
      line(d - 4, d + 8, (_, v) => 4 + 0.075 * Math.sin(v * 18), 0.035, repair, 0.35)
    }
  })
  return Object.entries(layers).map(([name, layer]) => layer.mesh(mats[name]))
}
