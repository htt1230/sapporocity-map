// Raised islands in the same local X/Z frame as the carriageway. The survey
// endpoints are the extreme tips, not the centres of the semicircular caps.
export function addMedian(layers, curb, frame, halfWidth, lo, hi, {
  startNose = true, endNose = true, from = lo, to = hi,
} = {}) {
  const begin = startNose ? lo + halfWidth(lo) : lo
  const end = endNose ? hi - halfWidth(hi) : hi
  if (end <= begin || to <= lo || from >= hi) return
  const h = 0.14
  const bevel = Math.min(curb.bevel, curb.width * 0.2)

  function row([x,z], nx, nz, radius) {
    const width = Math.min(curb.width, radius * 0.75)
    const at = (inset, y) => [x + nx * (radius - inset), y, z + nz * (radius - inset)]
    return [
      at(0, 0), at(0.027, h - bevel), at(0.027 + bevel, h),
      at(width - bevel * 0.5, h), at(width, h - 0.015),
    ]
  }
  function join(a, b, block, joint) {
    const tone = joint ? 0.28 : 0.88 + 0.08 * Math.cos(block * 42)
    for (let j = 1; j < a.length; j++)
      layers.concrete.quad(a[j-1], b[j-1], b[j], a[j], tone * (j === 1 ? 0.73 : 1))
  }

  // Fit whole blocks between the two cap tangencies. Keep the same joint
  // sequence when the renderer splits a long island into visible chunks.
  function blocks(length, a, b, spacing, draw) {
    const count = Math.max(1, Math.round(length / spacing))
    const pitch = length / count
    for (let i = Math.max(0, Math.floor(a / pitch)); i < count && i * pitch < b; i++) {
      const left = Math.max(a, i * pitch), right = Math.min(b, (i+1) * pitch)
      const gap = (i+1) * pitch - curb.joint
      if (left < gap) draw(left, Math.min(gap, right), i, false)
      if (right > gap) draw(Math.max(gap, left), right, i, true)
    }
  }
  function section(s) {
    const {p, tangent: [dx,dz]} = frame(s)
    const r = halfWidth(s)
    return [row(p, dz, -dx, r), row(p, -dz, dx, r)]
  }
  const a = Math.max(from, begin), b = Math.min(to, end)
  if (a < b) {
    let previous = section(a)
    // Group pairs along the trunk, retaining the finer divisions on the caps.
    blocks(end - begin, a - begin, b - begin, 2 * curb.length, (_, d, i, joint) => {
      const next = section(begin + d)
      for (const side of [0, 1]) join(previous[side], next[side], i + side, joint)
      layers.walk.quad(previous[0].at(-1), next[0].at(-1), next[1].at(-1), previous[1].at(-1), 0.81)
      previous = next
    })
  }

  function nose(s, direction) {
    const {p, tangent: [dx,dz]} = frame(s)
    const radius = halfWidth(s)
    let previous = row(p, dz, -dx, radius)
    // Fan from the rim so the cap and the strip share one unsplit inner edge.
    const first = previous.at(-1)
    blocks(Math.PI * radius, 0, Math.PI * radius, curb.length, (left, right, i, joint) => {
      const n = Math.ceil((right - left) / (radius * Math.PI / 24))
      for (let j = 1; j <= n; j++) {
        const angle = (left + (right - left) * j / n) / radius
        const u = direction * Math.sin(angle), v = Math.cos(angle)
        const next = row(p, dx*u + dz*v, dz*u - dx*v, radius)
        join(previous, next, i, joint)
        if (previous.at(-1) !== first) layers.walk.triangle(first, previous.at(-1), next.at(-1), 0.81)
        previous = next
      }
    })
  }
  if (startNose && from <= lo) nose(begin, -1)
  if (endNose && to >= hi) nose(end, 1)
}
