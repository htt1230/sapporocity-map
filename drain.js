// Local coordinates: distance in from curb, height relative to pavement,
// longitudinal distance. The asphalt generator omits these same rectangles.
export function openings(data, armIndex, side) {
  const d = data.drains,
    arm = data.arms[armIndex]
  const centers = d.points.filter(([i, s]) => i === armIndex && s === side).map((p) => p[2])
  if (d.auto) {
    for (let p = arm.start + 1; p < arm.end; p += d.interval) centers.push(p)
  }
  const result = []
  for (const center of centers) {
    const a = center - d.length / 2,
      b = center + d.length / 2
    if (a < arm.start - 1e-8 || b > arm.end + 1e-8 || result.some((o) => a < o.b + 0.1 && b > o.a - 0.1))
      continue
    // The top slab may meet the cut or another slab at a custom spacing.
    result.push(drainOpening(d,center,Math.min(a-arm.start,arm.end-b)))
  }
  result.sort((x, y) => x.a - y.a)
  for (let i = 1; i < result.length; i++) {
    const prev = result[i - 1],
      next = result[i]
    if (prev.end > next.start) prev.end = next.start = (prev.b + next.a) / 2
  }
  return result
}

export function drainOpening(d,center,clearance) {
  const a=center-d.length/2,b=center+d.length/2,right=d.offset+d.width
  const margin=Math.max(0,Math.min(d.type===6?.012:.16,clearance))
  return {a,b,left:d.offset,right,min:Math.max(0,d.offset-(d.type===6?.012:.02)),
    max:right+(d.type===6?.012:.14),start:a-margin,end:b+margin}
}

export function drain(layers, d, opening, project) {
  const { a, b, left, right } = opening
  const { type, thickness: h } = d
  const brown = d.finish !== 2
  const metal = brown ? 'iron' : 'zinc'
  const rim = 0.01
  function box(mat, x0, x1, z0, z1, y0, y1, tint = 1) {
    const rect = (y) => [project(x0, z0, y), project(x1, z0, y), project(x1, z1, y), project(x0, z1, y)]
    const top = rect(y1),
      bottom = rect(y0)
    layers[mat].quad(...top, tint)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      layers[mat].quad(top[i], top[j], bottom[j], bottom[i], tint * (mat === metal ? 0.24 : 0.58))
    }
  }
  // Sapporo 02-01, 02-03-01. Recess the L-shaped seats below the removable lid.
  const { min, max, start, end } = opening
  const bottom = -1.2
  box('void', left, right, a, b, bottom - 0.025, bottom)
  for (const [x0, x1, z0, z1] of [
    [min, left, start, end],
    [right, max, start, end],
    [left, right, start, a],
    [left, right, b, end],
  ]) {
    if (x1 <= x0 || z1 <= z0) continue
    box('concrete', x0, x1, z0, z1, -0.2, 0, 0.84)
    box('joint', x0, x1, z0, z1, bottom, -0.2)
  }
  // The curb forms the fourth wall when the top slab touches it.
  if (left === min) box('joint', left, left + 0.006, a, b, bottom, -h)
  if (type === 6) {
    const frame = 0.009
    for (const z of [a, b - frame]) box(metal, left, right, z, z + frame, -h, 0, 0.73)
    for (const x of [left, right - frame])
      box(metal, x, x + frame, a + frame, b - frame, -h, 0, 0.73)
    const gap = frame + 0.003
    for (const z of [a + frame, b - 0.034])
      box(metal, left + frame, right - frame, z, z + 0.025, -h - 0.008, -h, 0.45)
    slottedLid(layers[metal], d, opening, project, gap)
    return
  }
  for (const z of [a, b - 0.006]) {
    box(metal, left, right, z, z + 0.006, -h, 0)
    const seat = z === a ? a : b - 0.06
    box(metal, left, right, seat, seat + 0.06, -h - 0.006, -h)
  }
  const x0 = left + 0.009,
    x1 = right - 0.009
  const z0 = a + rim,
    z1 = b - rim
  for (const x of [left, x1]) box(metal, x, x + 0.009, z0, z1, -h, -0.001)
  for (const z of [z0, z1 - 0.0045]) box(metal, x0, x1, z, z + 0.0045, -h, -0.002)
  if (type === 5) {
    const half = (z0 + z1) / 2
    for (const [start, end] of [
      [z0, half - 0.006],
      [half + 0.006, z1],
    ])
      box('concrete', x0 + 0.003, x1 - 0.003, start, end, -h, -0.002, 0.78)
    return
  }
  const across = Boolean(d.axis) !== (type === 3)
  function bars(transverse, spacing, gauge, cross) {
    const lo = transverse ? z0 : x0
    const hi = transverse ? z1 : x1
    const count = Math.max(1, Math.floor((hi - lo - 0.012) / spacing + 1))
    for (let j = 0; j < count; j++) {
      const pos = (lo + hi) / 2 + (j - (count - 1) / 2) * spacing
      function section(width, low, high) {
        const span = transverse
          ? [x0, x1, pos - width / 2, pos + width / 2]
          : [pos - width / 2, pos + width / 2, z0, z1]
        box(metal, ...span, low, high, 0.9 + 0.09 * Math.cos(j * 73 + a))
      }
      if (cross) section(gauge, -0.011, -0.0015)
      else {
        section(gauge * 0.57, -h, -0.006)
        section(gauge, -0.006, -0.001)
        section(gauge, -h, -h + 0.004)
      }
    }
  }
  const fine = type === 1
  bars(across, d.pitch * (fine ? 0.5 : 1), fine ? 0.005 : 0.007, false)
  if (type !== 2) bars(!across, 0.1, 0.007, true)
  for (const z of [z0, z1 - 0.025]) box(metal, x0 + 0.006, x0 + 0.018, z, z + 0.025, -0.022, 0.001, 0.68)
  if (type === 4) {
    const mid = (a + b) / 2
    box(metal, x0, x1, mid - 0.014, mid + 0.014, -h, -0.001, 0.65)
    for (const x of [x0 + 0.018, x1 - 0.018])
      box('rust', x - 0.009, x + 0.009, mid - 0.009, mid + 0.009, -0.0015, 0.0005)
  }
}

// Each cell runs from the edge of a rounded through-slot to its rectangular
// footprint. The bevel and the bore share the same loop, including on slopes.
function slottedLid(layer, d, { a, b, left, right }, project, gap) {
  const across = Boolean(d.axis)
  const width = right - left - 2 * gap
  const length = b - a - 2 * gap
  const span = across ? width : length
  const run = across ? length : width
  const rows = Math.max(3, Math.floor(run / (d.slotPitch ?? 0.044)))
  const pitch = run / rows
  const column = span / 3
  const top = -0.002
  const bottom = -d.thickness
  function point(u, v, y) {
    return project(left + gap + (across ? u : v), a + gap + (across ? v : u), y)
  }
  function strip(first, second, tint) {
    for (let i = 0; i < first.length; i++) {
      const j = (i + 1) % first.length
      layer.quad(first[i], first[j], second[j], second[i], tint)
    }
  }
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < 3; col++) {
      // Leave solid shoulders for the two hinge bosses beside the middle column.
      const shoulder = row < 2 && col !== 1 ? column * 0.24 : 0
      const u = (col + 0.5) * column + (col - 1) * shoulder / 2
      const v = (row + 0.5) * pitch
      const halfWidth = (column - shoulder) * 0.423
      const halfHeight = pitch * 0.322
      const radius = Math.min(0.009, halfHeight * 0.86)
      const edge = [], bevel = [], bore = [], floor = []
      for (let corner = 0; corner < 4; corner++) {
        const x = corner === 0 || corner === 3 ? 1 : -1
        const z = corner < 2 ? 1 : -1
        const cx = u + x * (halfWidth - radius)
        const cz = v + z * (halfHeight - radius)
        for (let step = 0; step <= 4; step++) {
          const angle = (corner + step / 4) * Math.PI / 2
          const arc = (r, y) => point(cx + r * Math.cos(angle), cz + r * Math.sin(angle), y)
          edge.push(point((col + 0.5 + x / 2) * column, v + z * pitch / 2, top))
          bevel.push(arc(radius + 0.0025, top))
          bore.push(arc(radius, top - 0.003))
          floor.push(arc(radius, bottom))
        }
      }
      strip(edge, bevel, 0.95 + 0.055 * Math.sin(row * 7 + col))
      strip(bevel, bore, 1.13)
      strip(bore, floor, 0.32)
    }
  }
  for (const u of [column * 0.86, column * 2.14]) {
    const rect = (scale, y) => [
      point(u - column * scale, pitch * 0.1, y),
      point(u + column * scale, pitch * 0.1, y),
      point(u + column * scale, pitch * 1.9, y),
      point(u - column * scale, pitch * 1.9, y),
    ]
    const cap = rect(0.072, 0.003)
    strip(rect(0.098, top), cap, 0.58)
    layer.quad(...cap, 1.04)
  }
  const perimeter = (y) => [point(0, 0, y), point(span, 0, y), point(span, run, y), point(0, run, y)]
  strip(perimeter(top), perimeter(bottom), 0.44)
}
