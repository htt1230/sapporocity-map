import * as T from '../three.module.min.js'

// Static ground, in world metres. Keep a range of nearby triangles rather
// than a second copy of every road vertex or a quantized height map.
const cell = v => Math.floor(v / 2)
const stride = 3 * 16

export function walkSurface(root, base) {
  const cells = new Map(), special = [], wide = []
  const translation = new T.Matrix4()
  const caster = new T.Raycaster()
  const {ray} = caster
  ray.direction.set(0,-1,0)
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), hit = new T.Vector3()
  const hits = []
  root.updateWorldMatrix(true, true)
  root.traverse(mesh => {
    if ((mesh.userData.rail && !['rail-apron','rail-rubber','rail-bed'].includes(mesh.name)) || !mesh.isMesh || !caster.layers.test(mesh.layers)) return
    const geometry = mesh.geometry
    // Meadow already has a dedicated vertical picker. Keep custom raycasts,
    // rotated/scaled meshes and instancing on their original Three.js path.
    const [dx,dy,dz] = mesh.matrixWorld.elements.slice(12,15)
    if (mesh.raycast !== T.Mesh.prototype.raycast || !mesh.matrixWorld.equals(translation.makeTranslation(dx,dy,dz)) ||
        Array.isArray(mesh.material) || geometry.morphAttributes.position) {
      special.push(mesh)
      return
    }
    const {position} = geometry.attributes
    const indices = geometry.index
    const {start, count} = geometry.drawRange
    const stop = Math.min(start + count, (indices || position).count)
    for (let first = start; first < stop; first += stride) {
      const end = Math.min(first + stride, stop)
      let left = Infinity, right = -Infinity, near = Infinity, far = -Infinity
      for (let i = first; i < end; i++) {
        const j = indices ? indices.getX(i) : i
        const x = position.getX(j)+dx, z = position.getZ(j)+dz
        left = Math.min(left,x)
        right = Math.max(right,x)
        near = Math.min(near,z)
        far = Math.max(far,z)
      }
      const range = {mesh,position,indices,first,end,left,right,near,far,dx,dy,dz}
      const x0 = cell(left), x1 = cell(right), z0 = cell(near), z1 = cell(far)
      // A long connection or seam can span distant blocks.
      if ((x1-x0+1)*(z1-z0+1)>64) {
        wide.push(range)
        continue
      }
      for (let ix=x0;ix<=x1;ix++) for (let iz=z0;iz<=z1;iz++) {
        const key = ix+','+iz
        if (!cells.has(key)) cells.set(key,[])
        cells.get(key).push(range)
      }
    }
  })

  let top, surface
  function test(ranges,x,z) {
    if (!ranges) return
    for (const r of ranges) {
      if (x<r.left || x>r.right || z<r.near || z>r.far) continue
      const {mesh,position,indices,first,end} = r
      ray.origin.set(x-r.dx,2-r.dy,z-r.dz)
      const side = mesh.material.side
      for (let i=first;i<end;i+=3) {
        a.fromBufferAttribute(position,indices ? indices.getX(i) : i)
        b.fromBufferAttribute(position,indices ? indices.getX(i+1) : i+1)
        c.fromBufferAttribute(position,indices ? indices.getX(i+2) : i+2)
        const p = side === T.BackSide ? ray.intersectTriangle(c,b,a,true,hit)
          : ray.intersectTriangle(a,b,c,side===T.FrontSide,hit)
        if (p && p.y+r.dy>top) {
          surface = mesh
          top = p.y+r.dy
        }
      }
    }
  }

  let lastX, lastZ, lastHeight
  return (x,z) => {
    if (x===lastX && z===lastZ) return lastHeight
    top = -Infinity
    surface = null
    test(cells.get(cell(x)+','+cell(z)),x,z)
    test(wide,x,z)
    ray.origin.set(x,2,z)
    hits.length = 0
    caster.intersectObjects(special,false,hits)
    if (hits.length && hits[0].point.y>top) {
      top = hits[0].point.y
      surface = hits[0].object
    }
    lastX = x
    lastZ = z
    // Match the original floor rule: bridge grating openings, allow sunken lots.
    lastHeight = !surface ? base : surface.name==='meadow' || surface.name.startsWith('yard-')
      ? top : Math.max(0,top)
    return lastHeight
  }
}
