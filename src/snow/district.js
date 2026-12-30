import * as T from '../../three.module.min.js'
import {snowField} from './surface.js'

// Compute adjoining tiles with overlapping source samples. Only draw the core.
const size=200, pad=56, width=size+2*pad
function sample(t,col,row){
  const ox=col*size-pad, oz=row*size-pad, step=t.step
  const x=t.x+ox*step,z=t.z+oz*step
  const kind=new Uint8Array((width+1)**2),heights=new Float32Array(kind.length)
  for(let j=0;j<=width;j++){
    if(oz+j<0||oz+j>t.h)continue
    for(let i=Math.max(0,-ox);i<=Math.min(width,t.w-ox);i++){
      const k=j*(width+1)+i,source=(oz+j)*(t.w+1)+ox+i
      kind[k]=t.kind[source]
      heights[k]=t.height(source)
    }
  }
  function index(a,b){
    const i=Math.round((a-x)/step),j=Math.round((b-z)/step)
    if(i<0||j<0||i>width||j>width)return -1
    return i+j*(width+1)
  }
  return {x,z,step,pad,kind,heights,index,w:width,h:width,sites:t.sites}
}

export function snowDistrict(t,mats){
  const ground=new T.Group(),clods=new T.Group(),tiles=new Map()
  const length=size*t.step
  let settings=[2,.45,0]
  function get(col,row){
    const key=col+','+row
    if(!tiles.has(key)){
      const local=sample(t,col,row)
      const field=snowField(local,mats)
      field.update(...settings)
      ground.add(field.ground)
      clods.add(field.clods)
      tiles.set(key,{...field,local,col,row})
    }
    return tiles.get(key)
  }
  function tileAt(x,z){
    return get(Math.floor((x-t.x)/length),Math.floor((z-t.z)/length))
  }
  function follow(point,radius){
    const x=(point.x-t.x)/length,z=(point.z-t.z)/length,r=radius/length
    const distance=(i,j)=>Math.hypot(Math.max(0,Math.abs(i+.5-x)-.5),Math.max(0,Math.abs(j+.5-z)-.5))
    for(const [key,tile] of tiles){
      if(distance(tile.col,tile.row)<=r+.35)continue
      for(const group of [tile.ground,tile.clods]){
        group.removeFromParent()
        group.traverse(o=>{
          if(o.isInstancedMesh)o.dispose()
          o.geometry?.dispose()
        })
      }
      tiles.delete(key)
    }
    for(let j=Math.floor(z-r);j<=z+r;j++)
      for(let i=Math.floor(x-r);i<=x+r;i++)if(distance(i,j)<=r)get(i,j)
  }
  function update(...values){
    ground.userData.surfaceVersion=(ground.userData.surfaceVersion??0)+1
    settings=values
    for(const tile of tiles.values())tile.update(...settings)
  }
  function nearCamera(camera){
    let changed=false
    for(const tile of tiles.values())changed=tile.nearCamera(camera)||changed
    return changed
  }
  return {ground,clods,tiles,tileAt,follow,nearCamera,update,at:(x,z)=>tileAt(x,z).at(x,z)}
}
