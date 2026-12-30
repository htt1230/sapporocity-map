import * as T from '../../three.module.min.js'
import {sign} from './signs.js'

export function overhead(masts,routes,locate){
  let last
  for(const o of masts){
    const {pos,bar,rod,box,shape,beam}=locate(o),h=o.height
    const span=o.width??(routes.length>1?5.45:3.6)
    const independent=o.type==='cantilever'
    for(const s of [-1,1]){
      const z=s*span
      shape('concrete','mast',0,h*.5-.27,z,.356,h+1.1,.356)
      rod('concrete',[0,-.56,z],[0,.12,z],.56)
      for(const y of [h+.03,h-.28,h-1.03,1.46]){
        rod('zinc',[0,y-.035,z],[0,y+.035,z],y<2?.347:.306)
        box('iron',0,y,z-s*.15,.122,.086,.11,true)
      }
      if(!independent)beam('zinc',[0,h-1,z],[0,h,z-s*1.19],.093,.075)
      for(let j=0;j<15;j++)rod('iron',[0,1.93+j*.331,z],[.24*(j%2?1:-1),1.93+j*.331,z],.017,true)
      box('zinc',0,h-.12,z,.35,.065,.35)
    }
    if(!independent)rod('zinc',[0,h,-span],[0,h,span],.225)
    const mid=pos(0,h,0)
    const lateral=pos(0,0,1).sub(pos())
    // A suspended cross span shares its dropper between both cantilevers.
    const drop=pos(0,5.88,0)
    if(!independent)bar('iron',mid,drop,.08,.08,true)
    if(!independent)for(const y of [h,h-.33,6.46,6.02])rod('zinc',[0,y-.048,0],[0,y+.048,0],.142)
    const seats=routes.map((r,i)=>{
      const p=r.near(o.points[0]).p,wire=p.clone(),support=p.clone()
      const z=p.clone().sub(pos()).dot(lateral),s=Math.sign(z)||1
      wire.y+=5.22;support.y+=6.47
      const base=independent?s*span:0,toward=independent?-s:s
      const joint=pos(0,6.47,base),tip=support.clone().addScaledVector(lateral,toward*.38)
      const low=independent?pos(0,5.51,base):drop
      if(independent)for(const y of [6.47,5.51]){
        rod('zinc',[0,y-.054,base],[0,y+.054,base],.367)
        box('iron',0,y,base+toward*.166,.144,.146,.138)
      }
      bar('zinc',joint,tip,.061,.061,true)
      bar('zinc',low,tip,.047,.047,true)
      bar('zinc',pos(0,h-.25,base),support,.034,.034,true)
      if(independent){
        const elbow=pos(0,6.23,z+toward*.63)
        bar('zinc',tip,elbow,.042,.042,true)
        bar('zinc',elbow,pos(0,6.15,z-toward*.87),.039,.039,true)
        for(const y of [6.47]){
          const outer=pos(0,y,base+toward*.24)
          bar('iron',outer,pos(0,y,base+toward*.49),.123,.123,true)
          for(let i=0;i<5;i++){
            const u=base+toward*(.5+i*.057)
            rod('ivory',[0,y,u],[0,y,u+toward*.036],.157,true)
          }
        }
      }
      if(!independent)for(let j=0;j<5;j++){
        const a=base+toward*(.37+.063*j)
        rod('ivory',[0,6.47,a],[0,6.47,a+toward*.031],.137,true)
      }
      const root=pos(0,6.15,z-toward*.87),knuckle=pos(0,5.39,z-toward*.46)
      bar('zinc',joint,root,.041,.041,true)
      bar('zinc',root,knuckle,.035,.035,true)
      bar('iron',knuckle,wire,.025,.025,true)
      bar('dark',wire.clone().addScaledVector(lateral,-.055),wire.clone().addScaledVector(lateral,.055),.042)
      for(const a of [root,knuckle,support])bar('iron',a.clone().addScalar(-.035),a.clone().addScalar(.035),.07,.07,true,true)
      return {support,wire}
    })
    if(last)seats.forEach(({support,wire},i)=>{
      const before=last[i],n=Math.max(3,Math.ceil(before.wire.distanceTo(wire)/4.6))
      let prior=before.support
      bar('dark',before.wire,wire,.018,.018,true)
      for(let j=1;j<=n;j++){
        const t=j/n,top=before.support.clone().lerp(support,t)
        top.y-=1.84*t*(1-t)
        bar('iron',prior,top,.02,.02,true)
        if(j<n){
          const foot=before.wire.clone().lerp(wire,t)
          bar('dark',top,foot,.011,.011,true)
          for(const p of [top,foot])bar('iron',p,p.clone().add(new T.Vector3(0,.042,0)),.045,.045,true,true)
        }
        prior=top
      }
    })
    last=seats
  }
}

function mesh(ctx,geo,m,x,y,z){
  const obj=new T.Mesh(geo,typeof m==='string'?ctx.mat[m]:m)
  obj.position.copy(ctx.pos(x,y,z));obj.quaternion.copy(ctx.q)
  ctx.group.add(obj)
  return obj
}
function stripes(ctx,x,y,z,w,h,d,tilt=1){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=128
  const g=canvas.getContext('2d')
  g.fillStyle='#e8ab20';g.fillRect(0,0,128,128)
  g.fillStyle='#242329'
  for(let j=-1;j<=1;j++){
    g.beginPath()
    g.moveTo(128*j,128);g.lineTo(128*j+64,128);g.lineTo(128*j+64+tilt*128,0);g.lineTo(128*j+tilt*128,0);g.fill()
  }
  const map=new T.CanvasTexture(canvas)
  map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(w/.388,h/.388)
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8
  const mat=ctx.mat.yellow.clone();mat.map=map;mat.color.set(0xffffff);mat.roughness=.78
  return mesh(ctx,new T.BoxGeometry(w,h,d),mat,x,y,z)
}
function foundation({box,shape,rod},x,z,y,w){
  box('concrete',x,y-.14,z,w,.38,w)
  box('iron',x,y+.062,z,w*.8,.026,w*.8)
  for(const i of [-1,1])for(const j of [-1,1]){
    shape('zinc','hex',x+i*w*.31,y+.096,z+j*w*.31,.048,.044,.048,true)
    rod('rust',[x+i*w*.31,y+.11,z+j*w*.31],[x+i*w*.31,y+.132,z+j*w*.31],.021,true)
  }
}
function lamps(ctx,x,y,z,s,lights,extra=false,square=false){
  const {box,rod,mat}=ctx
  for(const k of [-1,1]){
    const u=x+k*(square?.627:.242)
    if(square){
      rod('dark',[x,y+.286,z],[u-k*.061,y+.286,z],.044)
      rod('dark',[u-k*.061,y+.286,z],[u,y+.226,z],.045)
      rod('dark',[u,y+.226,z],[u,y+.146,z],.045)
      rod('iron',[u,y+.19,z],[u,y+.223,z],.078)
      box('dark',u,y+.18,z+s*.068,.423,.025,.356)
    }
    const cyl=(m,r,h,t)=>rod(m,[u,y,z+s*t],[u,y,z+s*(t+h)],r*2)
    if(square){
      box('dark',u,y,z+s*.11,.372,.377,.253)
      box('iron',u,y,z+s*.222,.359,.37,.049)
    }else{
      cyl('dark',.168,.25,0)
      cyl('iron',.181,.038,.202)
    }
    cyl('dark',.16,.049,.226)
    cyl('zinc',.143,.018,.269)
    box('dark',u,y,z-s*.035,.263,.28,.094)
    const hood=new T.CylinderGeometry(.176,.176,.259,24,1,true,-Math.PI*.56,Math.PI*1.12)
    hood.rotateX(-Math.PI/2)
    const visor=mesh(ctx,hood,'dark',u,y,z+s*.392)
    if(square){
      visor.scale.set(1.13,1.02,.49)
      for(const hand of [-1,1])box('dark',u+.176*hand,y,z+s*.275,.023,.353,.284)
    }
    visor.material.side=T.DoubleSide
    const lens=mesh(ctx,new T.SphereGeometry(.131,24,12),mat.red.clone(),u,y,z+s*.29)
    lens.scale.z=.29
    mesh(ctx,new T.TorusGeometry(.136,.008,6,32),'dark',u,y,z+s*.29)
    for(let j=0;j<6;j++){
      const a=j*Math.PI/3,b=u+.158*Math.cos(a),v=y+.158*Math.sin(a)
      rod('zinc',[b,v,z+s*.249],[b,v,z+s*.281],.014,true)
    }
    lens.material.color.set(0x501816);lens.material.emissiveIntensity=0
    if(square){
      lens.material.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          vec2 cells=diodeCoord*62.;
          float diode=1.-smoothstep(.18,.32,length(fract(cells)-.5));
          totalEmissiveRadiance*=mix(.085,1.65,diode);
        `)
        shader.fragmentShader='varying vec2 diodeCoord;\n'+shader.fragmentShader
        shader.vertexShader='varying vec2 diodeCoord;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n diodeCoord=position.xy;')
      }
    }
    lights.push([lens,k,extra])
    for(const i of [-1,1])box('zinc',u+i*.16,y,z+s*.18,.052,.072,.055,true)
  }
}
function cabinet(ctx,x,z,s,h){
  const {box,rod}=ctx
  const y=h+.94
  box('concrete',x,h-.1,z,1.47,.23,1.13)
  for(const side of [-1,1]){
    const u=x+.712*side
    for(const v of [-.59,.61])rod('zinc',[u,h,z+v],[u,h+.88,z+v],.035)
    for(const v of [.44,.88])rod('zinc',[u,h+v,z-.59],[u,h+v,z+.61],.031)
  }
  box('ivory',x,y,z,1.25,1.85,.93)
  box('zinc',x,y+.94,z,1.38,.069,1.05)
  box('dark',x,y,z+s*.47,1.1,1.63,.02)
  box('white',x,y,z+s*.489,1.076,1.61,.036)
  for(const dy of [-.61,0,.61])box('zinc',x+s*.55,y+dy,z+s*.51,.13,.052,.038)
  rod('iron',[x-s*.41,y-.12,z+s*.55],[x-s*.41,y+.12,z+s*.55],.019)
  for(let i=0;i<6;i++)box('zinc',x,y-.51+i*.041,z+s*.518,.48,.013,.025,true)
}
function gate(ctx,o,s,lampsOnBeam){
  const {box,rod,beam}=ctx
  const z=s*5.3,w=o.width+.54
  for(const side of [-1,1]){
    const x=side*w/2
    foundation(ctx,x,z,0,.58)
    stripes(ctx,x,2.4,z,.264,4.7,.126,side)
    for(const k of [-1,1]){
      box('yellow',x+k*.129,2.412,z,.026,4.706,.298)
      box('yellow',x+k*.11,2.4,z-s*.144,.063,4.72,.026)
    }
    box('yellow',x,4.756,z,.433,.613,.374)
    for(const k of [-1,0,1]){
      box('yellow',x+k*.139,4.673,z+s*.211,.021,.431,.083)
      for(const y of [4.567,4.807])rod('iron',[x+k*.139,y,z+.264*s],[x+k*.139,y,z+.284*s],.043,true)
    }
    for(const offset of [-.14,.14]){
      box('yellow',x+offset,2.43,z,.019,4.7,.324)
      for(const y of [.25,4.35,4.56,4.78])rod('zinc',[x+offset,y,z-.178],[x+offset,y,z+.178],.044,true)
    }
    beam('zinc',[x,.13,z-1.52*s],[x,3.8,z],.136,.132)
    for(let j=0;j<16;j++){
      const p=t=>[x,.13+t*3.67,z-(1-t)*1.52*s]
      beam(j%2?'dark':'yellow',p(j/16),p((j+1)/16),.142,.14)
    }
  }
  for(const hand of [-1,1]){
    const n=Math.ceil(w/4)
    stripes(ctx,hand*w*.25,4.739,z,w*.5-.008,.413,.251,hand)
    for(let j=1;j<n;j++){
      const x=hand*j*w/(n*2)
      box('yellow',x,4.761,z,.075,.469,.296)
      for(const y of [4.578,4.933])rod('iron',[x,y,z-.166],[x,y,z+.166],.031,true)
    }
    for(let j=0;j<24;j++){
      const x=hand*(j+.5)*w/48
      box(j%2?'dark':'yellow',x,4.505,z,w/48,.036,.314)
      rod('zinc',[x,4.581,z+.125*s],[x,4.581,z+.154*s],.031,true)
    }
  }
  rod('dark',[-w/2,4.72,z-s*.201],[w/2,4.72,z-s*.201],.027)
  const cam=-s*w*.387
  rod('ivory',[cam,4.363,z],[cam,4.501,z],.191)
  rod('dark',[cam,4.302,z],[cam,4.364,z],.134)
  if(o.beamCross)crossbuck(ctx,-s*w*.335,5.186,z+s*.22,.84)
  for(const y of [4.957])box('yellow',0,y,z,w+.36,.027,.328)
  for(let j=-3;j<=3;j++){
    const x=j*w/6
    box('zinc',x,4.77,z-s*.17,.084,.48,.062)
    rod('iron',[x,4.79,z-.18],[x,4.79,z+.18],.038)
  }
  box('iron',0,4.75,z,1.781,.43,.326)
  sign(ctx,'limit',0,4.75,z+.166*s,1.77,.427,s,o.clearance??'')
  lamps(ctx,-s*w*.176,4.78,z+.17*s,s,lampsOnBeam,true)
  for(const [i,label] of (o.gateLegend??[]).entries()){
    const center=(i?.334:-.267)*s*w
    for(const [j,c] of [...label].entries()){
      const x=center+s*(j-(label.length-1)/2)*.327
      box('yellow',x,5.151,z,.301,.357,.035)
      sign(ctx,'letter',x,5.151,z+.022*s,.298,.353,s,c)
      for(const k of [-1,1])box('iron',x+.096*k,5.066,z-.038*s,.026,.219,.042,true)
    }
  }
  if(o.greenBoard){
    const u=-s*(w/2-1.294),v=z+s*1.878
    rod('iron',[u,-.124,v],[u,2.365,v],.077)
    box('green',u,1.78,v,.325,1.32,.064)
    sign(ctx,'caution',u,1.78,v+s*.037,.317,1.31,s)
    box('dark',u,2.564,v,.176,.224,.182)
    rod('warning',[u,2.564,v+.083*s],[u,2.564,v+.116*s],.119)
    box('warning',u,1.059,v,1.143,.159,.063)
    sign(ctx,'notice',u,1.057,v+s*.04,1.131,.156,s)
    for(const y of [.43,.81])stripes(ctx,u,y,v,1.073,.192,.085)
    for(const k of [-1,1])rod('iron',[u+k*.501,0,v],[u+k*.501,1.09,v],.052)
  }
}

function crossbuck(ctx,x,y,z,scale=1){
  for(const dir of [-1,1])for(let j=-3;j<3;j++){
    const pt=k=>ctx.pos(x+k*.205*scale,y+dir*k*.136*scale,z+dir*.024)
    ctx.bar(j%2?'yellow':'dark',pt(j),pt(j+1),.048,.145*scale)
  }
}

export function crossing(ctx,o){
  const {box,rod,pos,q,group,mat,crossings}=ctx
  const gated=o.type==='gated',width=o.width
  const lights=[],arms=[]
  const pole=(x,z,h,bottom=0)=>{
    foundation(ctx,x,z,bottom,.43)
    for(let i=0;i<16;i++)rod(i%2?'dark':'yellow',[x,bottom+(h-bottom)*i/16,z],[x,bottom+(h-bottom)*(i+1)/16,z],.132)
    for(const y of [h-.57,h-1.15,h-2.06])rod('zinc',[x,y-.04,z],[x,y+.04,z],.166)
  }
  if(o.kind==='warning'){
    const s=o.side,h=o.height
    pole(0,0,h,o.type==='plain'?-.8:.02)
    const square=o.signalCase==='square'
    if(square){
      lamps(ctx,0,h-1.18,0,s,lights,false,true)
      const u=s*.59
      box('zinc',u/2,h-2.361,0,.73,.103,.117)
      box('brown',u,h-2.072,0,.622,.488,.502)
      box('dark',u,h-2.025,s*.261,.564,.303,.04)
      for(let j=0;j<12;j++)box('iron',u,h-2.151+j*.023,s*.288,.53,.014,.013,true)
      for(const k of [-1,1])ctx.beam('brown',[u,h-1.746,0],[u+k*.353,h-1.81,0],.555,.033)
      rod('dark',[u,h-2.332,0],[0,h-2.55,0],.034)
      box('dark',0,h-2.89,s*.154,.695,.49,.241)
      for(const k of [-1,1]){
        const matArrow=mat.red.clone()
        matArrow.color.set(0x311a18);matArrow.emissiveIntensity=0
        const parts=[],v=h-2.89+k*.112
        for(const [dx,dy] of [[0,0],[k*.142,.081],[k*.142,-.081]]){
          const len=dy?.16:.434
          const arrow=mesh(ctx,new T.BoxGeometry(len,.028,.021),matArrow,dx,v+dy*.5,.286*s)
          if(dy)arrow.rotateZ(-k*Math.sign(dy)*.61)
          parts.push(arrow)
        }
        lights.push([parts[0],k,'arrow'])
        box('dark',0,v+.081,s*.315,.738,.025,.309)
      }
      for(const x of [-.357,.357])box('dark',x,h-2.89,s*.306,.023,.491,.29)
    }else if(!o.crossbuck){
      box('iron',0,h-1.2,0,1.01,.081,.142)
      lamps(ctx,0,h-1.18,.093*s,s,lights)
      for(const k of [-1,1])rod('iron',[0,h-1.5,0],[k*.37,h-1.21,0],.034)
    }
    if(o.crossbuck&&!square){
      const u=.846*s
      rod('dark',[0,h-.83,0],[u,h-.83,0],.041)
      rod('dark',[u,h-.83,0],[u,h-1.628,0],.033)
      for(const dz of [-.068,.068])rod('dark',[0,h-.791,dz],[u,h-.791,dz],.014,true)
      for(const y of [h-1.047,h-1.502]){
        rod('dark',[u,y-.161,0],[u,y+.163,0],.235)
        rod('iron',[u,y+.144,0],[u,y+.171,0],.302)
        for(const hand of [-1,1])rod('iron',[u+.114*hand,y-.141,.049],[u+.114*hand,y+.144,.049],.016,true)
        rod('dark',[u,y-.149,0],[u,y-.131,0],.282)
        const lens=mesh(ctx,new T.SphereGeometry(.083,16,10),mat.red.clone(),u,y,.113*s)
        lens.scale.z=.333
        lens.material.color.set(0x3d181a);lens.material.emissiveIntensity=0
        for(const k of [-1,1])box('dark',u+k*.116,y,.105*s,.022,.283,.162)
        rod('dark',[u-.132,y+.155,.098*s],[u+.132,y+.155,.098*s],.061)
        lights.push([lens,y>h-1.23?1:-1,false])
      }
      box('post',u,h-1.936,s*.07,.231,.461,.057)
      sign(ctx,'emergency',u,h-1.936,s*.103,.224,.451,s)
      rod('dark',[u,h-1.69,0],[u,h-2.098,0],.042)
      box('brown',-.201*s,h-1.582,-s*.158,.317,.332,.192)
      rod('iron',[-.201*s,h-1.536,-s*.157],[0,h-1.536,0],.044)
    }
    if(o.crossbuck)crossbuck(ctx,0,h-.375,s*.102,.91)
    rod('dark',[.069,.17,0],[.069,h-1.12,0],.022)
    if(o.type==='direction'){
      box('dark',0,2.22,0,.81,.329,.25)
      for(const k of [-1,1]){
        const matArrow=mat.red.clone()
        matArrow.color.set(0x291e19);matArrow.emissiveIntensity=0
        const arrow=mesh(ctx,new T.BoxGeometry(.244,.023,.016),matArrow,k*.176,2.22,.138*s)
        for(const hand of [-1,1]){
          const tip=mesh(ctx,new T.BoxGeometry(.128,.024,.016),matArrow,k*.253,2.22+hand*.041,.14*s)
          tip.rotateZ(-hand*k*.71)
        }
        lights.push([arrow,k,'arrow'])
      }
      box('dark',0,2.385,.151*s,.858,.027,.236)
      box('warning',0,1.31,s*.17,.223,.43,.221)
      box('zinc',0,1.556,s*.17,.24,.085,.247)
      box('dark',0,1.146,s*.17,.226,.046,.223)
      for(const t of [-1,1]){
        rod('iron',[t*.13,1.234,s*.15],[t*.13,1.44,s*.15],.019,true)
        for(const v of [1.234,1.44])rod('iron',[t*.101,v,s*.15],[t*.13,v,s*.15],.02,true)
      }
      rod('dark',[0,1.61,s*.17],[0,1.707,s*.17],.042)
      rod('dark',[0,1.707,s*.17],[0,1.81,s*.031],.042)
      rod('dark',[0,1.33,s*.27],[0,1.33,s*.31],.144)
      rod('red',[0,1.33,s*.307],[0,1.33,s*.341],.091)
      box('ivory',s*.274,1.28,s*.163,.29,.41,.046)
      sign(ctx,'button',s*.274,1.28,s*.19,.28,.42,s,o.crossingName??'')
    }
  }else if(o.kind==='arm'){
    const s=o.sweep??o.side,z=0,x=0
    foundation(ctx,0,0,0,.68)
    box('iron',0,.225,0,.48,.33,.5)
    box('warning',0,.65,0,.58,.71,.494)
    for(const k of [-1,1]){
      box('iron',k*.293,.644,0,.009,.531,.397)
      box('warning',k*.3,.644,0,.011,.511,.376)
      for(const y of [.446,.853])for(const v of [-.152,.152])rod('zinc',[k*.295,y,v],[k*.318,y,v],.028,true)
    }
    for(const i of [-1,1]){
      box('warning',0,.647,i*.25,.48,.57,.038)
      for(let j=0;j<4;j++)box('dark',0,.446+.043*j,i*.276,.264,.013,.025)
      for(const k of [-1,1]){
        box('dark',.205*k,.654,i*.278,.016,.49,.023)
        for(const y of [.433,.833])rod('zinc',[k*.205,y,i*.279],[k*.205,y,i*.302],.026,true)
      }
      rod('iron',[0,o.height,i*.21],[0,o.height,i*.376],.237)
    }
    box('yellow',0,1.044,0,.62,.097,.52)
    for(const u of [-.24,.24])for(const v of [-.19,.19])ctx.shape('iron','hex',u,1.104,v,.041,.029,.041,true)
    const pivot=new T.Group(),arm=new T.Group(),tip=new T.Group()
    pivot.position.copy(pos(x,o.height,z));pivot.quaternion.copy(q)
    const piece=(g,m,a,b,c,parent=arm)=>{
      const p=new T.Mesh(g,mat[m]);p.position.set(a,b,c);parent.add(p);return p
    }
    const length=o.width
    piece(new T.BoxGeometry(.79,.165,.105),'iron',-s*.17,0,s*.371)
    const split=10
    tip.position.set(-s*length*split/22,0,s*.37)
    arm.add(tip)
    piece(new T.BoxGeometry(.288,.104,.098),'dark',0,0,0,tip)
    for(const side of [-1,1])piece(new T.CylinderGeometry(.037,.037,.033,12),'zinc',0,0,.055*side,tip).rotateX(Math.PI/2)
    for(let i=0;i<22;i++){
      const r=t=>.049-.021*t/22
      const outer=i>=split,part=outer?tip:arm,v=outer?0:s*.37,a=-s*((outer?i-split:i)+.5)*length/22
      piece(new T.CylinderGeometry(r(i+1),r(i),length/22,12),i%2?'dark':'yellow',a,0,v,part).rotateZ(s*Math.PI/2)
      if(i%5===1)piece(new T.BoxGeometry(.053,.071,.095),'zinc',a,0,v,part)
      if(outer&&i%4===0)piece(new T.BoxGeometry(.17,.041,.078),'white',a,0,v,part)
    }
    for(const k of [-1,1])piece(new T.CylinderGeometry(.066,.066,.105,12),'iron',0,0,s*.37+k*.066).rotateX(Math.PI/2)
    pivot.add(arm);group.add(pivot);arms.push([arm,s,tip])
  }else for(const side of [-1,1]){
    if(gated&&o.gateOnly){if(side>0)gate(ctx,o,side,lights);continue}
    const a=side*(o.approach==='left'?-1:1)*(width/2+.15),z=side*(gated?6.45:4.9)
    const cx=a,cz=z+.24*side,cy=gated?3.83:1.26
    if(!gated&&!o.pedestrianSigns)pole(cx,cz,1.55,-.63)
    if(gated&&!o.beamCross||!gated&&!o.pedestrianSigns)crossbuck(ctx,cx,cy,cz)
    if(gated){
      gate(ctx,o,side,lights)
      cabinet(ctx,a+Math.sign(a)*2.251,z-2.06*side,side,-.03)
    }else{
      for(let j=0;j<7;j++)box('concrete',0,-.11-j*.13,side*(4.22+j*.34),1.52,.18,.36)
      for(const end of [-1,1]){
        for(const offset of [-.44,.44])ctx.beam('concrete',[end*1.17+offset,-.034,side*3.95],[end*1.17+offset,-1,side*6.58],.083,.16)
        ctx.beam('asphalt',[end*1.17,-.067,side*3.95],[end*1.17,-1.044,side*6.58],.82,.145)
        for(const y of [-.04,.28])stripes(ctx,end*2,y,z,.83,.184,.079)
        for(const x of [1.61,2.39])rod('ivory',[end*x,-.96,z],[end*x,.44,z],.065)
      }
      const x=side*1.982
      rod('zinc',[x,-.94,z+side*.53],[x,2.36,z+side*.53],.064)
      sign(ctx,'stop',x,1.99,z+side*.58,.632,.777,side)
      if(o.pedestrianSigns){
        sign(ctx,'alarmNote',x,1.324,z+side*.58,.38,.464,side)
        rod('zinc',[x+.788*side,-.94,z],[x+.788*side,1.407,z],.048)
        sign(ctx,'danger',x+.788*side,1.012,z+.04*side,.423,.773,side)
        box('zinc',-side*2.008,.418,z+side*.278,.483,.804,.035)
        sign(ctx,'cycle',-side*2.008,.418,z+.301*side,.472,.799,side)
        for(const dx of [-.162,.162])rod('iron',[-side*2.008+dx,-.862,z+side*.269],[-side*2.008+dx,.692,z+side*.269],.038)
      }
      if(side<0&&o.raisedCabinet){
        const c=3.891,v=z+.93
        cabinet(ctx,c,v,1,.754)
        for(const dx of [-.653,.653]){
          for(const a of [-.44,.44])box('iron',c+dx,-.146,v+a,.124,1.677,.124)
          ctx.beam('zinc',[c+dx,-.953,v-.44],[c-dx,.713,v-.44],.063,.065)
        }
        for(const t of [-.421,.421]){
          ctx.beam('zinc',[c-2.385,-.856,v+t],[c-.733,.755,v+t],.071,.099)
          ctx.rod('zinc',[c-2.385,.137,v+t],[c-.733,1.745,v+t],.045)
          for(const j of [0,4,8])ctx.rod('zinc',[c-2.385+j*.21,-.93+j*.2,v+t],[c-2.385+j*.21,.14+j*.2,v+t],.044)
        }
        for(let j=0;j<9;j++)box('zinc',c-2.291+j*.199,-.859+j*.198,v,.21,.059,.814)
      }
      for(const k of [-1,1]){
        for(let i=0;i<4;i++){
          const a=k*(2.45+i*1.29)
          rod('white',[a,-1.08,z],[a,.334,z],.067)
        }
        for(let j=0;j<3;j++)rod('white',[k*2.45,-.628+j*.438,z],[k*6.32,-.628+j*.438,z],.053)
      }
      for(let j=0;j<7;j++)rod(j%2?'dark':'yellow',[0,-1.11+j*.105,side*6.62],[0,-1.005+j*.105,side*6.62],.106)
    }
  }
  const id=o.parent??o.id
  if(!crossings.has(id)){
    let active=false
    const control={arms:[],lamps:[],beam:[],arrows:[],setState({warning=false,closed=0,direction=-1}){
      for(const [l,s] of this.arrows)l.material.emissiveIntensity=warning&&s===direction?1.8:0
      active=warning
      for(const [arm,side,tip] of this.arms){
        arm.rotation.z=-side*(1-T.MathUtils.clamp(closed,0,1))*1.49
        tip.rotation.z=-arm.rotation.z
      }
    },update(t){
      const lit=Math.sin(t*.006)>0
      for(const list of [this.lamps,this.beam])for(const [l,s] of list)l.material.emissiveIntensity=active&&(lit===(s>0))?2:0
    }}
    crossings.set(id,control)
  }
  const c=crossings.get(id)
  for(const lamp of lights)(lamp[2]==='arrow'?c.arrows:lamp[2]?c.beam:c.lamps).push(lamp)
  c.arms.push(...arms)
  c.setState({})
}
