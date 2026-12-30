import * as T from '../../three.module.min.js'
import {resolveSurvey} from '../../src/generators/housing-survey.js'
import {residences} from '../../src/generators/housing.js'
import {buildMeadow} from '../../src/generators/meadow.js'
import {geo} from '../../src/geo.js'

// Retain the map's coordinates through all placement and material operations.
// The final parent translation puts the lot datum at the library origin.
export function houseModel(record,previous){
  const {profile,footprint,survey,origin:[x,z]}=record
  const fgd={buildings:{[profile.index]:footprint}}
  const housing={houses:[profile]}
  const {models,sites,issues}=resolveSurvey(fgd,housing,survey)
  if(issues.length)throw Error('外形と壁面IDが一致しません')
  const flat={at:()=>0}
  const group=residences(fgd,housing.houses,models,survey?sites:null,flat,previous)
  if(group.userData.count!==1)throw Error('住宅生成エラー')
  if(survey){
    const boundary=[[-40,-40],[40,-40],[40,40],[-40,40]].map(([a,b])=>geo([x+a,z+b]))
    const plot=buildMeadow({boundary},new T.Group(),{grass:group.userData.surfaces.gravel},0,group,flat)
    plot.getObjectByName('meadow')?.removeFromParent()
    group.add(plot)
  }
  group.position.set(-x,0,-z)
  group.updateMatrixWorld(true)
  return group
}

export function frontAngle(record){
  const [a,b]=record.front
  return Math.atan2(b[1]-a[1],a[0]-b[0])
}
