import {Color,MathUtils} from '../../three.module.min.js'

// Approximate albedo under the common daylight rig. A linear multiplier
// alone clips highlights in the view transform and exaggerates blue in shade.
// Use the same monotone shoulder for every roof, independent of house IDs.
export function roofReflectance(hex){
  const c=new Color(hex)
  const high=x=>MathUtils.smoothstep(x,.36,.76)
  c.r*=.625+.20*high(c.r)+.07*(1-MathUtils.smoothstep(c.r,.085,.2))
  c.g*=.585+.19*high(c.g)
  c.b*=.475+.21*high(c.b)
  return c
}

// An aerial sample is evidence for colour alone. Never promote a wall or
// building to "verified" here. The base housing data stays immutable.
export function withRoofReview(housing,review,survey){
  if(!review?.buildings)return housing
  return {...housing,houses:housing.houses.map(h=>{
    const a=review.buildings[h.id]
    if(!a?.use||survey?.buildings?.[h.id]||h.roofForm)return h
    if(a.reason!=='aerial-colour-only'||a.sample!==h.roof||!/^#[a-f0-9]{6}$/i.test(a.sample)||
       !a.anchor||Math.hypot(a.anchor[0]-h.anchor[0],a.anchor[1]-h.anchor[1])>.002)return h
    return {...h,aerialRoof:{color:a.sample,tiles:a.tiles,token:a.token,source:review.source}}
  })}
}
