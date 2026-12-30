import * as T from '../../three.module.min.js'

// Artwork is exported from aokan-generator's drawing-sapporo-address-locality.
// Keep its text (including any Latin subtitle), margins and outlines intact.
export function localityAsset({label,svg}={}){
  if(!label)return null
  if(svg&&/^[a-z0-9_-]+\.svg$/i.test(svg))return svg
  const address=/^拓北 (\d+-\d+)$/.exec(label)
  return address?'takuhoku-'+address[1]+'.svg':null
}
const plateMaps=new Map()
export async function localityTexture(plate,loader){
  const filename=localityAsset(plate)
  if(!filename)return null
  // Previews rotate on demand. Share the same artwork for all their redraws.
  if(!loader){
    if(!plateMaps.has(filename))plateMaps.set(filename,
      localityTexture(plate,new T.TextureLoader()).catch(error=>{plateMaps.delete(filename);throw error}))
    return plateMaps.get(filename)
  }
  const map=await loader.loadAsync(new URL('../../assets/'+filename,import.meta.url).href)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=8
  return map
}

export function signalSupportBuilder({ add, box, rod, metal, steel, band }) {
  const vec = coordinates => new T.Vector3(...coordinates)
  const clampArc = new T.TorusGeometry(0.058, 0.006, 8, 24, Math.PI).rotateZ(-Math.PI / 2)
  return function signalSupport(mast, signedSpan, texture, height = 6.18) {
    const span = Math.abs(signedSpan)
    const tie = Math.min(2.34, Math.max(0.46, span - 0.12))
    const pipeScale = Math.sqrt(Math.max(1, span / 3))
    const arm = new T.Group()
    arm.position.y = height - 6.18
    arm.scale.x = Math.sign(signedSpan) || 1
    mast.add(arm)
    rod(arm, steel, [0, 6.31, 0], [span, 6.31, 0], 0.042 * pipeScale)
    for (const y of [5.45, 6.31]) rod(arm, band, [0, y - 0.06, 0], [0, y + 0.06, 0], 0.15)
    box(arm, band, 0.178, 5.45, 0, 0.13, 0.066, 0.085)

    if (span >= 0.65) {
      const path = new T.CurvePath()
      const start = vec([0.214, 5.45, 0])
      const elbow = vec([0.46, 5.71, 0])
      const end = vec([tie - 0.17, 6.025, 0])
      path.add(new T.CubicBezierCurve3(start, vec([0.214, 5.64, 0]), vec([0.31, 5.682, 0]), elbow))
      path.add(new T.LineCurve3(elbow, end))
      path.add(new T.QuadraticBezierCurve3(end, vec([tie - 0.09, 6.04, 0]), vec([tie, 6.04, 0])))
      path.add(new T.LineCurve3(vec([tie, 6.04, 0]), vec([span, 6.04, 0])))
      add(arm, new T.TubeGeometry(path, 80, 0.025 * pipeScale, 12, false), steel, 0, 0, 0)
    } else {
      rod(arm, steel, [0, 5.55, 0], [span, 6.10, 0], 0.025)
    }
    box(arm, band, tie, 6.168, 0, 0.055, 0.374, 0.068)
    for (const y of [6.04, 6.31]) rod(arm, steel, [tie, y, -0.05], [tie, y, 0.05], 0.013)

    if (!texture) return
    const sign = metal(0xffffff, 0.6, 0.05).clone()
    sign.map = texture
    // BoxGeometry orders the outward-facing sign faces +Z then -Z.
    box(arm, [steel, steel, steel, steel, sign, sign], 1.68, 6.29, 0.062, 1.2, 0.3, 0.008)
    for (const x of [1.22, 2.14]) {
      add(arm, clampArc, steel, x, 6.31, 0).rotation.y = Math.PI / 2
      for (const y of [6.252, 6.368]) {
        rod(arm, steel, [x, y, 0], [x, y, 0.058], 0.006)
        rod(arm, band, [x, y, 0.046], [x, y, 0.058], 0.012)
      }
    }
  }
}
