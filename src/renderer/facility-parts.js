import * as T from '../../three.module.min.js'

const cache = new Map()
const unitBox = new T.BoxGeometry(1, 1, 1)
const up = new T.Vector3(0, 1, 0)

export function shared(key, create) {
  if (!cache.has(key)) cache.set(key, create())
  return cache.get(key)
}

export function metal(color, roughness = 0.65, metalness = 0.3) {
  return shared('metal/' + [color, roughness, metalness], () =>
    new T.MeshStandardMaterial({ color, roughness, metalness }))
}

export function mesh(group, geometry, material, x = 0, y = 0, z = 0) {
  const object = new T.Mesh(geometry, material)
  object.position.set(x, y, z)
  object.castShadow = true
  object.receiveShadow = true
  group.add(object)
  return object
}

export function box(group, material, x, y, z, w, h, d) {
  const object = mesh(group, unitBox, material, x, y, z)
  object.scale.set(w, h, d)
  return object
}

export function rod(group, material, from, to, radius, tip = radius, segments = 12) {
  const start = new T.Vector3(...from)
  const delta = new T.Vector3(...to).sub(start)
  const length = delta.length()
  if (length < 1e-6) return
  const key = 'rod/' + [tip / radius, segments]
  const geometry = shared(key, () => new T.CylinderGeometry(tip / radius, 1, 1, segments))
  const midpoint = start.addScaledVector(delta, 0.5)
  const object = mesh(group, geometry, material, ...midpoint)
  object.scale.set(radius, length, radius)
  object.quaternion.setFromUnitVectors(up, delta.divideScalar(length))
  return object
}

export function arrowPath(ctx, x, y, length, height, angle, color) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(length * 0.5, 0)
  ctx.lineTo(length * 0.12, -height * 0.5)
  ctx.lineTo(length * 0.12, -height * 0.18)
  ctx.lineTo(-length * 0.5, -height * 0.18)
  ctx.lineTo(-length * 0.5, height * 0.18)
  ctx.lineTo(length * 0.12, height * 0.18)
  ctx.lineTo(length * 0.12, height * 0.5)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

export function faceMaterial(key, draw, width = 256, height = 256) {
  return shared('face/' + key, () => {
    // Canvas textures are only needed when rendering in a browser.
    if (typeof document === 'undefined') return metal(0xf4f5ef)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    draw(canvas.getContext('2d'), width, height)
    const map = new T.CanvasTexture(canvas)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 8
    return new T.MeshStandardMaterial({ map, roughness: 0.57, metalness: 0.05 })
  })
}
