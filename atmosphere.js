import * as T from './three.module.min.js'
import { Sky } from './assets/Sky.js'
import './assets/suncalc.js'
import { setPavement } from './materials.js'

// coverage, density, base, depth, kind, beam, ambient, fog, wetness, penumbra
export const presets = [
  [0, 0.6, 1500, 320, 0, 3.8, 0.82, 0.0012, 0, 1],
  [0.32, 0.75, 1100, 430, 0, 3.55, 0.93, 0.002, 0, 1.5],
  [0.64, 0.45, 2400, 250, 2, 2.7, 1.15, 0.003, 0, 2.6],
  [0.91, 1.12, 750, 590, 1, 1.1, 1.42, 0.004, 0, 4],
  [1, 1.65, 420, 760, 1, 0.65, 1.04, 0.009, 0.93, 5],
  [0.94, 0.9, 160, 310, 1, 0.75, 1.35, 0.037, 0.33, 5],
]

const rad = Math.PI / 180
const jst = (date) => new Date(+date + 9 * 3600000).toISOString()
const hm = (date) => jst(date).slice(11, 16)
const smooth = T.MathUtils.smoothstep
function direction(degrees, bearing, altitude = 0) {
  const angle = (degrees - bearing) * rad
  const c = Math.cos(altitude)
  return new T.Vector3(Math.sin(angle) * c, Math.sin(altitude), -Math.cos(angle) * c)
}

// Periodic value noise with mipmaps. The sky and pavement sample the same moving field.
function noiseTexture() {
  let seed = 731
  const size = 512
  const values = new Float32Array(size * size)
  for (let n = 4; n <= 256; n *= 2) {
    const grid = Float32Array.from({ length: n * n }, () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      return seed / 4294967296 - 0.5
    })
    const get = (x, y) => grid[(y % n) * n + (x % n)]
    for (let i = 0; i < values.length; i++) {
      const u = ((i % size) * n) / size,
        v = (Math.floor(i / size) * n) / size
      const x = Math.floor(u),
        y = Math.floor(v)
      const k = smooth(u - x, 0, 1)
      const row = (j) => T.MathUtils.lerp(get(x, j), get(x + 1, j), k)
      values[i] += T.MathUtils.lerp(row(y), row(y + 1), smooth(v - y, 0, 1)) * (4 / n) ** 0.59
    }
  }
  const bytes = Uint8Array.from(values, (v) => T.MathUtils.clamp(128 + v * 149, 0, 255))
  const tex = new T.DataTexture(bytes, size, size, T.RedFormat)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.generateMipmaps = true
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.needsUpdate = true
  return tex
}

const field = `
uniform sampler2D cloudNoise;
uniform vec2 drift, stretch;
uniform vec3 sunlight;
uniform float cover, density, baseHeight, depth, daylight, haze;
uniform bool simple;
float cloud(vec2 p, float h, float lod) {
  vec2 uv = (p-drift)*stretch;
  float n = textureLod(cloudNoise,uv+h*vec2(.043,.016),lod).r;
  if(!simple) n += .32*(textureLod(cloudNoise,uv*3.7-h*.13,lod+1.).r-.5);
  float edge = abs(2.*h-1.);
  float shape = n + cover - .98 - edge*edge*.24;
  return smoothstep(-.12,.12,shape)*min(1.,cover*6.);
}
float opticalDepth(vec3 pos, vec3 ray) {
  float slope = max(.08,ray.y);
  float lod = clamp(log2(.38/slope)*1.45,0.,3.5);
  float total = 0.;
  int count = simple ? 1 : 10;
  for(int i=0;i<10;i++) {
    if(i>=count) break;
    float h = (float(i)+.5)/float(count);
    vec2 p = pos.xz+ray.xz*(baseHeight+depth*h-pos.y)/slope;
    total += cloud(p,h,lod);
  }
  return total/float(count)*density*depth*.005/max(.32,slope);
}
`
const skyColor = `
  vec3 night = vec3(.011,.019,.039);
  vec3 skyLight = mix(night,retColor*vec3(.30,.55,.95),daylight);
  vec3 mist = mix(night,vec3(.56,.68,.83),daylight);
  if(direction.y>0. && cover>0.) {
    float optical = opticalDepth(cameraPosition,direction);
    float trans = exp(-optical);
    float glow = pow(max(0.,cosTheta),8.);
    vec3 light = mix(vec3(1.,.54,.31),vec3(1.),smoothstep(.01,.31,sunlight.y));
    float edgeLight = exp(-.42*optical);
    float sideLight = .5+.5*dot(direction,sunlight);
    vec3 clouds = mix(night*1.2, vec3(.26,.29,.32)+light*(.58+glow+.37*sideLight)*edgeLight,daylight);
    skyLight = skyLight*trans + clouds*(1.-trans);
  }
  skyLight = mix(skyLight,mist,max(haze,1.-smoothstep(.015,.23,direction.y)));
  gl_FragColor = vec4(skyLight,1.);
`

// Surface water follows elapsed real seconds, independently of the solar clock.
// Starting in rain loads an already wet street. Subsequent changes are continuous.
export function surfaceWater(current,target,seconds) {
  if(current==null)return target
  const step=Math.max(0,seconds)*(target>current?1/10:1/105)
  return current<target ? Math.min(target,current+step) : Math.max(target,current-step)
}

export function atmosphere(renderer, scene, data, mats, sun, plane, signFace, updateStreetLights) {
  const sky = new Sky()
  sky.scale.setScalar(900)
  scene.add(sky)
  scene.fog = new T.FogExp2(0xcbd7e6)
  const fill = new T.HemisphereLight(0xe5efff, 0xafaba5)
  scene.add(fill)
  const shared = {
    cloudNoise: { value: noiseTexture() },
    drift: { value: new T.Vector2() },
    stretch: { value: new T.Vector2() },
    sunlight: { value: new T.Vector3() },
    cover: { value: 0 },
    density: { value: 0 },
    baseHeight: { value: 0 },
    depth: { value: 0 },
    daylight: { value: 1 },
    simple: { value: false },
    haze: { value: 0 },
  }
  const u = sky.material.uniforms
  Object.assign(u, shared)
  sky.material.fragmentShader =
    field + sky.material.fragmentShader.replace('gl_FragColor = vec4( retColor, 1.0 );', skyColor)
  for (const mat of [mats.road, mats.walk, mats.concrete, mats.line, mats.zinc, mats.iron, mats.grass, mats.meadow, plane.material, signFace].filter(Boolean)) {
    const compile = mat.onBeforeCompile
    const key = mat.customProgramCacheKey()
    mat.customProgramCacheKey = () => key + 'Cloud'
    mat.onBeforeCompile = (shader) => {
      compile.call(mat, shader)
      Object.assign(shader.uniforms, shared)
      shader.vertexShader =
        'varying vec3 cloudPoint;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n cloudPoint=(modelMatrix*vec4(transformed,1.)).xyz;\n#ifdef USE_INSTANCING\ncloudPoint=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;\n#endif\n',
        )
      shader.fragmentShader =
        field +
        'varying vec3 cloudPoint;\n' +
        shader.fragmentShader.replace(
          '#include <lights_fragment_begin>',
          // Cloud attenuation belongs to sunlight alone, even at dusk.
          T.ShaderChunk.lights_fragment_begin.replace(
            'getDirectionalLightInfo( directionalLight, directLight );',
            `getDirectionalLightInfo( directionalLight, directLight );
             if (cover > 0. && sunlight.y > 0.) {
               directLight.color *= .13 + .87 * exp(-opticalDepth(cloudPoint, sunlight));
             }`,
          ),
        )
    }
  }
  const envScene = new T.Scene()
  const envSky = new T.Mesh(sky.geometry, sky.material)
  envSky.scale.setScalar(90)
  envScene.add(envSky)
  const pmrem = new T.PMREMGenerator(renderer)
  let env,
    envKey,
    instant,
    previousMinute,
    fogDensity,
    lastCloudFrame = 0
  const hasPavement=!!(mats.road && mats.walk && mats.line)
  let water,appliedWater
  function setTime() {
    const c = data.clock
    instant = c.live ? Date.now() : Date.parse(c.date + 'T' + c.time + ':00+09:00')
  }
  setTime()
  function update(dt, force) {
    const w = data.weather,
      c = data.clock
    if (c.live) instant = Date.now()
    else if (!c.paused) instant += dt * 1000 * c.rate
    if (instant >= Date.parse('2100-01-01T00:00:00+09:00')) {
      instant = Date.parse('1900-01-01T00:00:00+09:00')
    }
    const date = new Date(instant)
    const minute = Math.floor(instant / 60000)
    const moving = w.coverage * w.density * w.speed * w.velocity > 0
    if (moving) {
      const wind = direction(w.wind + 180, data.bearing)
      shared.drift.value.addScaledVector(new T.Vector2(wind.x, wind.z), dt * w.speed * w.velocity)
    }
    let pavementChanged=false
    if(hasPavement){
      const target=presets[w.preset][8]
      water=surfaceWater(water,target,dt)
      // Quantize updates to avoid forcing a full redraw for every tiny step.
      if(force || appliedWater==null || Math.abs(water-appliedWater)>=.002 ||
          (water===target && appliedWater!==water)){
        setPavement(mats,data.display,water)
        appliedWater=water
        pavementChanged=true
      }
    }
    // Cap idle cloud-only redraws. Walking and orbit input still draw every frame.
    if (!force && minute === previousMinute) {
      const now = performance.now()
      if (!moving || now - lastCloudFrame < 1000 / 24) return pavementChanged
      lastCloudFrame = now
      return true
    }
    previousMinute = minute
    c.date = jst(date).slice(0, 10)
    c.time = hm(date)
    for (const name of ['date', 'time']) {
      const input = document.getElementById(name)
      if (document.activeElement !== input) input.value = c[name]
    }
    // SunCalc 1.9.0 uses radians, south zero and positive west.
    const pos = window.SunCalc.getPosition(date, ...data.center)
    const times = window.SunCalc.getTimes(new Date(c.date + 'T12:00:00+09:00'), ...data.center)
    const azimuth = (pos.azimuth / rad + 180) % 360
    const dir = direction(azimuth, data.bearing, pos.altitude)
    document.querySelector('#solar').textContent =
      '高度 ' +
      (pos.altitude / rad).toFixed(1) +
      '°　方位 ' +
      azimuth.toFixed(1) +
      '°\n日の出 ' +
      hm(times.sunrise) +
      '　日の入り ' +
      hm(times.sunset)
    const [, , , , , beam, ambient, fog, , soft] = presets[w.preset]
    const day = smooth(dir.y, -0.13, 0.07)
    const high = smooth(dir.y, 0, 0.45)
    const haze = Math.min(0.94, fog * 21)
    updateStreetLights(dir.y)
    sun.position.copy(dir).multiplyScalar(65).add(sun.target.position)
    sun.color.set(0xff8d49).lerp(new T.Color(0xfff8eb), high)
    sun.intensity = beam * smooth(dir.y, 0, 0.13)
    sun.shadow.radius = soft
    sun.shadow.intensity = (1 - w.coverage * 0.32) * day
    renderer.shadowMap.needsUpdate = true
    fill.intensity = 0.38 + ambient * day * (0.31 + 0.41 * high)
    renderer.toneMappingExposure = 1.05 + (1 - day) * 0.85
    fill.color.set(0xacbcd6).lerp(new T.Color(0xfff8ee), day)
    scene.fog.color.setRGB(0.011, 0.019, 0.039).lerp(new T.Color(0.56, 0.68, 0.83), day)
    fogDensity = fog
    scene.environmentIntensity = 0.12 + day * ambient * 0.38
    u.sunPosition.value.copy(dir).multiplyScalar(450000)
    u.rayleigh.value = 2.25
    u.turbidity.value = 3 + 6 * w.coverage
    u.mieCoefficient.value = 0.004 + w.coverage * 0.004
    shared.sunlight.value.copy(dir)
    shared.stretch.value.set(w.kind === 2 ? 0.00017 : 0.000255, w.kind === 1 ? 0.00019 : 0.00029)
    shared.cover.value = w.coverage
    shared.density.value = w.density
    shared.baseHeight.value = w.base
    shared.depth.value = w.depth
    shared.daylight.value = day
    shared.haze.value = haze
    shared.simple.value = w.simple
    const key = [
      Math.floor(minute / 10),
      w.preset,
      w.kind,
      w.coverage,
      w.density,
      w.base,
      w.depth,
      w.simple,
    ].join('/')
    if (key !== envKey) {
      envKey = key
      env?.dispose()
      env = pmrem.fromScene(envScene, 0.035, 0.1, 150, { size: 64 })
      scene.environment = env.texture
    }
    return true
  }
  return {
    update,
    setTime,
    get wetness(){return water??0},
    get fogDensity() {
      return fogDensity
    },
  }
}
