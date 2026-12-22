import * as T from './three.module.min.js'
import { arrowPath } from './src/renderer/facility-parts.js'

// Local origin on front fascia, +Z toward approaching traffic. Dimensions in metres.
// Join successive rounded profiles. End caps use a fan so bowed ends stay smooth.
function shell(profiles, crown = 0) {
  const points = [],
    indices = []
  const count = 60
  profiles.forEach(([z, w, h, r], layer) => {
    for (let j = 0; j < count; j++) {
      const q = Math.floor(j / 15),
        step = j % 15,
        a = ((q + Math.min(step, 6) / 6) * Math.PI) / 2
      let x = (q === 0 || q === 3 ? 1 : -1) * (w / 2 - r) + r * Math.cos(a)
      let y = (q < 2 ? 1 : -1) * (h / 2 - r) + r * Math.sin(a)
      if (step > 6) {
        const t = 1 - (2 * (step - 6)) / 9
        if (q % 2 === 0) x *= t
        else y *= t
      }
      points.push(
        x,
        y + crown * (Math.abs(y) > h / 2 - r - 0.0001 ? Math.sign(y) : 0) * (1 - ((2 * x) / w) ** 2),
        z,
      )
      const k = layer * count + j,
        next = layer * count + ((j + 1) % count)
      if (layer) indices.push(k - count, next - count, k, k, next - count, next)
      if (!layer) indices.push(count * profiles.length, next, k)
      if (layer === profiles.length - 1) indices.push(count * profiles.length + 1, k, next)
    }
  })
  points.push(0, 0, profiles[0][0], 0, 0, profiles.at(-1)[0])
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Sweep the sheet from left to right. Each station specifies the visor's reach.
// The VLA has a stepped S-cut on both sides, the PLA a folded, slanted cheek.
function visor(ped) {
  const stations = []
  if (ped) {
    for (const [x, y, z] of [
      [-0.134, -0.07, 0.046],
      [-0.134, -0.038, 0.104],
      [-0.134, 0.105, 0.145],
    ])
      stations.push([x, y, z])
    for (let j = 1; j <= 8; j++) {
      const a = (j * Math.PI) / 16
      stations.push([-0.105 - 0.029 * Math.cos(a), 0.105 + 0.029 * Math.sin(a), 0.145])
    }
  } else {
    for (const [y, z] of [
      [-0.096, 0.012],
      [-0.09, 0.05],
      [-0.076, 0.058],
      [-0.046, 0.065],
      [-0.023, 0.078],
      [-0.01, 0.1],
      [-0.006, 0.13],
      [-0.006, 0.191],
      [0, 0.219],
    ])
      stations.push([-0.164, y, z])
    for (let j = 1; j <= 32; j++) {
      const a = (j * Math.PI) / 64
      stations.push([
        -0.164 * Math.cos(a),
        0.164 * Math.sin(a),
        0.219 + 0.096 * Math.sqrt(Math.min(1, a * 1.65)),
      ])
    }
  }
  stations.push(
    ...stations
      .slice(0, ped ? undefined : -1)
      .reverse()
      .map(([x, y, z]) => [-x, y, z]),
  )
  const pts = [],
    idx = []
  stations.forEach(([x, y, z], i) => {
    pts.push(x, y, 0, x, y, z)
    const k = 2 * i
    if (i) idx.push(k - 2, k - 1, k, k, k - 1, k + 1)
  })
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

function optics(canvasMap, ped, walk) {
  return canvasMap((ctx) => {
    const grad = ctx.createRadialGradient(128, 128, 0, 128, 128, 170)
    grad.addColorStop(0, 'white')
    grad.addColorStop(0.28, '#e9e9e9')
    grad.addColorStop(1, '#868686')
    ctx.fillStyle = grad
    if (ped) {
      // Hat, shoulders, arms and split legs of the stencil.
      ctx.fill(
        new Path2D(
          walk
            ? 'M107 27L123 24 128 31 140 34 132 37 135 51 129 59 164 75 169 119 158 121 151 86 137 81 139 119 173 204 155 211 121 143 104 174 83 212 66 205 98 124 102 93 86 106 55 116 50 106 79 90 106 62 102 48 105 39 97 36 107 33Z'
            : 'M110 25H145V33H154V39H143V55L137 62 162 68 167 138H153L149 84H146V217H132L128 145 124 217H110V84H107L103 138H89L94 68 119 62 113 55V39H102V33H110Z',
        ),
      )
    } else ctx.fillRect(0, 0, 256, 256)
    if (ped) {
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = walk ? '#00766b' : '#670e04'
      ctx.fillRect(0, 0, 256, 256)
    }
    ctx.globalCompositeOperation = 'source-atop'
    const step = ped ? 4 : 7
    for (let y = 0; y < 256; y += step)
      for (let x = 0; x < 256; x += step) {
        ctx.fillStyle = ped ? '#0004' : '#000c'
        ctx.fillRect(x, y, step, 1)
        ctx.fillRect(x, y, 1, step)
        ctx.fillStyle = '#fff6'
        ctx.fillRect(x + 1, y + 1, step / 2, 1)
      }
  })
}

export function kyosan({ metal, canvasMap, box, rod, add, steel, band, black, lenses }) {
  const paint = metal(0xd7d9d3, 0.52, 0.24)
  const trim = metal(0xbfc3c0, 0.49, 0.31)
  const inside = metal(0x181a1b, 0.86, 0.03)
  inside.side = T.BackSide
  const vBody = shell(
    [
      [-0.11, 0.381, 1.178, 0.022],
      [-0.099, 0.406, 1.2, 0.026],
      [-0.02, 0.406, 1.2, 0.026],
      [-0.014, 0.402, 1.196, 0.025],
    ],
    0.032,
  )
  const vDoor = shell([
    [-0.011, 0.365, 0.39, 0.008],
    [0.002, 0.365, 0.39, 0.008],
    [0.021, 0.341, 0.356, 0.018],
  ])
  const pBody = shell([
    [-0.209, 0.083, 0.405, 0.016],
    [-0.202, 0.106, 0.43, 0.026],
    [-0.075, 0.325, 0.628, 0.04],
    [-0.024, 0.352, 0.65, 0.036],
    [-0.015, 0.352, 0.65, 0.036],
  ])
  const pDoor = shell([
    [-0.01, 0.356, 0.654, 0.035],
    [0.006, 0.356, 0.654, 0.035],
    [0.014, 0.344, 0.644, 0.033],
  ])
  const frame = shell([
    [0, 0.311, 0.3, 0.036],
    [0.033, 0.292, 0.29, 0.032],
    [0.04, 0.274, 0.272, 0.03],
  ])
  const seal = shell([
    [0, 0.262, 0.262, 0.026],
    [0.008, 0.254, 0.254, 0.024],
  ])
  const back = new T.Shape()
  back.moveTo(-0.13, 0)
  back.bezierCurveTo(-0.097, -0.127, 0.097, -0.127, 0.13, 0)
  back.closePath()
  const hump = new T.ExtrudeGeometry(back, {
    depth: 0.311,
    bevelThickness: 0.009,
    bevelSize: 0.004,
    bevelSegments: 3,
    curveSegments: 24,
  })
  hump.rotateX(-Math.PI / 2)
  // Rotate the arc toward the rear.
  hump.rotateY(Math.PI)
  // Slope both ends of the three cast reflector housings.
  const vertex = hump.attributes.position
  for (let i = 0; i < vertex.count; i++) {
    const y = vertex.getY(i),
      z = vertex.getZ(i)
    vertex.setY(i, y + (y < 0.155 ? -1 : 1) * z * 0.45)
  }
  hump.computeVertexNormals()
  const cable = new T.TubeGeometry(
    new T.CatmullRomCurve3([
      new T.Vector3(-0.151, -0.27, -0.125),
      new T.Vector3(-0.151, -0.326, -0.175),
      new T.Vector3(-0.085, -0.36, -0.247),
      new T.Vector3(0, -0.312, -0.265),
    ]),
    18,
    0.006,
    8,
    false,
  )
  const hoods = [visor(false), visor(true)]
  const square = new T.PlaneGeometry(0.24, 0.24, 24, 24)
  const bowl = new T.RingGeometry(0.0001, 0.15, 64, 16)
  for (const geo of [bowl, square]) {
    const p = geo.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i)
      if (geo === square) {
        const dx = Math.max(0, Math.abs(x) - 0.097),
          dy = Math.max(0, Math.abs(y) - 0.097)
        const f = Math.min(1, 0.023 / Math.hypot(dx, dy))
        p.setXY(i, x - Math.sign(x) * dx * (1 - f), y - Math.sign(y) * dy * (1 - f))
        p.setZ(i, 0.015 * (1 - (x / 0.12) ** 2) * (1 - (y / 0.12) ** 2))
      } else p.setZ(i, 0.024 * (1 - (x * x + y * y) / 0.0225))
    }
    geo.computeVertexNormals()
  }
  const maps = [optics(canvasMap, false), optics(canvasMap, true, false), optics(canvasMap, true, true)]
  const meshPattern = canvasMap((ctx) => {
    ctx.fillStyle = '#888'
    ctx.fillRect(0, 0, 256, 256)
    for (let y = 0; y < 256; y += 4)
      for (let x = 0; x < 256; x += 4) {
        ctx.fillStyle = '#333'
        ctx.fillRect(x, y, 4, 1)
        ctx.fillStyle = '#ccc'
        ctx.fillRect(x + 1, y + 1, 2, 2)
      }
  })
  const lamps = new Map()
  return function head(parent, x, y, z, angle, axis, ped = false, options = {}) {
    const g = new T.Group()
    parent.add(g)
    g.position.set(x, y, z)
    g.rotation.y = angle
    const horizontal = !ped && options.orientation === 'horizontal'
    if (horizontal) g.rotateZ(-Math.PI / 2)
    add(g, ped ? pBody : vBody, paint, 0, 0, 0)
    if (ped) {
      add(g, pDoor, paint, 0, 0, 0)
      box(g, band, 0, 0, -0.012, 0.34, 0.63, 0.007)
      box(g, band, 0, -0.175, -0.21, 0.071, 0.029, 0.002)
    } else {
      box(g, band, 0, 0, -0.013, 0.36, 1.184, 0.004)
      for (const s of [-1, 1]) {
        for (const v of [-0.54, -0.37, -0.18, 0.18, 0.37, 0.54])
          rod(g, band, [s * 0.177, v, -0.114], [s * 0.177, v, -0.108], 0.009)
        box(g, steel, 0, s * 0.562, -0.245, 0.05, 0.226, 0.042)
        box(g, steel, 0, s * 0.648, -0.132, 0.05, 0.018, 0.26)
        rod(g, band, [0, s * 0.623, 0], [0, s * 0.665, 0], 0.026)
      }
      rod(g, steel, [0, -0.46, -0.246], [0, 0.46, -0.246], 0.038)
      for (const v of [-0.14, 0.13]) rod(g, band, [0, v - 0.04, -0.246], [0, v + 0.04, -0.246], 0.051)
      rod(g, trim, [-0.151, -0.27, -0.107], [-0.151, -0.27, -0.15], 0.02)
      add(g, cable, black, 0, 0, 0)
      box(g, band, 0.066, -0.562, -0.112, 0.072, 0.029, 0.005)
    }
    const colors = ped ? [0xff3b1d, 0x36e6c0] : [0xff2107, 0xffa200, 0x00edbc]
    colors.forEach((color, i) => {
      const v = ped ? 0.157 - i * 0.314 : 0.395 - i * 0.395
      const led = !ped && options.optics === 'led'
      const key = [axis, ped, i, led].join('/')
      if (!lamps.has(key)) {
        const lens = metal((ped ? [0x462420, 0x094040] : [0x551818, 0x60360d, 0x034743])[i], 0.26, 0.07)
        lens.emissive.set(color)
        lens.emissiveMap = led ? ledMap() : maps[ped ? i + 1 : 0]
        lens.bumpMap = ped ? meshPattern : lens.emissiveMap
        lens.bumpScale = 0.0012
        lamps.set(key, lens)
        lenses.push({ lens, axis, ped, i })
      }
      const lens = lamps.get(key)
      const side = ped ? -1 : 1
      const edge = ped ? 0.177 : 0.184
      box(g, trim, side * edge, v, 0.01, 0.034, 0.038, 0.032)
      rod(g, steel, [side * edge, v, 0.025], [side * edge, v, 0.039], 0.011)
      for (const dy of [-0.098, 0.098])
        rod(g, trim, [-side * edge, v + dy - 0.034, 0.006], [-side * edge, v + dy + 0.034, 0.006], 0.013)
      if (ped) {
        add(g, frame, paint, 0, v, 0.013)
        add(g, seal, black, 0, v, 0.052)
        add(g, square, lens, 0, v, 0.061)
      } else {
        add(g, hump, paint, 0, v - 0.1555, -0.109)
        add(g, vDoor, paint, 0, v, 0)
        rod(g, band, [0, v, 0.018], [0, v, 0.038], 0.163)
        rod(g, black, [0, v, 0.038], [0, v, 0.042], 0.154)
        add(g, bowl, lens, 0, v, 0.043)
        for (let j = 0; j < 8; j++) {
          const a = (j * Math.PI) / 4,
            u = 0.158 * Math.sin(a),
            h = v + 0.158 * Math.cos(a)
          rod(g, steel, [u, h, 0.037], [u, h, 0.042], 0.004)
        }
      }
      if (options.hood !== false) {
        for (const mat of [paint, inside]) {
          const hood = add(g, hoods[+ped], mat, 0, v, ped ? 0.051 : 0.028)
          if (horizontal) hood.rotateZ(Math.PI / 2)
        }
      }
    })
    if (!ped && options.arrow) {
      const directions = [...new Set(options.arrow.split(/\s+/))].filter(direction => Object.hasOwn(arrowAngles, direction))
      const housing = new T.Group()
      if (horizontal) housing.rotation.z = Math.PI / 2
      g.add(housing)
      for (const [i, direction] of directions.entries()) {
        const u = (i - (directions.length - 1) / 2) * 0.365
        const v = horizontal ? -0.39 : -0.88
        add(housing, vDoor, paint, u, v, 0)
        rod(housing, black, [u, v, 0.019], [u, v, 0.042], 0.154)
        add(housing, bowl, arrowLens(direction, options.preview), u, v, 0.043)
        if (options.hood !== false)
          for (const mat of [paint, inside]) add(housing, hoods[0], mat, u, v, 0.028)
      }
    }
    return g
  }

  function ledMap() {
    if (!maps[3]) maps[3] = canvasMap(ctx => {
      ctx.fillStyle = '#161616'
      ctx.fillRect(0, 0, 256, 256)
      ctx.fillStyle = '#fff'
      for (let y = 6; y < 256; y += 9) for (let x = 6; x < 256; x += 9) {
        ctx.beginPath()
        ctx.arc(x, y, 2.7, 0, Math.PI * 2)
        ctx.fill()
      }
    })
    return maps[3]
  }

  function arrowLens(direction, lit) {
    const key = [direction, lit].join('/')
    if (!lamps.has(key)) {
      const lens = metal(0x073329, 0.26, 0.07)
      lens.emissive.set(0x00edbc)
      lens.emissiveMap = canvasMap(ctx => {
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, 256, 256)
        arrowPath(ctx, 128, 128, 170, 80, arrowAngles[direction], '#fff')
      })
      lens.emissiveIntensity = lit ? 1.65 : 0.008
      lamps.set(key, lens)
    }
    return lamps.get(key)
  }
}

const arrowAngles = { right: 0, straight: -Math.PI / 2, left: Math.PI }
