import { ordinarySections, laneCurve } from './src/generators/lane-reference.js'
import { approach } from './alignment.js'
import * as T from './three.module.min.js'
import { point, clamp, mix } from './surface.js'
import { openings, drain } from './drain.js'
import { addManholes } from './manhole.js'
import { addNorthExtension } from './north-extension.js'
import { addEastArterial, addWestArterial } from './arterial.js'
import { curbDetails, tuft, poleGrass } from './curb-detail.js'

const xyz = ([x, z], y) => [x, y, z]
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const interpolate = (a, b, k) => a.map((v, i) => mix(v, b[i], k))
const base = -0.44
export class Layer {
  positions = []
  uv = []
  colors = []
  triangle(a, b, c, tint = 1) {
    const normal = new T.Triangle(...[a, b, c].map((p) => new T.Vector3(...p))).getNormal(new T.Vector3())
    if (!normal.lengthSq()) return
    if (normal.y < 0) [a, c] = [c, a]
    for (const [x, y, z] of [a, b, c]) {
      this.positions.push(x, y, z)
      if (Math.abs(normal.y) > 0.55) this.uv.push(x / 4, -z / 4)
      else this.uv.push((Math.abs(normal.x) > 0.7 ? z : x) / 4, y / 4)
      this.colors.push(tint, tint, tint)
    }
  }
  quad(a, b, c, d, tint) {
    this.triangle(a, b, c, tint)
    this.triangle(a, c, d, tint)
  }
  mesh(name, mat) {
    const geo = new T.BufferGeometry()
    for (const [key, data, size] of [
      ['position', this.positions, 3],
      ['uv', this.uv, 2],
      ['color', this.colors, 3],
    ])
      geo.setAttribute(key, new T.Float32BufferAttribute(data, size))
    geo.computeVertexNormals()
    const mesh = new T.Mesh(geo, mat)
    mesh.name = name
    if (name === 'grass') mesh.raycast = () => {}
    mesh.castShadow = !['road', 'line', 'center-line', 'walk'].includes(name)
    mesh.receiveShadow = true
    return mesh
  }
}

function paintRoad(road, line, centerLine, data) {
  // Clip each stripe to individual road triangles. Barycentric interpolation
  // preserves the exact surface height even where the crossfall changes.
  function clip(poly, axis, limit, sign) {
    const out = []
    for (let j = 0; j < poly.length; j++) {
      const a = poly[j],
        b = poly[(j + 1) % poly.length]
      const va = sign * (a[axis] - limit),
        vb = sign * (b[axis] - limit)
      if (va >= 0) out.push(a)
      if (va * vb < 0) out.push(interpolate(a, b, va / (va - vb)))
    }
    return out
  }
  const { stripe, pitch, stopWidth, centerWidth } = data.markings
  const extension = data.extension?.meters ?? 0
  data.arms.forEach((arm, i) => {
    if(arm.edit?.paint)return
    const [d, length, offset, count] = arm.cross
    const [stop, w] = arm.stop
    const extra = i === 0 && data.northExtension ? 0 : data.connections?.arms.get(i)?.length ?? extension
    const rects = [
      [arm.center + centerWidth / 2, Math.min(arm.center + w,arm.edges[1]-.05), stop - stopWidth / 2, stop + stopWidth / 2],
      [arm.center - centerWidth / 2, arm.center + centerWidth / 2, d + length / 2, arm.end + extra],
    ]
    for (let n = 0; n < count; n++) {
      const u = offset + (n - (count - 1) / 2) * pitch
      rects.push([u - stripe / 2, u + stripe / 2, d - length / 2, d + length / 2])
    }
    const u = point(i, 1, 0),
      v = point(i, 0, 1)
    const p = road.positions
    for (let j = 0; j < p.length; j += 9) {
      const tri = [j, j + 3, j + 6].map((k) => [
        u[0] * p[k] + u[1] * p[k + 2],
        v[0] * p[k] + v[1] * p[k + 2],
        p[k + 1],
      ])
      if (tri.every((t) => t[1] < d - length / 2)) continue
      for (const [index,[left, right, near, far]] of rects.entries()) {
        const target=index===1?centerLine:line
        let poly = clip(tri, 0, left, 1)
        poly = clip(poly, 0, right, -1)
        poly = clip(poly, 1, near, 1)
        poly = clip(poly, 1, far, -1)
        const points = poly.map(([x, z, h]) => xyz(point(i, x, z), h + 0.0006))
        for (let k = 2; k < points.length; k++) target.triangle(points[0], points[k - 1], points[k])
      }
    }
  })
}

export function curbRamp(k, s, d, crossings, drives) {
  let amount = 0
  let low = k.low
  for (const c of crossings)
    amount = Math.max(amount, clamp(1 - Math.max(0, Math.abs(d - c.s) - c.depth / 2) / k.transition))
  for (const [side, start, end] of drives) {
    if (s !== side) continue
    const blend = clamp(1 - Math.max(0, start - d, d - end) / k.transition)
    if (blend > amount) {
      amount = blend
      low = Math.min(0.05, k.low + 0.02)
    }
  }
  return { amount, low }
}

function ramp(arm, s, d, k) {
  return curbRamp(k, s, d, [{ s: arm.cross[0], depth: arm.cross[1] }], arm.drive)
}

export function curbProfile(k,amount,low,taper,inset,chip,offset){
    const block=k.width*taper
    const h = (mix(k.height, low, amount) - inset) * taper
    const bevel = Math.min(h * 0.42, k.bevel)
    const at = (x, y) => xyz(offset(x), y)
    const rear = mix(k.walk, low, amount) * taper
    const face = inset * taper + Math.min(block * 0.23, h * 0.3)
    return [
      at(0, 0),
      at(face * 0.39, (h - bevel) * 0.39),
      at(h ? face * (1 - chip / (h - bevel)) : 0, h - bevel - chip),
      at(face + bevel * 0.3 + chip * 0.42, h - bevel * 0.29 - chip * 0.77),
      at(face + bevel + chip * 0.83, h - chip * 0.23),
      at(face + bevel + chip * 1.28, h),
      at(block - Math.min(bevel, block * 0.1), h),
      at(block, rear),
    ]
}

export function sidewalk(path, layers, k, segment, center = null, holes = [], start = 0, options = {}) {
  const { simple = false, endCap = true } = options
  // Arc length, rather than curve parameter, sets the block joints.
  const divisions = options.continuous ? 1 : 160
  const samples = [{ ...path(0), length: 0 }]
  const parameters=Array.from({length:divisions+1},(_,i)=>i/divisions)
  if(options.knots) parameters.push(...options.knots)
  const ordered=[...new Set(parameters)].sort((a,b)=>a-b)
  for (const t of ordered.slice(1)) {
    const sample = path(t),
      prev = samples.at(-1)
    samples.push({ ...sample, length: prev.length + distance(sample.inner, prev.inner) })
  }
  const total = samples.at(-1).length
  const stations = [0, total]
  if(options.knots) for(const t of options.knots) stations.push(samples[ordered.indexOf(t)].length)
  if (options.continuous) {
    for (let d=options.spacing; d<total; d+=options.spacing) stations.push(d)
  } else if (simple) {
    if (options.spacing) for (let d = options.spacing; d < total; d += options.spacing) stations.push(d)
    // The hypothetical continuation keeps the cross-section, with enough
    // stations near the join to finish any existing driveway ramp.
    for (let d = 0.14; d < Math.min(4, total); d += 0.14) stations.push(d)
    if (total > 4) stations.push(4)
    if (options.endRamp) for (let d = 0.14; d < Math.min(4, total); d += 0.14) stations.push(total-d)
  } else {
    for (let d = 0.14; d < total; d += 0.14) stations.push(d)
    for (let d = k.length; d < total; d += k.length) stations.push(d - k.joint, d - k.joint * 0.5, d)
  }
  function crossSection(d) {
    const idx = samples.findIndex((s, i) => i > 0 && s.length >= d)
    const a = samples[idx - 1],
      b = samples[idx]
    const t = mix(ordered[idx-1],ordered[idx],(d - a.length) / (b.length - a.length || 1))
    const { inner, outer, amount, low } = path(t)
    // A skewed lot boundary must not rotate the curb cross section.
    // Only the profile normal is averaged. Keep the toe on every original
    // vertex, including the breaks in direction on a polygonal return.
    const step = options.knots?.length ? Math.min(.1,2*k.width/total) : .0001
    const before = path(t - step).inner
    const after = path(t + step).inner
    let [dx,dz] = options.tangent?.(t) ?? [after[0]-before[0],after[1]-before[1]]
    if(options.knots?.length&&options.tangent){
      const dir=options.tangent(d<total/2?0:1)
      const weight=clamp(1-Math.min(d,total-d)/(2*k.width))
      if(dir&&weight){
        const scale=Math.hypot(dx,dz)*(dx*dir[0]+dz*dir[1]<0?-1:1)
        dx=mix(dx,dir[0]*scale,weight)
        dz=mix(dz,dir[1]*scale,weight)
      }
    }
    const cross = dx * (outer[1] - inner[1]) - dz * (outer[0] - inner[0])
    const len = Math.hypot(dx, dz)
    const scale = Math.sign(cross) / (len || 1)
    return { t, inner, outer, amount, low, nx: dz * scale, nz: -dx * scale, span: Math.abs(cross) / (len || 1) }
  }
  const damage = simple ? () => 0 : curbDetails(k, segment, total, stations, (d, random, behind, scale) => {
    const { inner, amount, low, nx, nz, span } = crossSection(d)
    if (!layers.grass || span < k.width + 0.1) return
    if (amount > 0.55 || holes.some((o) => d + start >= o.start - 0.22 && d + start <= o.end + 0.22)) return
    if (behind) {
      const offset = k.width + 0.007
      const root = [inner[0] - nx * offset, inner[1] - nz * offset, mix(k.walk, low, amount)]
      tuft(layers.grass, root, [-nx, -nz], random, k, scale)
    } else {
      tuft(layers.grass, inner, [nx, nz], random, k, scale)
    }
  })
  function section(d) {
    const { t, inner, outer, amount, low, nx, nz, span } = crossSection(d)
    options.parameters?.push(t)
    // At an unkerbed side street the walk and block must end together.
    const taper = options.taper ? clamp(span / (2 * k.width)) : 1
    const block = k.width * taper
    const offset = (x) => [inner[0] - nx * x, inner[1] - nz * x]
    const back = offset(block)
    const width = options.run?.(d) ?? distance(back, outer)
    const inset = simple ? 0 :
      Math.max(0, 1 - Math.abs((d % k.length) - (k.length - k.joint * 0.5)) / (k.joint * 0.5)) * 0.0035
    const chip = Math.min(damage(d), (mix(k.height,low,amount)-inset)*taper*.32, block*.24)
    const rim=curbProfile(k,amount,low,taper,inset,chip,offset)
    const top = [rim.at(-1)]
    for (const f of (options.compact ? [0.2,1] : [0.035, 0.2, 0.48, 0.75, 1])) {
      const run = width * f
      // The retained strip and the unkerbed side of a surveyed pavement
      // share one crossfall datum. Keep the existing curb ramp at the toe.
      const target = k.walk + mix(run, Math.min(1, f / .2), options.sharedGrade?.(t)??0) * 0.012
      top.push(xyz(interpolate(back, outer, f), mix(target, mix(low, target, clamp(run / 2.3)), amount) * taper))
    }
    return { rim:options.compact?[rim[0],rim[2],rim[4],rim[6],rim[7]]:rim, top, chip }
  }
  let prev = null,
    lastD = 0
  for (const d of stations.sort((a, b) => a - b)) {
    if (prev && d - lastD < 0.00001) continue
    const row = section(d)
    if (options.outline) options.outline.push([row.rim[0][0], row.rim[0][2]])
    if (prev) {
      if (center) layers.road.triangle(center, prev.rim[0], row.rim[0])
      const rimSegments = row.rim.length - 1
      const joint = !simple && ((d + lastD) / 2) % k.length > k.length - k.joint
      for (let j = 0; j < rimSegments; j++) {
        const shade = 0.86 + 0.1 * Math.cos(Math.floor(d / k.length) * 42)
        const fracture = j >= 2 && j <= 4 ? Math.min(0.48, 9 * (prev.chip + row.chip)) : 0
        layers[joint ? 'joint' : 'concrete'].quad(
          prev.rim[j],
          prev.rim[j + 1],
          row.rim[j + 1],
          row.rim[j],
          shade * (j < 2 ? 0.75 : 1) * (1 - fracture),
        )
      }
      for (let j = 0; j < row.top.length - 1; j++) {
        layers.walk.quad(
          prev.top[j],
          prev.top[j + 1],
          row.top[j + 1],
          row.top[j],
          (j === 0 ? 0.74 : 0.96) + 0.045 * Math.cos(d * 0.7),
        )
      }
      wall(layers.slab, prev.top.at(-1), row.top.at(-1))
    }
    if (!center && ((endCap && d === total) || (options.startCap && d === 0))) {
      for (let j = 1; j < row.top.length; j++) wall(layers.slab, row.top[j - 1], row.top[j])
      const bottom = [row.rim[0][0], -0.18, row.rim[0][2]]
      const rear = [row.rim.at(-1)[0], -0.18, row.rim.at(-1)[2]]
      for (let j = 1; j < row.rim.length; j++)
        layers.concrete.triangle(bottom, row.rim[j - 1], row.rim[j], 0.85)
      layers.concrete.triangle(bottom, row.rim.at(-1), rear, 0.85)
      wall(layers.slab, bottom, rear)
    }
    prev = row
    lastD = d
  }
}
function wall(layer, a, b) {
  layer.quad(a, b, [b[0], base, b[2]], [a[0], base, a[2]])
}

// Keep the detailed intersection (including clipped paint and drain holes)
// in its surveyed frame. Bend the already clipped approach vertices together.
import {surveyProfile,crownWeight} from './src/generators/frontage.js'
export function armAxis(data,i,fitted=data.connections?.arms.has(i)) {
  const arm=data.arms[i]
  const axis=approach(data.vectors.arms[i],point(i,arm.center,arm.end),point(i,0,1),
    {tolerance:1.1,registrationTolerance:1.5,joinLength:50})
  if(!data.boundaries||arm.edit?.points||arm.edit?.width||arm.edit?.left!=null||arm.edit?.right!=null) return axis
  // Translate the full surveyed section together, preserving the curb
  // profile and the intermediate vertices used by the shared junction port.
  const offsets=Array(Math.ceil(axis.length)+1)
  for(let s=0;s<=Math.ceil(axis.length);s++){
    const f=axis.frame(s)
    const a=data.boundaries(f,-1,arm.center-arm.back[0])
    const b=data.boundaries(f,1,arm.back[1]-arm.center)
    const width=arm.edges[1]-arm.edges[0]
    if(a&&b&&a.inner!==a.outer&&b.inner!==b.outer &&
       Math.abs(a.inner.d+b.inner.d-width)<1.5)
      offsets[s]=(b.inner.d-a.inner.d-arm.edges[0]-arm.edges[1])/2+arm.center
  }
  // A connected arm stops short of the opening. Hold its last observed
  // lateral registration up to the common cut instead of bending back.
  const last=offsets.findLastIndex(Number.isFinite)
  if(last>=0 && offsets.length-last<=12) offsets.fill(offsets[last],last+1)
  const shifts=Array.from({length:Math.ceil(axis.length)+1},(_,i)=>{
    if(offsets[i]==null) return 0
    let fade=Math.min(1,i/14)
    for(let k=1;k<=10;k++){
      if((i>=k && offsets[i-k]==null)||(i+k<offsets.length && offsets[i+k]==null)){
        fade=Math.min(fade,(k-1)/10)
        break
      }
    }
    return offsets[i]*fade
  })
  const bounds=[...arm.edges,...arm.back].map(u=>u-arm.center)
  const adjust=!fitted&&surveyProfile(data.frontages,s=>{
    const f=axis.frame(s)
    return {frame:f,points:bounds.map(u=>f.offset(u))}
  },data.extension?.meters??0)
  function frame(s){
    const f=axis.frame(s), i=Math.floor(s)
    const shift=mix(shifts[i]??0,shifts[i+1]??0,s-i)
    const p=f.offset(shift)
    const translated={...f,p,offset:u=>f.offset(u+shift)}
    if(!fitted){
      if(!adjust)return translated
      const base=bounds.map(u=>f.offset(u))
      // Keep the original terminal section and its end walls together.
      const weight=T.MathUtils.smoothstep((data.extension?.meters??0)-s,0,12)
      const measured=adjust(s,base).map((p,k)=>p.map((x,j)=>mix(base[k][j],x,weight)))
      const targets=measured.map(([x,z])=>(z-f.p[1])*f.tangent[0]-(x-f.p[0])*f.tangent[1])
      const offset=u=>{
        const j=u<bounds[0]?2:u>bounds[1]?1:0
        const end=j===2?0:j===1?3:1
        const t=(u-bounds[j])/(bounds[end]-bounds[j])
        return f.offset(mix(targets[j],targets[end],t))
      }
      return {...f,p:offset(0),offset}
    }
    const hits=[-1,1].map((side,j)=>data.boundaries(translated,side,Math.abs(arm.back[j]-arm.center)))
    if(hits.some(h=>!h||h.inner===h.outer)) return translated
    const width=data.curb.width
    const half=data.markings.centerWidth/2
    const controls=[arm.back[0],arm.edges[0]-width,arm.edges[0],arm.center-half,arm.center+half,arm.edges[1],arm.edges[1]+width,arm.back[1]].map(x=>x-arm.center)
    const l=-hits[0].inner.d,r=hits[1].inner.d
    const target=[-hits[0].outer.d,l-width,l,(l+r)/2-half,(l+r)/2+half,r,r+width,hits[1].outer.d]
    const weight=clamp(s/2)
    const offset=u=>{
      let j=0
      while(j<controls.length-2&&u>controls[j+1]) j++
      const t=(u-controls[j])/(controls[j+1]-controls[j])
      return translated.offset(mix(u,mix(target[j],target[j+1],t),weight))
    }
    return {...f,p:offset(0),offset}
  }
  // Keep the curb registration untouched. Fit the paint independently
  // to ordinary sections up to the actual cut, preserving the surveyed
  // intersection centre at s=0. Both ends use the same paint frame.
  function paintReference(length){
    const rows=[]
    for(let s=1;s<length;s++){
      const f=axis.frame(s),l=data.boundaries(f,-1,arm.center-arm.back[0])?.inner
      const r=data.boundaries(f,1,arm.back[1]-arm.center)?.inner
      if(!l||!r||l.parallel<.97||r.parallel<.97||arm.centerExclusions?.some(([a,b])=>s>=a&&s<=b))continue
      rows.push({p:f.offset((r.d-l.d)/2),width:r.d+l.d,s,n:[-f.tangent[1],f.tangent[0]]})
    }
    const curve=laneCurve(ordinarySections(rows))
    if(!curve)return
    return s=>{
      const f=axis.frame(s),lane=curve(s,f),weight=T.MathUtils.smoothstep(s,0,Math.min(length,16))
      const offset=u=>f.offset(u).map((v,j)=>mix(v,lane.offset(u)[j],weight))
      return {p:offset(0),t:lane.t,offset}
    }
  }
  return {...axis,frame,paintReference}
}
function fitArms(data,layers) {
  for(let i=1;i<4;i++) {
    const arm=data.arms[i], axis=armAxis(data,i)
    const u=point(i,1,0), v=point(i,0,1)
    const port=data.connections?.arms.get(i)
    const grade=port?()=>1:crownWeight(data.frontages,axis,Math.max(...arm.edges.map(x=>Math.abs(x-arm.center))),data.extension?.meters??0)
    const paint=port?.paintReference??axis.paintReference?.(data.extension?.meters??0)
    const cache=new Map(),paintCache=new Map()
    for(const layer of [layers.road,layers.line,layers.centerLine,layers.walk,layers.concrete,layers.slab,layers.joint]) {
      const p=layer.positions
      for(let k=0;k<p.length;k+=3) {
        const s=p[k]*v[0]+p[k+2]*v[1]-arm.end
        if(s<=0) continue
        if(layer===layers.road||layer===layers.line||layer===layers.centerLine){
          const lift=layer===layers.road?0:.0006
          p[k+1]=lift+(p[k+1]-lift)*grade(s)
        }
        const isPaint=paint&&layer===layers.centerLine
        const frames=isPaint?paintCache:cache
        if(!frames.has(s))frames.set(s,isPaint?paint(s):axis.frame(s))
        const [x,z]=frames.get(s).offset(p[k]*u[0]+p[k+2]*u[1]-arm.center)
        // Preserve Layer.triangle's horizontal and vertical UV projections
        // when the fitted approach rotates the kerb and joint faces as well.
        const uv=2*k/3
        if(layer.uv[uv+1]===-p[k+2]/4) {
          layer.uv[uv]=x/4
          layer.uv[uv+1]=-z/4
        } else {
          layer.uv[uv]=(layer.uv[uv]===p[k]/4?x:z)/4
        }
        p[k]=x
        p[k+2]=z
      }
    }
  }
}

export function build(data, mats, poleBases = []) {
  const steps = buildSteps(data, mats, poleBases)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}

export function* buildSteps(data, mats, poleBases = []) {
  if(data.connections?.sections){
    const {arms,corners}=data.connections.sections
    data={...data,connections:data.connections,arms,corners}
  }
  const layers = Object.fromEntries(Object.keys(mats).map((name) => [name, new Layer()]))
  const { road, slab } = layers
  const extension = data.extension?.meters ?? 0
  const peak = 0.018 + 4.5 * data.slope
  const center = [0, peak, 0]
  for (const [i, arm] of data.arms.entries()) {
    const k=arm.edit?{...data.curb,width:arm.edit.curbWidth??data.curb.width,height:arm.edit.curbHeight??data.curb.height}:data.curb
    const measuredNorth = i === 0 && data.northExtension
    const connection = data.connections?.arms.get(i)
    if (connection) connection.face = []
    const extra = measuredNorth ? 0 : connection?.length ?? extension
    const next = data.arms[(i + 1) % 4],
      corner = data.corners[i],
      prior = data.corners[(i + 3) % 4]
    const at = (u, d) => point(i, u, d)
    const [l, r] = arm.edges,
      mid = (l + r) / 2
    const height = (x) => data.slope * x + 0.018 * Math.min(1, x / 1.2)
    for (const side of [-1, 1]) {
      const j = side < 0 ? 0 : 1
      const edge = arm.edges[j],
        reach = Math.abs(mid - edge)
      const outerStart = side < 0 ? prior.cut[1] : corner.cut[0]
      const holes = openings(data, i, side)
      const end = arm.end + extra
      const pos = (x, d, y = 0) => {
        const fade = connection ? T.MathUtils.smoothstep(end - d, 0, 12) : 1
        return xyz(at(edge - side * x, d), height(x) * fade + y)
      }
      const regular = Array.from({length:Math.max(0,Math.ceil(extra/2)-1)},(_,n)=>arm.end+2*(n+1))
      const ds = [...new Set([arm.start, arm.end, end, ...regular, ...holes.flatMap((o) => [o.start, o.end])])].sort((a, b) => a - b)
      const xs = [
        ...new Set([0, 0.06, 0.28, 0.63, 1.2, reach, ...holes.flatMap((o) => [o.min, o.max])]),
      ].sort((a, b) => a - b)
      // Preserve even the intermediate gutter vertices on the new junction.
      if (connection) {
        const points = xs.slice(1, side > 0 ? undefined : -1).map(x => connection.at(edge - side*x))
        if (side > 0) connection.face.unshift(...points)
        else connection.face.push(...points.reverse())
      }
      for (let col = 1; col < xs.length; col++) {
        const x0 = xs[col - 1],
          x1 = xs[col]
        road.triangle(center, pos(x0, arm.start), pos(x1, arm.start))
        if (!measuredNorth && !connection) wall(slab, pos(x0, end), pos(x1, end))
        for (let n = 1; n < ds.length; n++) {
          const a = ds[n - 1],
            b = ds[n]
          if (holes.some((o) => x0 >= o.min && x1 <= o.max && a >= o.start && b <= o.end)) continue
          road.quad(pos(x0, a), pos(x1, a), pos(x1, b), pos(x0, b), x1 <= 0.28 ? 0.68 : x1 <= 0.63 ? 0.85 : 1)
        }
      }
      for (const hole of holes) drain(layers, data.drains, hole, pos)
      sidewalk(
        (t) => {
          const d = mix(arm.start, arm.end, t)
          return {
            inner: at(edge, d),
            outer: at(arm.back[j], mix(outerStart, arm.end, t)),
            ...ramp(arm, side, d, k),
          }
        },
        layers,
        k,
        i * 3 + j,
        null,
        holes,
        arm.start,
        { endCap: !measuredNorth && extra === 0 },
      )
      if (extra > 0) {
        sidewalk(
          (t) => {
            const d = mix(arm.end, end, t)
            return { inner: at(edge, d), outer: at(arm.back[j], d), ...ramp(arm, side, d, k) }
          },
          layers, k, i * 3 + j, null, [], arm.end, {
            simple:true,spacing:2,endCap:!connection,
            // Use the registered width for the existing 1.2% sidewalk crossfall.
            run:connection&&((s)=>{
              const f=connection.axis.frame(s)
              return distance(f.offset(edge-arm.center),f.offset(arm.back[j]-arm.center))-k.width
            }),
          },
        )
      }
    }
    const [h0, h1] = corner.handles
    const [a, b] = corner.cut
    const other = -next.edges[0]
    const curve = (t) => {
      const q = 1 - t
      const u = r + (next.start - r) * t * t * (3 - 2 * t) - 3 * h1 * q * t * t
      const d = arm.start + (other - arm.start) * t * t * (3 - 2 * t) - 3 * h0 * q * q * t
      const cut = interpolate([arm.back[1], a], [b, -next.back[0]], t)
      const first = ramp(arm, 1, d, k),
        second = ramp(next, -1, u, k)
      const drop = first.amount > second.amount ? first : second
      return { inner: at(u, d), outer: at(...cut), ...drop }
    }
    sidewalk(curve, layers, k, i * 3 + 2, center)
    yield arm.name + '側の道路・歩道'
  }
  layers.centerLine=new Layer()
  paintRoad(road, layers.line, layers.centerLine, data)
  if((extension>0 || data.connections?.arms.size) && data.vectors?.arms) fitArms(data,layers)
  yield '道路標示'
  const group = new T.Group()
  for (const [name, layer] of Object.entries(layers)) {
    if (name === 'grass' || name === 'centerLine') continue
    if (layer.positions.length) group.add(layer.mesh(name, mats[name]))
    yield '頂点・法線の生成'
  }
  if(layers.centerLine.positions.length) group.add(layers.centerLine.mesh('center-line',mats.line))
  group.userData.coverFootprints=data.covers??[]
  addManholes(layers.cover, group.getObjectByName('road'), data.covers)
  if (layers.cover.positions.length) group.add(layers.cover.mesh('cover', mats.cover))
  poleGrass(layers.grass, group.getObjectByName('walk'), poleBases, data.curb)
  if (layers.grass.positions.length) group.add(layers.grass.mesh('grass', mats.grass))
  yield '縁石と柱の根元の草'
  if (data.northExtension) {
    addNorthExtension(group, data, mats, Layer, sidewalk, wall)
    yield 'ひまわり通・茨戸福移通'
  }
  if (data.eastArterial) {
    addEastArterial(group, data, mats, Layer, sidewalk, wall)
    yield '茨戸福移通・あいの里循環通'
  }
  if (data.westArterial) {
    addWestArterial(group, data, mats, Layer, sidewalk, wall)
    yield '茨戸福移通・国道231号'
  }
  return group
}
