import * as T from '../three.module.min.js'

// Layer emits non-indexed triangles in world metres. Share the vertex buffers
// and partition only their indices, so UVs and normals never change at a seam.
export function tileDetails(group, size = 64) {
  const grass = []
  for (const source of group.children.slice()) {
    const { geometry, name } = source
    if (!geometry || geometry.index || geometry.attributes.position.count < 30000) continue
    const vertices = geometry.attributes.position
    const tiles = new Map(), p = new T.Vector3()
    for (let i = 0; i < vertices.count; i += 3) {
      const key = Math.floor(vertices.getX(i)/size) + ',' + Math.floor(vertices.getZ(i)/size)
      if (!tiles.has(key)) tiles.set(key, { indices: [], box: new T.Box3() })
      const { indices, box } = tiles.get(key)
      indices.push(i, i+1, i+2)
      for (let j=i; j<i+3; j++) box.expandByPoint(p.fromBufferAttribute(vertices,j))
    }
    group.remove(source)
    for (const {indices, box} of tiles.values()) {
      const part = new T.BufferGeometry()
      for (const [k,a] of Object.entries(geometry.attributes)) part.setAttribute(k,a)
      part.setIndex(indices)
      part.boundingBox = box
      part.boundingSphere = box.getBoundingSphere(new T.Sphere())
      const mesh = source.clone()
      mesh.geometry = part
      if (name === 'grass') {
        mesh.raycast = source.raycast
        grass.push(mesh)
      }
      group.add(mesh)
    }
  }
  return camera => {
    for (const plant of grass) {
      plant.visible = plant.geometry.boundingBox.distanceToPoint(camera.position) < 75
        && (!camera.isOrthographicCamera || camera.top - camera.bottom < 100)
    }
  }
}
