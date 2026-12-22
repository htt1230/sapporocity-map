import * as T from './three.module.min.js'

const tau = Math.PI * 2

export function addManholes(layer, road, covers) {
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0))
  for (const [x, z, radius] of covers) {
    // Fit a rigid lid to the crossfall. Relief heights are millimetres above the seat.
    function sample(u, v) {
      ray.ray.origin.set(x + radius * u, 2, z + radius * v)
      return ray.intersectObject(road, false)[0].point.y
    }
    const dx = (sample(1, 0) - sample(-1, 0)) / 2
    const dz = (sample(0, 1) - sample(0, -1)) / 2
    let seat = sample(0, 0)
    for (let i = 0; i < 12; i++) {
      const u = Math.cos(i * tau / 12), v = Math.sin(i * tau / 12)
      seat = Math.max(seat, sample(u, v) - dx * u - dz * v)
    }
    const point = (u, v, h) => [x + radius * u, seat + dx * u + dz * v + h / 1000, z + radius * v]
    function profile(u, v, steps, sections) {
      let prev
      for (let i = 0; i <= steps; i++) {
        const a = tau * i / steps
        const row = sections.map(([r, h]) => point(u + r * Math.cos(a), v + r * Math.sin(a), h))
        if (prev) for (let j = 1; j < row.length; j++)
          layer.quad(prev[j-1], prev[j], row[j], row[j-1], sections[j][2])
        prev = row
      }
    }
    profile(0, 0, 96, [
      [0, 1], [.86, 1, .54], [.87, 4, .88], [.884, 4, 1.4], [.89, 2, .67],
      [.935, 2, .85], [.94, .6, .19], [.955, .6, .09], [.96, 4, .49],
      [.99, 4, 1.42], [1, 2, .73], [1.008, -5, .22],
    ])
    for (const r of [.21, .29, .55, .59, .84]) {
      profile(0, 0, 80, [[r-.018, 1], [r-.01, 5, .42], [r+.01, 5, 1.36], [r+.018, 1, .72]])
    }
    function bar(a, from, to, width, h = 4.8, tint = 1.25) {
      const p = (r, w, y) => point(r*Math.cos(a)-w*Math.sin(a), r*Math.sin(a)+w*Math.cos(a), y)
      const rect = (w, y) => [p(from,-w,y), p(to,-w,y), p(to,w,y), p(from,w,y)]
      const top = rect(width, h), base = rect(width+.007, 1)
      layer.quad(...top, tint)
      for (let i = 0; i < 4; i++) {
        const j = (i+1)%4
        layer.quad(base[i], base[j], top[j], top[i], .45)
      }
    }
    for (const [n, inner, outer] of [[16,.59,.84], [8,.29,.55]]) {
      const r = (outer + inner)/2
      for (let i = 0; i < n; i++) {
        const a = tau * (i + .5) / n + .23
        bar(a - Math.PI/n, inner, outer, .012)
        bar(a, inner, r-.067, .011)
        bar(a, r+.067, outer, .011)
        profile(r*Math.cos(a), r*Math.sin(a), 16, [
          [0, 1.3], [.024, 1.3, .13], [.032, 6, .44], [.047, 6, 1.47],
          [.054, 3, .73], [.073, 3, .99], [.081, 1, .39],
        ])
      }
    }
    for (const a of [.23, .23+Math.PI]) {
      bar(a, .72, .835, .042, 5.1, 1.46)
      bar(a, .733, .821, .032, 5.3, .055)
    }
    const center = point(0, 0, 5)
    for (let i = 0; i < 10; i++) {
      const tip = (j, h) => {
        const a = j*tau/10 - Math.PI/2 + .23, r = j%2 ? .078 : .172
        return point(r*Math.cos(a), r*Math.sin(a), h)
      }
      layer.triangle(center, tip(i, 5), tip(i+1, 5), 1.32)
      layer.quad(tip(i, 5), tip(i+1, 5), tip(i+1, 1), tip(i, 1), .45)
    }
  }
}
