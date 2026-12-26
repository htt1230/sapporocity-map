import { kyosan } from './kyosan.js'
import { signalSupportBuilder } from './src/renderer/signal-support.js'
import { poleStemBuilder } from './src/renderer/pole-stem.js'
import * as T from './three.module.min.js'
import { northAlignment } from './north-extension.js'
import { arterialLayout } from './arterial.js'
import { junctionSignals, planVergePoles } from './barato-fukui-fixtures.js'
import { arterialSignals, arterialCrossings, himawariCrossings } from './barato-fukui-signal-plan.js'
import { stations, centralVehicleId, centralSpan, centralPedestrianMounts, northernVehicleId, signalFacing } from './src/legacy-signals.js'

function canvasMap(draw) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  draw(canvas.getContext('2d'))
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

export async function fixtures(scene, data, concrete, manager, beforeGeometry = () => {}, signalOverrides = new Map(), locatePole) {
  const loader = new T.TextureLoader(manager)
  // Exported by the road sign workshop using its Sapporo locality template.
  const filenames = stations.map(([, , label]) => 'takuhoku-' + label.split(' ')[1] + '.svg')
  filenames.push('wakkanai.svg')
  const textures = await Promise.all(filenames.map(async (filename) => {
    const map = await loader.loadAsync(
      new URL('./assets/' + filename, import.meta.url).href,
    ).catch(() => {
      throw new Error('看板を読み込めません: ' + filename)
    })
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 8
    return map
  }))
  await beforeGeometry()
  const root = new T.Group()
  const metal = (color, roughness = 0.47, metalness = 0.64) =>
    new T.MeshStandardMaterial({ color, roughness, metalness })
  const steel = metal(0x989c9d),
    band = metal(0x646a6b)
  const black = metal(0x222425, 0.75, 0.05),
    ceramic = metal(0xd6d4c8, 0.24, 0.05)
  const yellow = metal(0xedbe31, 0.6, 0.1)
  const pole = concrete.clone()
  pole.vertexColors = false
  pole.color.set(0xb4b2ac)
  pole.map = concrete.map.clone()
  pole.map.repeat.set(0.45, 4)
  const cube = new T.BoxGeometry()
  const cylinder = new T.CylinderGeometry(1, 1, 1, 16)
  const up = new T.Vector3(0, 1, 0)
  const vec = (a) => new T.Vector3(...a)
  function add(parent, geo, mat, x, y, z) {
    const mesh = new T.Mesh(geo, mat)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  function box(parent, mat, x, y, z, w, h, d) {
    const mesh = add(parent, cube, mat, x, y, z)
    mesh.scale.set(w, h, d)
    return mesh
  }
  function rod(parent, mat, a, b, r) {
    const delta = vec(b).sub(vec(a))
    const mesh = add(parent, cylinder, mat, ...vec(a).addScaledVector(delta, 0.5))
    mesh.scale.set(r, delta.length(), r)
    mesh.quaternion.setFromUnitVectors(up, delta.normalize())
    return mesh
  }
  const poleBases = []
  const poleStem = poleStemBuilder({ add, rod, steel, band })
  let utilityId=0
  function post(x, z, height, base, tip, mat, utility) {
    const adjusted=utility&&locatePole?.(x,z,base+.018,utility.toward,
      utility.id??'legacy-pole-'+(++utilityId),utility.roadId,utility.verge)
    x=adjusted?.x??x
    z=adjusted?.z??z
    if(!adjusted?.omit) poleBases.push({ x, z, radius: base + 0.008 })
    const group = new T.Group()
    root.add(group)
    group.position.set(x,adjusted?.y??0,z)
    group.userData.omitPole=adjusted?.omit??false
    poleStem(group, height, base, tip, mat)
    return group
  }

  const buttons = new T.Group()
  scene.add(buttons)
  const lenses = []
  const head = kyosan({ metal, canvasMap, box, rod, add, steel, band, black, lenses })
  const signalSupport = signalSupportBuilder({ add, box, rod, metal, steel, band })

  const pedPipes = new Map()
  stations.forEach(([x, z], i) => {
    const mast = post(x, z, 7.95, 0.175, 0.112, pole)
    mast.rotation.y = (-i * Math.PI) / 2
    // Optional, since push buttons cannot be identified in the panorama.
    const button = new T.Group()
    buttons.add(button)
    button.position.copy(mast.position)
    button.rotation.copy(mast.rotation)
    box(button, yellow, 0, 1.17, 0.21, 0.17, 0.29, 0.12)
    box(button, black, 0, 1.17, 0.272, 0.14, 0.22, 0.014)
    rod(button, ceramic, [0, 1.13, 0.275], [0, 1.13, 0.3], 0.049)
    box(button, yellow, 0, 1.23, 0.28, 0.075, 0.02, 0.006)
    const span = centralSpan(i)
    const vehicleOverride = signalOverrides.get(centralVehicleId(i))
    signalSupport(mast, !vehicleOverride || vehicleOverride.keepArm ? span : 2.34, textures[i])
    if (!vehicleOverride) head(mast, span, 6.18, 0.246, 0, i % 2)
    // Two photographed installations: either side of the mast, or both
    // heads on a common side with independent upper and lower supports.
    const { paired, mounts } = centralPedestrianMounts(i, data.signals.pedLayouts)
    pedestrianHeads(mast, mounts, paired)
    if (i === 2 || i === 3) {
      for (const y of [6.35, 6.61, 7.3]) {
        rod(mast, band, [0, y - 0.035, 0], [0, y + 0.035, 0], 0.154)
        for (const s of [-1, 1]) rod(mast, black, [0, y, 0], [0.22 * s, y, 0], 0.032)
      }
    }
  })

  function pedestrianHeads(mast, pedMounts, paired = false, clamp = 0.158) {
    const mounts = pedMounts.filter(mount => !signalOverrides.has(mount.id) || signalOverrides.get(mount.id).keepArm)
    if (!mounts.length) return
    const pedestrianHeight = 3.33
    for (const side of [-1, 1]) {
      const y = pedestrianHeight + side * 0.43
      rod(mast, band, [0, y - 0.033, 0], [0, y + 0.033, 0], clamp)
    }
    for (const mount of mounts) {
      const { x, z, angle, axis, id } = mount
      if (!signalOverrides.has(id)) head(mast, x, pedestrianHeight, z, angle, axis, true)
      const backX = x - Math.sin(angle) * 0.085
      const backZ = z - Math.cos(angle) * 0.085
      for (const side of [-1, 1]) {
        const y = pedestrianHeight + side * 0.43
        const mountY = pedestrianHeight + side * 0.326
        // The inner head of a side-by-side installation branches from the
        // longer arm, avoiding two overlapping tubes at the pole clamp.
        const start = paired && angle !== 0
          ? new T.Vector3(-0.39, y, 0.013)
          : new T.Vector3(Math.sign(backX) * (clamp - 0.008), y, 0)
        const bend = new T.Vector3(backX, y, backZ)
        const end = new T.Vector3(backX, mountY, backZ)
        const bendStart = bend.clone().lerp(start, 0.11)
        const bendEnd = bend.clone().lerp(end, 0.42)
        const pipe = new T.CurvePath()
        pipe.add(new T.LineCurve3(start, bendStart))
        pipe.add(new T.QuadraticBezierCurve3(bendStart, bend, bendEnd))
        pipe.add(new T.LineCurve3(bendEnd, end))
        const key = [paired, clamp, x, z, angle, side].join('/')
        if (!pedPipes.has(key)) pedPipes.set(key, new T.TubeGeometry(pipe, 24, 0.025, 8, false))
        add(mast, pedPipes.get(key), steel, 0, 0, 0)
        rod(mast, band, [backX, mountY - 0.022, backZ], [backX, mountY + 0.022, backZ], 0.039)
      }
    }
  }

  // Power runs along the west and north verges. The opposing lines carry communications.
  function distribution(x, z, angle, transformers, roadId, verge) {
    // Leave vertical clearance at the crossing between the two feeders.
    const rise = angle === 0 ? 0 : 0.78
    const base = post(x, z, 12.1 + rise, 0.205, 0.109, pole,
      {toward:[Math.cos(angle),-Math.sin(angle)],roadId,verge})
    base.rotation.y = angle
    const p = new T.Group()
    base.add(p)
    p.position.y = rise
    box(base, black, 0, 1.47, 0.19, 0.29, 0.62, 0.03)
    for (const u of [-0.1, 0, 0.1]) box(base, yellow, u, 1.47, 0.21, 0.048, 0.56, 0.012)
    for (const y of [11.66, 9.05, 6.78]) {
      const width = y > 10 ? 2.04 : 1.22
      box(p, steel, 0, y, 0, width, 0.1, 0.11)
      for (const s of [-1, 1]) rod(p, band, [0, y - 0.59, 0], [s * width * 0.42, y, 0], 0.022)
      const offsets = y > 10 ? [-0.89, -0.23, 0.89] : [-0.48, 0.48]
      for (const u of offsets) {
        rod(p, band, [u, y, 0], [u, y + 0.25, 0], 0.026)
        for (const h of [0.1, 0.16, 0.21]) rod(p, ceramic, [u, y + h, 0], [u, y + h + 0.035, 0], 0.065)
      }
    }
    for (const s of transformers) {
      const u = s * 0.51
      box(p, steel, u / 2, 9.52, 0, 1.03, 0.095, 0.28)
      rod(p, band, [u, 9.55, 0], [u, 10.39, 0], 0.26)
      for (const y of [9.57, 10.3, 10.4]) rod(p, steel, [u, y, 0], [u, y + 0.04, 0], 0.28)
      rod(p, ceramic, [u, 10.43, 0], [u, 10.62, 0], 0.05)
      rod(p, black, [u, 10.62, 0], [s * 0.89, 11.91, 0], 0.013)
    }
    return p
  }
  const nw = distribution(-5.58, -14.3, 0, [1], 'takuhoku-junction')
  const sw = distribution(-5.45, 14.55, 0, [-1, 1], 'takuhoku-junction')
  const west = distribution(-16.75, -5.21, -Math.PI / 2, [], 'takuhoku-junction')
  const east = distribution(17.5, -5.07, -Math.PI / 2, [1], 'takuhoku-junction')
  const ne = post(5.02, -16.6, 8.1, 0.155, 0.095, pole,{toward:[1,0],roadId:'takuhoku-junction'})
  const se = post(5.12, 17.15, 8.45, 0.15, 0.1, pole,{toward:[1,0],roadId:'takuhoku-junction'})
  const anchor = post(-17.4, 5.31, 8.3, 0.16, 0.1, pole,{toward:[1,0],roadId:'takuhoku-junction'})
  const stay = [1.83, 0.12, 0.2]
  rod(anchor, steel, [0, 7.91, 0], stay, 0.012)
  rod(anchor, yellow, [1.31, 2.33, 0.143], stay, 0.042)
  root.updateMatrixWorld()
  const cableEnd = black.clone()
  cableEnd.transparent = true
  cableEnd.depthWrite = false
  cableEnd.vertexColors = true
  function cable(a, b, sag, r, end = 0, batch) {
    const points = []
    // Symmetric catenary deflection relative to the inclined chord.
    const k = (4 * sag) / Math.hypot(b.x - a.x, b.z - a.z)
    for (let j = 0; j <= 32; j++) {
      const t = j / 32
      const p = a.clone().lerp(b, t)
      p.y -= (sag * (Math.cosh(k) - Math.cosh(k * (2 * t - 1)))) / (Math.cosh(k) - 1)
      points.push(p)
    }
    const curve = new T.CatmullRomCurve3(points)
    const tube = new T.TubeGeometry(curve, 32, r, 6, false)
    if (batch) {
      batch.push(tube)
      return
    }
    if (end) {
      const colors = []
      const uv = tube.attributes.uv
      for (let i = 0; i < uv.count; i++) {
        const distance = end < 0 ? uv.getX(i) : 1 - uv.getX(i)
        colors.push(1, 1, 1, T.MathUtils.smoothstep(distance, 0, 0.68))
      }
      tube.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
    }
    add(root, tube, end ? cableEnd : black, 0, 0, 0)
  }
  function addCableBatch(tubes) {
    const geometry = mergeCables(tubes)
    if (!geometry) return
    geometry.name = 'arterial-overhead-lines'
    add(root, geometry, black, 0, 0, 0)
  }
  const omitted=o=>o?.userData.omitPole || o?.parent?.userData.omitPole
  function run(a, b, alongX, u, y, sag, r) {
    if(omitted(a)||omitted(b)) return
    const points = [a, b].map((p) => p.localToWorld(new T.Vector3(u, y, 0)))
    const axis = alongX ? 'x' : 'z'
    const first = points[0].clone(),
      last = points[1].clone()
    first[axis] = -data.arms[alongX ? 3 : 0].end
    last[axis] = data.arms[alongX ? 1 : 2].end
    first.y -= 0.2
    last.y -= 0.18
    if (alongX || !data.northExtension) cable(first, points[0], 0.035, r, -1)
    cable(...points, sag, r)
    cable(points[1], last, 0.03, r, 1)
  }
  for (const [a, b, alongX] of [
    [nw, sw, false],
    [west, east, true],
  ]) {
    for (const u of [-0.89, -0.23, 0.89]) run(a, b, alongX, u, 11.91, alongX ? 0.74 : 0.46, 0.014)
    for (const u of [-0.48, 0.48]) {
      run(a, b, alongX, u, 9.3, alongX ? 0.65 : 0.44, 0.016)
      run(a, b, alongX, u, 7.03, alongX ? 0.56 : 0.38, 0.035)
    }
  }
  for (const y of [6.35, 6.61, 7.3]) {
    for (const p of [ne, se, anchor]) rod(p, band, [0, y - 0.04, 0], [0, y + 0.04, 0], 0.14)
    run(ne, se, false, 0, y, 0.58, y === 7.3 ? 0.015 : 0.032)
    if(!omitted(anchor)) cable(
      vec([-data.arms[3].end, y - 0.14, anchor.position.z]),
      anchor.localToWorld(vec([0,y,0])),
      0.03,
      0.017,
      -1,
    )
    if(!omitted(anchor)) cable(anchor.localToWorld(vec([0,y,0])), vec([-11.55, y, 5.27]), 0.11, 0.017)
    cable(vec([-11.55, y, 5.27]), vec([4.92, y, 13.15]), 0.36, 0.017)
  }

  if (data.northExtension) {
    const { section } = northAlignment(data)
    const layout = data.northExtension.utilities
    const feeders = layout.west.map(([d, inset, cans]) =>
      distribution(section(d)[0] - inset, -d, 0, cans,'himawari'))
    const telecom = layout.east.map(([d, inset]) => {
      const mast = post(section(d)[1] + inset, -d, 8.1, 0.155, 0.095, pole,{toward:[1,0],roadId:'himawari'})
      for (const y of [6.35, 6.61, 7.3]) rod(mast, band, [0,y-0.04,0], [0,y+0.04,0], 0.15)
      return mast
    })
    function span(a, b, u, y, radius, batch) {
      if(omitted(a)||omitted(b)) return
      const start = a.localToWorld(vec([u, y, 0]))
      const finish = b.localToWorld(vec([u, y, 0]))
      const length = start.distanceTo(finish)
      cable(start, finish, length * length * (radius > 0.02 ? 0.00048 : 0.00061), radius, 0, batch)
    }
    feeders.forEach((frame, i) => {
      const previous = feeders[i-1] ?? nw
      for (const u of [-0.89,-0.23,0.89]) span(previous, frame, u, 11.91, 0.014)
      for (const u of [-0.48,0.48]) {
        span(previous, frame, u, 9.3, 0.016)
        span(previous, frame, u, 7.03, 0.035)
      }
    })
    telecom.forEach((mast, i) => {
      for (const y of [6.35, 6.61, 7.3]) span(telecom[i-1] ?? ne, mast, 0, y, y === 7.3 ? 0.015 : 0.032)
    })
    for (const [left, right] of layout.crossings) {
      if(omitted(feeders[left])||omitted(telecom[right])) continue
      cable(feeders[left].localToWorld(vec([0.48,7.03,0])), telecom[right].localToWorld(vec([0,7.3,0])), 0.24, 0.019)
    }
    // The residential crossing has a separate east-west distribution span.
    const branchPole = distribution(section(184.7)[3] - 0.45, -184.7, -Math.PI / 2, [], 'himawari')
    const westTap = feeders[5]
    for (const u of [-0.89, -0.23, 0.89]) {
      if(!omitted(westTap)&&!omitted(branchPole)) cable(westTap.localToWorld(vec([u,11.91,0])), branchPole.localToWorld(vec([u,11.91,0])), 0.29, 0.014)
    }
    span(westTap, branchPole, 0, 7.03, 0.026)
    // Opposite verge of the arterial, with the high and low runs above the junction.
    const farWest = distribution(-16.2, -322.55, -Math.PI / 2, [], 'barato-fukui-t')
    const farEast = distribution(17.35, -322.45, -Math.PI / 2, [], 'barato-fukui-t')
    for (const u of [-0.89, -0.23, 0.89]) {
      span(farWest, farEast, u, 11.91, 0.014)
      if(!omitted(feeders.at(-1))&&!omitted(farWest)) cable(feeders.at(-1).localToWorld(vec([u,11.91,0])), farWest.localToWorld(vec([u,11.91,0])), 0.48, 0.014)
    }
    for (const u of [-0.48, 0.48]) {
      span(farWest, farEast, u, 9.3, 0.016)
      span(farWest, farEast, u, 7.03, 0.032)
    }
    const vehicleMasts = new Map()
    function vehicleSignal(plan, id) {
      const override = signalOverrides.get(id)
      if (override && !override.keepPost) return
      const { mast: [x, z], approach, yaw, span: armLength, phase, ground = 0 } = plan
      const mast = post(x, z, 7.5, 0.175, 0.112, pole)
      vehicleMasts.set(plan, mast)
      mast.rotation.y = yaw ?? signalFacing[approach]
      // Bare verges sit below the road datum. Keep the head height above pavement.
      if (ground < 0) rod(mast, pole, [0, ground, 0], [0, 0, 0], 0.175)
      if (!override || override.keepArm) signalSupport(mast, armLength)
      if (!override) head(mast, armLength, 6.18, 0.246, 0, phase)
    }
    function pedestrianPair({ ends, phase }) {
      for (const [i, plan] of ends.entries()) {
        const { mast: [x, z], ground = 0 } = plan
        const [u, v] = ends[1 - i].mast
        const shared = vehicleMasts.get(plan)
        const mast = shared ?? post(x, z, 4.1, 0.116, 0.082, pole)
        if (!shared && ground < 0) rod(mast, pole, [0, ground, 0], [0, 0, 0], 0.116)
        const mount = new T.Group()
        mast.add(mount)
        mount.rotation.y = Math.atan2(u - x, v - z) - mast.rotation.y
        pedestrianHeads(mount, [{ x: i ? -0.52 : 0.52, z: 0.13, angle: 0, axis: phase }],
          false, shared ? 0.158 : 0.103)
      }
    }
    junctionSignals.forEach((plan, i) => vehicleSignal(plan, northernVehicleId(i)))
    himawariCrossings.filter(plan => plan.confirmed).forEach(pedestrianPair)

    for (const side of ['west', 'east']) {
      const westward = side === 'west'
      if (!(westward ? data.westArterial : data.eastArterial)) continue
      const arterial = arterialLayout(data, westward)
      const vehicles = arterialSignals(arterial)
      vehicles.filter(plan => plan.confirmed).forEach(plan => vehicleSignal(plan))
      arterialCrossings(arterial, vehicles).filter(plan => plan.confirmed).forEach(pedestrianPair)
      const { axis, edges, sign } = arterial
      let previous = westward ? farWest : farEast
      let batch = []
      let chunk = 0
      for (const { s, inset, transformers, connect } of planVergePoles(arterial, side)) {
        const nextChunk = Math.floor(s / 160)
        if (nextChunk !== chunk) {
          addCableBatch(batch)
          batch = []
          chunk = nextChunk
        }
        const [dx, dz] = axis.frame(s).tangent
        const [x, z] = edges(s)[2]
        const mast = distribution(x - sign * dz * inset, z + sign * dx * inset,
          Math.atan2(-sign * dx, -sign * dz), transformers,'barato-fukui-'+side,
          {layout:arterial, side, station:s})
        if (connect) {
          for (const u of [-0.89, -0.23, 0.89]) span(previous, mast, u, 11.91, 0.014, batch)
          for (const u of [-0.48, 0.48]) {
            span(previous, mast, u, 9.3, 0.016, batch)
            span(previous, mast, u, 7.03, 0.023, batch)
          }
        }
        previous = mast
      }
      addCableBatch(batch)
    }
    for (const i of [0, 4, 8]) {
      const frame = feeders[i]
      const foot = [-0.47, 0.2, 2.65]
      rod(frame, steel, [0, 9, 0], foot, 0.013)
      rod(frame, yellow, [-0.353, 2.4, 1.9875], foot, 0.042)
    }
  }

  // Both distribution frames have local +X toward the carriageway.
  // Mount just below the communication arm, clear of its diagonal brace.
  const diffuser = new T.MeshStandardMaterial({
    color: 0xe0e3df, roughness: 0.28, emissive: 0xfff8e9, emissiveIntensity: 0,
  })
  const lights = []
  function streetLamp(frame, height, radius) {
    if(omitted(frame)) return
    const bracket = new T.Group()
    frame.parent.add(bracket)
    bracket.position.y = height
    for (const y of [-0.1, 0.1]) {
      rod(bracket, band, [0, y-.018, 0], [0, y+.018, 0], radius)
      for (const z of [-.058, .058])
        rod(bracket, steel, [.17,y,z], [.204,y,z], .012)
    }
    box(bracket, steel, .16, 0, 0, .046, .274, .152)
    rod(bracket, steel, [.17,-.082,0], [.34,.034,0], .022)
    const head = new T.Group()
    bracket.add(head)
    head.position.set(.18, 0, 0)
    head.rotation.z = .21
    box(head, steel, .293, 0, 0, .6, .088, .158)
    box(head, band, .358, -.046, 0, .45, .018, .142)
    box(head, diffuser, .358, -.06, 0, .42, .023, .123)
    for (const z of [-.05, 0, .05]) box(head, steel, .35, .049, z, .4, .013, .012)
    const feed = new T.CatmullRomCurve3([
      vec([.23,.02,-.065]), vec([.21,-.13,-.12]), vec([.06,-.1,-.155]), vec([0,.23,-.14]),
    ])
    bracket.add(new T.Mesh(new T.TubeGeometry(feed, 12, .009, 6, false), black))
    const light = new T.SpotLight(0xfff8e9, 0, 19, 1.17, .83, 2)
    light.position.copy(head.localToWorld(vec([.36,-.09,0])))
    light.target.position.copy(bracket.localToWorld(vec([3.4,-height,1.4])))
    light.castShadow = true
    light.shadow.mapSize.set(512, 512)
    light.shadow.camera.near = .12
    light.shadow.normalBias = .016
    light.shadow.bias = -.0001
    scene.add(light, light.target)
    lights.push(light)
  }
  streetLamp(sw, 5.94, .165)
  streetLamp(west, 6.64, .164)
  function updateStreetLights(solarHeight) {
    const { operation, luminosity } = data.street
    const auto = 1 - T.MathUtils.smoothstep(solarHeight, -.065, .012)
    const strength = luminosity * (operation === 0 ? auto : Number(operation === 1))
    diffuser.emissiveIntensity = 5 * strength
    for (const light of lights) light.intensity = 62 * strength
  }

  // West verge, facing east into the junction and the nearby streetlight.
  const guide = new T.Group()
  guide.position.set(-18.35, 3.95, -5.91)
  guide.rotation.y = Math.PI / 2
  root.add(guide)
  const signFace = new T.MeshPhysicalMaterial({
    map: textures.at(-1),
    metalness: 0,
    ior: 1.5,
  })
  installReflectiveSheet(signFace)
  box(guide, [steel, steel, steel, steel, signFace, steel], 0, 0, -0.0175, 2.8, 2.4, 0.035)
  for (const y of [-0.93, -0.31, 0.31, 0.93]) {
    box(guide, steel, 0, y, -0.064, 2.72, 0.065, 0.06)
    for (const x of [-0.89, 0.89]) box(guide, band, x, y, -0.16, 0.15, 0.085, 0.15)
  }
  for (const x of [-0.89, 0.89]) {
    rod(guide, steel, [x, -3.95, -0.158], [x, 1.08, -0.158], 0.064)
    rod(guide, band, [x, -3.95, -0.158], [x, -3.62, -0.158], 0.079)
    const base = guide.localToWorld(vec([x, -3.95, -0.158]))
    poleBases.push({ x: base.x, z: base.z, radius: 0.079 })
  }

  // Batch repeated hardware without merging the independently switched lenses.
  const batches = new Map()
  root.updateMatrixWorld()
  root.traverse((obj) => {
    if (!obj.isMesh) return
    for(let p=obj.parent;p;p=p.parent) if(p.userData.omitPole) return
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material]
    const key = obj.geometry.id + '/' + materials.map((material) => material.id).join(',')
    if (!batches.has(key)) batches.set(key, [])
    batches.get(key).push(obj)
  })
  const equipment = new T.Group()
  for (const items of batches.values()) {
    const { geometry, material } = items[0]
    const mesh = new T.InstancedMesh(geometry, material, items.length)
    items.forEach((item, i) => mesh.setMatrixAt(i, item.matrixWorld))
    mesh.castShadow = mesh.receiveShadow = true
    equipment.add(mesh)
  }
  scene.add(equipment)
  return { updateStreetLights, signals: createSignalController(data, lenses, buttons), poleBases, signFace, guidePosition: guide.position }
}

// The phase clock uses real elapsed seconds. Interpolate lamp output between
// switching events so the whole lens retains the glow of an incandescent bulb.
export function createSignalController(data, lenses, buttons) {
  const lamps = lenses.map(lamp => ({ ...lamp, transition: null }))
  const lit = 1.65
  const dark = 0.008
  const blinkFrequency = 1.68
  const vehicleGreenHold = 0.6
  function intensity(transition, time) {
    const fraction = T.MathUtils.clamp((time - transition.start) / transition.duration, 0, 1)
    const eased = fraction * fraction * (3 - 2 * fraction)
    return T.MathUtils.lerp(transition.from, transition.target, eased)
  }

  return (time) => {
    const s = data.signals
    buttons.visible = s.buttons
    const pedestrianRed = s.green + s.blink
    const yellow = pedestrianRed + vehicleGreenHold
    const half = yellow + s.amber + s.clear
    const axis = s.mode ? s.mode - 1 : Math.floor(time / half) % 2
    const phase = s.mode ? 0 : time % half
    const pedestrianGreen = phase < pedestrianRed
    const blink = phase >= s.green && pedestrianGreen
    const blinkOff = blink && ((phase - s.green) * blinkFrequency) % 1 >= 0.5
    let changed = false
    for (const lamp of lamps) {
      const active = axis === lamp.axis
      const vehicle = !active || phase >= yellow + s.amber ? 0 : phase < yellow ? 2 : 1
      const pedestrian = active && pedestrianGreen ? (blinkOff ? -1 : 1) : 0
      const target = lamp.i === (lamp.ped ? pedestrian : vehicle) ? lit : dark
      if (!lamp.transition) {
        lamp.transition = { from: target, target, start: time, duration: 0.06 }
      } else if (lamp.transition.target !== target) {
        const from = intensity(lamp.transition, time)
        lamp.transition = { from, target, start: time, duration: target === lit ? 0.06 : 0.09 }
      }
      const level = intensity(lamp.transition, time)
      changed ||= lamp.lens.emissiveIntensity !== level
      lamp.lens.emissiveIntensity = level
    }
    return changed
  }
}

// A normalized return lobe around each incident direction. Three supplies
// the irradiance after cone, distance and shadow attenuation. No camera light.
function installReflectiveSheet(material) {
  material.userData.retro = { value: 0 }
  material.customProgramCacheKey = () => 'reflectiveSheet'
  material.onBeforeCompile = shader => {
    shader.uniforms.retroFraction = material.userData.retro
    const physical = T.ShaderChunk.lights_physical_pars_fragment
    const diffuse = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );'
    if (!physical.includes(diffuse)) throw new Error('Three.js direct diffuse shader changed')
    shader.fragmentShader = 'uniform float retroFraction;\n' + shader.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      physical.replace(diffuse, `
        float alignment = saturate(dot(directLight.direction, geometryViewDir));
        float exponent = 420.0;
        float returned = (exponent + 1.0) * 0.5 * RECIPROCAL_PI * pow(alignment, exponent);
        reflectedLight.directDiffuse += irradiance * material.diffuseColor *
          mix(RECIPROCAL_PI, returned, retroFraction);
      `),
    )
  }
}

export function mergeCables(tubes) {
  if (!tubes.length) return
  const vertexCount = tubes.reduce((total, tube) => total + tube.attributes.position.count, 0)
  const indexCount = tubes.reduce((total, tube) => total + tube.index.count, 0)
  const positions = new Float32Array(3 * vertexCount)
  const normals = new Float32Array(3 * vertexCount)
  const IndexArray = vertexCount > 65536 ? Uint32Array : Uint16Array
  const indices = new IndexArray(indexCount)
  let vertexOffset = 0, indexOffset = 0
  for (const tube of tubes) {
    positions.set(tube.attributes.position.array, 3 * vertexOffset)
    normals.set(tube.attributes.normal.array, 3 * vertexOffset)
    for (const index of tube.index.array) indices[indexOffset++] = index + vertexOffset
    vertexOffset += tube.attributes.position.count
    tube.dispose()
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new T.BufferAttribute(normals, 3))
  geometry.setIndex(new T.BufferAttribute(indices, 1))
  return geometry
}
