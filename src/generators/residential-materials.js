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
  const glass=new T.MeshStandardMaterial({metalness:.31,roughness:.17,envMapIntensity:1.7})
  // Each window has an opaque internal layer behind the reflection. No
  // transparency sorting between rooms. Creases soften with distance.
  // Procedural evening light. Position gives a stable mix of lit and dark
  // windows even if batches change. Exclude deep side panels and glazed doors.
  const dusk={value:0}
  glass.userData.dusk=dusk
  glass.onBeforeCompile=shader=>{
    shader.uniforms.dusk=dusk
    const common='varying vec2 pane; varying float lampSeed;\n'
    shader.vertexShader=common+shader.vertexShader.replace('#include <uv_vertex>',`
      #include <uv_vertex>
      pane=uv;
      lampSeed=0.;
      #ifdef USE_INSTANCING
        vec3 p=fract(instanceMatrix[3].xyz*vec3(.107,.197,.131));
        p+=dot(p,p.yzx+33.33);
        if(length(instanceMatrix[1].xyz)<2.1 && length(instanceMatrix[2].xyz)<.09)
          lampSeed=fract((p.x+p.y)*p.z);
      #endif
    `)
    shader.fragmentShader=common+'uniform float dusk;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float shade=smoothstep(0.,.18,min(min(pane.x,1.-pane.x),min(pane.y,1.-pane.y)));
      float pleat=cos(pane.x*86.+.25*sin(pane.y*5.))*(1.-smoothstep(.015,.08,fwidth(pane.x)));
      float openness=smoothstep(.09,.18,diffuseColor.g);
      float fabric=smoothstep(.31,.39,abs(pane.x-.5)+.03*pleat+openness*.42);
      diffuseColor.rgb=mix(diffuseColor.rgb*.55,vec3(.31,.3,.26)*(.69+pleat*.16),fabric*.73);
      diffuseColor.rgb*=.58+.42*shade;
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
  const aluminum=new T.MeshStandardMaterial({roughness:.53,metalness:.38})
  return {board,brick,base,paving,tin,timber,gravel,slab,glass,block,seam,aluminum}
}
