import * as T from '../../three.module.min.js'
import { siteTerrain } from './site-terrain.js'
import { local } from '../geo.js'

// A clipped lot contains long, narrow fragments. Weight the normal of
// each incident face by area at shared vertices instead of giving a
// submillimetre sliver an independent lighting discontinuity.
function grassNormals(g){
  const pos=g.attributes.position,keys=new Map(),ids=new Uint32Array(pos.count)
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
  const sums=new Float32Array(pos.count*3)
  for(let i=0;i<pos.count;i+=3){
    a.fromBufferAttribute(pos,i)
    b.fromBufferAttribute(pos,i+1)
    c.fromBufferAttribute(pos,i+2)
    b.sub(a).cross(c.sub(a))
    for(let j=i;j<i+3;j++){
      const key=pos.getX(j)+','+pos.getZ(j)
      if(!keys.has(key))keys.set(key,j*3)
      const k=ids[j]=keys.get(key)
      sums[k]+=b.x;sums[k+1]+=b.y;sums[k+2]+=b.z
    }
  }
  const normals=new T.BufferAttribute(new Float32Array(sums.length),3)
  for(let i=0;i<ids.length;i++){
    a.fromArray(sums,ids[i]).normalize()
    normals.setXYZ(i,a.x,a.y,a.z)
  }
  g.setAttribute('normal',normals)
}

const cellSize = 4
const surfaceName = /(?:^|-)(?:road|walk|concrete|joint|slab|building|void|rail-bed)$/
const areaEpsilon = 1e-8
const materials = new WeakMap()

const cross = ([ax, az], [bx, bz], [x, z]) => (bx - ax) * (z - az) - (bz - az) * (x - ax)
const cell = value => Math.floor(value / cellSize)

function bounds(points) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
  for (const [x, z] of points) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, z)
    bottom = Math.max(bottom, z)
  }
  return [left, top, right, bottom]
}

const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

function noise(x, z, scale, seed) {
  const u = x / scale, v = z / scale
  const i = Math.floor(u), j = Math.floor(v)
  const smooth = t => t * t * (3 - 2 * t)
  const s = smooth(u - i), t = smooth(v - j)
  function sample(a, b) {
    let hash = Math.imul(a, 1597334677) ^ Math.imul(b, 3812015801) ^ seed
    hash = Math.imul(hash ^ (hash >>> 16), 1597334677)
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296
  }
  const lerp = T.MathUtils.lerp
  return lerp(lerp(sample(i, j), sample(i + 1, j), s),
    lerp(sample(i, j + 1), sample(i + 1, j + 1), s), t)
}

// Split a convex polygon at a directed line, preserving the shared edge.
function split(points, a, b, pad=0) {
  const offset=pad*Math.hypot(a[0]-b[0],a[1]-b[1])
  const inside = [], outside = []
  for (let i = 0; i < points.length; i++) {
    const p = points[i], q = points[(i + 1) % points.length]
    const u = cross(a, b, p)+offset, v = cross(a, b, q)+offset
    if (u >= 0) inside.push(p)
    if (u <= 0) outside.push(p)
    if (u * v < 0) {
      const t = u / (u - v)
      const point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
      inside.push(point)
      outside.push(point)
    }
  }
  return [inside, outside]
}

function polygon(points) {
  let size = 0
  for (let i = 1; i < points.length - 1; i++) size += cross(points[0], points[i], points[i + 1])
  return Math.abs(size) >= areaEpsilon ? { points, box: bounds(points) } : undefined
}

function subtract(remaining, fragment, { triangle, box }, pad=0) {
  let { points } = fragment
  if (!overlaps(fragment.box, box)) {
    remaining.push(fragment)
    return
  }
  // Reject a triangle wholly to one side before splitting, so unrelated edges
  // do not increase the number of fragments.
  for (let i = 0; i < 3; i++) {
    const a=triangle[i],b=triangle[(i+1)%3]
    const offset=pad*Math.hypot(a[0]-b[0],a[1]-b[1])
    if (points.every(p => cross(a,b,p) <= -offset)) {
      remaining.push(fragment)
      return
    }
  }
  for (let i = 0; i < 3 && points.length >= 3; i++) {
    const [inside, outside] = split(points, triangle[i], triangle[(i + 1) % 3],pad)
    const part = polygon(outside)
    if (part) remaining.push(part)
    points = inside
  }
  return polygon(points)
}

function indexRoadFootprints(group, extent) {
  const cells = new Map()
  const point = new T.Vector3()
  function insert(triangle){
    const size = cross(...triangle)
    if (Math.abs(size) < areaEpsilon) return
    if (size < 0) triangle.reverse()
    const box = bounds(triangle)
    if (!overlaps(box, extent)) return
    const footprint = { triangle, box }
    for (let x = cell(Math.max(box[0], extent[0])); x <= cell(Math.min(box[2], extent[2])); x++) {
      for (let z = cell(Math.max(box[1], extent[1])); z <= cell(Math.min(box[3], extent[3])); z++) {
        const key = x + ',' + z
        if (!cells.has(key)) cells.set(key, [])
        cells.get(key).push(footprint)
      }
    }
  }
  // Cover LOD and visibility must never expose meadow inside a utility opening.
  for(const [x,z,r,square,rotation=0] of group.userData.coverFootprints??[]){
    const count=square?4:32, radius=r/Math.cos(Math.PI/count)
    const at=i=>{
      const angle=(2*i+1)*Math.PI/count+rotation
      return [x+radius*Math.cos(angle),z+radius*Math.sin(angle)]
    }
    for(let i=0;i<count;i++)insert([[x,z],at(i),at(i+1)])
  }
  group.updateWorldMatrix(true, true)
  group.traverseVisible(mesh => {
    if (!mesh.isMesh || (mesh.userData.rail ? !['rail-bed','rail-apron','rail-rubber'].includes(mesh.name) : !surfaceName.test(mesh.name))) return
    const { geometry, matrixWorld } = mesh
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox.clone().applyMatrix4(matrixWorld)
    if (!overlaps([min.x, min.z, max.x, max.z], extent)) return
    const position = geometry.attributes.position, index = geometry.index
    const vertex = i => {
      point.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(matrixWorld)
      return [point.x, point.z]
    }
    const start = geometry.drawRange.start
    const end = Math.min(start + geometry.drawRange.count, index?.count ?? position.count)
    for (let i = start; i < end - 2; i += 3) {
      const triangle = [vertex(i), vertex(i + 1), vertex(i + 2)]
      insert(triangle)
    }
  })
  return cells
}

export function meadowMaterial(grass) {
  if (materials.has(grass)) return materials.get(grass)
  // A repeatable close-range grain fades through mipmaps. Broader patches
  // come from world-coordinate vertex colours rather than a repeated tile.
  const size = 128, bytes = new Uint8Array(size * size * 4)
  let seed = 8234
  for (let i = 0; i < bytes.length; i += 4) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    const tone = (seed >>> 24) / 255
    bytes.set([153 + 95 * tone, 161 + 91 * tone, 126 + 111 * tone, 255], i)
  }
  const map = new T.DataTexture(bytes, size, size)
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = map.needsUpdate = true
  const material = grass.clone()
  material.map = map
  materials.set(grass, material)
  return material
}

export function indexMeadowPicking(mesh, spans) {
  mesh.meadowSpans=spans
  const inverse = new T.Matrix4(), ray = new T.Ray(), point = new T.Vector3()
  const normal = new T.Vector3(0, 1, 0)
  const positions = mesh.geometry.attributes.position
  // Walking casts down several times per step. Check only the triangles in
  // the cell under the player, and keep Three's general raycast for orbiting.
  mesh.raycast = function (raycaster, hits) {
    ray.copy(raycaster.ray).applyMatrix4(inverse.copy(mesh.matrixWorld).invert())
    if (Math.abs(ray.direction.x) + Math.abs(ray.direction.z) > 1e-9 || ray.direction.y >= 0) {
      T.Mesh.prototype.raycast.call(mesh, raycaster, hits)
      return
    }
    const sample = [ray.origin.x, ray.origin.z]
    point.copy(ray.origin)
    const parts = spans.get(cell(point.x) + ',' + cell(point.z)) ?? []
    for (const [start, end] of parts) {
      for (let i = start; i < end; i += 3) {
        const a = [positions.getX(i), positions.getZ(i)]
        const b = [positions.getX(i + 1), positions.getZ(i + 1)]
        const c = [positions.getX(i + 2), positions.getZ(i + 2)]
        if (cross(a, b, sample) > 0 || cross(b, c, sample) > 0 || cross(c, a, sample) > 0) continue
        const weights=[cross(b,c,sample),cross(c,a,sample),cross(a,b,sample)]
        const sum=weights[0]+weights[1]+weights[2]
        if(Math.abs(sum)<1e-12)continue
        point.y=weights.reduce((v,k,j)=>v+k*positions.getY(i+j),0)/sum
        if(point.y>ray.origin.y)continue
        point.applyMatrix4(mesh.matrixWorld)
        const distance = raycaster.ray.origin.distanceTo(point)
        if (distance >= raycaster.near && distance <= raycaster.far)
          hits.push({ object: mesh, point: point.clone(), normal: normal.clone(), distance })
        return
      }
    }
  }
}

export function buildMeadow(area, mergedGround, mats, groundY = 0, buildings, field=siteTerrain(area,mergedGround,groundY)) {
  const group = new T.Group()
  group.name = 'District meadow'
  group.userData.generator='src/generators/meadow.js'
  const contour = area.boundary.map(p => new T.Vector2(...local(p)))
  const triangles = T.ShapeUtils.triangulateShape(contour, [])
  const ring = contour.map(p => p.toArray())
  if (!triangles.length) return group
  const extent=bounds(ring)
  const cells = indexRoadFootprints(mergedGround,extent)
  if(buildings){
    for(const [key,parts] of indexRoadFootprints(buildings,extent))
      cells.set(key,[...(cells.get(key)??[]),...parts])
  }
  group.userData.terrain=field
  // Clip property surfaces out of each ground polygon before triangulation.
  // Shared boundary vertices retain the same heights for all finishes.
  const layers=new Map(), lots=new Map()
  const materials=buildings?.userData.surfaces
  const sources=buildings?.userData.sites
  function layer(name,material,tint,scale){
    const data={name,material,tint,scale,positions:[],colors:[],uv:[],spans:new Map()}
    layers.set(name,data)
    return data
  }
  const grass=layer('meadow',meadowMaterial(mats.grass),null,2.4)
  if(sources)for(const [kind,material,color,scale] of [
    ['entry',materials.slab,0xd5cfc5,.58],['concrete',materials.base,0xcac6bf,2],
    ['parking',materials.paving,0x888580,2.7],['paving',materials.paving,0x938d85,2.7],
    ['gravel',materials.gravel,0xb5a997,1.65],['soil',materials.gravel,0x795538,1.5],
    ['garden',grass.material,0x58723c,1.8],['grass',grass.material,0x718c48,2.4]
  ]){
    const target=layer('yard-'+kind,material,new T.Color(color),scale)
    for(const face of sources[kind]??[]){
      const triangle=cross(...face)>0?face:[...face].reverse()
      const box=bounds(triangle)
      for(let x=cell(box[0]);x<=cell(box[2]);x++)for(let z=cell(box[1]);z<=cell(box[3]);z++){
        const key=x+','+z
        if(!lots.has(key))lots.set(key,[])
        lots.get(key).push({triangle,box,target})
      }
    }
  }
  const green = new T.Color(0x718c48), dry = new T.Color(0x9a9a5d), tint = new T.Color()

  // Make the cut polygons conforming. A cut on one side of a shared
  // edge also splits its neighbour, even between two different finishes.
  const fragments=[],nodes=new Map()
  const bin=v=>Math.floor(v*3)
  function collect(poly,target,key){
    fragments.push({poly,target,key})
    for(const p of poly){
      const k=bin(p[0])+','+bin(p[1])
      if(!nodes.has(k))nodes.set(k,new Map())
      nodes.get(k).set(p.map(v=>Math.round(v*1e5)).join(),p)
    }
  }
  function conform(points){
    const ring=[]
    for(let j=0;j<points.length;j++){
      const a=points[j],b=points[(j+1)%points.length]
      ring.push(a)
      const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)
      if(len<.002)continue
      const [l,t,r,u]=bounds([a,b]),cuts=[]
      for(let x=bin(l-.00002);x<=bin(r+.00002);x++)
        for(let z=bin(t-.00002);z<=bin(u+.00002);z++)
          for(const p of nodes.get(x+','+z)?.values()??[]){
            if(Math.abs(cross(a,b,p))>len*.00002)continue
            const s=((p[0]-a[0])*dx+(p[1]-a[1])*dz)/len
            if(s>.00002&&s<len-.00002)cuts.push([s,p])
          }
      for(const [,p] of cuts.sort((a,b)=>a[0]-b[0]))ring.push(p)
    }
    if(ring.length===points.length)return points
    const center=[0,1].map(i=>points.reduce((v,p)=>v+p[i],0)/points.length)
    return [center,...ring,ring[0]]
  }
  for (const indices of triangles) {
    const triangle = indices.map(i => ring[i])
    const [left, top, right, bottom] = bounds(triangle)
    for (let x = cell(left); x <= cell(right); x++) {
      for (let z = cell(top); z <= cell(bottom); z++) {
        const l = x * cellSize, t = z * cellSize, r = l + cellSize, b = t + cellSize
        const corners = [[l, t], [r, t], [r, b], [l, b]]
        let points = triangle
        for (let i = 0; i < 4 && points.length >= 3; i++)
          points = split(points, corners[i], corners[(i + 1) % 4])[0]
        const fragment = polygon(points)
        if (!fragment) continue
        let polygons = [fragment]
        const key = x + ',' + z
        // Reserve one Float32 unit for rounding on either face of a cut.
        // Without it, a sliver between two roads can expand across both.
        const pad=area.fgd?.surfaceVersion===1
          ? 2**(Math.floor(Math.log2(Math.max(1,...corners.flat().map(Math.abs))))-23) : 0
        for (const road of cells.get(key) ?? []) {
          const remaining = []
          for (const poly of polygons) subtract(remaining, poly, road,pad)
          polygons = remaining
          if (!polygons.length) break
        }
        const finished=[]
        for(const lot of lots.get(key)??[]){
          const rest=[]
          for(const poly of polygons){
            const cut=subtract(rest,poly,lot)
            if(cut)finished.push({...cut,target:lot.target})
          }
          polygons=rest
        }
        for (const { points: poly,target=grass } of [...finished,...polygons]) collect(poly,target,key)
      }
    }
  }
  // Float32 storage can round a clipped point back into the road.
  // Use the closest representable exterior coordinate, shared by all
  // neighbouring fragments. Never move an original road vertex.
  const converted=new WeakMap()
  function exterior(p){
    if(converted.has(p))return converted.get(p)
    const a=Math.fround(p[0]),b=Math.fround(p[1])
    if(a===p[0]&&b===p[1])return p
    const inside=([x,z])=>{
      for(const {triangle:t,box:r} of cells.get(cell(x)+','+cell(z))??[]){
        if(x<r[0]||z<r[1]||x>r[2]||z>r[3])continue
        if(cross(t[0],t[1],[x,z])>0&&cross(t[1],t[2],[x,z])>0&&cross(t[2],t[0],[x,z])>0)return true
      }
      return false
    }
    let out=[a,b]
    if(inside(out)){
      const step=x=>Math.pow(2,Math.floor(Math.log2(Math.abs(x)||1))-23)
      const dist=([x,z])=>Math.hypot(x-p[0],z-p[1])
      const options=[-1,0,1].flatMap(i=>[-1,0,1].map(j=>[Math.fround(a+i*step(a)),Math.fround(b+j*step(b))]))
      out=options.sort((x,y)=>dist(x)-dist(y)).find(q=>!inside(q))??out
    }
    converted.set(p,out)
    return out
  }
  for(const {poly:points,target,key} of fragments){
    const poly=area.fgd?.surfaceVersion===1?conform(points).map(exterior):conform(points)
    const {positions,colors,uv,scale,spans}=target
    const firstVertex=positions.length/3
    for (let i = 1; i < poly.length - 1; i++) {
      const a = poly[0], c = poly[i], d = poly[i + 1]
      const size = cross(a, c, d)
      if (Math.abs(size) < areaEpsilon) continue
      for (const [px, pz] of size < 0 ? [a, c, d] : [a, d, c]) {
        positions.push(px, field.at(px,pz), pz)
        uv.push(px / scale, pz / scale)
        if(target.tint){colors.push(...target.tint.toArray());continue}
        const patch = .62 * noise(px, pz, 24, 907) + .38 * noise(px, pz, 8, 8161)
        tint.copy(green).lerp(dry, patch)
          .multiplyScalar(.87 + .23 * noise(px, pz, 13, 7783))
        colors.push(tint.r, tint.g, tint.b)
      }
    }
    if (positions.length / 3 > firstVertex) {
      if (!spans.has(key)) spans.set(key, [])
      spans.get(key).push([firstVertex, positions.length / 3])
    }
  }

  for(const {positions,colors,uv,spans,name,material} of layers.values()){
    if(!positions.length)continue
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    if(name==='meadow')grassNormals(geometry)
    else geometry.computeVertexNormals()
    const mesh = new T.Mesh(geometry, material)
    mesh.name = name
    mesh.receiveShadow = true
    indexMeadowPicking(mesh, spans)
    group.add(mesh)
  }
  return group
}
