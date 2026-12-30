import * as T from '../../three.module.min.js'

// Seeded, seamless relief in metres. Noise is evaluated only during material creation.
export function random(seed) {
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
}
export function texture(data,n) {
  const tex=new T.DataTexture(data,n,n)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.magFilter=T.LinearFilter
  tex.anisotropy=4
  tex.generateMipmaps=tex.needsUpdate=true
  return tex
}

function relief(kind,roughness,strength,metalness=0) {
  const n=256, rand=random(33591)
  const heights=new Float32Array(n*n)
  const rgb=new Uint8Array(n*n*4), normal=rgb.slice(), rough=rgb.slice()
  const lattice=Float32Array.from({length:n*n},rand)
  function noise(x,y,k) {
    const i=x*k/n,j=y*k/n,u=Math.floor(i),v=Math.floor(j)
    const f=(a,b)=>lattice[(a%k)+(b%k)*n]
    return T.MathUtils.lerp(T.MathUtils.lerp(f(u,v),f(u+1,v),i-u),
      T.MathUtils.lerp(f(u,v+1),f(u+1,v+1),i-u),j-v)
  }
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const i=y*n+x, fine=rand(), stain=noise(x,y,4), rock=noise(x,y,64)
    let h=fine*.05, tone=216+9*stain+24*fine
    if(kind==='brick' || kind==='board'){
      const brick=kind==='brick', row=brick?16:32
      const joint=brick && ((x+(Math.floor(y/row)%2)*32)%64<2)
      const seam=joint || y%row<2
      h+=seam?0:.54
      tone+=seam?-66:y%row===2?18:-8*rock
      if(brick) tone-=noise(x,y,16)*24
    } else if(kind==='tin') {
      const k=x%64
      h+=k<4?.82:.12
      tone+=k<4?-58:k<6?20:-12*noise(x,y,8)
    } else if(kind==='timber') {
      const grain=Math.sin(y*.74+3*noise(x,y*4,4)+stain)
      tone+=grain*15-20*stain
      h+=grain*.09
    } else if(kind==='gravel') {
      h=.63*rock+.35*fine
      tone=110+112*rock+47*fine-24*stain
    } else if(kind==='slab') {
      const seam=x===0 || y===0
      h+=seam?0:.42
      tone=seam?115:167+fine*45+stain*32
    } else {
      tone=162+fine*40+stain*26+rock*18
      h+=fine*.12+rock*.18
    }
    heights[i]=h
    const t=T.MathUtils.clamp(tone,0,255)
    rgb.set([t,t,t,255],4*i)
    rough.set([255,Math.min(255,188+52*fine+18*stain),255,255],4*i)
  }
  const H=(x,y)=>heights[((y+n)%n)*n+(x+n)%n]
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const dx=H(x-1,y)-H(x+1,y),dy=H(x,y-1)-H(x,y+1)
    const k=127/Math.hypot(1,dx,dy)
    normal.set([128+dx*k,128+dy*k,128+k,255],(y*n+x)*4)
  }
  const map=texture(rgb,n)
  map.colorSpace=T.SRGBColorSpace
  return new T.MeshStandardMaterial({map,normalMap:texture(normal,n),roughnessMap:texture(rough,n),
    roughness,metalness,normalScale:new T.Vector2(strength,strength)})
}

export function finishes(){
  const board=relief('board',.95,.45),brick=relief('brick',.98,.57)
  const base=relief('concrete',1,.48),tin=relief('tin',.69,.46,.32)
  const timber=relief('timber',.89,.39),gravel=relief('gravel',1,.74),slab=relief('slab',.96,.38)
  const glass=new T.MeshStandardMaterial({metalness:0,roughness:.14,envMapIntensity:1.15})
  // Each window has an opaque internal layer behind the reflection. No
  // transparency sorting between rooms. Creases soften with distance.
  // Procedural evening light. Position gives a stable mix of lit and dark
  // windows even if batches change. Exclude deep side panels and glazed doors.
  const dusk={value:0}
  glass.userData.dusk=dusk
  glass.onBeforeCompile=shader=>{
    shader.uniforms.dusk=dusk
    const common=`
      varying vec2 pane;
      varying vec2 paneSize;
      varying vec3 sight;
      varying float lights;
      varying float lampSeed;
    `
    shader.vertexShader=common+'attribute float sashLights;\n'+shader.vertexShader.replace('#include <uv_vertex>',`
      #include <uv_vertex>
      pane=uv;
      paneSize=vec2(1.);
      sight=vec3(0.,0.,1.);
      lights=0.;
      lampSeed=0.;
      #ifdef USE_INSTANCING
        // BoxGeometry UV axes change on the return lights. Resolve them
        // in metres and interpolate the eye ray in the face basis.
        mat4 frame=modelMatrix*instanceMatrix;
        vec3 eye=isOrthographic ? vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z)
                                : cameraPosition-(frame*vec4(position,1.)).xyz;
        vec3 u=mat3(frame)*(abs(normal.y)>.5 ? vec3(1.,0.,0.) : vec3(normal.z,0.,-normal.x));
        vec3 v=mat3(frame)*(abs(normal.y)>.5 ? vec3(0.,0.,-normal.y) : vec3(0.,1.,0.));
        paneSize=vec2(length(u),length(v));
        sight=vec3(dot(normalize(u),eye),dot(normalize(v),eye),dot(normalize(mat3(frame)*normal),eye));
        lights=sashLights;
        vec3 p=fract(instanceMatrix[3].xyz*vec3(.107,.197,.131));
        p+=dot(p,p.yzx+33.33);
        if(length(instanceMatrix[1].xyz)<2.1 && length(instanceMatrix[2].xyz)<.09)
          lampSeed=fract((p.x+p.y)*p.z);
      #endif
    `)
    shader.fragmentShader=common+'uniform float dusk;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec2 edge=min(pane,1.-pane)*paneSize;
      float inset=min(edge.x,edge.y);
      if(lights>1.5){
        float bar=clamp(floor(pane.x*lights+.5),1.,lights-1.);
        inset=min(inset,abs(pane.x-bar/lights)*paneSize.x-.0265);
      }
      float aa=max(.001,.5*fwidth(inset));
      float seal=smoothstep(.009-aa,.009+aa,inset);
      float shade=smoothstep(0.,.064+aa,inset);
      // Estimated interior layer, not an observation of the occupants.
      vec2 shift=.065*clamp(sight.xy/max(.001,sight.z),vec2(-2.),vec2(2.));
      vec2 inside=(pane-.5)*paneSize-shift;
      float phase=inside.x*48.+.35*sin(inside.y*3.+inside.x*2.)+
                  1.65*sin(inside.x*8.)+.35*sin(inside.x*19.);
      float pleat=(cos(phase)-.28*cos(phase*2.))*(1.-smoothstep(.8,3.,fwidth(phase)));
      float recess=smoothstep(.0,.24,(.5-pane.y)*paneSize.y+shift.y);
      float drape=.53+.09*pleat+.09*recess-.075*cos(inside.x*6.);
      float closed=smoothstep(.09,.18,diffuseColor.g);
      float fabric=lights>0. ? smoothstep(.31,.39,abs(inside.x)/paneSize.x+.022*pleat+closed*.43) : 0.;
      diffuseColor.rgb=mix(diffuseColor.rgb*.66,vec3(.22,.21,.19)*drape,fabric*.76);
      diffuseColor.rgb*=mix(.19,1.,seal)*(.5+.5*shade);
      float grazing=pow(1.-clamp(normalize(sight).z,0.,1.),4.);
      diffuseColor.rgb*=1.-.65*grazing;
    `).replace('#include <aomap_fragment>',`
      #include <aomap_fragment>
      // The gasket and the frame also shade reflections on the pane.
      reflectedLight.indirectSpecular*=mix(.15,1.,seal)*(.63+.37*shade);
    `).replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      float lit=smoothstep(.54,.95,lampSeed+.36*(dusk-1.));
      vec3 bulb=mix(vec3(1.,.54,.23),vec3(.93,.84,.67),fract(lampSeed*26.));
      totalEmissiveRadiance+=bulb*dusk*lit*shade*(.18+.06*pleat+.12*fabric);
    `)
  }
  for(const m of [board,brick,tin,base,gravel,slab])m.vertexColors=true
  const paving=base.clone(),block=base.clone(),seam=tin.clone()
  block.vertexColors=seam.vertexColors=false
  // One concrete/wood/sheet sample spans 1 m on every face, regardless
  // of the dimension of a fence block, a step or an entrance surround.
  for(const trim of [block,timber,seam]){
    trim.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`
        #include <uv_vertex>
        #ifdef USE_INSTANCING
          vec3 sizeM=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),
                          length(instanceMatrix[2].xyz));
          vec2 scaleM=abs(normal.x)>.5 ? sizeM.zy : (abs(normal.y)>.5 ? sizeM.xz : sizeM.xy);
          vMapUv*=scaleM;
          vNormalMapUv*=scaleM;
          vRoughnessMapUv*=scaleM;
        #endif
      `)
    }
  }
  const aluminum=new T.MeshStandardMaterial({roughness:.53,metalness:.38})
  return {board,brick,base,paving,tin,timber,gravel,slab,glass,block,seam,aluminum}
}
