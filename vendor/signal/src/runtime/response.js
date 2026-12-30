// Feed absolute simulation seconds. A periodic solution plus the decaying
// initial offset integrates every missed edge, even across a suspended tab.
export const defaultTiming=Object.freeze({period:1,duty:.5,phase:0,heating:.045,cooling:.036})
// Image-domain 10–90% fits. See reports/response.json for sampling windows.
const calibrated={
 green:{heating:.050,cooling:.033},
 yellow:{heating:.048,cooling:.031},
 red:{heating:.040,cooling:.053},
 walk:{heating:.029,cooling:.040,period:.5},
}
export function timing(values={},channel){
 const t={...defaultTiming,...calibrated[channel],...values}
 if(![t.period,t.duty,t.phase,t.heating,t.cooling].every(Number.isFinite)||
    t.period<.05||t.duty<=0||t.duty>=1||t.heating<=0||t.cooling<=0)throw RangeError('発光応答の設定')
 t.width=t.period*t.duty
 // Relative radiance = heat squared. cooling specifies the decay of radiance.
 t.up=1/t.heating
 t.down=.5/t.cooling
 const a=Math.exp(-t.width*t.up),b=Math.exp(-(t.period-t.width)*t.down)
 t.low=b*(1-a)/(1-a*b)
 t.high=1-(1-t.low)*a
 return Object.freeze(t)
}
export function position(t,seconds){
 const s=seconds+t.phase
 const u=s-Math.floor(s/t.period)*t.period
 return t.period-u<1e-10?0:u
}
function periodic(t,u){
 return u<t.width?1-(1-t.low)*Math.exp(-u*t.up):t.high*Math.exp(-(u-t.width)*t.down)
}
function hotSeconds(t,seconds,u){
 return Math.floor((seconds+t.phase+1e-10)/t.period)*t.width+Math.min(t.width,u)
}
export const FLASH=2
export class Lamp{
 constructor(bulb,t,mode=0,seconds=0){
  this.bulb=bulb
  this.t=t
  this.mode=mode
  this.start=seconds
  this.initial=mode===FLASH?periodic(t,position(t,seconds)):mode
  this.offset=0
  this.value=-1
  this.target=0
  this.busy=false
  this.sample(seconds)
 }
 heat(seconds){
  const {mode,t,initial,start}=this
  const dt=Math.max(0,seconds-start)
  if(mode!==FLASH)return mode+(initial-mode)*Math.exp(-dt*(mode?t.up:t.down))
  const phase=position(t,seconds)
  const base=periodic(t,phase)
  if(!this.offset||dt>15/Math.min(t.up,t.down))return base
  const on=hotSeconds(t,seconds,phase)-hotSeconds(t,start,position(t,start))
  return base+this.offset*Math.exp(-on*t.up-(dt-on)*t.down)
 }
 command(mode,seconds,t=this.t){
  if(this.mode!==mode||this.t!==t){
   this.initial=this.bulb?this.heat(seconds):0
   this.start=seconds
   this.mode=mode
   this.t=t
   this.offset=mode===FLASH?this.initial-periodic(t,position(t,seconds)):0
  }
  return this.sample(seconds)
 }
 sample(seconds){
  this.target=this.mode===FLASH?Number(position(this.t,seconds)<this.t.width):this.mode
  let v=this.bulb?this.heat(seconds)**2:this.target
  if(v<.0002)v=0
  if(v>.9998)v=1
  this.busy=this.mode===FLASH||v!==this.target
  this.value=v
  return v
 }
}
// Linear RGB transmission through coloured glass. Use the same factors in
// the instancing shader. The apparent warmth is not a kelvin measurement.
export function transmit(material,base,bulb,v){
 const cold=bulb?1-Math.sqrt(v):0
 material.emissive.setRGB(base.r*(1+.2*cold),base.g*(1-.68*cold),base.b*(1-.93*cold))
 material.emissiveIntensity=material.userData.power*v
}

