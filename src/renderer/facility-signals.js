import * as T from '../../three.module.min.js'
import { kyosan } from '../../kyosan.js'
import { box, mesh, metal, rod, shared } from './facility-parts.js'
import { signalSupportBuilder } from './signal-support.js'
import { poleStemBuilder } from './pole-stem.js'

const steel = metal(0x989c9d, 0.47, 0.64)
const band = metal(0x646a6b, 0.47, 0.64)
const black = metal(0x222425, 0.75, 0.05)
const buildArm = signalSupportBuilder({ add: mesh, box, rod, metal, steel, band })
const poleStem = poleStemBuilder({ add: mesh, rod, steel, band })

function canvasMap(draw) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  draw(canvas.getContext('2d'))
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

export function facilitySignals(mats, preview = false) {
  const lenses = []
  let legacyHead
  const pole = mats.concrete ? shared('signal/pole/' + mats.concrete.uuid, () => {
    const material = mats.concrete.clone()
    material.vertexColors = false
    material.color.set(0xb4b2ac)
    if (material.map) {
      material.map = material.map.clone()
      material.map.repeat.set(0.45, 4)
    }
    return material
  }) : metal(0xb4b2ac, 0.85, 0.05)
  function signal(group, item, model, height, scale) {
    const arm = item.arm ?? 0
    const mastZ = -(item.mountZ ?? (arm ? 0.246 : model.postDepth??0))
    group.userData.postZ=mastZ
    const walk = item.kind === 'pedestrian'
    const mast = new T.Group()
    mast.position.set(-arm, 0, mastZ)
    group.add(mast)
    if (!item.useLegacyPost && item.post !== false && height > 0) {
      const postHeight = Math.max(height + (walk ? 0.5 : 0.72), item.postHeight ?? 0)
      const foot = walk ? 0.116 : 0.175
      const tip = walk ? 0.082 : 0.112
      poleStem(mast, postHeight, foot * scale, tip * scale, pole)
    }
    if (!item.useLegacyArm && arm) {
      if (walk) {
        for (const dy of [-0.43, 0.43]) {
          const y = height + dy
          rod(mast, band, [0, y - 0.033, 0], [0, y + 0.033, 0], 0.103 * scale)
          rod(mast, steel, [0, y, 0], [arm, y, -mastZ - 0.085], 0.025 * scale)
          rod(mast, steel, [arm, y, -mastZ - 0.085], [arm, height + dy * 0.76, -mastZ - 0.085], 0.025 * scale)
        }
      } else {
        buildArm(mast, arm, model.locality, height)
      }
    }
    if (model.mountOnly) return
    if (model.object) {
      const head = model.object.clone(true)
      head.position.set(0, height, 0)
      head.scale.multiplyScalar(scale)
      group.add(head)
      return
    }
    const angle = T.MathUtils.degToRad(item.approach ?? item.rotation ?? 0)
    const axis = item.axis ?? Number(Math.abs(Math.sin(angle)) > Math.abs(Math.cos(angle)))
    legacyHead ??= kyosan({
      metal: (color, roughness, metalness) => metal(color, roughness, metalness).clone(),
      canvasMap, add: mesh, box, rod, steel, band, black, lenses,
    })
    legacyHead(group, 0, height, 0, 0, axis, walk, {
      orientation: item.orientation ?? model.orientation,
      hood: item.hood,
      arrow: item.arrow,
      optics: model.id,
      preview,
    }).scale.setScalar(scale)
  }
  return { signal, lenses }
}
