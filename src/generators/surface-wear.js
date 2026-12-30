import * as T from '../../three.module.min.js'
import { triangles } from './ground.js'

// Generate a projection of the actual street mesh, including the curved
// corners, so edge wear and paint abrasion stay registered after a rebuild.
export function districtSurface(area, houses, mats, meadow, buildings) {
  const {sites,fgd}=area
  if (!sites || !fgd || !meadow || !buildings?.userData.surfaces) return
  const bounds=new T.Box2()
  for(const [ring] of fgd.buildings)for(const p of ring) bounds.expandByPoint(new T.Vector2(...p))
  bounds.expandByScalar(15)
  const x=bounds.min.x,z=bounds.min.y
  const size=bounds.getSize(new T.Vector2())
  const canvas=document.createElement('canvas')
  canvas.width=Math.ceil(size.x*8)
  canvas.height=Math.ceil(size.y*8)
  const ctx=canvas.getContext('2d')
  const map=new T.CanvasTexture(canvas)
  map.flipY=false
  const visible={value:+buildings.visible}
  function update(network) {
    ctx.setTransform(8,0,0,8,-8*x,-8*z)
    ctx.fillStyle='black'
    ctx.fillRect(x,z,canvas.width/8,canvas.height/8)
    ctx.fillStyle='#00ff00'
    for(const road of network.getObjectByName('district-roads').children.filter(m=>m.name==='road')){
      ctx.beginPath()
      triangles(road,([a,b,c])=>{
        ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.lineTo(c[0],c[1]);ctx.closePath()
      })
      ctx.fill()
    }
    const obstructions=new Path2D()
    function footprint(ring) {
      obstructions.moveTo(...ring[0])
      for(const p of ring.slice(1))obstructions.lineTo(...p)
      obstructions.closePath()
    }
    for(const {index,anchor,id,supplement} of houses){
      if(sites.outlines?.[id]){footprint(sites.outlines[id]);continue}
      const ring=(supplement??fgd.buildings[index])?.[0]
      if(ring && Math.hypot(ring[0][0]-anchor[0],ring[0][1]-anchor[1])<=.002)footprint(ring)
    }
    for(const [u,v,w,d,a] of sites.garages){
      const c=Math.cos(a),s=Math.sin(a)
      footprint([[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>
        [u+(i*w*c-j*d*s)/2,v+(i*w*s+j*d*c)/2]))
    }
    for(const [a,b,c,d] of sites.fences) {
      obstructions.moveTo(a,b);obstructions.lineTo(c,d)
    }
    ctx.lineCap=ctx.lineJoin='round'
    ctx.globalCompositeOperation='lighter'
    for(const [w,value] of [[2.3,19],[1.3,35],[.7,56],[.36,88],[.17,55]]){
      ctx.lineWidth=w
      ctx.strokeStyle='rgb('+value+',0,0)'
      ctx.stroke(obstructions)
    }
    ctx.globalCompositeOperation='source-over'
    map.needsUpdate=true
  }
  const origin=new T.Vector4(x,z,8/canvas.width,8/canvas.height)
  function coat(mat,kind) {
    const before=mat.onBeforeCompile,key=mat.customProgramCacheKey()
    mat.customProgramCacheKey=()=>key+'-residential-'+kind
    mat.onBeforeCompile=function(shader){
      before.call(this,shader)
      Object.assign(shader.uniforms,{
        yardMask:{value:map},yardFrame:{value:origin},yardVisible:visible
      })
      shader.vertexShader='varying vec3 lotPosition;\n'+shader.vertexShader.replace(
        '#include <project_vertex>',`
        #include <project_vertex>
        lotPosition=(modelMatrix*vec4(transformed,1.)).xyz;
        #ifdef USE_INSTANCING
          lotPosition=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
        #endif`)
      shader.fragmentShader=`
        varying vec3 lotPosition;
        uniform vec4 yardFrame;
        uniform sampler2D yardMask;
        uniform float yardVisible;
        float lotHash(vec2 p){
          vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
          q+=dot(q,q.yzx+33.33);
          return fract((q.x+q.y)*q.z);
        }
        float lotNoise(vec2 p){
          vec2 i=floor(p), t=fract(p);
          t=t*t*(3.-2.*t);
          return mix(mix(lotHash(i),lotHash(i+vec2(1,0)),t.x),
            mix(lotHash(i+vec2(0,1)),lotHash(i+vec2(1)),t.x),t.y);
        }
      `+shader.fragmentShader.replace('#include <alphamap_fragment>',`
        #include <alphamap_fragment>
        vec2 groundCoord=lotPosition.xz;
        vec2 lotUV=(groundCoord-yardFrame.xy)*yardFrame.zw;
        vec2 coverage=texture2D(yardMask,lotUV).rg;
        float surfaceGrain=lotNoise(groundCoord*19.);
        float wear=lotNoise(groundCoord*1.18)+.32*(surfaceGrain-.5);
        float irregular=lotNoise(groundCoord*.42)+.06*wear;
        vec2 pixel=yardFrame.zw*.34;
        float verge=1.-min(min(texture2D(yardMask,lotUV+vec2(pixel.x,0)).g,texture2D(yardMask,lotUV-vec2(pixel.x,0)).g),
            min(texture2D(yardMask,lotUV+vec2(0,pixel.y)).g,texture2D(yardMask,lotUV-vec2(0,pixel.y)).g));
        float aa=min(.05,length(fwidth(groundCoord))*.4);
        if(all(greaterThan(lotUV,vec2(0)))&&all(lessThan(lotUV,vec2(1)))){
          ${kind==='road'?`
          float joint=abs(irregular-.58+.021*surfaceGrain);
          float fissure=(1.-smoothstep(.001,.004+aa,joint))*(1.-smoothstep(.006,.03,aa))*smoothstep(.46,.7,wear);
          float apronRepair=smoothstep(.675,.70,irregular+.025*surfaceGrain);
          diffuseColor.rgb*=vec3(1.12,1.07,.97)*(.86+.24*wear-.115*apronRepair-.48*fissure);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.14,.115,.079),coverage.g*verge*(.10+.35*wear));
          `:kind==='paint'?`
          float chips=smoothstep(.73,.91,.42*wear+.58*surfaceGrain);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.083,.076,.07),chips*.84);
          diffuseColor.rgb*=.72+.25*irregular;
          `:kind==='wall'?`
          float run=lotNoise(vec2(dot(groundCoord,vec2(1.71,1.46)),lotPosition.y*.4));
          diffuseColor.rgb*=.94+.11*run-(1.-smoothstep(.05,.96,lotPosition.y))*(.47-.18*wear);
          `:kind==='garden'?`
          diffuseColor.rgb*=vec3(1.06,.92,.88)*(.62+.53*irregular+.26*surfaceGrain);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.105,.065,.036),.67*smoothstep(.61,.92,wear));
          `:`
          diffuseColor.rgb*=.73+.21*wear+.17*irregular+.08*surfaceGrain;
          `}
          diffuseColor.rgb*=1.-yardVisible*coverage.r*.68*(1.-smoothstep(.015,.46,lotPosition.y));
        }
      `)
    }
  }
  const {board,brick,base,gravel,slab,paving}=buildings.userData.surfaces
  for(const mat of [board,brick,base])coat(mat,'wall')
  for(const mat of [gravel,slab,paving])coat(mat,'yard')
  coat(meadow,meadow.userData.aerial?'yard':'garden')
  coat(mats.road,'road')
  coat(mats.line,'paint')
  return {update,visible}
}
