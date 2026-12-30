import * as T from '../../three.module.min.js'

// Shared tile channels. R = occlusion, G = roughness, B = metalness.
function grain(seed,pattern='grain'){
  const size=256, count=size*size
  const albedo=new Uint8Array(count*4), normal=albedo.slice(), arm=albedo.slice()
  const heights=new Float32Array(count)
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  const field=Float32Array.from({length:count},rand)
  function noise(x,y,n){
    const u=x/n,v=y/n,a=Math.floor(u),b=Math.floor(v),f=u-a,g=v-b
    const k=size/n-1
    const val=(i,j)=>field[(i&k)+256*(j&k)]
    return ((1-f)*val(a,b)+f*val(a+1,b))*(1-g)+((1-f)*val(a,b+1)+f*val(a+1,b+1))*g
  }
  for(let i=0;i<count;i++){
    const x=i%size,y=i>>8
    const grain=field[i],patch=noise(x,y,32),tone=noise(x,y,8)
    let h=.17*grain+.16*tone+.1*patch,l=178+35*patch+24*tone+18*grain
    let tint=0
    if(pattern==='rust'){
      tint=50*(tone+patch-1)
      l=122+rand()*44+65*patch+21*tone
      h+=grain>.91?.14:0
    }else if(pattern==='timber'){
      const n=noise(x/8,y+4*patch,2)
      l=114+n*85+tone*42
      h+=.35*n
    }else if(pattern==='concrete'){
      if(grain>.97){h-=.41;l-=73}
      l-=24*(1-patch)
    }else if(pattern==='brick'){
      const u=x%32,v=y%32
      const brick=field[(x>>5)+8*(y>>5)]
      const mortar=u<2||v<2
      h=mortar?-.22:.31*brick+.22*grain+.084*tone
      tint=mortar?-26:4*brick
      l=mortar?255:174+16*brick+grain*21+12*tone
    }else if(pattern==='metal'){
      h*=.23
      l=182+tone*38+patch*28+grain*6
    }else if(pattern==='rubber'){
      const high=(x+y)%8>1&&(x-y+256)%8>1
      h+=high?.24:0
      l+=high?0:-55
    }
    heights[i]=h
    const clamp=v=>Math.max(0,Math.min(255,v))
    albedo.set([clamp(l+tint),clamp(l),clamp(l-tint*.7),255],4*i)
    arm.set([pattern==='brick'?248:clamp(207+h*105),clamp(241-h*27+17*grain),0,255],4*i)
  }
  for(let i=0;i<count;i++){
    const at=n=>heights[(i+n)&65535]
    const v=new T.Vector3(at(-1)-at(1),at(-256)-at(256),.92).normalize()
    normal.set([128+126*v.x,128+126*v.y,128+126*v.z,255],i*4)
  }
  function tile(data,color){
    const map=new T.DataTexture(data,size,size)
    map.wrapS=map.wrapT=T.RepeatWrapping
    map.generateMipmaps=true
    map.minFilter=T.LinearMipmapLinearFilter
    map.magFilter=T.LinearFilter
    if(color)map.colorSpace=T.SRGBColorSpace
    map.needsUpdate=true
    return map
  }
  const masks=tile(arm)
  return {map:tile(albedo,true),normalMap:tile(normal),roughnessMap:masks,aoMap:masks}
}

export function materials(mats={}){
  const std=(color,roughness=.8,metalness=.15,extra={})=>new T.MeshStandardMaterial({color,roughness,metalness,...extra})
  const light=c=>std(c,.36,.12,{emissive:c,emissiveIntensity:.02})
  const pending=[]
  function scan(file,color=false){
    let ok,fail
    pending.push(new Promise((resolve,reject)=>{ok=resolve;fail=reject}))
    const texture=new T.TextureLoader().load(new URL('../../assets/railway/gravel_stones_'+file+'_2k.jpg',import.meta.url).href,ok,undefined,fail)
    texture.wrapS=texture.wrapT=T.RepeatWrapping
    texture.anisotropy=8
    if(color)texture.colorSpace=T.SRGBColorSpace
    return texture
  }
  const arm=scan('arm')
  const gravel=std(0xffffff,.96,0,{map:scan('diff',true),normalMap:scan('nor_gl'),normalScale:new T.Vector2(1.42,1.42),aoMap:arm,roughnessMap:arm})
  // Keep the exposed bed double-sided for viewing, but avoid sampling
  // its own sunward faces from the shadow map at grazing angles.
  gravel.shadowSide=T.BackSide
  const concrete=grain(124,'concrete'),metal=grain(9475,'metal'),rust=grain(984,'rust'),grainy=grain(4854)
  const paint=c=>std(c,.66,.19,metal)
  const mat={
    gravel,stone:std(0xffffff,.97,0,concrete),concrete:std(0xb4afa4,.96,0,concrete),
    pc:std(0x807367,.95,0,concrete),brick:std(0x8b7565,.89,0,grain(5861,'brick')),
    rust:std(0x734b3a,.87,.37,rust),iron:std(0x65554a,.76,.48,rust),
    steel:std(0xc8c8c5,.32,.65,metal),zinc:std(0x989a99,.65,.51,metal),
    dark:std(0x26252a,.84,.25,grainy),rubber:std(0x49494b,.91,0,grain(75,'rubber')),
    pad:std(0x322e29,.97,0,grainy),wood:std(0xc09e75,.94,0,grain(22,'timber')),
    white:paint(0xe5e2dc),ivory:paint(0xcac9bb),post:paint(0xc1261a),green:paint(0x49665a),blue:paint(0x506973),
    tactile:std(0xe4b54e,.94,0,concrete),yellow:paint(0xffbc19),warning:paint(0xf39318),soffit:paint(0xafb5b8),rib:paint(0x64717e),seat:paint(0x53816e),brown:paint(0x644539),pink:paint(0xc6a9a1),red:light(0xff1610),lit:light(0xfff0ca),
    glass:std(0x658080,.21,.16,{transparent:true,opacity:.39,depthWrite:false}),
    grass:std(0x687040),apron:std(0x898782,.97,0,grainy),
    asphalt:std(0x686364,.98,0,mats.road?.map?{map:mats.road.map,normalMap:mats.road.normalMap,roughnessMap:mats.road.roughnessMap}:grainy),
  }
  // Project on the wall axes in metres. All instanced pieces above and
  // below openings must have the same courses, even at different widths.
  mat.brick.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
#ifdef USE_INSTANCING
  vec3 wp=(instanceMatrix*vec4(position,1.)).xyz;
  vec3 axis=normalize(abs(normal.x)>.5 ? instanceMatrix[2].xyz : instanceMatrix[0].xyz);
  vec2 wallUV=vec2(dot(wp,axis)/2.75,wp.y/1.84);
  vMapUv=wallUV;
  vNormalMapUv=wallUV;
  vRoughnessMapUv=wallUV;
  vAoMapUv=wallUV;
#endif`)
  }
  // Analytic horizon for glazing. The map has no environment cube. Use
  // the actual surface light for brightness rather than a second sky.
  mat.glass.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 sight=normalize(vViewPosition);
      vec3 reflected=inverseTransformDirection(reflect(-sight,normal),viewMatrix);
      float skyBand=smoothstep(-.035,.145,reflected.y);
      float grazing=pow(1.-clamp(dot(sight,normal),0.,1.),4.);
      float lightLevel=clamp(dot(reflectedLight.indirectDiffuse+reflectedLight.directDiffuse,vec3(1.6)),0.,1.);
      outgoingLight+=mix(vec3(.037,.032,.025),vec3(.24,.272,.29),skyBand)*lightLevel*(.56+.44*grazing);
      diffuseColor.a=clamp(diffuseColor.a+.33*grazing+.12*skyBand,0.,.94);
      #include <opaque_fragment>`)
  }
  mat.brick.normalScale.setScalar(.36)
  mat.asphalt.normalScale.setScalar(.44)
  mat.tactile.normalScale.setScalar(.23)
  mat.steel.normalScale.setScalar(.18)
  mat.ready=Promise.all(pending)
  return mat
}
