import { trimMarkings } from './src/generators/ground.js'
import { inspectGround, legacyPoleIssue, planFacilities, placePole } from './src/generators/placement.js'
import { poleGrass } from './curb-detail.js'
import { boundaries, blocks } from './src/generators/fgd.js'
import { load, buildArea, restore, xy } from './src/area.js'
import { tileDetails } from './src/detail-culling.js'
import { district } from './src/network.js'
import { districtSurface } from './src/generators/surface-wear.js'
import { resolveSurvey, reviewView, mergeReviewed } from './src/generators/housing-survey.js'
import { residences } from './src/generators/housing.js'
import { local } from './src/geo.js'
import { prepareConnections } from './src/generators/connections.js'
import { buildRoads } from './src/generators/roads.js'
import { siteTerrain } from './src/generators/site-terrain.js'
import { buildMeadow } from './src/generators/meadow.js'
import { buildFacilities } from './src/renderer/facilities.js'
import * as T from './three.module.min.js'
import { fixtures } from './fixtures.js'
import { atmosphere } from './atmosphere.js'
import { ssao } from './ssao.js'
import { build, buildSteps, Layer } from './model.js'
import { materials } from './materials.js'
import { point } from './surface.js'
import { panel, restoreSettings } from './panel.js'
import { WalkingMotion } from './walking.js'
import { projectNorth } from './north-extension.js'

const $ = (selector) => document.querySelector(selector)
function showProgress(percent, message) {
  if ($('#loading').classList.contains('loading-error')) return
  const value = Math.round(percent)
  $('#loading-progress').value = value
  $('#loading-percent').textContent = value + '%'
  $('#loading-stage').textContent = message
}

// Allow the browser to paint the new status before synchronous geometry or GPU work.
async function loadingStage(percent, message) {
  showProgress(percent, message)
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
}

function textureProgress(start, end, title) {
  const manager = new T.LoadingManager()
  let failed = 0
  manager.onError = () => { failed++ }
  manager.onProgress = (_, loaded, total) => {
    const complete = loaded - failed
    showProgress(start + (end - start) * complete / total, title + ' ' + complete + ' / ' + total)
  }
  return manager
}

await loadingStage(5, '交差点データを読み込み中')
const response = await fetch('./junction.json', { signal: AbortSignal.timeout(30000) })
if (!response.ok) throw new Error('交差点データ HTTP ' + response.status)
const data = await response.json()
const patch = restore()
let terminalX, terminalZ, eastX, eastZ, westX, westZ
const northResponse = await fetch('./north-extension.json', { signal: AbortSignal.timeout(30000) })
if (!northResponse.ok) throw new Error('延伸データ HTTP ' + northResponse.status)
data.northExtension = { ...await northResponse.json(), bearing: data.bearing }
const vectorResponse = await fetch('./survey/vector.json', { signal: AbortSignal.timeout(30000) })
if (!vectorResponse.ok) throw Error('地理院道路線形 HTTP ' + vectorResponse.status)
data.vectors = await vectorResponse.json()
;[terminalX, terminalZ] = projectNorth(data.northExtension, [364, 118])
const eastResponse = await fetch('./survey/sapporo/kita-ku/ainosato/barato-fukui-east-sections.json', { signal: AbortSignal.timeout(30000) })
if (!eastResponse.ok) throw new Error('東側の延伸データ HTTP ' + eastResponse.status)
data.eastArterial = await eastResponse.json()
;[eastX, eastZ] = projectNorth(data.northExtension, [1119 + 256, 240])
const westResponse = await fetch('./survey/sapporo/kita-ku/barato/barato-fukui-west-sections.json', { signal: AbortSignal.timeout(30000) })
if (!westResponse.ok) throw new Error('西側の延伸データ HTTP ' + westResponse.status)
data.westArterial = await westResponse.json()
;[westX, westZ] = projectNorth(data.northExtension, [-4828, 360])
data.extension ??= { meters: 100 }
data.display.headBob ??= true
data.display.headBobAmount ??= 1
const defaultSettings = restoreSettings(data)
await loadingStage(9, 'WebGLを初期化中')
const scene = new T.Scene()
const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
const canvas = renderer.domElement
const host = $('main')
host.append(canvas)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.shadowMap.type = T.PCFShadowMap
renderer.shadowMap.autoUpdate = false
scene.background = new T.Color(0x383f48)
const sun = new T.DirectionalLight(0xfff4df, 2.28)
sun.castShadow = true
Object.assign(sun.shadow.camera, { left: -26, right: 26, bottom: -26, top: 26, near: 1, far: 135 })
sun.shadow.mapSize.set(2048, 2048)
sun.shadow.normalBias = 0.012
sun.shadow.bias = -0.00005
scene.add(sun,sun.target)
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.05

const plane = new T.Mesh(new T.PlaneGeometry(10000, 10000), new T.MeshStandardMaterial({ color: 0x777e80 }))
plane.rotation.x = -Math.PI / 2
plane.position.y = -0.44
const grid = { value: +data.display.grid }
plane.material.onBeforeCompile = (s) => {
  s.uniforms.grid = grid
  s.fragmentShader =
    'uniform float grid;\n' +
    s.fragmentShader.replace(
      '#include <color_fragment>',
      `
 vec2 coords=(vMapUv-.5)*10000.;
 // Let the rainwater pits continue below the display plane.
 vec2 footprint=abs(coords);
 if((footprint.x<6. && footprint.y<20.8) || (footprint.y<6. && footprint.x<19.5)) discard;
 vec2 deriv=fwidth(coords);
 vec2 fine=abs(fract(coords+.5)-.5)/max(deriv,vec2(.001));
 vec2 thick=abs(fract(coords/5.+.5)-.5)*5./max(deriv,vec2(.001));
 float minor=1.-min(min(fine.x,fine.y),1.);
 float major=1.-min(min(thick.x,thick.y),1.);
 float radius=length(coords);
 diffuseColor.rgb*=.74+.31*exp(-radius/44.);
 diffuseColor.rgb+=vec3(.019,.024,.028)*(minor+1.1*major)*grid*(1.-smoothstep(24.,106.,radius));
 `,
    )
}
// A neutral map supplies plane UV coordinates for the derivative-based grid.
plane.material.map = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
plane.material.map.needsUpdate = true
plane.receiveShadow = true
scene.add(plane)
await loadingStage(12, '舗装テクスチャを読み込み中 0 / 6')
const mats = await materials(
  data,
  textureProgress(12, 33, '舗装テクスチャ'),
  () => loadingStage(35, '舗装・縁石の材質を生成中'),
)
const area = buildArea(await load(data), patch)
if(area.fgd) data.boundaries=boundaries(area.fgd)
prepareConnections(area, data)
await loadingStage(42, '道路メッシュを生成中')
const meshSteps = buildSteps(data, mats)
const meshTotal = data.arms.length + 4 + Object.keys(mats).length
let meshCompleted = 0
let step = meshSteps.next()
while (!step.done) {
  meshCompleted++
  await loadingStage(42 + 22 * meshCompleted / meshTotal,
    '道路メッシュ ' + meshCompleted + ' / ' + meshTotal + '　' + step.value)
  step = meshSteps.next()
}
await loadingStage(65, '歩道と道路設備の位置を確定中')
const housing = area.fgd?.buildings.length && district.housing
  ? await fetch(new URL(district.housing, district.path)).then(r=>r.json()).catch(e=>{
    console.warn('住宅データを読み込めません', e)
    return null
  }) : null
const primarySurvey=housing && district.survey ? await fetch(new URL(district.survey,district.path))
  .then(r=>r.json()).catch(e=>{console.warn('住宅調査データを読み込めません',e);return null}) : null
const reviewed=primarySurvey && district.reviewed ? await fetch(new URL(district.reviewed,district.path))
  .then(r=>r.json()).catch(e=>{console.warn('住宅の追加確認データを読み込めません',e);return null}) : null
const survey=mergeReviewed(primarySurvey,reviewed)
const review=housing && resolveSurvey(area.fgd,housing,survey,area.sites)
if(review?.issues.length)console.warn('住宅の輪郭・調査状態を再確認',review.issues)
if(review){
  const total=housing.houses.length, detail=Object.keys(review.models).length
  const verified=Object.values(review.entries).filter(r=>r.status==='比較検証済み').length
  document.getElementById('housing-progress').textContent=`住宅 ${total}棟　外観反映 ${detail}棟　全体照合済み ${verified}棟 ↗`
}
const firstGround=completeGround(step.value)
let terrain=siteTerrain(area,firstGround)
let buildings = housing ? residences(area.fgd,housing.houses,review.models,review.sites,terrain)
  : area.fgd?.buildings.length ? blocks(area.fgd) : null
const blocked = (x,z)=>buildings?.visible && buildings.userData.blocked?.(x,z)
if(buildings){
  buildings.visible=data.display.buildings
  scene.add(buildings)
}
function completeGround(network){
  area.curb=data.curb
  const streets=buildRoads(area,mats,data)
  streets.name='district-roads'
  network.add(streets)
  trimMarkings(network)
  network.userData.detail=tileDetails(streets)
  return network
}
let firstSurfaces=inspectGround(firstGround)
const legacyIssues=[]
const { updateStreetLights, signals, poleBases, signFace, guidePosition } = await fixtures(
  scene, data, mats.concrete,
  textureProgress(66, 79, '看板テクスチャ'),
  () => loadingStage(80, '信号機・電柱・電線を生成中'),
  area.signalOverrides,
  (x,z,radius,toward,id,roadId,verge)=>{
    const position=placePole([x,z],radius,firstSurfaces,{toward})
    if(position) return {x:position[0],z:position[1],y:firstSurfaces.walk.at(...position)}
    const code=legacyPoleIssue([x,z],firstSurfaces,verge)
    if(code) legacyIssues.push({id,roadId,x,z,code})
    return {x,z,y:-.44,omit:code==='pole-on-road'}
  },
)
const grass=new Layer()
poleGrass(grass,firstGround.getObjectByName('walk'),poleBases,data.curb)
if(grass.positions.length) firstGround.add(grass.mesh('pole-grass',mats.grass))
let meadow
function updateMeadow(network){
  if(meadow){
    meadow.removeFromParent()
    meadow.traverse(o=>o.geometry?.dispose())
  }
  meadow=buildMeadow(area,network,mats,0,buildings?.visible?buildings:null,terrain)
  network.add(meadow)
}
async function completeNetwork(network, surfaces=inspectGround(network)){
  const {items,issues}=planFacilities(area,surfaces)
  const equipment=await buildFacilities(items,network,mats,data.signals)
  network.userData.placementIssues=[...legacyIssues,...issues]
  if(network.userData.placementIssues.length)
    console.warn('道路設備の要確認',network.userData.placementIssues)
  return {model:network,equipment}
}
let {model,equipment}=await completeNetwork(firstGround,firstSurfaces)
firstSurfaces=null
updateMeadow(model)
const wear=area.fgd && housing && districtSurface({...area,sites:review.sites},housing.houses,mats,meadow.getObjectByName('meadow')?.material,buildings)
wear?.update(model)
scene.add(model,equipment)
let rebuildVersion = 0
function release(network, devices) {
  network.traverse(o => o.geometry?.dispose())
  devices.userData.disposeStreetLights?.()
  devices.traverse(o => {
    if (o.isInstancedMesh) o.dispose()
    if (o.userData.disposeGeometry) o.geometry.dispose()
  })
}

await loadingStage(85, '空・影・接触陰影を初期化中')
let solarAltitude=0
function updateLights(altitude){
  solarAltitude=altitude
  const dusk=buildings?.userData.surfaces?.glass.userData.dusk
  if(dusk) dusk.value=1-T.MathUtils.smoothstep(altitude,-.12,.03)
  updateStreetLights(altitude)
  equipment.userData.updateStreetLights(altitude,data.street)
}
const sky = atmosphere(renderer, scene, data, { ...mats, meadow: model.getObjectByName('meadow')?.material }, sun, plane, signFace, updateLights)
const renderAO = ssao(renderer)
let dirty = true,
  regenerate = false,
  settingsDirty = true
// Inspect the normal scene, after clipping and tiling. No overlay geometry.
const debugLayers=new URLSearchParams(location.search).has('roadDebug')
  ? roadControls() : null
function roadControls(){
  const panel=document.createElement('fieldset')
  panel.id='road-debug'
  panel.style.cssText='position:fixed;right:16px;top:80px;z-index:8;color:white;background:#172329ed;border:1px solid #789;border-radius:8px;padding:10px;display:grid;gap:6px'
  const types={road:'車道',walk:'歩道',curb:'縁石',center:'中央線'}
  const inputs={}
  const refresh=()=>{
    model.traverse(o=>{
      if(!o.isMesh) return
      const layer=o.name.endsWith('center-line')?'center':/(^|-)(joint|concrete)$/.test(o.name)?'curb':
        o.name.match(/(?:^|-)(road|walk)$/)?.[1]
      if(layer) o.visible=inputs[layer].checked
    })
    renderer.shadowMap.needsUpdate=dirty=true
  }
  for(const [key,text] of Object.entries(types)){
    const label=document.createElement('label')
    const input=document.createElement('input')
    input.type='checkbox'
    input.checked=true
    input.name=key
    input.onchange=refresh
    inputs[key]=input
    label.append(input,' '+text)
    panel.append(label)
  }
  document.body.append(panel)
  return refresh
}
function apply() {
  const display = data.display
  if(buildings && buildings.visible!==display.buildings){
    buildings.visible=display.buildings
    if (wear) wear.visible.value=+buildings.visible
    updateMeadow(model)
  }
  updateLights(solarAltitude)
  signFace.userData.retro.value = data.sign.retro / 100
  signFace.roughness = data.sign.surfaceRoughness
  signFace.specularIntensity = data.sign.gloss
  if (regenerate) {
    regenerate = false
    const version = ++rebuildVersion
    prepareConnections(area, data)
    completeNetwork(completeGround(build(data, mats, poleBases))).then(next => {
      if (version !== rebuildVersion) return release(next.model, next.equipment)
      model.remove(meadow)
      scene.remove(model, equipment)
      release(model, equipment)
      model = next.model
      equipment = next.equipment
      terrain=siteTerrain(area,model)
      if(housing){
        const previous=buildings
        buildings=residences(area.fgd,housing.houses,review.models,review.sites,terrain,previous)
        buildings.visible=previous.visible
        scene.remove(previous)
        scene.add(buildings)
        const shared=new Set(Object.values(buildings.userData.surfaces))
        const released=new Set()
        previous.traverse(o=>{
          if(o.isInstancedMesh)o.dispose()
          o.geometry?.dispose()
          if(o.material&&!shared.has(o.material)&&!released.has(o.material)){
            released.add(o.material)
            o.material.map?.dispose()
            o.material.dispose()
          }
        })
      }
      updateMeadow(model)
      wear?.update(model)
      updateLights(solarAltitude)
      scene.add(model, equipment)
      debugLayers?.()
      renderer.shadowMap.needsUpdate = dirty = true
    }).catch(console.error)
  }
  for (const mat of Object.values(mats)) mat.wireframe = display.wire
  const groundCover = meadow.getObjectByName('meadow')
  if (groundCover) groundCover.material.wireframe = display.wire
  renderer.shadowMap.enabled = display.shadow
  renderer.shadowMap.needsUpdate = true
  grid.value = +display.grid
}
let drainIndex = 0
panel(data, defaultSettings, (group, key) => {
  regenerate ||=  ['curb', 'drains', 'extension', 'all'].includes(group)
  if (group === 'all' || (group === 'clock' && key !== 'rate')) sky.setTime()
  settingsDirty = dirty = true
  if (group === 'all') drainIndex = 0
  if (group === 'drains' && typeof key === 'number') drainIndex = key
  if (selected === 4 && (group === 'drains' || group === 'all')) select(4)
  if (selected === 7 && (group === 'extension' || group === 'all')) select(7)
})
const perspective = new T.PerspectiveCamera(43, 1, 0.012, 1200)
const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 1200)
let camera = perspective,
  walking = false
const target = new T.Vector3(),
  ray = new T.Raycaster(),
  mouse = new T.Vector2()
const views = [
  [0, 0.04, 0, 36, 32, 54],
  [0, 0, 0, 0, 90, 50],
  [4.28, 0.02, 21.1, 0, 0, 1.55],
  [-4.8, 0.1, -13.7, 136, 13, 3.7],
  [-15.45, 0, -4.33, 32, 26, 1.55],
  [-2.41, 6.18, -12.454, 19, -9, 2.55],
  [-5.36, 3.33, -12.7, -25, -6, 2.35],
  [0, 0.04, 0, 36, 53, 54],
  [...guidePosition.toArray(), 123, -31, 5.6],
  [-4.99, 6, 14.55, 141, -21, 2.15],
  [terminalX / 2, 0, terminalZ / 2, data.bearing, 90, Math.abs(terminalZ) + 75],
  [(terminalX+eastX)/2, 0, (terminalZ+eastZ)/2, data.bearing, 90, 520],
  [(terminalX+westX)/2, 0, (terminalZ+westZ)/2, data.bearing, 90, 2250],
]
const points = area.roads.flatMap(r => r.points.map(local))
const extent = new T.Box2().setFromPoints(points.map(p => new T.Vector2(...p)))
const { x: cx, y: cz } = extent.getCenter(new T.Vector2())
const size = extent.getSize(new T.Vector2())
const distance = Math.max(size.x, size.y, 1) + 50
views.push([cx, 0, cz, 7, 59, distance * 1.12], [cx, 0, cz, -data.bearing, 90, distance])
const street = views.length
const photoKey=new URLSearchParams(location.search).get('photo')
const photo=survey && Object.hasOwn(survey.views,photoKey) && survey.views[photoKey].coordinates ? survey.views[photoKey] : null
views.push(photo ? reviewView(photo) : district.streetView ?? views[13])
const focusId = new URLSearchParams(location.search).get('focus')
const focus = focusId && area.items.find(o => o.id === focusId)
if (focus) {
  const [x, z] = xy(focus)
  const h = ['signal', 'pedestrian', 'sign'].includes(focus.kind) ? focus.height : 0
  views.push([x, h, z, 180 + data.bearing - focus.rotation, h ? 6 : 28, h ? 4 : focus.kind === 'pole' ? 20 : 2.8])
}
let yaw, pitch, radius, aspect, selected
const buttons = [...document.querySelectorAll('nav button')]
const radians = Math.PI / 180
function resize() {
  const w = host.clientWidth,
    h = host.clientHeight
  aspect = w / h
  renderer.setSize(w, h)
  perspective.aspect = aspect
  perspective.updateProjectionMatrix()
  if (!walking && selected >= 0) select(selected)
  else if (!walking && selected === -1) orbit()
  dirty = true
}
function orbit() {
  const c = Math.cos(pitch)
  camera.clearViewOffset()
  const size = radius / 2
  camera.position
    .set(Math.sin(yaw) * c, Math.sin(pitch), Math.cos(yaw) * c)
    .multiplyScalar(camera === ortho ? 70 : radius)
    .add(target)
  if (camera === perspective) {
    camera.near = Math.max(0.012, radius * Math.max(0,Math.sin(pitch)) / 20)
    camera.far = Math.max(1200, radius * 3)
  }
  camera.up.set(0, 1, 0)
  if (pitch >= Math.PI / 2 - 0.00001) camera.up.set(-Math.sin(yaw), 0, -Math.cos(yaw))
  camera.lookAt(target)
  const shift =
    camera === ortho ? (pitch > 1.55 && selected !== 10 ? 0.055 : 0) : 0.036 * Math.min(1, radius / 48) * Math.sin(pitch * 2)
  const w = host.clientWidth,
    h = host.clientHeight
  if (camera === ortho) {
    Object.assign(ortho, { left: -size * aspect, right: size * aspect, top: size, bottom: -size })
    camera.updateProjectionMatrix()
  }
  camera.setViewOffset(w, h, 0, h * shift, w, h)
  dirty = true
}
function mark(n) {
  selected = n
  document.getElementById('housing-progress').hidden = !survey || n!==street
  buttons.forEach((b, i) => b.setAttribute('aria-pressed', i === n))
  buttons[n]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function select(n) {
  const [x, y, z, az, el, dist] = views[n]
  target.set(x, y, z)
  yaw = az * radians
  pitch = el * radians
  radius = (n === 7 ? Math.max(dist, (Math.max(...data.arms.map(a => a.end)) + data.extension.meters) * 2.7) : dist) / Math.min(1, aspect)
  if (n === 4) {
    const drains = data.drains
    const [i, s, d] = drains.points[drainIndex]
    const u = data.arms[i].edges[s > 0 ? 1 : 0] - s * (drains.offset + drains.width / 2)
    const [px, pz] = point(i, u, d)
    target.set(px, 0.01, pz)
    yaw = (-i * 90 - s * 90 + 32) * radians
    radius = Math.max(radius, drains.length * 2.45)
  }
  camera = n === 1 || n === 2 || (n >= 10 && n <= 12) || n === 14 ? ortho : perspective
  camera.fov = n === street ? photo?.modelFov??63 : 43
  mark(n)
  orbit()
}
function hit(x, y) {
  const rect = canvas.getBoundingClientRect()
  mouse.set(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2)
  ray.setFromCamera(mouse, camera)
  return ray.intersectObjects(buildings?.visible ? [model,buildings] : [model])[0]?.point
}
function floor(x, z) {
  ray.ray.origin.set(x, 2, z)
  ray.ray.direction.set(0, -1, 0)
  const result = ray.intersectObject(model)[0]
  if (!result) return plane.position.y
  // Shoes bridge the spaces between steel bars.
  return result.object.name === 'meadow' || result.object.name.startsWith('yard-') ? result.point.y : Math.max(0, result.point.y)
}
let drag = null
canvas.onpointerdown = (e) => {
  if (walking || e.button > 1) return
  e.preventDefault()
  canvas.setPointerCapture(e.pointerId)
  drag = { x: e.clientX, y: e.clientY }
}
canvas.onpointerup = canvas.onpointercancel = () => (drag = null)
canvas.onpointermove = (e) => {
  if (!drag || walking) return
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y
  drag = { x: e.clientX, y: e.clientY }
  mark(-1)
  if (e.shiftKey) {
    const scale = (camera === ortho ? radius : radius * 2 * Math.tan((43 * radians) / 2)) / host.clientHeight
    const right = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
    const up = new T.Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
    target.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale)
  } else {
    if (camera === ortho) {
      camera = perspective
      radius /= 2 * Math.tan((43 * radians) / 2)
    }
    yaw -= dx * 0.007
    pitch = T.MathUtils.clamp(pitch + dy * 0.007, -0.15, Math.PI / 2)
  }
  orbit()
}
canvas.ondblclick = (e) => {
  if (walking) return
  const p = hit(e.clientX, e.clientY)
  if (!p) return
  target.copy(p)
  radius = Math.min(radius, 5)
  mark(-1)
  orbit()
}
canvas.addEventListener('wheel', (e) => {
  if (walking) return
  e.preventDefault()
  const p = hit(e.clientX, e.clientY)
  const maxRadius = Math.max(440, Math.abs(westX-eastX)*1.25) / Math.min(1,aspect)
  const next = T.MathUtils.clamp(radius * Math.exp(Math.sign(e.deltaY) * 0.133), 0.12, maxRadius)
  if (p && next < radius) target.lerp(p, 1 - next / radius)
  radius = next
  mark(-1)
  orbit()
}, { passive: false })
const walkFov = 70
let walkZoomFov = walkFov
document.addEventListener('wheel', (e) => {
  if (!walking || !e.deltaY) return
  e.preventDefault()
  walkZoomFov = T.MathUtils.clamp(walkZoomFov + Math.sign(e.deltaY) * 4, 30, 85)
}, { passive: false })
const keys = new Set()
const motion = new WalkingMotion()
let jumpRequested = false, walkYaw = 0, walkPitch = 0
let stepPhase = 0, stepWeight = 0
let sprintWeight = 0
let fastMode = false
function showFastMode() {
  $('#speed-mode').textContent = fastMode ? '超速 ON（60 km/h）' : '超速 OFF'
}
function start() {
  if (walking) return
  if (!$('aside').hidden) $('#close').click()
  canvas.requestPointerLock()?.catch(() => {
    $('#walk').textContent = '再試行'
  })
}
$('#walk').onclick = start
$('#orbit').onclick = () => (walking ? document.exitPointerLock() : select(0))
document.addEventListener('pointerlockchange', () => {
  walking = document.pointerLockElement === canvas
  $('#walk').setAttribute('aria-pressed', walking)
  $('#orbit').setAttribute('aria-pressed', !walking)
  document.body.classList.toggle('walking', walking)
  keys.clear()
  drag = null
  if (walking) {
    const spawn = selected === street ? camera.position.clone() : selected === 13 || selected === 14 ? new T.Vector3(-3, 0, -16) : selected >= 0 && (selected < 3 || selected === 7) ? new T.Vector3(-5.45, 0, -11.35) : target.clone()
    if (blocked(spawn.x,spawn.z)) {
      // Focusing a facade or roof should not spawn the walker inside.
      for (let r=.5; r<50; r+=.5) {
        spawn.copy(target).addScaledVector(new T.Vector3(Math.sin(yaw),0,Math.cos(yaw)),r)
        if (!blocked(spawn.x,spawn.z)) break
      }
    }
    camera = perspective
    camera.clearViewOffset()
    camera.up.set(0, 1, 0)
    walkZoomFov = walkFov
    camera.fov = walkZoomFov
    camera.near = 0.012
    camera.far = 1200
    stepPhase = stepWeight = sprintWeight = 0
    camera.updateProjectionMatrix()
    camera.position.set(spawn.x, floor(spawn.x, spawn.z) + 1.65, spawn.z)
    camera.rotation.order = 'YXZ'
    if (selected === street || blocked(target.x,target.z)) camera.lookAt(target)
    else camera.lookAt(0, 0.3, 0)
    walkYaw = camera.rotation.y
    walkPitch = camera.rotation.x
    motion.reset(spawn.x, spawn.z, floor)
    jumpRequested = false
  } else {
    jumpRequested = false
    const forward = camera.getWorldDirection(new T.Vector3())
    target.copy(camera.position).addScaledVector(forward, 3)
    yaw = Math.atan2(-forward.x, -forward.z)
    pitch = Math.asin(-forward.y)
    radius = 3
    camera.fov = 43
    camera.updateProjectionMatrix()
    mark(-1)
    orbit()
  }
})
document.addEventListener('mousemove', (e) => {
  if (!walking) return
  if (motion.pose.fallen) return
  walkYaw -= e.movementX * 0.0021
  walkPitch = T.MathUtils.clamp(walkPitch - e.movementY * 0.0021, -1.55, 1.55)
})
window.onkeydown = (e) => {
  if (!walking) return
  if (e.code === 'KeyF' && !e.repeat) {
    fastMode = !fastMode
    showFastMode()
  }
  if (e.code === 'Space') {
    e.preventDefault()
    if (!e.repeat) jumpRequested = true
  }
  keys.add(e.code)
}
window.onkeyup = (e) => keys.delete(e.code)
window.onblur = () => { keys.clear(); jumpRequested = false }
function walk(dt) {
  const v = new T.Vector3(+keys.has('KeyD') - keys.has('KeyA'), 0, +keys.has('KeyS') - keys.has('KeyW'))
  const sprinting = !fastMode && v.lengthSq() > 0 && (keys.has('ShiftLeft') || keys.has('ShiftRight'))
  sprintWeight = T.MathUtils.lerp(sprintWeight, +sprinting, 1 - Math.exp(-dt * 5.5))
  const speed = fastMode ? 60 / 3.6 : T.MathUtils.lerp(1.52 * 1.3, 3.85 * 1.5, sprintWeight)
  v.normalize().applyAxisAngle(T.Object3D.DEFAULT_UP, walkYaw).multiplyScalar(speed)
  const extension = data.extension.meters
  const bounds = {
    blocked,
    minX: Math.min(-data.arms[3].end - extension - 4, westX - 45),
    maxX: Math.max(data.arms[1].end + extension + 4, eastX + 42),
    minZ: Math.min(terminalZ - 26, -520),
    maxZ: data.arms[2].end + extension + 4,
  }
  const previousX = motion.x, previousZ = motion.z
  motion.update(dt, v.x, v.z, jumpRequested, floor, bounds)
  jumpRequested = false
  const pose = motion.pose
  const fov = Math.min(85, walkZoomFov + (fastMode ? 10 : sprintWeight * 5))
  if (camera.fov !== fov) {
    camera.fov = fov
    camera.updateProjectionMatrix()
  }
  const distance = Math.hypot(pose.x - previousX, pose.z - previousZ)
  const stepping = !fastMode && data.display.headBob && pose.grounded && !pose.fallen && distance > 0
  if (stepping) stepPhase += distance * (2 * Math.PI / T.MathUtils.lerp(1.58, 2.85, sprintWeight))
  stepWeight = pose.fallen || !data.display.headBob
    ? 0
    : T.MathUtils.lerp(stepWeight, +stepping, 1 - Math.exp(-dt * 14))
  const bobAmount = data.display.headBobAmount
  const rise = Math.cos(2 * stepPhase) * T.MathUtils.lerp(0.026, 0.046, sprintWeight) * stepWeight * bobAmount
  const sway = Math.sin(stepPhase) * 0.023 * stepWeight * bobAmount
  const roll = pose.roll + Math.sin(stepPhase) * 0.012 * stepWeight * bobAmount
  camera.position.set(pose.x + Math.cos(walkYaw) * sway, pose.y + rise, pose.z - Math.sin(walkYaw) * sway)
  camera.rotation.set(T.MathUtils.clamp(walkPitch + pose.pitch, -1.55, 1.55), walkYaw, roll, 'YXZ')
}
function axes() {
  const ctx = $('#axis').getContext('2d')
  ctx.clearRect(0, 0, 224, 224)
  const q = camera.quaternion.clone().invert()
  const axes = [
    ['X', 0, '#ff8087'],
    ['Y', 1, '#8bdc97'],
    ['Z', 2, '#7cb4ff'],
  ]
  const ends = axes.flatMap(([label, index, color]) =>
    [-1, 1].map((sign) => {
      const p = new T.Vector3().setComponent(index, sign).applyQuaternion(q)
      return { x: 112 + p.x * 78, y: 112 - p.y * 78, z: p.z, color, label: sign > 0 ? label : '' }
    }),
  )
  for (const { x, y, color, label } of ends.sort((a, b) => a.z - b.z)) {
    ctx.strokeStyle = ctx.fillStyle = color
    ctx.globalAlpha = label ? 1 : 0.42
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.moveTo(112, 112)
    ctx.lineTo(x, y)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x, y, label ? 18 : 9, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#15202b'
    ctx.font = 'bold 23px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(label, x, y + 8)
  }
}
window.addEventListener('resize', resize)
buttons.forEach((b, i) => (b.onclick = () => select(i)))
buttons[street].hidden = !housing
function openStreet() {
  const field = document.querySelector('input[name="buildings"]')
  if (!field.checked) field.click()
  select(street)
  if(photo){
    radius=views[street][5]
    orbit()
  }
}
buttons[street].onclick = openStreet
resize()
if (housing && location.hash === '#housing') openStreet()
else select(focus ? views.length - 1 : 13)
let previous = 0
function renderFrame(time) {
  const elapsed = previous ? (time - previous) / 1000 : 0
  const dt = Math.min(0.066, elapsed)
  previous = time
  const relight = sky.update(elapsed, settingsDirty)
  const legacyChanged = signals(time / 1000)
  const switched = equipment.userData.signals(time / 1000) || legacyChanged
  if (!dirty && !walking && !relight && !switched) return
  if (settingsDirty) {
    apply()
    settingsDirty = false
  }
  if (walking) walk(dt)
  // Keep the observer's zoom distance from obscuring the entire cut in fog.
  scene.fog.density = sky.fogDensity * (walking ? 1 : Math.min(1, 23 / radius))
  model.userData.detail(camera)
  if (buildings?.visible) buildings.userData.detail?.(camera)
  // Keep the high-resolution shadow crop around a street-level observer.
  const follow = buildings?.visible && camera.isPerspectiveCamera && camera.position.y < 25
  const shadowRadius=follow?48:26
  if(sun.shadow.camera.right!==shadowRadius){
    Object.assign(sun.shadow.camera,{left:-shadowRadius,right:shadowRadius,top:shadowRadius,bottom:-shadowRadius})
    sun.shadow.camera.updateProjectionMatrix()
    renderer.shadowMap.needsUpdate=true
  }
  const sx = follow ? Math.round(camera.position.x/8)*8 : 0
  const sz = follow ? Math.round(camera.position.z/8)*8 : 0
  if (sun.target.position.x!==sx || sun.target.position.z!==sz) {
    sun.position.sub(sun.target.position)
    sun.target.position.set(sx,0,sz)
    sun.position.add(sun.target.position)
    renderer.shadowMap.needsUpdate=true
  }
  if (data.display.ao && renderAO) renderAO(scene, camera)
  else renderer.render(scene, camera)
  if (!walking) axes()
  dirty = false
}

await loadingStage(90, '環境光・空の反射を計算中')
sky.update(0, true)
apply()
settingsDirty = false
await loadingStage(96, '最初の描画・シェーダーを準備中')
renderFrame(performance.now())
await loadingStage(100, '読み込み完了')
$('#loading').hidden = true
renderer.setAnimationLoop(renderFrame)
