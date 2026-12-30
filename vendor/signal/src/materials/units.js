import * as T from '../../../../three.module.min.js'

// Coordinates are thousandths of the clear aperture. No photographs are sampled at runtime.
function paintUnit(u,size,layer){
 const panel=document.createElement('canvas')
 panel.width=panel.height=size
 const c=panel.getContext('2d')
 c.scale(size/1000,size/1000)
 const emit=layer==='emit',relief=layer==='height',style=u.style
 const legacy=u.source==='電球',walk=u.channel==='walk',ped=u.aperture==='square'
 const fill=(color,x=0,y=0,w=1000,h=1000)=>{c.fillStyle=color;c.fillRect(x,y,w,h)}
 const gradient=(x,y,r,colors)=>{
   const g=c.createRadialGradient(x,y,0,x,y,r)
   colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color))
   fill(g,x-r,y-r,r*2,r*2)
 }
 fill(emit?'#000':relief?'#444':legacy?ped?walk?'#09515a':'#62191a':'#0a2631':u.board)
 if(u.paths){
   const path=new Path2D()
   for(const points of u.paths){
     points.forEach(([x,y],i)=>i?path.lineTo(x,y):path.moveTo(x,y))
     path.closePath()
   }
   c.save()
   c.clip(path)
   fill(relief?'#888':emit?'#e5e5e5':legacy?'#8e8873':'#525962')
   if(emit)gradient(485,481,580,['#fff','#fff','#ffffff00'])
   c.restore()
   if(legacy&&ped){
     if(emit){
       c.save()
       const outside=new Path2D(path);outside.rect(0,0,1000,1000);c.clip(outside,'evenodd')
       gradient(490,532,670,walk?['#0a9d8b','#085c65','#031322']:['#ce3418','#901714','#2b0604'])
       c.restore()
     }
     else if(!relief)gradient(450,643,540,['#e8e0cc3a','#ffffff00'])
   }
   if(legacy&&style!=='smooth'){
    c.save()
    if(!ped)c.clip(path)
    const d=style==='mesh'?16:style==='diagonal'?29:style==='frost'?8:37
    c.translate(500,500)
    if(style==='diagonal')c.rotate(-.43)
    if(style==='dimple'||style==='frost'){
     for(let y=-500;y<500;y+=d)for(let x=-500;x<500;x+=d){
       c.fillStyle=relief?'#999':'#02070c6a'
       c.beginPath();c.arc(x,y,d*.23,0,Math.PI*2);c.fill()
     }
    }else for(let x=-760;x<=760;x+=d){
     fill(relief?'#aaa':'#02050850',x,-750,3,1500)
     fill(relief?'#777':'#03060a40',-750,x,1500,style==='diagonal'?7:2)
    }
    c.restore()
   }
 }else{
  for(const [x,y] of u.points){
    const r=u.diameter*.5
    if(style==='diamond'||style==='facet'){
      c.save();c.translate(x,y);c.rotate(Math.PI/4)
      const a=r*(style==='facet'?1.14:.83)
      fill(emit?'#aaa':relief?'#999':'#4c5155',-a,-a,a*2,a*2)
      c.restore()
      gradient(x,y,r*1.52,emit?['#fff','#fafafa','#dfdfdf82','#ffffff00']:relief?['#ddd','#777','#7770']:['#899190','#575e60','#23272b00'])
    }else{
      const b=style==='scatter'?1.14:style==='fluted'?.94:1
      if(!emit&&!relief)gradient(x,y,r*1.98,['#ccc','#7f8783','#444e51','#0c0e12','#05050700'])
      if(style==='fluted'){c.save();c.translate(x,y);c.scale(.85,1.39);c.translate(-x,-y)}
      if(emit)gradient(x,y,r*b*2.65,['#fff','#fff','#ebebeba8','#bababa46','#8881','#fff0'])
      if(style==='fluted')c.restore()
      if(relief)gradient(x,y,1.65*r,['#fff','#ccc','#888','#333','#4440'])
    }
  }
  if(style==='fluted'||style==='scatter'){
    let seed=1223
    const random=()=>{seed=seed*16807%2147483647;return seed/2147483647}
    const pitch=style==='scatter'?11:8
    for(let y=0;y<1000;y+=pitch)for(let x=0;x<1000;x+=pitch){
      const a=random()
      fill(relief?(a<.45?'#aaa':'#555'):a<.45?'#00000068':emit?'#ffffff18':'#cde7ed24',x+random()*3,y,pitch*.71,pitch*.58)
    }
  }
  if(u.haze&&emit)gradient(510,500,500,['#ffffff9e','#ffffff35','#ffffff00'])
  if(['scatter','fluted','diamond'].includes(style)){
    c.save()
    c.translate(500,500)
    if(style!=='fluted')c.rotate(.68)
    const spacing=style==='fluted'?17:10
    for(let x=-720;x<720;x+=spacing){
      fill(relief?'#666':emit?'#0003':'#080c103d',x,-720,3,1440)
      if(!emit)fill(relief?'#999':'#d6ebff24',x+3,-720,2,1440)
      if(style==='fluted')fill(relief?'#999':emit?'#03040670':'#adbfcc33',x+3,-720,4,1440)
      if(style!=='fluted')fill(relief?'#777':'#0002',-720,x,1440,2)
    }
    c.restore()
  }
 }
 const map=new T.CanvasTexture(panel)
 if(!relief)map.colorSpace=T.SRGBColorSpace
 map.anisotropy=4
 return map
}
export function opticalMaterial(u,lod=0,resolution){
 const size=resolution??[768,384,160][lod]
 const lamp=u.source==='電球'
 const make=layer=>typeof document==='undefined'?null:paintUnit(u,size,layer)
 const mat=new T.MeshStandardMaterial({name:'lens-'+u.channel,map:make('base'),bumpMap:lod<2?make('height'):null,bumpScale:lod===0?.00029:.00015,metalness:.08,roughness:lamp?.25:u.diffused?.4:.29,emissive:lamp&&u.aperture==='square'?0xffdbad:u.tint,emissiveMap:make('emit'),emissiveIntensity:0})
 mat.userData={unit:u.id,power:lamp?1.45:u.diffused?1.37:2.12}
 return mat
}

