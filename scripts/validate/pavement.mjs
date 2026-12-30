import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import * as T from '../../three.module.min.js'
import {presets,surfaceWater} from '../../atmosphere.js'
import {setPavement} from '../../materials.js'
// panel.js installs icons at module load. The profile logic needs no actual DOM.
globalThis.document={querySelectorAll:()=>[]}
const {restoreSettings}=await import('../../panel.js')
delete globalThis.document

const fresh=()=>JSON.parse(readFileSync('junction.json','utf8'))
const base=fresh().display
const [rain,fog]=[presets[4][8],presets[5][8]]
assert.ok(base.roughness>=.90 && base.roughness<=.98)
assert.ok(base.wetReflection>base.reflection&&base.wetRoughness<base.roughness)
assert.equal(surfaceWater(undefined,rain,0),rain)
assert.equal(surfaceWater(rain,0,0),rain)
assert.equal(surfaceWater(0,rain,10),rain)
assert.equal(surfaceWater(rain,fog,200),fog)
for(const fps of [12,60,120]){
  let wet=rain
  for(let i=0;i<40*fps;i++)wet=surfaceWater(wet,0,1/fps)
  assert.ok(Math.abs(wet-surfaceWater(rain,0,40))<1e-9)
  assert.ok(surfaceWater(wet,rain,.25)>wet)
  assert.equal(surfaceWater(wet,0,90),0)
}
const prior={roughness:1,reflection:.18,wetReflection:.25,wetRoughness:.82}
for(const display of [prior,{...prior,roughness:.86}]){
  globalThis.localStorage={getItem:()=>JSON.stringify({version:1,settings:{display}})}
  const data=fresh()
  restoreSettings(data)
  assert.equal(data.display.roughness,display===prior?base.roughness:.86)
}
const asphalt=()=>{
  const m=new T.MeshStandardMaterial({map:new T.Texture(),normalMap:new T.Texture(),roughnessMap:new T.Texture()})
  m.userData={meters:2,normalMap:m.normalMap,brightness:1,relief:.5,water:{value:0},reflection:{value:0}}
  return m
}
const mats={road:asphalt(),walk:asphalt(),line:new T.MeshStandardMaterial()}
for(const wet of [0,rain,.4,0]){
  setPavement(mats,base,wet)
  for(const m of [mats.road,mats.walk]){
    assert.equal(m.metalness,0)
    assert.equal(m.userData.water.value,wet)
    assert.equal(m.normalMap,m.userData.normalMap)
    assert.equal(m.userData.reflection.value,T.MathUtils.lerp(base.reflection,base.wetReflection,wet))
    assert.equal(m.roughness,T.MathUtils.lerp(base.roughness,base.wetRoughness,wet))
  }
  assert.equal(mats.line.roughness,.85)
}
console.log('Pavement defaults, profiles, moisture and texture channels OK')
