import * as T from '../../three.module.min.js'

export function poleStemBuilder({ add, rod, steel, band }) {
  const cylinders = new Map()
  return function poleStem(parent, height, base, tip, material) {
    const key = [tip, base, height].join('/')
    if (!cylinders.has(key)) cylinders.set(key, new T.CylinderGeometry(tip, base, height, 24))
    add(parent, cylinders.get(key), material, 0, height / 2, 0)
    rod(parent, band, [0, 0, 0], [0, Math.min(0.28, height), 0], base + 0.008)
    for (const y of [1.02, 1.95, height - 0.28]) {
      if (y <= 0.28 || y + 0.045 >= height) continue
      rod(parent, steel, [0, y, 0], [0, y + 0.045, 0], base + (tip - base) * y / height + 0.009)
    }
  }
}
