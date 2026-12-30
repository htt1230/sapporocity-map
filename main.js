import { installDrains } from './src/generators/drainage.js'
import { inspectGround, legacyPoleIssue, planFacilities, placePole } from './src/generators/placement.js'
import { poleGrass } from './curb-detail.js'
import { finishDistrict } from './src/generators/expansion.js'
import { blocks } from './src/generators/fgd.js'
import { loadNetwork, loadWorld, buildWorld } from './src/world.js'
import { restore, xy, position } from './src/area.js'
import { tileDetails } from './src/detail-culling.js'
import { district } from './src/network.js'
import { districtSurface } from './src/generators/surface-wear.js'
import { resolveSurvey, reviewView, mergeReviewed } from './src/generators/housing-survey.js'
import {streetContext} from './src/generators/street-context.js'
import {streetProfile} from './src/generators/roof-estimate.js'
import {outline as houseOutline} from './src/generators/housing-survey.js'
import {withRoofReview} from './src/generators/roof-review.js'
import { residences } from './src/generators/housing.js'
import { local } from './src/geo.js'
import { prepareConnections } from './src/generators/connections.js'
import { siteTerrain } from './src/generators/site-terrain.js'
import { loadCover, tintLots, plantLots } from './src/generators/land-cover.js'
import { buildMeadow } from './src/generators/meadow.js'
import { buildFacilities } from './src/renderer/facilities.js'
import * as T from './three.module.min.js'
import { fixtures } from './fixtures.js'
import { atmosphere } from './atmosphere.js'
import { ssao } from './ssao.js'
import { build, Layer } from './model.js'
import { materials } from './materials.js'
import { point } from './surface.js'
import { panel, restoreSettings } from './panel.js'
import { railway } from './src/railway/track.js'
import { issueLog } from './src/issue-log.js'
import { frameLog } from './src/frame-log.js'
import { walkSurface } from './src/walk-surface.js'
import { WalkingMotion } from './walking.js'
import { projectNorth } from './north-extension.js'

import {initialGround,surroundings,initialMeadow} from './src/initial-ground.js'
import {completeGround as assemble} from './src/generators/build-ground.js'
import {prepareView,approachDetails} from './src/startup-view.js'
import {progress,done,finish} from './src/loading.js'
const $ = selector=>document.querySelector(selector)
async function loadingStage(key,message) {
  progress(key,message)
  await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
}
function textureProgress(key,title){
  const manager = new T.LoadingManager()
  manager.onProgress=(_,n,total)=>progress(key,title,n,total)
  return manager
}

await loadingStage('boot', '交差点データを読み込み中')
let data=await loadNetwork()
const patch=restore()
const [terminalX,terminalZ]=projectNorth(data.northExtension,[364,118])
const [eastX,eastZ]=projectNorth(data.northExtension,[1119+256,240])
const [westX,westZ]=projectNorth(data.northExtension,[-4828,360])
data.extension ??= { meters: 100 }
data.display.headBob ??= true
data.display.headBobAmount ??= 1
const defaultSettings = restoreSettings(data)
await loadingStage('boot', 'WebGLを初期化中')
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
done('boot')
await loadingStage('texture', '舗装テクスチャを読み込み中')
const mats = await materials(
  data,
  textureProgress('texture', '舗装テクスチャ'),
  () => loadingStage('texture', '舗装・縁石の材質を生成中'),
)
done('texture')
await loadingStage('zones')
let source=await loadWorld(data,false,progress)
done('zones')
progress('roads')
const pendingCover=loadCover(district)
const pendingGround=initialGround(source,patch,mats,progress,defaultSettings.settings)
const world=buildWorld(source,patch)
source=null
data=world.data
const area=world.renderArea
await loadingStage('roads', '道路メッシュを生成中')
const baseHousing = area.fgd?.buildings.length && district.housing
  ? await fetch(new URL(district.housing, district.path)).then(r=>r.json()).catch(e=>{
    console.warn('住宅データを読み込めません', e)
    return null
  }) : null
const primarySurvey=baseHousing && district.survey ? await fetch(new URL(district.survey,district.path))
  .then(r=>r.json()).catch(e=>{console.warn('住宅調査データを読み込めません',e);return null}) : null
const reviewed=primarySurvey && district.reviewed ? await fetch(new URL(district.reviewed,district.path))
  .then(r=>r.json()).catch(e=>{console.warn('住宅の追加確認データを読み込めません',e);return null}) : null
const survey=mergeReviewed(primarySurvey,reviewed)
const roofReview=baseHousing && district.roofReview ? await fetch(new URL(district.roofReview,district.path))
  .then(r=>r.json()).catch(e=>{console.warn('屋根の照合記録を読み込めません',e);return null}) : null
const housing=withRoofReview(baseHousing,roofReview,survey)
const review=housing && resolveSurvey(area.fgd,housing,survey,area.sites)
if(review?.issues.length)console.warn('住宅の輪郭・調査状態を再確認',review.issues)
if(review){
  const total=housing.houses.length, detail=Object.keys(review.models).length
  const verified=Object.values(review.entries).filter(r=>r.status==='比較検証済み').length
  document.getElementById('housing-progress').textContent=`住宅 ${total}棟　外観反映 ${detail}棟　全体照合済み ${verified}棟 ↗`
}
const firstGround=await pendingGround??completeGround(build(data,mats))
done('roads');done('paint')
await loadingStage('homes')
area.curb=data.curb
// The validation/editor frontage is non-enumerable, so bind the original live FGD.
for(const part of world.parts){
  const section=firstGround.getObjectByName(part.area===world.primary?'district-roads':'district-'+part.id)
  if(section?.userData.surfaceMode==='surveyed'&&!section.userData.frontage)
    Object.defineProperty(section.userData,'frontage',{value:part.area===world.primary?area.fgd:part.area.fgd})
}
let terrain=siteTerrain(area,firstGround)
const streetHouses=housing?.houses.map(h=>streetProfile(h,houseOutline(area.fgd,h),review.models[h.id]))
if(review){
  review.sites.context=streetContext(area.fgd,streetHouses,review.models,world)
  for(const item of review.sites.context)if(item.paving)review.sites.paving.push(...item.paving)
}
let buildings = housing ? residences(area.fgd,streetHouses,review.models,review.sites,terrain)
  : area.fgd?.buildings.length ? blocks(area.fgd) : null
let vegetation
const blocked=(x,z)=>data.display.buildings&&(
  vegetation?.userData.blocked(x,z)||
  buildings?.userData.blocked?.(x,z)||world.parts.some(({area})=>area.blocked?.(x,z)))
const roadExtent=new T.Box2().setFromPoints(world.roads.flatMap(r=>r.points.map(p=>new T.Vector2(...local(p)))))
if(buildings){
  buildings.visible=data.display.buildings
  scene.add(buildings)
}
function completeGround(network){return assemble(network,world,mats)}
done('homes',!buildings)
await loadingStage('equipment')
let firstSurfaces=inspectGround(firstGround)
const legacyIssues=[]
const { contacts, updateStreetLights, signals, poleBases, signFace, guidePosition } = await fixtures(
  scene, data, mats.concrete,
  textureProgress('equipment', '看板テクスチャ'),
  () => loadingStage('equipment', '信号機・電柱・電線を生成中'),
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
let meadow, sampleFloor
const makeMeadow=network=>buildMeadow(area,network,mats,0,buildings?.visible?buildings:null,terrain)
function updateMeadow(network,ready){
  sampleFloor = null
  if(meadow){
    meadow.removeFromParent()
    meadow.traverse(o=>o.geometry?.dispose())
  }
  meadow=ready??makeMeadow(network)
  tintLots(meadow.getObjectByName('meadow'),landCover,buildings?.userData.surfaces)
  vegetation?.userData.dispose()
  vegetation=plantLots(meadow,landCover,buildings,terrain)
  if(vegetation)scene.add(vegetation)
  network.add(meadow)
  sampleFloor = walkSurface(network, plane.position.y)
}
async function completeNetwork(network, surfaces=inspectGround(network)){
  const {items,issues}=planFacilities(area,surfaces)
  await loadingStage('drains')
  installDrains(network,items,surfaces,mats,issues)
  done('drains')
  await loadingStage('rail')
  const rail=railway(network,world,mats)
  network.userData.rail=rail?.userData
  done('rail',!rail)
  await loadingStage('green')
  await surroundings(network,world.parts.filter(p=>p.area!==world.primary),mats,items,progress,finishDistrict)
  const detail=world.parts.map(({area:part,id})=>
    tileDetails(network.getObjectByName(part===world.primary?'district-roads':'district-'+id)))
  network.userData.detail=camera=>detail.forEach(update=>update(camera))
  await loadingStage('equipment')
  const equipment=await buildFacilities(items.filter(i=>i.kind!=='drain'),network,mats,data.signals,contacts,surfaces,progress)
  network.userData.placementIssues=[...legacyIssues,...issues]
  if(network.userData.placementIssues.length)
    console.warn('道路設備の要確認',network.userData.placementIssues)
  return {model:network,equipment}
}
let {model,equipment}=await completeNetwork(firstGround,firstSurfaces)
firstSurfaces=null
done('equipment')
await loadingStage('green','街区の地表と歩行面')
const landCover=await pendingCover
updateMeadow(model,await initialMeadow(model,buildings,terrain,mats,[housing,survey,area.sites,review?.sites.context],()=>makeMeadow(model)))
done('green')
const wear=area.fgd && housing && districtSurface({...area,sites:review.sites},housing.houses,mats,meadow.getObjectByName('meadow')?.material,buildings)
wear?.update(model)
scene.add(model,equipment)
let rebuildVersion = 0
function release(network, devices) {
  network.traverse(o => o.geometry?.dispose())
  devices.userData.disposeSignals?.()
  devices.userData.disposeStreetLights?.()
  devices.userData.disposeBusStops?.()
  devices.traverse(o => {
    if (o.isInstancedMesh) o.dispose()
    if (o.userData.disposeGeometry) o.geometry.dispose()
  })
}

await loadingStage('shader', '空・影・接触陰影を初期化中')
let solarAltitude=0
function updateLights(altitude){
  solarAltitude=altitude
  const dusk=buildings?.userData.surfaces?.glass.userData.dusk
  if(dusk) dusk.value=1-T.MathUtils.smoothstep(altitude,-.12,.03)
  updateStreetLights(altitude)
  equipment.userData.updateStreetLights(altitude,data.street,camera)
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
  for(const part of world.parts){
    const blocks=model.getObjectByName('blocks-'+part.id)
    if(blocks)blocks.visible=display.buildings
  }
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
      prefetch=approachDetails(equipment,camera)
      terrain=siteTerrain(area,model)
      if(housing){
        const previous=buildings
        buildings=residences(area.fgd,streetHouses,review.models,review.sites,terrain,previous)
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
const overview=views.length
const expanded=new T.Box2().setFromPoints(world.parts.flatMap(({area})=>
  area.boundary.map(p=>new T.Vector2(...local(p)))))
const midpoint=expanded.getCenter(new T.Vector2()),span=expanded.getSize(new T.Vector2())
views.push([midpoint.x,0,midpoint.y,0,90,span.y])
const stationViews=[]
for(const {area} of world.parts){
  const station=area.railway?.features.find(o=>o.kind==='station')
  if(!station)continue
  const [x,z]=station.points[0]
  const b=document.createElement('button')
  b.textContent=(station.name??'駅').split(' ')[0]
  b.dataset.station=area.code
  document.querySelector('nav').append(b)
  stationViews.push(views.length)
  views.push([x,1.5,z,(station.type==='south'?0:180)+28-(station.rotation??0),15,26])
}
const focusId = new URLSearchParams(location.search).get('focus')
const selectedRoad=world.roads.find(r=>r.id===focusId)
const selectedPoint=selectedRoad?local(selectedRoad.points[Math.floor(selectedRoad.points.length/2)]):
  world.nodes.find(n=>n.id===focusId)?.p
const focus = focusId && (world.items.find(o=>o.id===focusId)||
  (selectedPoint&&{...position(selectedPoint),kind:'road',rotation:0}))
if (focus) {
  const [x, z] = xy(focus)
  const h = focus.kind==='busStop' ? focus.height+1.05*focus.scale : ['signal', 'pedestrian', 'sign'].includes(focus.kind) ? focus.height : 0
  views.push([x, h, z, 180 + data.bearing - focus.rotation, h ? 6 : 28, focus.kind==='busStop' ? 4*focus.scale : h ? 4 : focus.kind==='road'?48:focus.kind === 'pole' ? 20 : 2.8])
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
  if(n===overview)radius=Math.max(span.y*1.4,span.x*1.08/aspect)
  if (n === 4) {
    const drains = data.drains
    const [i, s, d] = drains.points[drainIndex]??drains.points[0]??[0,1,data.arms[0].start]
    const u = (data.connections?.sections?.arms??data.arms)[i].edges[s > 0 ? 1 : 0] - s * (drains.offset + drains.width / 2)
    const [px, pz] = point(i, u, d)
    target.set(px, 0.01, pz)
    yaw = (-i * 90 - s * 90 + 32) * radians
    radius = Math.max(radius, drains.length * 2.45)
  }
  camera = n === 1 || n === 2 || (n >= 10 && n <= 12) || n === 14 || n===overview ? ortho : perspective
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
  const h=sampleFloor(x,z)
  return model.userData.rail?.floor(x,z,h)??h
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
  if (reporting || !walking || !e.deltaY) return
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
let reporting=false
document.addEventListener('pointerlockchange', syncPointer)
function syncPointer(){
  if(reporting||walking===(document.pointerLockElement===canvas))return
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
}
document.addEventListener('mousemove', (e) => {
  if (reporting || !walking) return
  if (motion.pose.fallen) return
  walkYaw -= e.movementX * 0.0021
  walkPitch = T.MathUtils.clamp(walkPitch - e.movementY * 0.0021, -1.55, 1.55)
})
window.onkeydown = (e) => {
  if (reporting || !walking) return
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
function walkFloor(x,z) {
  const start = performance.now()
  const y = floor(x,z)
  monitor.frame.floor += performance.now() - start
  monitor.frame.floors++
  return y
}
function walkBlocked(x,z) {
  const start = performance.now()
  const hit = blocked(x,z)
  monitor.frame.block += performance.now() - start
  monitor.frame.blocks++
  return hit
}
function walk(dt) {
  const v = new T.Vector3(+keys.has('KeyD') - keys.has('KeyA'), 0, +keys.has('KeyS') - keys.has('KeyW'))
  const sprinting = !fastMode && v.lengthSq() > 0 && (keys.has('ShiftLeft') || keys.has('ShiftRight'))
  sprintWeight = T.MathUtils.lerp(sprintWeight, +sprinting, 1 - Math.exp(-dt * 5.5))
  const speed = fastMode ? 60 / 3.6 : T.MathUtils.lerp(1.52 * 1.3, 3.85 * 1.5, sprintWeight)
  v.normalize().applyAxisAngle(T.Object3D.DEFAULT_UP, walkYaw).multiplyScalar(speed)
  const extension = data.extension.meters
  const bounds = {
    blocked: walkBlocked,
    minX: Math.min(-data.arms[3].end - extension - 4, westX - 45,roadExtent.min.x-10),
    maxX: Math.max(data.arms[1].end + extension + 4, eastX + 42,roadExtent.max.x+10),
    minZ: Math.min(terminalZ - 26, -520,roadExtent.min.y-10),
    maxZ: Math.max(data.arms[2].end + extension + 4,roadExtent.max.y+10),
  }
  const previousX = motion.x, previousZ = motion.z
  const falling = motion.fallTime !== null
  motion.update(dt, v.x, v.z, jumpRequested, walkFloor, bounds)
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
  if (falling) return monitor.frame.floors ? '滑走' : '転倒'
  if (pose.fallen) return '転倒開始'
  if (!pose.grounded) return 'ジャンプ'
  if (!v.lengthSq()) return '静止'
  return fastMode ? '超速' : sprinting ? 'ダッシュ' : '歩行'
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
else select(focus ? views.length - 1 : location.hash==='#station'&&stationViews.length?stationViews[0]:location.hash==='#districts'?overview:13)
let previous = 0, monitor, prefetch=approachDetails(equipment,camera)
let driveBus
function activeCamera() {
  return driveBus?.camera ?? camera
}
function renderFrame(time) {
  const camera = activeCamera()
  if(reporting)return
  if(monitor)prefetch()
  monitor?.begin(time)
  const elapsed = previous ? (time - previous) / 1000 : 0
  const dt = T.MathUtils.clamp(elapsed, 0, 0.066)
  previous = time
  const relight = sky.update(elapsed, settingsDirty)
  const legacyChanged = signals(time / 1000)
  const driving = driveBus?.(dt)
  const switched = equipment.userData.signals(time / 1000,camera) || legacyChanged
  if(driving){
    dirty=true
    renderer.info.reset()
    renderer.info.autoReset=false
  }
  if (!dirty && !walking && !relight && !switched) return
  if (settingsDirty) {
    apply()
    settingsDirty = false
  }
  let mode = driving ? 'バス運転' : '観察'
  if (walking) {
    const start = performance.now()
    mode = walk(dt)
    monitor.frame.move = performance.now() - start
  }
  if(walking||dirty)equipment.userData.updateStreetLights(solarAltitude,data.street,camera)
  // Keep the observer's zoom distance from obscuring the entire cut in fog.
  scene.fog.density = sky.fogDensity * (walking || driving ? 1 : Math.min(1, 23 / radius))
  model.userData.detail(camera)
  vegetation?.userData.detail(camera)
  model.userData.rail?.update(camera,time,solarAltitude<0,sky.wetness)
  if (buildings?.visible) buildings.userData.detail?.(camera)
  // Keep the high-resolution shadow crop around a street-level observer.
  const follow = data.display.buildings && camera.isPerspectiveCamera && camera.position.y < 25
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
  const shadow = renderer.shadowMap.enabled && renderer.shadowMap.needsUpdate
  const drawStart = performance.now()
  if (data.display.ao && renderAO) renderAO(scene, camera)
  else renderer.render(scene, camera)
  if(driving){
    driveBus.measure(renderer.info.render.triangles)
    renderer.info.autoReset=true
  }
  monitor?.end(mode, camera, drawStart, shadow)
  if (!walking && !driving) axes()
  dirty = false
}

await loadingStage('shader', '環境光・空の反射を計算中')
sky.update(0, true)
apply()
settingsDirty = false
await loadingStage('shader', '最初の描画・シェーダーを準備中')
model.userData.detail(camera)
if(buildings?.visible)buildings.userData.detail?.(camera)
await prepareView(renderer,scene,camera,data.display.ao&&renderAO?.prepare)
done('shader')
await loadingStage('frame')
renderFrame(performance.now())
await new Promise(requestAnimationFrame)
finish()
$('#loading').hidden = true
monitor = frameLog($('#fps'))
issueLog({
  world,
  pause(){
    reporting=true
    driveBus?.releaseInput()
    keys.clear()
    drag=null
    jumpRequested=false
    if(document.pointerLockElement===canvas)document.exitPointerLock()
  },
  capture(){
    const camera = activeCamera()
    if(data.display.ao && renderAO)renderAO(scene,camera)
    else renderer.render(scene,camera)
    const {x,z}=camera.position
    return {canvas,camera:camera.clone(),roots:[model,equipment,buildings],
      foot:new T.Vector3(x,floor(x,z),z),
      context:{mode:driveBus?.camera?'バス運転':walking?(monitor.frame.mode??'歩行'):'観察',
        fps:parseFloat($('#fps strong').textContent)||null,
        clock:{...data.clock},weather:{...data.weather},display:{...data.display}}}
  },
  resume(){
    reporting=false
    dirty=true
    previous=0
    monitor.resume()
    if(walking&&document.pointerLockElement!==canvas){
      try{canvas.requestPointerLock()?.catch(syncPointer)}catch{syncPointer()}
    }
  }
})
renderer.setAnimationLoop(renderFrame)
if(location.search.includes('bus=1')){
  const {installBus}=await import('./src/bus.js')
  driveBus=installBus(scene,renderer,floor,blocked,{
    ground:()=>model, pavement:[mats.road,mats.line,mats.walk],
    weather:()=>({dusk:1-T.MathUtils.smoothstep(solarAltitude,-.12,.03),wetness:sky.wetness}),
    posts(){
      const posts=poleBases.slice()
      for(const item of equipment.children){
        if(['pole','signal','pedestrian','sign','busStop','streetLight'].includes(item.userData.kind)){
          posts.push(item.position)
        }
      }
      return posts
    },
    canDrive:()=>!walking && !reporting && !document.pointerLockElement,
    refresh(driving=false){
      $('#orbit').setAttribute('aria-pressed',!driving&&!walking)
      drag=null
      keys.clear()
      dirty=true
      renderer.shadowMap.needsUpdate=true
    }
  })
  for(const button of [$('#walk'),$('#orbit')]){
    button.addEventListener('click',()=>driveBus.leave(),true)
  }
}
