import * as T from '../../three.module.min.js'

// The v03 GLB has blank name and sample timetable heading bands. Only
// these small text textures vary per stop; all body geometry/maps stay shared.
// Face UV basis: physical panel width .395 m, vertical 0.688..2.110 m,
// front +Z, back -Z, both faces at ±.028 m.
const W=1024,H=3456,WIDTH=.395,Z=0.02835,TOP=2.110,BOTTOM=.688
const jpFont='"Noto Sans JP","Yu Gothic","Hiragino Kaku Gothic ProN",Meiryo,sans-serif'
const latinFont='Arial,Helvetica,"Noto Sans JP","Yu Gothic",sans-serif'
const y=p=>TOP-(TOP-BOTTOM)*p/H
const nameGeometry=new T.PlaneGeometry(WIDTH,y(506)-y(742))
const headingGeometry=new T.PlaneGeometry(WIDTH*660/W,y(1385)-y(1428))

function fitText(ctx,text,x,y,maxWidth,size,family){
  if(!text)return
  ctx.font='700 '+size+'px '+family
  const width=ctx.measureText(text).width
  if(width>maxWidth)ctx.font='700 '+(size*maxWidth/width)+'px '+family
  ctx.fillText(text,x,y,maxWidth)
}

export function paintBusStopName(name,roman,heading=false,canvas=document.createElement('canvas')){
  const w=heading?660:W,h=heading?43:236
  canvas.width=heading?512:768
  canvas.height=Math.round(canvas.width*h/w)
  const ctx=canvas.getContext('2d')
  if(!ctx)throw Error('Canvas 2D is unavailable')
  ctx.scale(canvas.width/w,canvas.height/h)
  ctx.textAlign='center';ctx.textBaseline='middle'
  ctx.fillStyle=heading?'#535b58':'#1c201b'
  if(heading)fitText(ctx,name,w/2,22,610,22,jpFont)
  else{
    fitText(ctx,name,w/2,roman?90:118,940,roman?139:168,jpFont)
    fitText(ctx,roman,w/2,191,930,52,latinFont)
  }
  return canvas
}

function textMaterial(name,roman,heading){
  const map=new T.CanvasTexture(paintBusStopName(name,roman,heading))
  map.colorSpace=T.SRGBColorSpace
  return new T.MeshStandardMaterial({map,transparent:true,alphaTest:.04,roughness:.43,metalness:0})
}

export function busStopFactory(){
  const faces=new Map()
  function create(source,item){
    const result=source.clone(true)
    const name=item.stopName??'停留所名',roman=item.stopNameRoman??''
    const key=JSON.stringify([name,roman])
    if(!faces.has(key))faces.set(key,[textMaterial(name,roman,false),textMaterial(name,roman,true)])
    const [label,heading]=faces.get(key)
    result.traverse(mesh=>{if(mesh.isMesh){mesh.castShadow=true;mesh.receiveShadow=true}})
    for(const side of [1,-1]){
      for(const [geometry,material,center] of [[nameGeometry,label,(y(506)+y(742))/2],[headingGeometry,heading,(y(1385)+y(1428))/2]]){
        const text=new T.Mesh(geometry,material)
        text.position.set(0,center,side*Z)
        if(side<0)text.rotation.y=Math.PI
        text.name=geometry===nameGeometry?'bus-stop-name':'bus-stop-timetable-heading'
        text.receiveShadow=true
        result.add(text)
      }
    }
    return result
  }
  function dispose(){
    for(const materials of faces.values())for(const material of materials){material.map.dispose();material.dispose()}
    faces.clear()
  }
  return {create,dispose}
}
