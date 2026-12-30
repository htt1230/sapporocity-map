import * as T from '../../three.module.min.js'
import {sapporoMarkings} from '../vendor/road-marking-engine/sapporo.js'
import {stroke} from '../vendor/road-marking-engine/geometry.js'

// Feed the fitted lane, never a raw route identifier, into the engine.
export function laneStroke(layer,frame,length,from,to,low,high){
  const at=s=>({p:frame(s).offset((low+high)/2),t:[1,0]})
  // stroke derives the normal from the final offset locus, including tapers.
  const points=stroke({length,at,breaks:[]},{from,to,width:high-low,maxStep:.5})
  for(let i=0;i<points.length;i+=3)
    layer.triangle(...points.slice(i,i+3).map(([x,z])=>[x,.002,z]))
}

// The host trims once, after native and authored layers have been assembled.
// Convert the library's buffer layout to the pavement shader's world UVs.
export function authoredPaint(axis,marks,group,mats,floor,center){
  const api=sapporoMarkings(T,{axis,heightAt:(x,z)=>floor.at(x,z)??0,
    materialFor:()=>mats.line,trimMarkings:()=>{},step:.45})
  const line=(m,offset,width)=>api.line({from:m.from,to:Math.min(axis.length,m.to),width,offset,
    dashed:m.dash>0&&m.gap>0,dash:m.dash,gap:m.gap,phase:m.phase??m.from,color:m.color??'white'})
  for(const m of marks){
    if(m.from>=axis.length)continue
    if(m.symbol)api.symbol(m.symbol,m.from,{offset:m.offset,reverse:m.reverse})
    else if(m.kind==='crossing'){
      for(let x=-m.width/2;x<m.width/2;x+=.9){
        const w=Math.min(.45,m.width/2-x)
        if(w>1e-6)line({...m,dash:0},m.offset+x+w/2,w)
      }
    }else line(m,m.offset,m.width)
  }
  for(const mesh of api.finish().children.slice()){
    const g=mesh.geometry,p=g.attributes.position
    const colors=new Float32Array(p.count*3)
    const tint=/yellow|orange/.test(mesh.name)?[1,.39,.025]:[1,1,1]
    for(let i=0;i<p.count;i++){
      colors.set(tint,i*3)
      g.attributes.uv.setXY(i,p.getX(i)/4,-p.getZ(i)/4)
    }
    g.setAttribute('color',new T.BufferAttribute(colors,3))
    mesh.name=center?'edited-center-line':'edited-line'
    mesh.userData.generator='road-marking-engine/0.2.0'
    mesh.receiveShadow=true
    group.add(mesh)
  }
}
