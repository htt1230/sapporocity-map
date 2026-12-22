// Same z18 Web Mercator pixel grid and rotation as north-extension.json.
const rad=Math.PI/180, pixels=256*2**18
const ox=234021*256+280.0364, oy=96165*256+833.1226
const a=6.3*rad, c=Math.cos(a), s=Math.sin(a)
export function local([lon,lat]){
  const x=((lon/360+.5)*pixels-ox)*.4357
  const y=((.5-Math.asinh(Math.tan(lat*rad))/(2*Math.PI))*pixels-oy)*.4357
  return [x*c+y*s,y*c-x*s]
}
export function geo([x,z]){
  const u=(ox+(x*c-z*s)/.4357)/pixels, v=(oy+(x*s+z*c)/.4357)/pixels
  return [(u-.5)*360,Math.atan(Math.sinh(Math.PI*(1-2*v)))/rad]
}
export const bearing=([x,z],[u,v])=>(Math.atan2(u-x,z-v)/rad+366.3)%360
export const distance=([x,z],[u,v])=>Math.hypot(x-u,z-v)
