import * as T from '../../three.module.min.js'
import { shared, metal } from './facility-parts.js'
import { bearing, local } from '../geo.js'
import { createSignalController, mergeCables } from '../../fixtures.js'
import { additionalModels } from '../../assets/models/catalog.js'
import { busStopFactory } from './facility-bus-stop.js'
import { roadSign } from './facility-signs.js'
import {stationPlate} from '../legacy-signals.js'
import {localityTexture} from './signal-support.js'
import { facilitySignals } from './facility-signals.js'
import { surfaceFixture, utilityPole, utilitySpan, weeds } from './facility-utilities.js'

const modelAsset = path => new URL(path, new URL('../../assets/models/', import.meta.url)).href

export const models = [
  { id: 'led', kind: 'signal', name: '汎用LED式', orientation: 'horizontal' },
  { id: 'bulb', kind: 'signal', name: '汎用電球式', orientation: 'horizontal' },
  { id: 'legacy-vehicle', kind: 'signal', name: '従来の車両灯器', orientation: 'vertical' },
  { id: 'legacy-pedestrian', kind: 'pedestrian', name: '従来の歩行者灯器', orientation: 'vertical' },
  { id: 'vta', kind: 'signal', name: '京三製作所 VTA', manufacturer: '京三製作所', model: 'VTA', orientation: 'vertical', fallback: 'legacy-vehicle' },
  { id: 'koito-flat', kind: 'signal', name: '小糸 フラット型', manufacturer: '小糸', model: 'フラット型', orientation: 'horizontal', fallback: 'legacy-vehicle' },
  { id: 'pedestrian', kind: 'pedestrian', name: '汎用歩行者用', orientation: 'vertical' },
  { id: 'concrete', kind: 'pole', name: 'コンクリート柱' },
  { id: 'steel', kind: 'pole', name: '鋼管柱' },
  { id: 'high', kind: 'wire', name: '高圧線' },
  { id: 'low', kind: 'wire', name: '低圧線' },
  { id: 'communications', kind: 'wire', name: '通信線' },
  { id: 'round', kind: 'cover', name: '丸型マンホール' },
  { id: 'square', kind: 'cover', name: '角型マンホール' },
  { id: 'cast-grate', kind:'drain',name:'鋳鉄長穴蓋' },
  { id: 'grate', kind: 'drain', name: '並目グレーチング' },
  { id: 'fine-grate', kind: 'drain', name: '細目グレーチング' },
  { id: 'slotted-grate', kind: 'drain', name: 'スリットグレーチング' },
  { id: 'grass', kind: 'grass', name: '草・雑草の株' },
  { id: 'speed', kind: 'sign', name: '最高速度' },
  { id: 'oneway', kind: 'sign', name: '一方通行' },
  { id: 'noentry', kind: 'sign', name: '車両進入禁止' },
  { id: 'direction', kind: 'sign', name: '指定方向外進行禁止' },
  { id: 'stop', kind: 'sign', name: '一時停止' },
].concat(additionalModels.map(model => ({
  ...model,
  url: modelAsset(model.url),
  thumbnail: model.thumbnail ? modelAsset(model.thumbnail) : undefined,
})))

const assetLoads = new Map()
const defaultHeight = { sign: 2.3, pedestrian: 3.6, signal: 5.1, pole: 10.5 }
const modelNorth = bearing([0, 0], [0, -1])
const surfaceKinds = new Set(['cover', 'drain', 'grass'])

async function modelObject(model) {
  if (!assetLoads.has(model.url)) {
    const load = import('../../assets/models/vendor/GLTFLoader.js')
      .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(model.url))
      .then(gltf => gltf.scene)
      .catch(error => {
        assetLoads.delete(model.url)
        throw error
      })
    assetLoads.set(model.url, load)
  }
  return assetLoads.get(model.url)
}

function surfaceSampler(ground) {
  const meshes = []
  ground?.updateWorldMatrix(true, true)
  ground?.traverseVisible((object) => {
    if (!object.isMesh || object.userData.buildingIds || /^(line|marking|grass|cover|drain|void|rust)/i.test(object.name)) return
    const geometry = object.geometry
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    meshes.push([object, geometry.boundingBox.clone().applyMatrix4(object.matrixWorld)])
  })
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0))
  return (x, z) => {
    let result
    for (const [mesh, bounds] of meshes) {
      if (x < bounds.min.x || x > bounds.max.x || z < bounds.min.z || z > bounds.max.z) continue
      ray.ray.origin.set(x, bounds.max.y + 1, z)
      const hit = ray.intersectObject(mesh, false).find(hit =>
        hit.normal?.clone().transformDirection(mesh.matrixWorld).y > 0.4)
      if (hit && (!result || hit.point.y > result.point.y)) result = hit
    }
    return result
  }
}

function levelSurface(group, sampleHeight, yaw, scale, kind) {
  const center = group.position
  const offset = (x, z) => [
    center.x + x * Math.cos(yaw) + z * Math.sin(yaw),
    center.z - x * Math.sin(yaw) + z * Math.cos(yaw),
  ]
  const size = (kind.includes('grate') ? 0.22 : 0.29) * scale
  const sample = (x, z) => sampleHeight(...offset(x, z))?.point.y
  const slope = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.11
    ? (a - b) / (2 * size) : 0
  const slopeX = slope(sample(size, 0), sample(-size, 0))
  const slopeZ = slope(sample(0, size), sample(0, -size))
  const normal = new T.Vector3(-slopeX, 1, -slopeZ).normalize()
  group.quaternion.multiply(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), normal))
  group.position.y += 0.0015
}

function batch(group) {
  const buckets = new Map()
  group.updateMatrixWorld(true)
  for (const item of group.children.slice()) {
    if (['grass','cover','busStop'].includes(item.userData.kind)) continue
    item.traverse(object => {
      if (!object.isMesh || object.isSkinnedMesh || object.morphTargetInfluences || Array.isArray(object.material)) return
      const key = [object.geometry.uuid, object.material.uuid, object.castShadow, object.receiveShadow].join('/')
      if (!buckets.has(key)) buckets.set(key, [])
      buckets.get(key).push(object)
    })
  }
  for (const objects of buckets.values()) {
    if (objects.length < 3) continue
    const [first] = objects
    // Spatial buckets allow instances on individual blocks to be culled.
    const cells = new Map()
    for (const object of objects) {
      const { x, z } = new T.Vector3().setFromMatrixPosition(object.matrixWorld)
      const cell = [Math.floor(x / 64), Math.floor(z / 64)].join('/')
      if (!cells.has(cell)) cells.set(cell, [])
      cells.get(cell).push(object)
    }
    for (const cell of cells.values()) {
      if (cell.length < 3) continue
      const instance = new T.InstancedMesh(first.geometry, first.material, cell.length)
      instance.castShadow = first.castShadow
      instance.receiveShadow = first.receiveShadow
      cell.forEach((object, i) => {
        instance.setMatrixAt(i, object.matrixWorld)
        object.removeFromParent()
      })
      instance.computeBoundingSphere()
      group.add(instance)
    }
  }
}

export async function buildFacilities(items, ground, mats = {}, settings, contacts, surfaces, progress) {
  const group = new T.Group()
  group.name = 'Road facilities'
  group.userData.unavailableModels = []
  let slowSample
  const sampleHeight=(x,z)=>{
    const y=surfaces?.walk.at(x,z)??surfaces?.road.at(x,z)
    if(y!=null)return {point:{y}}
    slowSample??=surfaceSampler(ground)
    return slowSample(x,z)
  }
  const busStops = busStopFactory()
  group.userData.disposeBusStops = busStops.dispose
  const poles = new Map(contacts)
  const lighting={lights:[],diffuser:new T.MeshStandardMaterial({
    color:0xf5edd9,emissive:0xfff4de,emissiveIntensity:settings?0:2,roughness:.38,
  })}
  // WebGL allocates fragment uniforms for every visible light, even at zero intensity.
  const eye=new T.Vector3(),origin=new T.Vector3()
  group.userData.updateStreetLights=(altitude,{operation,luminosity},camera)=>{

    const night=1-T.MathUtils.smoothstep(altitude,-.065,.012)
    const strength=luminosity*(operation===0?night:Number(operation===1))
    lighting.diffuser.emissiveIntensity=4*strength
    if(camera&&strength>0&&lighting.lights.length>8){
      camera.getWorldPosition(eye)
      for(const light of lighting.lights)light.userData.distance=light.getWorldPosition(origin).distanceToSquared(eye)
      lighting.lights.sort((a,b)=>a.userData.distance-b.userData.distance)
    }
    lighting.lights.forEach((light,i)=>{
      light.visible=strength>0&&i<8
      light.intensity=55*strength
    })
  }
  group.userData.disposeStreetLights=()=>lighting.diffuser.dispose()
  const pack = []
  let api
  async function recordFor(id,kind) {
    api ??= await (await import('../signal-pack.js')).runtime()
    const r=await api.getModel(id).catch(error=>{if(!(error instanceof RangeError))throw error})
    const type=['vertical','horizontal'].includes(r?.kind)?'signal':r?.kind
    return r?.available&&type===kind?r:null
  }
  const lamps = facilitySignals(mats, !settings)
  let deadline=performance.now()+30
  for (const [i,item] of items.entries()) {
    if(progress&&performance.now()>deadline){
      progress('equipment',item.scope,i,items.length)
      await new Promise(resolve=>setTimeout(resolve,0))
      deadline=performance.now()+30
    }
    if (item.kind === 'wire' || !Number.isFinite(item.lon) || !Number.isFinite(item.lat)) continue
    const isSignal = item.kind === 'signal' || item.kind === 'pedestrian'
    if (isSignal && (!item.modelId || item.legacyUnchanged)) continue
    const candidates = models.filter(model => model.kind === item.kind)
    let model = item.modelId ? candidates.find(model => model.id === item.modelId) : candidates[0]
    const record=isSignal&&!model&&await recordFor(item.modelId,item.kind)
    if(record){
      model={id:record.id,mountOnly:true}
      if(!item.arm&&item.mountZ==null){
        const {dimensionsFor}=await import('./signal-pack.js')
        const {anchors}=await dimensionsFor(api,record.id)
        model.postDepth=(-(anchors.pole??anchors.arm)[2]+.1)*(item.scale??1)
      }
    }
    if (!model || model.disabled) {
      group.userData.unavailableModels.push(item.modelId)
      continue
    }
    if (model.id === 'speed' && !(Number.isFinite(Number(item.speed)) && Number(item.speed) > 0)) continue
    const [x, z] = local([item.lon, item.lat])
    const sample = item.legacyDatum==null&&item.groundY==null?sampleHeight(x, z):null
    const scale = Number.isFinite(item.scale) && item.scale > 0 ? item.scale : 1
    const height = Number.isFinite(item.height) && item.height >= 0 ? item.height : defaultHeight[item.kind] ?? 0
    const yaw = T.MathUtils.degToRad(180 + modelNorth - (Number.isFinite(item.rotation) ? item.rotation : 0))
    const placement = new T.Group()
    placement.name = item.id ?? model.id
    placement.userData.kind = item.kind
    placement.position.set(x, (item.legacyDatum ?? item.groundY ?? sample?.point.y ?? 0) + (surfaceKinds.has(item.kind) ? height : 0), z)
    placement.rotation.y = yaw
    placement.updateMatrix()
    if (item.kind === 'pole') {
      const contacts = utilityPole(placement, item, model.id, height, scale, sampleHeight, mats,settings?lighting:null)
      for (const points of Object.values(contacts)) {
        for (const point of points) point.applyMatrix4(placement.matrix)
      }
      poles.set(item.id, contacts)
    } else if (isSignal) {
      let object
      if (model.url) {
        try {
          object = await modelObject(model)
        } catch (error) {
          console.warn('Signal model failed to load', model.id, error)
          group.userData.unavailableModels.push(model.id)
          continue
        }
      }
      if (model.fallback) group.userData.unavailableModels.push(model.id)
      const plate=item.locality===undefined?stationPlate(item.id):item.locality
      const locality=!item.useLegacyArm&&plate?.confirmed?await localityTexture(plate):null
      const main={placement,item,height,scale,record}
      if(record)pack.push(main)
      if(item.kind==='signal'&&item.arrowHead){
        const arrow=item.arrowHead
        const aux=await recordFor(arrow.modelId,'arrow')
        if(arrow.parentId===item.id&&aux&&arrow.direction!=='off'&&api.statesFor(aux).includes(arrow.direction)){
          pack.push({...main,parent:main,record:aux})
        }else group.userData.unavailableModels.push(arrow.modelId)
      }
      lamps.signal(placement, item.arrowHead?{...item,arrow:''}:item, { ...model, id: model.fallback ?? model.id, object, locality }, height, scale)
    } else if (item.kind === 'busStop') {
      try {
        const object = await modelObject(model)
        placement.position.y += height
        placement.scale.setScalar(scale)
        placement.updateMatrix()
        placement.add(busStops.create(object,item))
      } catch (error) {
        console.warn('Bus stop model failed to load', model.id, error)
        group.userData.unavailableModels.push(model.id)
        continue
      }
    } else if (item.kind === 'sign') {
      roadSign(placement, item, model.id, height, scale)
    } else if (item.kind === 'grass') {
      placement.scale.setScalar(scale)
      weeds(placement, item, mats)
    } else {
      levelSurface(placement, sampleHeight, yaw, scale, model.id)
      placement.scale.setScalar(scale)
      if(item.kind==='cover'){
        const detail=new T.Group(), lod=new T.LOD()
        // LOD objects outside the approach radius need only their disk.
        const prepare=()=>{
          if(!detail.children.length)surfaceFixture(detail,model.id,mats)
        }
        if(!progress)prepare()
        else {
          lod.prepare=()=>{prepare();lod.prepare=null}
          ;(group.userData.approach??=[]).push(lod)
          const eye=new T.Vector3()
          lod.update=function(camera){
            if(this.prepare&&this.getWorldPosition(eye).distanceTo(camera.position)<40*camera.zoom)this.prepare()
            T.LOD.prototype.update.call(this,camera)
          }
        }
        const disk=shared('cover/lod/'+model.id,()=>(
          model.id==='round'?new T.CircleGeometry(.31,16):new T.PlaneGeometry(.53,.53)
        ).rotateX(-Math.PI/2))
        const far=new T.Mesh(disk,shared('cover/lod/mat',()=>metal(0x393937,.85)))
        far.position.y=.006
        lod.addLevel(detail,0)
        lod.addLevel(far,24,.12)
        lod.addLevel(new T.Group(),135,.08)
        placement.add(lod)
      }else surfaceFixture(placement, model.id, mats,item)
    }
    group.add(placement)
  }
  const runs = new Map()
  for (const item of items) {
    if (item.kind !== 'wire') continue
    const span = new T.Group()
    span.name = item.id ?? 'wire'
    utilitySpan(span, poles.get(item.from), poles.get(item.to), item.modelId ?? 'high', item.scale > 0 ? item.scale : 1)
    for (const strand of span.children) {
      const { x, y, z } = strand.position
      const key = [Math.floor(x / 96), Math.floor(z / 96)].join('/')
      if (!runs.has(key)) runs.set(key, { material: strand.material, tubes: [] })
      runs.get(key).tubes.push(strand.geometry.translate(x, y, z))
    }
  }
  for (const { material, tubes } of runs.values()) {
    const cables = new T.Mesh(mergeCables(tubes), material)
    cables.castShadow = true
    cables.name = 'district-overhead-lines'
    cables.userData.disposeGeometry = true
    group.add(cables)
  }
  if (settings) {
    group.userData.signals = createSignalController({ signals: settings }, lamps.lenses, {})
    group.userData.signals(0)
  } else {
    for (const { lens, i } of lamps.lenses) lens.emissiveIntensity = i === 0 ? 1.65 : 0.008
    group.userData.signals = () => false
  }
  lighting.lights.forEach((light,i)=>light.visible=i<8)
  // These indices and the emergency raycaster are only needed during
  // placement. Do not retain the whole surface graph via LOD callbacks.
  surfaces=null
  slowSample=null
  batch(group)
  if(pack.length){
    const {mountPack}=await import('./signal-pack.js')
    await mountPack(group,pack,settings,createSignalController)
  }
  return group
}
