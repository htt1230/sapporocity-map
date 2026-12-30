import * as T from '../../../../three.module.min.js'
import {opticalMaterial} from './units.js'

const colors={red:'#ff270f',yellow:'#ffae0a',green:'#00ffc4',stop:'#ff3923',walk:'#24ffce'}
const dim={red:'#94251a',yellow:'#996022',green:'#00615f',stop:'#791e12',walk:'#005657'}
function pattern(kind,count,name,emission,lod){
  if(typeof document==='undefined')return null
  const canvas=document.createElement('canvas')
  const size=[512,256,128][lod]
  canvas.width=canvas.height=size
  const c=canvas.getContext('2d')
  c.scale(size/512,size/512)
  c.fillStyle=emission?'#000':'#171d22'
  c.fillRect(0,0,512,512)
  c.translate(256,256)
  const grad=(x,y,r,stops)=>{
    const g=c.createRadialGradient(x,y,0,x,y,r)
    stops.forEach((color,i)=>g.addColorStop(i/(stops.length-1),color))
    c.fillStyle=g
    c.fillRect(x-r,y-r,r*2,r*2)
  }
  {
    // A central filament, a softer reflector annulus and a recessed edge.
    grad(-6,12,292,emission?['#fff','#e6dfd9','#bdbbb5','#f9f8ee','#e8e5db','#ceccc8','#9b9b95','#262726']:['#999','#555','#aaa','#737373','#363636','#111'])
    c.globalCompositeOperation='source-atop'
    const grid=kind==='multi'?8:kind==='prism'?19:count===1?11:count===2?16:14
    for(let j=-20;j<=20;j++)for(let i=-24;i<=24;i++){
      const x=(i+(count===1?0:(j%2)*.5))*grid,y=j*grid
      c.fillStyle=emission?'rgba(0,0,0,.19)':'rgba(0,0,0,.45)'
      c.fillRect(x,y,grid-1,grid-1)
      c.fillStyle='rgba(255,255,255,.24)'
      c.beginPath()
      if(count===4){
        c.arc(x+grid*.5,y+grid*.5,grid*.37,0,2*Math.PI)
        c.arc(x+grid*.5,y+grid*.5,grid*.19,0,2*Math.PI,true)
      }else if(count===3){
        c.moveTo(x,y+grid);c.lineTo(x+grid*.5,y);c.lineTo(x+grid,y+grid)
      }else if(count===2)c.rect(x+2,y+2,grid*.57,grid*.57)
      else c.ellipse(x+grid*.44,y+grid*.37,grid*.34,grid*.21,-.6,0,Math.PI*2)
      c.fill()
    }
  }
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  return map
}
export function lensMaterial(spec,name,index){
  const unit=spec.units[name]
  if(unit.style!=='prism')return opticalMaterial(unit,spec.lod,spec.resolution)
  const n=Array.isArray(spec.rings)?spec.rings[index]:({square:3,riku:3,frp:1,sankyo:1,p2:2,vlaH:1,vlaGrid:1,vac:1,nsRound:1,omRound:1,suspended:1}[spec.shape]??spec.rings)
  const map=pattern(spec.optics,n,name,false,spec.lod),emissiveMap=pattern(spec.optics,n,name,true,spec.lod)
  const bulb=unit.source==='電球'
  const material=new T.MeshStandardMaterial({name:'lens-'+name,color:bulb?dim[name]||'#005753':'#cad5da',metalness:.14,roughness:bulb?.28:.37,map,bumpMap:map,bumpScale:.00055,emissive:unit.tint||colors[name]||colors.green,emissiveMap,emissiveIntensity:0})
  material.userData={unit:unit.id,power:1.95}
  return material
}
export function finishes(spec,weathering=0,finish='standard'){
  const pale=finish==='fade'||finish==='snow'
  const wear=Math.min(1,Math.max(0,weathering+(finish==='aged'?.55:finish==='dirt'?.85:0)))
  const coat=new T.Color(pale?'#f3f3ed':spec.shape==='vla'||spec.shape==='pla'?'#cdd1cd':'#e1e3e4').lerp(new T.Color('#897b66'),wear*.57)
  const make=(name,color,roughness,metalness)=>new T.MeshStandardMaterial({name,color,roughness,metalness})
  const resin=['樹脂','FRP'].includes(spec.material)
  const paint=make(resin?spec.material:'塗装面',coat,resin?.56:.46+.35*wear,resin?.03:.24)
  if(typeof document!=='undefined'){
    const el=document.createElement('canvas');el.width=el.height=128
    const c=el.getContext('2d')
    let seed=123
    for(let i=0;i<16384;i++){
      seed=seed*16807%2147483647
      c.fillStyle='hsl(35,5%,'+(seed%100)+'%)'
      c.fillRect(i%128,Math.floor(i/128),1,1)
    }
    paint.bumpMap=new T.CanvasTexture(el)
    paint.bumpScale=.00008+wear*.00042
  }
  return {paint,frame:make('塗装縁',coat.clone().multiplyScalar(.81),.51,.3),
    gasket:make('ゴム',0x1a2024,.87,.03),inside:make('庇内面',0x20262a,.78,.07),
    hardware:make('亜鉛めっき',0x9da3a4,.44,.61),steel:make('ステンレス',0xb9c0be,.31,.78),plate:make('銘板',0x32383b,.48,.53),snow:make('積雪',0xf6faff,.96,0)}
}
