import * as T from '../../three.module.min.js'
import { addManholes } from '../../manhole.js'
import { tuft } from '../../curb-detail.js'
import { box, mesh, metal, rod, shared } from './facility-parts.js'
import { poleStemBuilder } from './pole-stem.js'

const galvanized = metal(0xa2a8aa, 0.49, 0.63)
const porcelain = metal(0x6d5548, 0.33, 0.05)
const wire = metal(0x252527, 0.75)
const dark = metal(0x282723)
const collar = metal(0x686864, 0.74, 0.28)
const poleStem = poleStemBuilder({ add: mesh, rod, steel: galvanized, band: collar })

const circuits = {
  high: { offsets: [-0.56, 0, 0.56], drop: 0.33, radius: 0.013, sag: 0.024 },
  low: { offsets: [-0.31, 0.31], drop: 1.27, radius: 0.011, sag: 0.027 },
  communications: { offsets: [0], drop: 2.35, radius: 0.019, sag: 0.026 },
}

export function utilityPole(group, item, kind, height, scale, groundHeight, mats, lighting) {
  const concrete = mats.concrete ? shared('pole/concrete/' + mats.concrete.uuid, () => {
    const material = mats.concrete.clone()
    material.vertexColors = false
    return material
  }) : metal(0xb1afa8, 0.9, 0)
  const foot = kind === 'steel' ? 0.137 : 0.183
  const material = kind === 'steel' ? galvanized : concrete
  if (height > 0) poleStem(group, height, foot * scale, foot * scale * 0.63, material)
  const contacts = {}
  for (const [id, circuit] of Object.entries(circuits)) {
    if (circuit.drop >= height) continue
    const y = height - circuit.drop
    const armLength = item.arm > 0 ? item.arm : 1.3
    const offsets = circuit.offsets.map(x => x * scale * armLength / 1.3)
    if (id === 'communications') {
      rod(group, collar, [0, y - 0.035, 0], [0, y + 0.035, 0], foot * scale * 0.84)
      box(group, galvanized, 0, y, 0.15 * scale, 0.08, 0.05, 0.16 * scale)
      contacts[id] = [new T.Vector3(0, y, 0.22 * scale)]
    } else {
      box(group, galvanized, 0, y - 0.14, 0, (id === 'high' ? 1 : 0.59) * armLength * scale, 0.065, 0.084)
      contacts[id] = offsets.map((x) => {
        rod(group, galvanized, [x, y - 0.14, 0], [x, y, 0], 0.012)
        for (let i = 1; i <= 3; i++) {
          rod(group, porcelain, [x, y - i * 0.031 - 0.013, 0], [x, y - i * 0.031, 0], 0.043, 0.035)
        }
        return new T.Vector3(x, y, 0)
      })
    }
  }
  if (item.transformer && height > 2) {
    const y = height - 1.60
    const x = -0.41 * scale
    const radius = 0.22 * scale
    box(group, galvanized, x * 0.5, y - 0.06, 0, 0.74 * scale, 0.064, 0.16)
    rod(group, galvanized, [x, y, 0], [x, y + 0.5 * scale, 0], radius)
    for (let step = 0; step < 10; step++) {
      const angle = step / 10 * Math.PI * 2
      const fin = box(group, galvanized, x + radius * Math.cos(angle), y + 0.24 * scale, radius * Math.sin(angle), 0.065, 0.41 * scale, 0.025)
      fin.rotation.y = -angle
    }
    for (const z of [-0.10, 0.10]) rod(group, porcelain, [x, y + 0.49 * scale, z], [x, y + 0.60 * scale, z], 0.033, 0.025)
  }
  if (item.stay && height > 1) {
    const anchor = new T.Vector3(2.7 * scale, 0, 0).applyMatrix4(group.matrix)
    const y = (groundHeight(anchor.x, anchor.z)?.point.y ?? group.position.y) - group.position.y
    rod(group, wire, [0, height * 0.77, 0], [2.7 * scale, y + 0.02, 0], 0.011)
    rod(group, metal(0xf1be16), [2.7 * scale, y, 0], [2.35 * scale, y + height * 0.1, 0], 0.024)
  }
  if (item.lamp && height > 2) {
    const lamp=new T.Group()
    lamp.rotation.y=item.lampYaw??0
    group.add(lamp)
    const y = height * 0.76
    const reach = 1.38 * scale
    rod(lamp, galvanized, [0, y, 0], [0, y + 0.18, reach * 0.60], 0.033)
    rod(lamp, galvanized, [0, y + 0.18, reach * 0.60], [0, y + 0.41, reach], 0.028)
    box(lamp, galvanized, 0, y + 0.39, reach + 0.08, 0.23, 0.07, 0.37)
    box(lamp, lighting?.diffuser ?? metal(0xf5edd9), 0, y + 0.35, reach + 0.13, 0.17, 0.018, 0.24)
    if(lighting){
      const light=new T.SpotLight(0xfff4de,0,22,1.05,.78,2)
      light.position.set(0,y+.32,reach+.13)
      light.target.position.set(0,0,reach+3)
      lamp.add(light,light.target)
      lighting.lights.push(light)
    }
  }
  return contacts
}

class Span extends T.Curve {
  constructor(a, b, sag) {
    super()
    this.a = a
    this.b = b
    this.sag = sag
  }

  getPoint(t, target = new T.Vector3()) {
    target.lerpVectors(this.a, this.b, t)
    const factor = (Math.cosh(2) - Math.cosh(4 * (t - 0.5))) / (Math.cosh(2) - 1)
    target.y -= this.sag * factor
    return target
  }
}

export function utilitySpan(group, a, b, id, scale) {
  const circuit = circuits[id]
  if (!a?.[id] || !b?.[id]) return
  const first = a[id]
  const last = b[id]
  const reverse = first[0].distanceToSquared(last[0]) + first.at(-1).distanceToSquared(last.at(-1)) >
    first[0].distanceToSquared(last.at(-1)) + first.at(-1).distanceToSquared(last[0])
  first.forEach((origin, index) => {
    const end = last[reverse ? last.length - 1 - index : index]
    const length = Math.hypot(end.x - origin.x, end.z - origin.z)
    if (length < 0.1) return
    const delta = end.clone().sub(origin)
    const sag = length * circuit.sag
    const geometry = new T.TubeGeometry(new Span(new T.Vector3(), delta, sag),
      Math.min(32, Math.max(8, Math.ceil(length / 1.8))), circuit.radius * scale, 5, false)
    mesh(group, geometry, wire, ...origin).castShadow = false
  })
}

class SurfaceDetail {
  positions = []
  colors = []
  uv = []

  triangle(a, b, c, tint) {
    const normal = new T.Triangle(...[a, b, c].map(p => new T.Vector3(...p))).getNormal(new T.Vector3())
    if (normal.y < 0) [a, c] = [c, a]
    for (const p of [a, b, c]) {
      this.positions.push(...p)
      this.colors.push(tint, tint, tint)
      this.uv.push(p[0] / 4, -p[2] / 4)
    }
  }

  quad(a, b, c, d, tint) {
    this.triangle(a, b, c, tint)
    this.triangle(a, c, d, tint)
  }

  geometry() {
    const geometry = new T.BufferGeometry()
    for (const [key, data, size] of [
      ['position', this.positions, 3], ['color', this.colors, 3], ['uv', this.uv, 2],
    ]) geometry.setAttribute(key, new T.Float32BufferAttribute(data, size))
    geometry.computeVertexNormals()
    return geometry
  }
}

export function surfaceFixture(group, model, mats) {
  if (model === 'round') {
    const geometry = shared('surface/round', () => {
      const layer = new SurfaceDetail()
      const plane = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2))
      addManholes(layer, plane, [[0, 0, 0.30]])
      plane.geometry.dispose()
      return layer.geometry()
    })
    const iron = mats.cover ?? shared('surface/cover', () =>
      new T.MeshStandardMaterial({ color: 0x5b5350, vertexColors: true, roughness: 0.82, metalness: 0.25 }))
    mesh(group, geometry, iron)
  } else if (model === 'square') {
    box(group, collar, 0, -0.004, 0, 0.53, 0.016, 0.53)
    box(group, dark, 0, 0.003, 0, 0.49, 0.006, 0.49)
    for (let row = -3; row <= 3; row++) {
      for (let col = -3; col <= 3; col++) {
        const ridge = box(group, collar, col * 0.062, 0.008, row * 0.062, 0.039, 0.003, 0.008)
        ridge.rotation.y = (row + col) % 2 ? -Math.PI / 4 : Math.PI / 4
      }
    }
  } else {
    const grate = mats.iron ?? metal(0x966f54, 0.79, 0.28)
    for (const x of [-0.219, 0.219]) box(group, grate, x, 0.002, 0, 0.022, 0.015, 0.31)
    for (const z of [-0.144, 0.144]) box(group, grate, 0, 0.002, z, 0.42, 0.015, 0.022)
    const slots = model === 'slotted-grate'
    const fine = model === 'fine-grate'
    if (slots) {
      for (let row = -4; row <= 4; row++)
        box(group, grate, 0, 0.004, row * 0.031, 0.42, 0.011, 0.019)
    } else {
      const count = fine ? 16 : 7
      const pitch = fine ? 0.012 : 0.026
      for (let i = -count; i <= count; i++)
        box(group, grate, i * pitch, 0.004, 0, fine ? 0.006 : 0.009, 0.011, 0.27)
    }
    if (!slots) for (const z of [-0.069, 0, 0.069]) box(group, grate, 0, 0.004, z, 0.42, 0.011, 0.007)
    box(group, dark, 0, -0.002, 0, 0.426, 0.006, 0.280)
  }
}

export function weeds(group, item, mats) {
  let seed = 2166136261
  for (const character of String(item.id ?? 'grass')) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619)
  const variation = (seed >>> 0) % 12
  const kind = Number(item.grassKind) || variation % 4
  const preset = 'grass/' + [kind, variation].join('/')
  const grass = mats.grass ?? shared('grass/mat', () => new T.MeshStandardMaterial({
    vertexColors: true, side: T.DoubleSide, roughness: 0.97,
  }))
  const lod = new T.LOD()
  group.add(lod)
  for (const [density, distance] of [[100, 0], [34, 22]]) {
    const geometry = shared(preset + '/' + density, () => {
      let state = variation + 2053
      const random = () => {
        state = (Math.imul(1664525, state) + 1013904223) >>> 0
        return state / 4294967296
      }
      const layer = new SurfaceDetail()
      tuft(layer, [0, 0, 0], [0, 1], random, { grassKind: kind, grassDensity: density })
      return layer.geometry()
    })
    const plant = new T.Mesh(geometry, grass)
    plant.receiveShadow = true
    lod.addLevel(plant, distance, 0.15)
  }
  lod.addLevel(new T.Group(), 75, 0.15)
}
