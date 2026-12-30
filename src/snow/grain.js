import * as T from '../../three.module.min.js'
import {random} from '../generators/residential-materials.js'

// Periodic relief at several crystal/clump sizes. RG is a tangent-space
// normal, B is local relief, A is a lower-frequency variation of the crust.
export function grainMap(){
  const size=512,mask=size-1,n=size*size,rand=random(32184)
  const mix=(a,b,t)=>a+(b-a)*t
  const height=new Float32Array(n),crust=new Float32Array(n)
  const data=new Uint8Array(n*4)
  for(let cell=128;cell>=1;cell/=2){
    const w=size/cell,m=w-1
    const grid=Float32Array.from({length:w*w},()=>rand()-.5)
    const at=(u,v)=>grid[(u&m)+(v&m)*w]
    for(let y=0,i=0;y<size;y++){
      const v=y/cell|0,fy=y/cell-v,b=fy*fy*(3-2*fy)
      for(let x=0;x<size;x++,i++){
        const u=x/cell|0,fx=x/cell-u,a=fx*fx*(3-2*fx)
        const h=mix(mix(at(u,v),at(u+1,v),a),mix(at(u,v+1),at(u+1,v+1),a),b)
        if(cell>=8)crust[i]+=h*.63
        if(cell<=32)height[i]+=h*(cell===1?.37:cell===2?.53:.69)
      }
    }
  }
  const h=(x,y)=>height[(x&mask)+(y&mask)*size]
  const byte=v=>Math.round(255*T.MathUtils.clamp(.5+v,0,1))
  for(let y=0,i=0;y<size;y++)for(let x=0;x<size;x++,i++){
    const a=h(x-1,y)-h(x+1,y),b=h(x,y-1)-h(x,y+1)
    const scale=.5/Math.hypot(1,a,b)
    data[4*i]=byte(a*scale);data[4*i+1]=byte(b*scale)
    data[4*i+2]=byte(height[i]*.51);data[4*i+3]=byte(crust[i])
  }
  const tex=new T.DataTexture(data,size,size)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.generateMipmaps=true;tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter
  tex.anisotropy=4;tex.needsUpdate=true
  return tex
}
