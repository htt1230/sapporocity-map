import * as T from './three.module.min.js'
import { pavement } from './surface.js'

function pattern(size, paint) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  let seed = 5961
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  paint(ctx, random)
  const map = new T.CanvasTexture(canvas)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.anisotropy = 8
  map.colorSpace = T.SRGBColorSpace
  return map
}

function agedSurface() {
  return pattern(2048, (ctx, r) => {
    ctx.fillStyle = '#f9f8f6'
    ctx.fillRect(0, 0, 2048, 2048)
    for (let i = 0; i < 3800; i++) {
      const x = r() * 2048,
        y = r() * 2048,
        s = 5 + r() * 78
      const grad = ctx.createRadialGradient(x, y, 0, x, y, s)
      grad.addColorStop(0, '#38251408')
      grad.addColorStop(1, '#38251400')
      ctx.fillStyle = grad
      ctx.fillRect(x - s, y - s, s * 2, s * 2)
    }
    for (let i = 0; i < 105; i++) {
      let x = r() * 2048,
        y = r() * 2048,
        angle = r() * 6.28
      ctx.beginPath()
      ctx.moveTo(x, y)
      for (let j = 0; j < 10 + r() * 26; j++) {
        angle += 0.85 * (r() - 0.5)
        x += 5 * Math.cos(angle)
        y += 5 * Math.sin(angle)
        ctx.lineTo(x, y)
      }
      ctx.lineWidth = 0.3 + r() * 0.85
      ctx.strokeStyle = '#1a171350'
      ctx.stroke()
    }
  })
}

function patchMask(data) {
  const mask = pattern(2048, (ctx, r) => {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 2048, 2048)
    ctx.translate(1024, 1024)
    ctx.scale(42.667, -42.667)
    ctx.strokeStyle = '#999999'
    ctx.lineWidth = 0.033
    ctx.beginPath()
    for (const z of [-4.75, 4.42]) {
      ctx.moveTo(-7.3, z)
      for (let x = -7.3; x < 7.3; x += 0.17) ctx.lineTo(x, z + r() * 0.035)
    }
    ctx.stroke()
    for (const [x, z, w, h] of data.repairs) {
      ctx.fillStyle = '#949494'
      ctx.beginPath()
      const corners = [
        [x - w / 2, z - h / 2],
        [x + w / 2, z - h / 2],
        [x + w / 2, z + h / 2],
        [x - w / 2, z + h / 2],
      ]
      for (let j = 0; j < 4; j++) {
        const a = corners[j],
          b = corners[(j + 1) % 4]
        for (let s = 0; s < 1; s += 0.04)
          ctx.lineTo(
            a[0] + s * (b[0] - a[0]) + (r() - 0.5) * 0.07,
            a[1] + s * (b[1] - a[1]) + (r() - 0.5) * 0.075,
          )
      }
      ctx.closePath()
      ctx.fill()
    }
  })
  mask.colorSpace = T.NoColorSpace
  return mask
}

// Each triangular grid vertex owns one stable offset shared by every PBR channel.
// Take derivatives before shifting UVs to avoid mip seams across triangles.
const randomPaving = `
vec2 pavingOffset(vec2 cell) {
  vec3 p = fract(cell.xyx * vec3(.1031,.1030,.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xx + p.yz) * p.zy);
}
vec4 pavingTile(sampler2D tex, vec2 uv, vec2 cell, vec2 dx, vec2 dy, bool normalTex) {
  vec2 offset = pavingOffset(cell);
  float a = offset.y * 6.2831853;
  mat2 rot = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec4 t = textureGrad(tex, rot * uv + offset, rot * dx, rot * dy);
  if (normalTex) t.xy = transpose(rot) * (t.xy - .5) + .5;
  return t;
}
vec4 pavingSample(sampler2D tex, vec2 uv, bool normalTex) {
  vec2 grid = mat2(1.,0.,-.57735,1.1547) * uv * 1.72;
  vec2 cell = floor(grid);
  vec2 f = fract(grid);
  float k = step(1., f.x + f.y);
  vec3 w = vec3(abs(1.-f.x-f.y), abs(f.x-k), abs(f.y-k));
  w *= w;
  w /= dot(w, vec3(1.));
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  return w.x * pavingTile(tex, uv, cell+k, dx, dy, normalTex)
       + w.y * pavingTile(tex, uv, cell+vec2(1.-k,k), dx, dy, normalTex)
       + w.z * pavingTile(tex, uv, cell+vec2(k,1.-k), dx, dy, normalTex);
}`

function varyPaving(shader) {
  shader.fragmentShader = randomPaving + shader.fragmentShader
  for (const chunk of ['map_fragment', 'normal_fragment_maps', 'roughnessmap_fragment']) {
    const source = T.ShaderChunk[chunk].replace(
      /texture2D\(\s*(map|normalMap|roughnessMap),\s*(\w+)\s*\)/g,
      (_, tex, uv) => `pavingSample(${tex}, ${uv}, ${tex === 'normalMap'})`,
    )
    shader.fragmentShader = shader.fragmentShader.replace('#include <' + chunk + '>', source)
  }
}

// The rough textures have a measured mean of 0.77. Use their local deviation,
// so the panel controls the centre of the distribution, not an upper bound.
const waterNoise = `
float asphaltNoise(vec2 p) {
  vec2 a=floor(p), b=fract(p);
  b=b*b*(3.-2.*b);
  return mix(mix(pavingOffset(a).x,pavingOffset(a+vec2(1,0)).x,b.x),
             mix(pavingOffset(a+vec2(0,1)).x,pavingOffset(a+1.).x,b.x),b.y);
}`

function pavementResponse(shader,mat,isRoad) {
  const {water,reflection}=mat.userData
  shader.uniforms.asphaltWater=water
  shader.uniforms.asphaltReflection=reflection
  if(isRoad)shader.fragmentShader=shader.fragmentShader.replace('void main()',waterNoise+'\nvoid main()')
  const puddles=isRoad ? `
    // Small persistent hollows, independent of mesh splits and texture scale.
    if(asphaltWater>.50){
      vec2 q=worldXZ*vec2(.72,.82);
      float low=.68*asphaltNoise(q)+.23*asphaltNoise(q*2.85)+.09*asphaltNoise(q*9.);
      float threshold=mix(.96,.69,smoothstep(.50,.93,asphaltWater));
      float edge=.026+min(.10,length(fwidth(worldXZ))*.09);
      pool=smoothstep(threshold-edge,threshold+edge,low)
        *smoothstep(.50,.87,asphaltWater);
    }` : ''
  shader.fragmentShader='uniform float asphaltWater, asphaltReflection;\n'+shader.fragmentShader
    .replace('#include <lights_physical_fragment>',`
      float pool=0.;
      ${puddles}
      #ifdef USE_ROUGHNESSMAP
        float grain=clamp((texelRoughness.g-.77)*.75,-.05,.045);
        roughnessFactor=clamp(roughness+grain,.2,1.);
      #endif
      roughnessFactor=mix(roughnessFactor,.29,pool);
      normal=normalize(mix(normal,nonPerturbedNormal,pool*.89));
      diffuseColor.rgb*=(1.-.34*asphaltWater)*(1.-.19*pool);
      #include <lights_physical_fragment>`)
    .replace('#include <aomap_fragment>',`
      #include <aomap_fragment>
      // MeshStandardMaterial has no specularIntensity. Scale only its specular
      // lobes, including grazing reflections. Keep diffuse sky lighting intact.
      float glint=mix(mix(.12,.69,asphaltWater),.96,pool);
      reflectedLight.directSpecular*=glint;
      reflectedLight.indirectSpecular*=glint*asphaltReflection;`)
}

async function asphalt(id, { meters, brightness, relief }, loader) {
  const [map, normalMap, roughnessMap] = await Promise.all(
    ['diff', 'nor_gl', 'rough'].map(async (channel) => {
      const filename = 'asphalt_' + id + '_' + channel + '_2k.jpg'
      const texture = await loader.loadAsync('./assets/' + filename).catch(() => {
        throw new Error('舗装素材を読み込めません: ' + filename)
      })
      texture.colorSpace = channel === 'diff' ? T.SRGBColorSpace : T.NoColorSpace
      texture.wrapS = texture.wrapT = T.RepeatWrapping
      texture.anisotropy = 8
      return texture
    }),
  )
  const mat = new T.MeshStandardMaterial({
    map,
    normalMap,
    roughnessMap,
    // Standard has no clear coat. The asphalt and water are both dielectrics.
    metalness: 0,
    roughness: .95,
    vertexColors: true,
    side: T.DoubleSide,
  })
  mat.userData = { meters, normalMap, brightness, relief, water:{value:0}, reflection:{value:0} }
  return mat
}

export function setPavement(mats, display, wet) {
  for (const mat of [mats.road, mats.walk, mats.line]) {
    const surface = mat === mats.line ? mats.road : mat
    const { meters, normalMap, brightness, relief } = surface.userData
    const enabled = display.normals ? normalMap : null
    if (mat.normalMap !== enabled) {
      mat.normalMap = enabled
      mat.needsUpdate = true
    }
    const paint = mat === mats.line
    mat.normalScale.setScalar(display.normal * relief * (paint ? 0.4 : 1) * (1 - wet * 0.22))
    mat.roughness = paint
      ? 0.85
      : T.MathUtils.lerp(display.roughness, display.wetRoughness, wet)
    if (paint) {
      mat.envMapIntensity = .3
      continue
    }
    // With scene.environment, r180 reads scene.environmentIntensity instead
    // of mat.envMapIntensity. Apply the local factor in the pavement shader.
    mat.userData.water.value = wet
    mat.userData.reflection.value = T.MathUtils.lerp(display.reflection,display.wetReflection,wet)
    for (const tex of [mat.map, normalMap, mat.roughnessMap])
      tex.repeat.setScalar(4 / (meters * display.scale))
    mat.color.setScalar(brightness)
  }
}

export async function materials(data, manager, beforeProcedural = () => {}) {
  const loader = new T.TextureLoader(manager)
  const [road, walk] = await Promise.all([
    asphalt('01', { meters: 2.08, brightness: 1.06, relief: 0.55 }, loader),
    asphalt('02', { meters: 3, brightness: 1.28, relief: 0.44 }, loader),
  ])
  await beforeProcedural()
  const concrete = pavement(155, 941)
  for (const map of [concrete.map, concrete.normalMap, concrete.roughnessMap, concrete.aoMap])
    map.repeat.setScalar(2.4)
  const age = agedSurface(),
    patches = patchMask(data)
  for (const mat of [road, walk]) {
    const tint = mat === road ? 'vec3(1.02,.995,.99)' : 'vec3(1.03,.99,.94)'
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.ageMap = { value: age }
      shader.fragmentShader =
        'uniform sampler2D ageMap;\n' +
        shader.fragmentShader.replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          float gray = dot(diffuseColor.rgb, vec3(.299,.587,.114));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(gray), .90) * ${tint};
          diffuseColor.rgb *= mix(vec3(1.), pavingSample(ageMap,vMapUv*0.27,false).rgb, .52);`,
        )
      varyPaving(shader)
      pavementResponse(shader,mat,mat===road)
    }
  }
  const ageWalk = walk.onBeforeCompile
  walk.onBeforeCompile = (shader) => {
    ageWalk(shader)
    shader.vertexShader =
      'varying vec2 pavementXZ;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n pavementXZ=position.xz;',
      )
    shader.fragmentShader =
      'varying vec2 pavementXZ;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      vec2 patchDist = abs(pavementXZ - vec2(-6.1,-15.3)) - vec2(.53,.88);
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.138,.128,.117),.47);
      float border = max(patchDist.x,patchDist.y) + .08*(diffuseColor.r-.2);
      diffuseColor.rgb *= .74+.26*smoothstep(-.009,.009,border);
      float sand = (1.-smoothstep(.74,.9,vColor.r))*smoothstep(.05,.25,diffuseColor.r);
      diffuseColor.rgb += sand*vec3(.026,.019,.012);`,
      )
  }
  // The curb is double sided for viewing. Only the back faces should
  // cast sun shadows, otherwise the lit bevel shadows itself in diagonal bands.
  concrete.shadowSide = T.BackSide
  concrete.normalScale.setScalar(0.24)
  concrete.roughness = 0.86
  concrete.color.set(0xfff7e8)
  const paint = pattern(1024, (c, r) => {
    c.fillStyle = '#f2f1e6'
    c.fillRect(0, 0, 1024, 1024)
    for (let i = 0; i < 78000; i++) {
      const x = r() * 1024,
        y = r() * 1024
      c.fillStyle = i % 4 ? '#797b7466' : '#393734bf'
      c.fillRect(x, y, r() * 4, r() * 5)
    }
    for (let i = 0; i < 190; i++) {
      const x = r() * 1024,
        y = r() * 1024,
        s = 2 + r() * 17
      c.fillStyle = '#585750c9'
      for (let k = 0; k < 95; k++) c.fillRect(x + r() * s, y + r() * s * 1.7, r() * 4, r() * 4)
    }
  })
  const standard = (color, roughness = 1, metalness = 0) =>
    new T.MeshStandardMaterial({ color, side: T.DoubleSide, roughness, metalness })
  const line = standard(0xfbfaf0, 0.85)
  line.map = paint
  line.normalMap = road.normalMap
  line.normalScale.setScalar(0.28)
  line.polygonOffset = true
  line.polygonOffsetFactor = -1
  line.polygonOffsetUnits = -2
  for (const mat of [road, line]) {
    const existing = mat.onBeforeCompile
    const code =
      mat === road
        ? 'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.125,.121,.12),.22)*mask;'
        : `
 if(mask<.79)discard;
 float loss=smoothstep(0.07,0.21,abs(worldXZ.y));
 if(abs(worldXZ.x)>11.1 && loss<1.0){
 diffuseColor.rgb*=.52+.32*loss;
 }`
    mat.customProgramCacheKey = () => (mat === road ? 'roadPatch' : 'paintPatch')
    mat.onBeforeCompile = (shader) => {
      existing.call(mat, shader)
      shader.uniforms.patchMap = { value: patches }
      shader.vertexShader =
        'varying vec2 worldXZ;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n worldXZ=position.xz;',
        )
      shader.fragmentShader =
        'varying vec2 worldXZ; uniform sampler2D patchMap;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\n float mask=1.; if(all(lessThan(abs(worldXZ),vec2(24.)))) mask=texture2D(patchMap,worldXZ/48.+.5).r;' + code,
        )
    }
  }
  const zinc = standard(0xc0c5c6, 0.38, 0.81)
  zinc.vertexColors = true
  zinc.roughnessMap = concrete.roughnessMap
  zinc.normalMap = concrete.normalMap
  zinc.normalScale.setScalar(0.08)
  const iron = standard(0x966f54, 0.79, 0.28)
  iron.vertexColors = true
  iron.map = pattern(512, (ctx, random) => {
    ctx.fillStyle = '#e7d8c7'
    ctx.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 45000; i++) {
      ctx.fillStyle = i % 3 ? '#622d1933' : '#fff9e666'
      ctx.fillRect(random() * 512, random() * 512, 1 + random() * 4, 1 + random() * 4)
    }
  })
  iron.map.repeat.setScalar(9)
  iron.normalMap = concrete.normalMap
  iron.normalScale.setScalar(0.32)
  const cover = iron.clone()
  cover.color.set(0x928778)
  cover.metalness = 0.56
  cover.roughness = 0.61
  const slab = standard(0x9a9b9b)
  slab.map = walk.map
  const joint = standard(0x494641)
  joint.shadowSide = T.BackSide
  const grass = standard(0xffffff, 0.91)
  grass.vertexColors = true
  return {
    road,
    walk,
    concrete,
    line,
    zinc,
    iron,
    cover,
    slab,
    joint,
    grass,
    void: standard(0x111416),
    rust: standard(0x625b50, 0.76, 0.35),
  }
}
