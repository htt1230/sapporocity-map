import {grainMap} from './grain.js'
import * as T from '../../three.module.min.js'

const {clamp,smoothstep:smooth}=T.MathUtils
const mix=(a,b,k)=>a+(b-a)*k
function hash(i,j){
  let v=Math.imul(i,73856093)^Math.imul(j,19349663)
  v=Math.imul(v^(v>>>16),0x45d9f3b)
  return ((v^(v>>>16))>>>0)/4294967296
}
function noise(x,z){
  const a=Math.floor(x),b=Math.floor(z),u=smooth(x-a,0,1),v=smooth(z-b,0,1)
  return mix(mix(hash(a,b),hash(a+1,b),u),mix(hash(a,b+1),hash(a+1,b+1),u),v)
}

// Two-pass chamfer distances in metres. No hard-coded street axis.
function distance(t,match){
  const n=t.w+1,a=new Float32Array(t.kind.length),d=t.step,s=Math.SQRT2*d
  for(let i=0;i<a.length;i++)if(!match(t.kind[i],i))a[i]=1000
  for(const dir of [1,-1]){
    for(let i=dir===1?0:a.length-1;i>=0&&i<a.length;i+=dir){
      const col=i%n,row=i-dir*n
      const left=dir>0?col>0:col<n-1,right=dir>0?col<n-1:col>0
      if(left)a[i]=Math.min(a[i],a[i-dir]+d)
      if(row>=0&&row<a.length){
        a[i]=Math.min(a[i],a[row]+d)
        if(left)a[i]=Math.min(a[i],a[row-dir]+s)
        if(right)a[i]=Math.min(a[i],a[row+dir]+s)
      }
    }
  }
  return a
}

export async function snowMaterials(){
  const loader=new T.TextureLoader()
  const [roughN,roughC,roughR,softN,softC,softR]=await Promise.all(['01','02'].flatMap(id=>
    ['nor_gl','diff','rough'].map(async channel=>{
      const tex=await loader.loadAsync('assets/snow/snow_'+id+'_'+channel+'_1k.jpg')
      tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=4
      if(channel==='diff')tex.colorSpace=T.SRGBColorSpace
      return tex
    })))
  const roof=new T.MeshStandardMaterial({map:softC,normalMap:softN,normalScale:new T.Vector2(.46,.46),
    roughnessMap:softR,roughness:1,side:T.DoubleSide})
  roof.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.),.54);')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse*=1.81;')
  }
  const ground=new T.MeshStandardMaterial({map:softC,normalMap:softN,roughnessMap:softR,vertexColors:true})
  // Preserve Three lighting, shadows and color management. Use shared world-space UVs.
  const grain=grainMap()
  ground.userData.freeze={value:0}
  ground.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{refreeze:ground.userData.freeze,roughN:{value:roughN},roughR:{value:roughR},roughC:{value:roughC},grain:{value:grain}})
    const vary='varying vec2 snowType; varying vec4 pathMask; varying vec3 snowPos, snowAxis;\n'
    shader.vertexShader='attribute vec2 snow; attribute vec4 wheel; '+vary+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nsnowType=snow; pathMask=wheel; snowPos=position; snowAxis=abs(normal);')
    shader.fragmentShader='uniform float refreeze; uniform sampler2D roughN,roughC,roughR,grain; '+vary+`
      vec2 snowHash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.xx+q.yz)*q.zy);
      }
      vec2 snowNoise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(snowHash(i),snowHash(i+vec2(1,0)),f.x),
                   mix(snowHash(i+vec2(0,1)),snowHash(i+1.),f.x),f.y);
      }
    `+shader.fragmentShader
      .replace('#include <map_fragment>',`
        float cover=snowType.y;
        float bank=pathMask.w;
        float lane=max(0.,pathMask.z);
        float parking=max(0.,-pathMask.z);
        vec2 metres=vMapUv*3.1;
        // Continuous world-space distortion keeps neighbouring mesh tiles aligned.
        vec2 patchNoise=snowNoise(metres*.39);
        vec2 shift=(patchNoise-.5)*.46+(snowNoise(metres*.123)-.5)*1.35;
        vec2 scattered=metres+shift;
        float blendSnow=smoothstep(.21,.79,snowNoise(metres*.57+6.).x);
        mat2 spin=mat2(.6,.8,-.8,.6);
        // Blend orthogonal projections on the steep faces. Projecting only from
        // above stretches each texel into a stripe along a plow cut.
        vec3 tri=snowAxis*snowAxis;
        tri=tri*tri;
        tri=tri/max(.001,tri.x+tri.y+tri.z);
        tri=mix(vec3(0.,1.,0.),tri,smoothstep(.0,.35,bank));
        vec2 front=vec2(scattered.x,snowPos.y+shift.y);
        vec2 side=vec2(-scattered.y,snowPos.y+shift.x);
        vec4 frost=texture2D(grain,scattered*1.11)*tri.y+
          texture2D(grain,front*1.11)*tri.z+texture2D(grain,side*1.11)*tri.x;
        vec4 broken=texture2D(grain,spin*scattered*.347+frost.ba*.022)*tri.y+
          texture2D(grain,front*.347+frost.ba*.022)*tri.z+texture2D(grain,side*.347+frost.ba*.022)*tri.x;
        vec2 detailUv=scattered*.442+vec2(.43,.76);
        float footprints=snowType.x*(1.-lane)*(1.-smoothstep(.0,.51,bank));
        vec2 driftUv=scattered/3.1;
        vec2 altUv=spin*(metres-shift)*.371+vec2(.17,.59);
        vec3 fresh=mix(texture2D(map,driftUv),texture2D(map,altUv),blendSnow).rgb;
        vec3 pressed=mix(texture2D(roughC,detailUv),texture2D(roughC,altUv),blendSnow).rgb;
        vec3 snowTone=clamp(mix(fresh,pressed,footprints)*.46+.54,0.,1.);
        snowTone=mix(snowTone,vec3(.94,.96,.99),.78*max(lane,bank));

        // Two wheel paths share the very same offset as the displaced mesh.
        float along=mix(metres.x,-metres.y,pathMask.x)+.16*mix(metres.y,metres.x,pathMask.x);
        along+=shift.x*.79;
        float across=pathMask.y;
        vec4 abrasion=texture2D(grain,vec2(across*.61,along*.167));
        float contact=abs(across)+.052*(broken.a-.5)+.039*(frost.b-.5);
        float rut=lane*(1.-smoothstep(.094,.24,contact));
        float rim=lane*(1.-smoothstep(.015,.139,abs(contact-.21)));
        float polish=smoothstep(.18,.78,abrasion.a*.57+broken.a*.27+abrasion.b*.16);
        float scar=texture2D(grain,vec2(across*2.55,along*.112)).a;
        float wear=lane*(.58*abrasion.a+.42*scar);
        float melt=refreeze*max(lane,parking)*smoothstep(.29,.65,
          .40*broken.a+.17*frost.b+.43*texture2D(grain,metres*.18).a+.1*rut);
        float glaze=clamp((.23*lane+.76*rut)*polish+parking*smoothstep(.3,.83,broken.a)*.67+melt,0.,1.);
        // Faded, broken tread blocks rather than continuous engraved lines.
        float period=along*19.+abs(across)*9.;
        float visible=1.-smoothstep(.18,.6,fwidth(period));
        float lug=1.-smoothstep(.08,.2,abs(fract(period)-.5));
        float rib=1.-smoothstep(.06,.16,abs(fract(across*23.+.1*sin(period*6.283))-.5));
        float printMark=visible*max(lug,rib)*lane*(1.-smoothstep(.071,.11,contact))*smoothstep(.45,.8,frost.a);
        float fleck=smoothstep(.67,.91,.52*abrasion.b+.31*broken.a+.17*frost.b);
        float soil=mix(.16,1.,refreeze)*glaze*(.28+.22*abrasion.b+.17*fleck)+printMark*.06+.068*wear+.19*melt;
        float granules=.44+.65*snowType.x+.10*bank+.47*rim;
        float shade=1.+granules*((frost.b-.5)*.7+(broken.b-.5)*.56);
        shade*=1.-.032*bank*(1.+cos(26.*snowPos.y+broken.a*3.));
        shade+=.16*lane*(abrasion.b-.5);
        shade+=.18*max(bank,lane)*(broken.a-.5);
        shade-=rim*.022+lane*.19*smoothstep(.59,.86,frost.b*.62+broken.a*.38);
        shade+=.17*smoothstep(.84,.97,frost.b);
        snowTone*=mix(shade,1.,.43*glaze)*max(.105,1.-soil*mix(.59,1.,refreeze));
        diffuseColor.rgb*=mix(vec3(.76+.47*frost.b),snowTone,cover);
      `)
      // Approximate diffuse bounce from surrounding snow only on covered surfaces.
      .replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        // Narrow wheel channels receive less sky light than the ridges.
        float shelter=lane*(1.-smoothstep(.035,.33,contact))*(.86+.28*patchNoise.y);
        reflectedLight.indirectDiffuse*=(1.+.81*cover*(1.-.66*melt))*(1.-.29*shelter);
      `)
      .replace('#include <normal_fragment_maps>',`
        vec3 flake=texture2D(normalMap,driftUv).xyz*2.-1.;
        vec3 crust=texture2D(roughN,detailUv).xyz*2.-1.;
        vec3 altNormal=mix(texture2D(normalMap,altUv),texture2D(roughN,altUv),footprints).xyz*2.-1.;
        altNormal.xy=altNormal.xy*spin;
        vec3 nSnow=mix(mix(flake,crust,footprints),altNormal,blendSnow);
        nSnow.xy*=1.-max(lane,bank)*.84;
        vec2 grit=(frost.rg*2.-1.)*.94+(broken.rg*2.-1.)*.74;
        nSnow.xy=(nSnow.xy+grit*granules*1.55)*normalScale*mix(.26,1.,cover)*(1.-glaze*.85);
        nSnow.xy+=printMark*.087*vec2(1.,-1.);
        normal=normalize(tbn*normalize(nSnow));
      `)
      .replace('#include <roughnessmap_fragment>',`
        float roughnessFactor=clamp(.62+.36*mix(mix(texture2D(roughnessMap,driftUv),texture2D(roughnessMap,altUv),blendSnow).g,
          mix(texture2D(roughR,detailUv),texture2D(roughR,altUv),blendSnow).g,footprints)-snowType.x*.084-glaze*.48,.31,.99);
      `)
  }
  return {roof,ground}
}

export function snowField(t,mats){
  const {w,h,kind,step,heights}=t,n=w+1,count=kind.length
  const pad=t.pad??0
  const plane=new T.BufferGeometry()
  for(const [key,size] of [['position',3],['normal',3],['uv',2]])
    plane.setAttribute(key,new T.BufferAttribute(new Float32Array(count*size),size))
  const {position,normal,uv}=plane.attributes
  const rgb=new T.BufferAttribute(new Float32Array(count*3),3)
  const snow=new T.BufferAttribute(new Float32Array(count*2),2)
  const wheel=new T.BufferAttribute(new Float32Array(count*4),4)
  plane.setAttribute('wheel',wheel)
  plane.setAttribute('color',rgb);plane.setAttribute('snow',snow)
  const road=distance(t,k=>k===1),edge=distance(t,k=>k!==1),apron=distance(t,k=>k===4)
  const access=new Set()
  // Keep a usable slot in the windrow at a garage door or a paved frontage.
  function entrance(x,z,r){
    const c=t.index(x,z)
    if(c<0)return
    let best=Infinity,closest
    for(let i=-32;i<=32;i++)for(let j=-32;j<=32;j++){
      const k=c+i*n+j
      if(kind[k]===1&&i*i+j*j<best){closest=k;best=i*i+j*j}
    }
    if(closest===undefined)return
    const size=Math.ceil(r/step)
    for(let i=-size;i<=size;i++)for(let j=-size;j<=size;j++)
      if(i*i+j*j<=size*size)access.add(closest+i*n+j)
  }
  for(const [x,z,width,d,a] of t.sites.garages)
    entrance(x+Math.sin(a)*d/2,z-Math.cos(a)*d/2,width/2)
  for(const [x,z,X,Z] of t.sites.ports)entrance((x+X)/2,(z+Z)/2,1.36)
  for(const p of t.sites.parking.filter((_,i)=>!(i%2))){
    const [[a,b],,[c,d]]=p
    entrance((a+c)/2,(b+d)/2,1.18)
  }
  const slot=distance(t,(_,i)=>access.has(i))
  const array=()=>new Float32Array(count)
  const lump=array(),ruts=array(),drift=array(),signed=array(),channel=array(),dust=array(),pile=array(),lipAt=array(),remnant=array()
  const stones=[],filtered=array()
  function lane(i){
    wheel.setY(i,1)
    if(kind[i]!==1)return 0
    // Resolve the minor axis of the cross-section. Wide openings have no wheel tracks.
    let width=Infinity,bias=0,stride=1
    for(const s of [1,n]){
      let a=0,b=0
      while(a<65&&kind[i-a*s]===1)a++
      while(b<65&&kind[i+b*s]===1)b++
      if(a+b<width){width=a+b;bias=(a-b)*step/2;stride=s}
    }
    if(width*step>9)return 0
    const d=stride===n?t.x+(i%n)*step:t.z+Math.floor(i/n)*step
    // Average neighbouring cross sections to suppress grid stair steps.
    const along=stride===n?1:n
    let sum=bias*3,weight=3
    for(const delta of [-2,-1,1,2]){
      const j=i+along*delta
      if(kind[j]!==1||Math.abs(j%n-i%n)>2)continue
      let a=0,b=0
      while(a<65&&kind[j-a*stride]===1)a++
      while(b<65&&kind[j+b*stride]===1)b++
      if(Math.abs(a+b-width)>2)continue
      const wgt=3-Math.abs(delta)
      sum+=wgt*(a-b)*step/2;weight+=wgt
    }
    const u=sum/weight+.054*Math.sin(d*.29)+.12*Math.cos(d*.45)
    const offset=Math.abs(u)-.77+.064*(noise(d*.39,17)-.5)
    wheel.setXY(i,stride===n?0:1,offset)
    // Signed section: compacted trough and displaced shoulders, varying along the run.
    const dist=Math.abs(offset),widthScale=.92+.21*noise(d*.24,4)
    const hollow=1-smooth(dist,.083,.335*widthScale)
    const shoulder=1-smooth(Math.abs(dist-.334*widthScale),0,.175)
    return (hollow-shoulder*(.32+.24*dust[i]))*(.79+.27*noise(d*.21,31))*smooth(signed[i],.4,1.22)
  }
  for(let i=0;i<count;i++){
    const x=t.x+(i%n)*step,z=t.z+Math.floor(i/n)*step
    position.setXYZ(i,x,heights[i],z);uv.setXY(i,x/3.1,-z/3.1)
    const big=noise(x*.31,z*.31),mid=noise(x*1.64,z*1.64)
    // Long heaps from successive plow passes and shorter heaps from shoveling.
    pile[i]=noise(x*.194+5,z*.194)*.64+big*.36
    // Separate passes leave short steep ends and longer cleared stretches.
    const pass=noise((x+.16*z)*.18+19,(z-.16*x)*.18-11)
    const shortPass=noise((x+.16*z)*.34-8,(z-.16*x)*.34+23)
    remnant[i]=smooth(.55*pass+.45*shortPass+.045*(mid-.5),.45,.55)
    lipAt[i]=.93+.63*pile[i]+.32*(big-.5)+.12*(mid-.5)
    const seed=hash(Math.round(x/step),Math.round(z/step))*4294967296
    lump[i]=.626+big*.4+mid*.216+hash(seed,1)*.056
    dust[i]=hash(seed,2)*.6+mid*.4
    drift[i]=.84+big*.21+noise(x*.78,z*.78)*.086+(hash(seed,3)-.5)*.024
    channel[i]=smooth(slot[i],.12,1.03)
    signed[i]=edge[i]-road[i]
    ruts[i]=lane(i)
    if(i%n>=pad&&i%n<w-pad&&i>=pad*n&&i<(h-pad)*n&&Math.abs(signed[i])<1.98&&kind[i]!==6&&hash(i,43)<.54)stones.push(i)
  }
  const chunkGeo=new T.IcosahedronGeometry(1,1)
  const rock=chunkGeo.attributes.position
  for(let i=0;i<rock.count;i++){
    const f=1+.17*noise(rock.getX(i)*5+rock.getY(i),rock.getZ(i)*5)
    rock.setXYZ(i,rock.getX(i)*f,rock.getY(i)*f,rock.getZ(i)*f)
  }
  // Round small fragments into the base rather than exposing flat rock facets.
  const rockNormals=chunkGeo.attributes.normal
  for(let i=0;i<rock.count;i++){
    const len=Math.hypot(rock.getX(i),rock.getY(i),rock.getZ(i))
    rockNormals.setXYZ(i,rock.getX(i)/len,rock.getY(i)/len,rock.getZ(i)/len)
  }
  // Chunks and bank share the packed-snow material at the same physical scale.
  const pairs=new Float32Array(rock.count*2),col=new Float32Array(rock.count*3)
  for(let i=0;i<rock.count;i++){
    const shade=.96+.036*rock.getY(i)
    pairs.set([.83,1],2*i);col.set([shade,shade,shade],3*i)
    const uv=chunkGeo.attributes.uv
    uv.setXY(i,uv.getX(i)*.26,uv.getY(i)*.15)
  }
  chunkGeo.setAttribute('wheel',new T.BufferAttribute(new Float32Array(rock.count*4),4))
  chunkGeo.setAttribute('snow',new T.BufferAttribute(pairs,2))
  chunkGeo.setAttribute('color',new T.BufferAttribute(col,3))
  // Spatial batches keep tiny fragments off distant streets out of both passes.
  const clods=new T.Group(),batches=new Map()
  for(const i of stones){
    const key=Math.floor(i%n/75)+Math.ceil(n/75)*Math.floor(i/n/75)
    if(!batches.has(key))batches.set(key,{indices:[]})
    batches.get(key).indices.push(i)
  }
  for(const batch of batches.values()){
    const mesh=new T.InstancedMesh(chunkGeo,mats.ground,batch.indices.length)
    mesh.castShadow=mesh.receiveShadow=true
    batch.mesh=mesh;clods.add(mesh)
  }
  function nearCamera(camera){
    let changed=false
    for(const mesh of clods.children){
      const sphere=mesh.boundingSphere
      const show=mesh.count>0&&camera.position.distanceToSquared(sphere.center)<(23+sphere.radius)**2
      if(mesh.visible!==show){changed=true;mesh.visible=show}
    }
    return changed
  }
  const matrix=new T.Object3D(),color=new T.Color()
  function update(mode,base,extra){
    mats.ground.userData.freeze.value=mode===4?1:0
    const plow=mode>=2,rotary=mode===5,haul=mode>=3,recent=1-smooth(extra,0,.095)
    const blade=i=>lipAt[i]*(rotary?.19+.61*remnant[i]:haul?.32:1)
    const gain=Math.min(1,base/.25),cover=smooth(base+extra,0,.035)
    for(let i=0;i<count;i++){
      const k=kind[i],paved=k===1||k===2||k===3||k===4
      const s=signed[i],rut=ruts[i],r=lump[i],fine=dust[i]
      let deep=drift[i]*base,wear=0,dirt=0,bank=0
      if(mode>0&&paved){
        const residual=mode===1?.64:haul?.165:.27
        const compressed=base*residual*(.93+fine*.14)
        const furrow=Math.min(.071,compressed*.59)
        deep=compressed-rut*furrow+gain*.018*(fine-.5)*(1-rut)
        wear=.64+.28*fine
        dirt=.037+.032*fine
        if(k===4)deep*=.59
        if(mode===4&&(k===1||k===4)){
          const thaw=smooth(.64*pile[i]+.36*fine,.33,.69)
          deep*=mix(.16,.58,thaw)
        }
      }
      if(mode>0&&!paved&&apron[i]<.48){
        deep*=mix(.2,1,smooth(apron[i],0,.48))
      }
      if(plow&&k!==6){
        const lip=blade(i)
        const cut=1-smooth(s,lip-(haul?.28:.89+.35*(r-.87)),lip+.055)
        const rear=smooth(s,haul?-1.32:-1.85,haul?-.22:-.13)
        const ridge=cut*rear*channel[i]*(rotary?.06+3.36*remnant[i]:1)
        const height=(haul?.57:2.05)*Math.min(base,.45)+Math.max(0,base-.45)*(haul?.41:.96)+.24*gain*(haul?.29:1)
        const crest=.52+pile[i]*1.26
        const debris=clamp((r-.82)*3,0,1)
        deep+=height*ridge*(crest+.24*(r-1)+.18*(fine-.5))
        // Fallen, denser snow along the toe of the cut.
        const toe=(1-smooth(Math.abs(s-lip),0,.5))*channel[i]*gain*(rotary?.18+.72*remnant[i]:haul?.55:1)
        deep+=toe*(.05+.19*debris*fine)
        bank=Math.min(1,ridge+toe)
        wear=Math.max(wear,bank*.88)
        dirt+=toe*(.075+.115*fine)+ridge*(.015+.065*fine)
      }
      // New precipitation covers the previous wheel grooves and packed surface.
      const retained=extra*drift[i]
      if(mode>0)deep+=Math.min(extra*.53,Math.min(.071,base*(mode===1?.64:haul?.165:.27)*.59))*rut
      position.setY(i,heights[i]+deep+retained)
      const shade=1-dirt*recent*.48
      const dry=k===1?.075:paved?.184:.137
      const ice=smooth(deep+retained,0,mode===4?.011:.024)*cover
      const tint=shade*(.968+.03*fine)
      rgb.setXYZ(i,mix(dry,tint*.978,ice),mix(dry,tint*.994,ice),mix(dry*.97,tint,ice))
      const roadWear=k===1?smooth(s,.54,1.67):k===4?-.88:0
      wheel.setZ(i,mode>0?roadWear*recent*cover:0)
      wheel.setW(i,bank*gain*recent)
      snow.setXY(i,wear*recent,ice)
    }
    // Feather blades and yard transitions in metres. Retain the wheel lanes
    // and the underlying grade. Extra passes round deep, steep windrows.
    if(mode>0){
      const passes=1+Math.floor(base*1.55)
      for(let pass=0;pass<passes;pass++){
        const a=position.array
        for(let i=0;i<count;i++)filtered[i]=a[i*3+1]-heights[i]
        for(let i=n+1;i<count-n-1;i++){
          if(i%n===0||i%n===w||signed[i]>1.98)continue
          const avg=(filtered[i-1]+filtered[i+1]+filtered[i-n]+filtered[i+n])*.25
          const weight=kind[i]===4?.33:.68
          a[3*i+1]=heights[i]+mix(filtered[i],avg,weight)
        }
      }
    }
    // Geometric normals follow both the graded road and the snowbank profile.
    const pos=position.array
    for(let i=0;i<count;i++){
      const dx=pos[3*(i%n?i-1:i)+1]-pos[3*(i%n<w?i+1:i)+1]
      const dz=pos[3*(i>=n?i-n:i)+1]-pos[3*(i<count-n?i+n:i)+1]
      const f=1/Math.sqrt(dx*dx+dz*dz+4*step*step)
      normal.setXYZ(i,dx*f,2*step*f,dz*f)
    }
    for(const a of [position,normal,rgb,snow,wheel])a.needsUpdate=true
    clods.count=0
    for(const {indices,mesh} of batches.values()){
      let j=0
      if(plow&&gain>0)for(const i of indices){
        const s=signed[i]
        const lip=blade(i),delta=s-lip
        if(delta< -1.6||delta>.42||channel[i]<.32)continue
        const cluster=smooth(lump[i],.77,1.19)
        if(hash(i,8)>cluster*(delta<-.58?.53:1.4))continue
        const size=(.048+.135*dust[i]**2)*gain*(rotary?.32+.63*remnant[i]:haul?.65:1)*(.19+.81*recent)
        matrix.position.fromBufferAttribute(position,i)
        // Sink most of the fragment into the local slope, not vertically
        // down the wall. This keeps the icy fragments attached at steep cuts.
        const inset=size*(delta<-.35?.91:.63)
        matrix.position.x-=inset*normal.getX(i)
        matrix.position.y-=inset*normal.getY(i)
        matrix.position.z-=inset*normal.getZ(i)
        matrix.rotation.set(i*.071,i*.113,i*.023);matrix.scale.set(size*1.18,size*.96,size*1.12)
        matrix.updateMatrix();mesh.setMatrixAt(j,matrix.matrix)
        mesh.setColorAt(j++,color.setScalar(.95+.12*drift[i]-.056*dust[i]))
      }
      clods.count+=j
      mesh.count=j
      if(!j)continue
      mesh.instanceMatrix.needsUpdate=true
      mesh.instanceColor.needsUpdate=true
      mesh.computeBoundingSphere()
    }
    clods.visible=clods.count>0
  }
  function at(x,z){
    const u=clamp((x-t.x)/step,0,w-.001),v=clamp((z-t.z)/step,0,h-.001),i=Math.floor(v)*n+Math.floor(u)
    const a=u%1,b=v%1
    return mix(mix(position.getY(i),position.getY(i+1),a),mix(position.getY(i+n),position.getY(i+n+1),a),b)
  }
  // Share one vertex field across culled tiles. Away from streets use a fan
  // on uniform lots, keeping all perimeter samples for a crack-free join.
  const tiles=new T.Group(),size=100
  const ring=[0,n,2*n,3*n,4*n,4*n+1,4*n+2,4*n+3,4*n+4,3*n+4,2*n+4,n+4,4,3,2,1]
  for(let y=pad;y<h-pad;y+=size)for(let x=pad;x<w-pad;x+=size){
    const xmax=Math.min(w-pad,x+size),ymax=Math.min(h-pad,y+size)
    const idx=[]
    for(let v=y;v<ymax;v+=4)for(let u=x;u<xmax;u+=4){
      const start=v*n+u,c=start+2*n+2
      if(u+4<=xmax&&v+4<=ymax&&kind[c]>3&&road[c]>2.15&&ring.every(r=>kind[start+r]===kind[c])){
        for(let j=0;j<16;j++)idx.push(c,start+ring[j],start+ring[(j+1)%16])
      }else{
        for(let j=v;j<Math.min(v+4,ymax);j++)for(let i=u;i<Math.min(u+4,xmax);i++){
          const a=j*n+i
          idx.push(a,a+n,a+1,a+n,a+n+1,a+1)
        }
      }
    }
    const tile=new T.BufferGeometry()
    for(const [name,attr] of Object.entries(plane.attributes))tile.setAttribute(name,attr)
    tile.setIndex(idx)
    tile.boundingSphere=new T.Sphere(new T.Vector3(t.x+(x+xmax)*step/2,1,t.z+(y+ymax)*step/2),
      Math.hypot((xmax-x)*step/2,(ymax-y)*step/2,4))
    const m=new T.Mesh(tile,mats.ground)
    m.castShadow=m.receiveShadow=true
    tiles.add(m)
  }
  plane.setIndex(null)
  return {ground:tiles,geometry:plane,clods,at,update,nearCamera}
}
