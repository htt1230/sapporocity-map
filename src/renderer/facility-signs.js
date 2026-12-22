import * as T from '../../three.module.min.js'
import { arrowPath, box, faceMaterial, mesh, metal, rod, shared } from './facility-parts.js'

const white = '#f8f8ef'
const red = '#c81f23'
const blue = '#075092'
const dark = '#20201d'
const edge = metal(0xbfc6c7, 0.47, 0.7)
const round = shared('sign/disc', () => new T.CircleGeometry(1, 64))
const rectangular = shared('sign/rectangle', () => new T.PlaneGeometry(1, 1))
const triangle = shared('sign/triangle', () => new T.ShapeGeometry(new T.Shape([
  new T.Vector2(0, -0.454), new T.Vector2(0.525, 0.454), new T.Vector2(-0.525, 0.454),
])))
const triangleBack = shared('sign/triangle-back', () => {
  const shape = new T.Shape([
    new T.Vector2(0, -0.454), new T.Vector2(0.525, 0.454), new T.Vector2(-0.525, 0.454),
  ])
  return new T.ExtrudeGeometry(shape, { depth: 0.014, bevelEnabled: false })
})

const angle = { right: 0, straight: -Math.PI / 2, left: Math.PI }

function text(ctx, value, y, font, color, maxWidth = 198) {
  ctx.fillStyle = color
  ctx.font = font
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(value, ctx.canvas.width / 2, y, maxWidth)
}

function disk(ctx, radius, color) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(128, 128, radius, 0, 2 * Math.PI)
  ctx.fill()
}

function signFace(kind, item) {
  const directions = String(item.arrow ?? (item.oneWayVariant==='326-B'?'straight':kind==='oneway'?'left':'')).split(/[\s,+＋]+/).filter(value => Object.hasOwn(angle, value))
  const arrows = directions.length ? [...new Set(directions)] : ['straight']
  const speed = Number(item.speed)
  return faceMaterial(['sign', kind, speed, arrows.join(',')].join('/'), (ctx) => {
    if (kind === 'oneway') {
      ctx.fillStyle = blue
      ctx.fillRect(0, 0, 256, 256)
      ctx.strokeStyle = white
      ctx.lineWidth = 5
      ctx.strokeRect(7, 11, 242, 234)
      arrowPath(ctx, 128, 128, 198, 112, angle[arrows[0]], white)
      return
    }
    if (kind === 'stop') {
      ctx.fillStyle = red
      ctx.fillRect(0, 0, 256, 256)
      ctx.beginPath()
      ctx.moveTo(17, 10)
      ctx.lineTo(239, 10)
      ctx.lineTo(128, 233)
      ctx.closePath()
      ctx.strokeStyle = white
      ctx.lineWidth = 5
      ctx.stroke()
      text(ctx, '止まれ', 84, 'bold 48px sans-serif', white, 161)
      text(ctx, 'STOP', 134, 'bold 35px sans-serif', white, 116)
      return
    }
    if (kind === 'noentry') {
      disk(ctx, 128, red)
      ctx.fillStyle = white
      ctx.fillRect(37, 106, 182, 44)
      return
    }
    if (kind === 'direction') {
      disk(ctx, 128, blue)
      disk(ctx, 124, white)
      disk(ctx, 119, blue)
      if (arrows.length === 1) {
        arrowPath(ctx, 128, 128, 168, 79, angle[arrows[0]], white)
        return
      }
      ctx.strokeStyle = white
      ctx.lineWidth = 21
      ctx.beginPath()
      ctx.moveTo(128, 207)
      ctx.lineTo(128, 138)
      ctx.stroke()
      for (const direction of arrows) {
        if (direction === 'straight') arrowPath(ctx, 128, 91, 102, 65, angle.straight, white)
        if (direction === 'left') arrowPath(ctx, 81, 138, 100, 65, angle.left, white)
        if (direction === 'right') arrowPath(ctx, 175, 138, 100, 65, angle.right, white)
      }
      return
    }
    if (kind === 'end') {
      disk(ctx, 128, blue)
      disk(ctx, 111, white)
      ctx.strokeStyle = blue
      ctx.lineWidth = 25
      ctx.beginPath()
      ctx.moveTo(48, 208)
      ctx.lineTo(208, 48)
      ctx.stroke()
      return
    }
    disk(ctx, 128, red)
    disk(ctx, 98, white)
    if (Number.isFinite(speed) && speed > 0) text(ctx, String(speed), 135, 'bold 116px sans-serif', blue, 177)
  })
}

function disc(group, mat, y, diameter) {
  rod(group, edge, [0, y, -0.015], [0, y, 0], diameter / 2, diameter / 2, 64)
  mesh(group, round, mat, 0, y, 0.001).scale.setScalar(diameter / 2)
}

function plate(group, code, item, topY, halfSign) {
  if (code === '507-C') {
    disc(group, signFace('end', item), topY + halfSign + 0.19, 0.30)
    return 0.34
  }
  const labels = {
    '505-B': ['ここから'],
    '505-C': ['区域', 'ここから'],
    '507-B': ['ここまで'],
    '507-D': ['区域', 'ここまで'],
    '506-2': ['区域内'],
  }
  const yHeight = { '505-A': 0.18, '506': 0.18, '507-A': 0.18 }
  const label = labels[code]
  const height = yHeight[code] ?? (label?.length === 2 ? 0.32 : label ? 0.22 : 0)
  if (!height) return 0
  const direction = code === '505-A' ? 'right' : 'left'
  const material = faceMaterial('plate/' + code, (ctx, width, pixels) => {
    ctx.fillStyle = white
    ctx.fillRect(0, 0, width, pixels)
    if (label) {
      if (label.length === 2) {
        text(ctx, label[0], pixels * 0.28, 'bold 43px sans-serif', dark)
        text(ctx, label[1], pixels * 0.72, 'bold 43px sans-serif', dark)
      } else {
        text(ctx, label[0], pixels * 0.52, 'bold 48px sans-serif', dark)
      }
      return
    }
    if (code === '506') {
      arrowPath(ctx, 89, pixels / 2, 102, pixels * 0.56, Math.PI, red)
      arrowPath(ctx, 167, pixels / 2, 102, pixels * 0.56, 0, red)
    } else {
      arrowPath(ctx, 128, pixels / 2, 186, pixels * 0.56, angle[direction], red)
    }
  }, 256, Math.round(height / 0.60 * 256))
  const center = topY - halfSign - 0.04 - height / 2
  box(group, edge, 0, center, -0.007, 0.60, height, 0.015)
  mesh(group, rectangular, material, 0, center, 0.001).scale.set(0.60, height, 1)
  if (code === '505-C' || code === '507-D') {
    box(group, metal(0xffdc33), 0, topY - 0.18, -0.025, 0.80, 1.10, 0.013)
  }
  return 0
}

export function roadSign(group, item, kind, height, scale) {
  const y = height / scale
  const upright = new T.Group()
  group.add(upright)
  upright.scale.setScalar(scale)
  upright.position.z = 0.05
  const material = signFace(kind, item)
  const vertical=kind==='oneway' && (item.arrow==='straight'||(!item.arrow&&item.oneWayVariant==='326-B'))
  const halfSign = kind === 'oneway' ? (vertical ? 0.30:.15) : kind === 'stop' ? 0.454 : 0.30
  if (kind === 'oneway') {
    const w=vertical ? 0.30:.60, h=vertical ? 0.60:.30
    box(upright, edge, 0, y, -0.007, w, h, 0.015)
    mesh(upright, rectangular, material, 0, y, 0.001).scale.set(w, h, 1)
  } else if (kind === 'stop') {
    mesh(upright, triangleBack, edge, 0, y, -0.014)
    const face = mesh(upright, triangle, material, 0, y, 0.001)
    face.geometry = shared('sign/stop-uv', () => {
      const geometry = triangle.clone()
      const positions = geometry.attributes.position
      const uv = geometry.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setXY(i, positions.getX(i) / 1.05 + 0.5, positions.getY(i) / 0.908 + 0.5)
      return geometry
    })
  } else {
    disc(upright, material, y, 0.60)
  }
  const code = String(item.plate ?? '').replace(/^10([567])/, '50$1').replace('の', '-')
  const above = plate(upright, code, item, y, halfSign)
  if (item.post !== false) rod(group, edge, [0, 0, 0], [0, height + (halfSign + above - 0.03) * scale, 0], 0.031 * scale)
}
