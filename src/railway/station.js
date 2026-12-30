import * as T from '../../three.module.min.js'
import {sign} from './signs.js'

// Open wall bays with separate reveals, glazing, transoms and sill.
function windowBay(ctx,x,sill,y,z,w,side,entrance=false){
  const {box,rod}=ctx,mid=(sill+y)/2,h=y-sill
  box('dark',x,mid,z-side*.66,w,h,.04)
  for(const level of [sill+.023,y-.023])box('iron',x,level,z-side*.366,w,.041,.632)
  for(const k of [-1,1]){
    box('dark',x+k*(w*.5-.081),mid,z+side*.011,.019,h-.07,.031)
    box('zinc',x+k*w*.244,sill+.087,z+side*.078,w*.454,.049,.045,true)
    box('iron',x+k*.07,mid,z+side*.091,.029,.117,.027,true)
  }
  if(!entrance)box('ivory',x,sill+.06,z-side*.421,w-.13,.108,.243)
  for(const k of [-1,1]){
    box('white',x+k*(w/2-.035),mid,z,.07,h,.19)
    box('glass',x+k*w*.244,mid,z+side*.047,w*.475,h-.08,.022)
    box('zinc',x+k*(w/2-.045),mid,z-side*.35,.091,h,.65)
    if(entrance)rod('zinc',[x+k*.12,sill+1.04,z+side*.136],[x+k*.12,sill+1.64,z+side*.136],.037)
  }
  box('white',x,mid,z+.061*side,.055,h,.055)
  for(const a of [sill,y])box('white',x,a,z,w+.04,.064,.23)
  box('zinc',x,sill-.048,z+.048*side,w+.16,.067,.31)
  if(h>1.15&&x>0)box('ivory',x,y-(entrance?.51:.28),z+.05*side,w,.046,.043)
  if(entrance){
    box('ivory',x,sill+.19,z+.086*side,w,.37,.031)
    box('iron',x,y-.215,z+.068*side,w*.98,.36,.07)
    box('lit',x,y-.24,z+.106*side,.44,.047,.01)
  }
}

function gable(ctx,x,y,z,w,d,rise,side){
  const {box,beam,pos,mat,group,q}=ctx
  for(const k of [-1,1]){
    beam('blue',[x,y+rise,z],[x+k*w/2,y,z],d,.13)
    for(let j=0;j<=16;j++)beam('zinc',[x,y+rise+.069,z+(j/16-.5)*d],[x+k*w/2,y+.069,z+(j/16-.5)*d],.035,.055,true)
  }
  const tri=new T.Shape()
  tri.moveTo(-w/2,0);tri.lineTo(0,rise);tri.lineTo(w/2,0);tri.closePath()
  const end=new T.Mesh(new T.ExtrudeGeometry(tri,{depth:d-.22,bevelEnabled:false}),mat.ivory)
  end.position.copy(pos(x,y,z-d/2+.11));end.quaternion.copy(q);group.add(end)
  for(let k=-w/2+.14;k<w/2;k+=.14){
    const h=rise*(1-Math.abs(k)/(w/2))
    box('zinc',x+k,y+h/2,z+side*(d/2-.1),.017,h,.026,true)
  }
}
function southEntrance(ctx,o){
  const {box,rod,beam}=ctx
  // Small corrugated vestibule in front of the west end of the stairs.
  const front=4.01,w=o.width*.55,x=-o.width*.225,d=3.026,h=o.height-.48
  if(o.apron)ctx.apron(o.apron,front)
  box('concrete',x,-.155,front-d/2,w,.375,d)
  const left=x-w/2,right=x+w/2,mid=front-d/2
  const panel=(a,b,bottom,top)=>{
    box('rib',(a+b)/2,(bottom+top)/2,front-.09,b-a,top-bottom,.18)
    for(let t=a+.043;t<b;t+=.087)box('soffit',t,(bottom+top)/2,front+.006,.018,top-bottom,.029,true)
  }
  const u=right-1.079
  let prev=left
  for(const t of [left+1.024,u]){
    panel(prev,t-.541,0,h)
    panel(t-.541,t+.541,0,1.06);panel(t-.541,t+.541,2.014,h)
    windowBay(ctx,t,1.06,2.014,front,1.082,1)
    prev=t+.541
  }
  panel(prev,right,0,h)
  box('concrete',x,.114,front,w,.241,.11)
  box('ivory',u,2.517,front+.067,1.524,.748,.078)
  sign(ctx,'south',u,2.517,front+.11,1.512,.735,1,o.stationName??'駅',{latin:o.latin??''})
  box('rib',left+.08,h/2,mid,.16,h,d)
  box('rib',x,h/2,front-d+.09,w,h,.18)
  for(const k of [-1,1])box('rib',right-.083,1.245,mid+k*(d+1.94)/4,.166,2.49,(d-1.94)/2)
  box('rib',right-.083,(h+2.49)/2,mid,.166,h-2.49,d)
  const turned={...ctx,box:(m,a,b,c,l,y,t,detail)=>box(m,right+c,b,mid-a,t,y,l,detail),
    rod:(m,a,b,t)=>rod(m,[right+a[2],a[1],mid-a[0]],[right+b[2],b[1],mid-b[0]],t)}
  windowBay(turned,0,.037,2.49,0,1.94,1,true)
  box('concrete',right+.809,-.092,mid,1.634,.253,d)
  box('rubber',right+.416,.046,mid,.779,.019,1.631)
  for(const k of [-1,1])box('zinc',right+.831,.051,mid+k*.897,1.536,.04,.036)
  for(const k of [-1,1])box('steel',right+.091,1.16,mid+k*.695,.021,.115,.39)
  for(const k of [-1,1])rod('zinc',[right+.091,.388,mid+.841*k],[right+.091,2.339,mid+.841*k],.038)
  for(let j=0;j<3;j++)box('rib',right+.224,2.616+j*.018,mid,.486,.013,2.062)
  box('rib',right+.064,2.781,mid,.156,.53,d+.046)
  for(const u of [-1.104,1.104])box('brown',right+.074,1.202,mid+u,.158,2.425,.238)
  box('dark',right+.136,2.449,mid,.168,.106,2.098)
  box('blue',x,h+.062,mid,w+.154,.126,d+.153)
  box('lit',right+.294,2.578,mid,.111,.034,1.065)
  rod('zinc',[left+.176,0,front+.055],[left+.176,h,front+.055],.073)
  for(let j=0;j<6;j++){
    const x=o.width*.206+.967*j
    box('green',x,.446,front-.873,.072,1.21,.08)
    if(j<5)for(let i=1;i<=7;i++)box('green',x+.12*i,.424,front-.873,.023,1.08,.024,true)
  }
  for(const y of [-.07,.948])beam('green',[o.width*.206,y,front-.873],[o.width*.206+4.835,y,front-.873],.071,.073)
}

function entrance(ctx,o){
  if(o.type==='south')return southEntrance(ctx,o)
  const {box,rod,beam}=ctx,side=o.type==='north'?-1:1
  const d=9.3,w=o.width,h=o.height,front=d*side/2
  if(o.apron)ctx.apron(o.apron,front)
  box('concrete',0,-.167,0,w,.383,d)
  const face='brick',wall=(x,y,z,l,v,t)=>box(face,x,y,z,l,v,t)
  const eave=h-.64,recess=o.recess??0,step=-.261*w
  const faceZ=x=>x<step?front+recess:front
  if(recess)wall(step+.09,eave/2,front+recess/2+.12,.18,eave,recess+.18)
  for(const k of [-1,1]){
    const inset=k<0?recess:0
    if(k<0){
      const edge=-w/2+.11,top=2.164,bottom=1.547
      let prior=front+inset
      for(const z of [-1.997,.351]){
        wall(edge,eave/2,(prior+z-.57)/2,.22,eave,z-.57-prior)
        wall(edge,bottom/2,z,.22,bottom,1.14)
        wall(edge,(top+eave)/2,z,.22,eave-top,1.14)
        const end={...ctx,box:(m,a,b,c,l,y,t,detail)=>box(m,edge-.11-c,b,z+a,t,y,l,detail)}
        windowBay(end,0,bottom,top,0,1.14,1)
        prior=z+.57
      }
      wall(edge,eave/2,(prior-front)/2,.22,eave,-front-prior)
    }else wall(k*(w/2-.11),eave/2,inset/2,.22,eave,d-inset)
    box('concrete',k*(w/2-.12),.093,inset/2,.27,.21,d-inset)
    for(const t of [-.34,.28]){
      const x=k*(w/2+.083),z=t*d
      rod('zinc',[x,.22,z],[x,eave+.13,z],.115)
      rod('iron',[x,.22,z],[x+k*.18,.055,z],.11)
      for(const y of [.47,1.9,3.03])box('iron',x,y,z,.17,.054,.163)
    }
  }
  wall(0,eave/2,-front,w,eave,.21)
  const openings=[[.422,.046,.018,2.343],[.173,.062,1.25,2.54],[0,.173,.03,2.71],
    [-.173,.093,1.162,2.649],[-.339,.071,1.513,2.235]]
  let cursor=-w/2
  const panel=(u,v,b,t)=>{
    if(v-u<.002||t-b<.002)return
    if(u<step&&v>step){panel(u,step,b,t);panel(step,v,b,t);return}
    const f=faceZ((u+v)/2)
    wall((u+v)/2,(b+t)/2,f-.102*side,v-u,t-b,.204)
    if(b===0)box('concrete',(u+v)/2,.095,f-.1*side,v-u,.16,.233)
  }
  for(const [a,b,sill,y] of openings.sort((m,n)=>m[0]-n[0])){
    const x=w*a,l=w*b,u=x-l/2,v=x+l/2,entry=sill<.1
    panel(cursor,u,0,eave);panel(u,v,0,sill);panel(u,v,y,eave)
    windowBay(ctx,x,sill,y,faceZ(x),l,side,entry)
    if(a===-.173)box('white',x,1.741,faceZ(x)-.087,l,.043,.047)
    cursor=v
  }
  panel(cursor,w/2,0,eave)
  box('ivory',0,eave+.08,.44*side,w+1.02,.2,d+1.88)
  box('blue',0,eave+.234,.44*side,w+1.11,.149,d+2.01)
  for(const k of [-1,1]){
    box('blue',0,eave+.1,.44*side+k*(d/2+1),w+1.12,.42,.11)
    box('blue',k*(w/2+.53),eave+.1,.44*side,.11,.42,d+2)
    for(const u of [.19,.39]){
      box('zinc',w*k*u,eave-.049,front+side*.78,1.46,.09,.25)
      box('lit',w*k*u,eave-.099,front+side*.78,1.36,.021,.18)
    }
  }
  const trim=front+side*1.43
  if(side<0){
    for(let i=-15;i<16;i++){
      box('zinc',i*.643,eave-.026,front-.7,.012,.02,1.365,true)
    }
    const ac=w*.359
    box('ivory',ac,.503,front-.218,.94,.579,.416)
    rod('zinc',[ac,.525,front-.435],[ac,.525,front-.452],.481)
    for(let j=-5;j<=5;j++)box('dark',ac,.53+j*.037,front-.455,.445-.007*j*j,.012,.016,true)
    for(const k of [-1,1])box('zinc',ac+k*.325,.17,front-.23,.085,.112,.41)
    for(const a of [.334,.446]){
      const u=w*a
      rod('zinc',[u,.238,front-.085],[u,eave,front-.085],.061)
      for(let i=1;i<4;i++)box('iron',u,i,front-.087,.127,.032,.112)
    }
    for(const k of [-1,1]){
      box('ivory',k*4.83,1.51,front-.047,.311,.513,.054)
      box('post',k*4.83,1.68,front-.079,.309,.105,.016)
    }
    gable(ctx,.22,eave+.31,-.426,w*.387,d+1.72,1.245,side)
    for(let j=-7;j<=7;j++)box('ivory',j*.247,3.074,front-.1,.019,.67,.08)
    // Projecting glazed windbreak. The frontage doors open behind this screen.
    for(const u of [-1.59,-.69,.69,1.59])box('white',u,1.78,trim,.068,3.56,.075)
    for(const v of [.14,1.027,2.36,3.53])box('white',0,v,trim,3.23,.064,.08)
    box('glass',0,1.821,trim,3.14,3.39,.034)
    for(const k of [-1,1]){
      box('zinc',k*1.063,.48,trim+.021,.986,.61,.014)
      box('ivory',k*1.063,.827,trim,.965,.045,.066)
    }
    box('concrete',0,.007,front-.79,3.91,.134,1.94)
    box('zinc',1.08,1.73,trim-.046,.86,1.24,.041)
    box('ivory',1.08,1.73,trim-.072,.79,1.18,.009)
    // Diagram only. Text of individual notices has not been transcribed.
    const board=trim-.082
    box('blue',1.08,2.236,board,.734,.079,.012,true)
    for(const [x,y,width,height] of [[.902,1.938,.319,.372],[1.267,1.937,.337,.374],[1.079,1.454,.696,.386]]){
      box('white',x,y,board,width,height,.018,true)
      for(let j=0;j<7;j++)box(j?'zinc':'green',x,y+.137-j*.044,board-.014,width*.853,j?.009:.029,.011,true)
    }
    box('zinc',.134,eave+.014,trim-.079,2.769,.055,.04)
    box('zinc',.134,eave+.252,trim-.079,2.769,.04,.04)
    // Post box and entrance guide paving visible in both photo sets.
    const px=.018
    rod('iron',[px,-.13,trim-.49],[px,.89,trim-.49],.102)
    box('post',px,1.134,trim-.49,.655,.714,.462)
    for(const k of [-1,1])box('dark',px+k*.146,1.306,trim-.726,.221,.049,.034)
    box('ivory',px,1.087,trim-.727,.31,.115,.015)
    // Follow the same triangle strip as the forecourt. Stop at the kerb.
    if(o.apron){
      const x=2.247,i=o.apron.findIndex(([u])=>u>x)
      if(i>0){
        const [u,a]=o.apron[i-1],[v,b]=o.apron[i],edge=a+(b-a)*(x-u)/(v-u)
        const level=t=>[x,-.09+(.115-ctx.pos().y)*t,front+(edge-front)*t]
        const n=Math.ceil(Math.abs(edge-front)/.32)
        for(let j=0;j<n;j++)beam('yellow',level(j/n),level((j+.99)/n),.32,.019)
      }
    }
    const booth=w*.30
    const lx=booth+1.963
    rod('iron',[lx,-.29,trim-.35],[lx,3.87,trim-.35],.083)
    for(const k of [-1,1]){
      beam('zinc',[lx,3.62,trim-.35],[lx+.36*k,3.874,trim-.35],.058,.076)
      const globe=new T.Mesh(new T.SphereGeometry(.191,16,10),ctx.mat.lit)
      globe.position.copy(ctx.pos(lx+.36*k,3.997,trim-.35));ctx.group.add(globe)
      rod('iron',[lx+.36*k,3.787,trim-.35],[lx+.36*k,3.898,trim-.35],.169)
    }
    box('iron',booth,.19,front-.72,.94,.58,.95)
    box('dark',booth,1.31,front-.277,.94,1.75,.076)
    for(const s of [-1,1]){
      box('glass',booth+s*.466,1.31,front-.72,.019,1.69,.95)
      box('brown',booth+s*.46,1.34,front-.31,.039,1.842,.071)
    }
    box('iron',booth,.902,front-.66,.83,.066,.618)
    box('green',booth,1.19,front-.51,.349,.48,.223)
    rod('dark',[booth-.19,1.07,front-.638],[booth-.19,1.47,front-.638],.088)
    box('iron',booth,2.18,front-.72,1.006,.102,.95)
    for(const u of [-.485,.485])box('zinc',booth+u,1.12,front-1.198,.036,2.26,.072)
    box('glass',booth,1.31,front-1.214,.93,1.69,.031)
    for(const k of [-1,1])beam('soffit',[booth,2.5,front-.72],[booth+k*.68,2.211,front-.72],1.24,.093)
    for(const u of [-.891,0,.891])box('iron',u,eave+.142,trim-.041,.045,.296,.124)
    sign(ctx,'station',0,eave+.146,trim-.112,2.61,.537,side,o.stationName??'駅')
  }
}

function passage(ctx,o){
  const {beam,box,rod}=ctx
  const h=o.height
  box('soffit',0,h,0,3.51,3.06,22)
  box('blue',0,h+1.61,0,3.8,.19,22.4)
  for(const s of [-1,1]){
    for(let j=-10;j<11;j++)box('zinc',s*1.76,h,j,.04,3.07,.025,true)
    for(let i=-2;i<=2;i++){
      box('white',s*1.789,h+.13,i*3.77,.082,1.37,1.029)
      box('glass',s*1.84,h+.13,i*3.77,.038,1.26,.925)
      box('dark',s*1.826,h+.13,i*3.77,.022,1.26,.925)
    }
    box('green',s*1.45,h-1.74,0,.32,.41,22)
    const z=s>0?(o.stairOffset??9.3):-9.3,rise=h-1.53,n=Math.ceil((rise-1.1)/.18)
    for(const x of [-1.42,1.42]){
      box('green',x,(rise-.803)/2,z,.32,rise+1.021,.31)
      box('concrete',x,-.46,z,.632,1.201,.61)
      beam('iron',[x,.24,z],[x,rise-.24,s*5.5],.114,.1)
      beam('iron',[x,rise-.24,z],[x,.24,s*5.5],.114,.1)
      box('green',x,rise/2,s*5.5,.26,rise,.26)
    }
    // Enclosed inclined stair flights. Closed side skins with strip ribs.
    if(s>0&&o.stairOffset){
      box('soffit',0,h,z+1.54,3.5,3.152,.124)
      box('soffit',0,h,10.99,3.505,3.054,.102)
      for(let x=-1.5;x<=1.5;x+=.25)box('white',x,h,11.052,.014,3.07,.029,true)
    }
    for(let i=0;i<n;i++)box('concrete',1.9+i*.31,rise-.1-i*(rise-1.1)/n,z,.315,.19,2.7)
    const end=2+n*.31
    for(const k of [-1,1]){
      rod('zinc',[1.9,rise+.886,z+k*1.204],[end,1.96,z+k*1.204],.054)
      for(let i=0;i<n;i+=4){
        const y=rise-i*(rise-1.1)/n
        rod('iron',[1.9+i*.31,y,z+k*1.204],[1.9+i*.31,y+.932,z+k*1.204],.039)
      }
    }
    if(s>0){
      const x=end+2.202,front=z+1.501
      box('soffit',x,2.822,z,4.43,3.638,2.99)
      box('zinc',x,4.723,z,4.54,.166,3.11)
      for(const k of [-1,1])for(const u of [-1,1])box('green',x+k*1.972,.37,z+u*1.27,.236,1.31,.24)
      for(let j=0;j<=24;j++)box('white',end+j*.183,2.82,front,.017,3.64,.021,true)
      box('ivory',x,2.36,front+.041,1.03,1.12,.068)
      box('dark',x,2.36,front+.084,.962,1.04,.027)
      box('glass',x,2.36,front+.11,.958,1.02,.015)
      box('white',x,2.36,front+.13,.039,1.072,.039)
      if(o.eastRoom){
        const room=end+6.838
        box('pink',room,2.806,z,4.795,3.618,3.216)
        box('brown',room,4.648,z,4.925,.155,3.406)
        for(const y of [1.07,1.727,2.397,3.067,3.737,4.404])box('iron',room,y,front+.118,4.731,.019,.014,true)
        for(const k of [-1,1]){
          const a=room+k*1.971
          box('concrete',a,.013,front-.114,.434,.478,.479)
          box('iron',a,.594,front-.114,.188,.886,.227)
          beam('iron',[a,.202,front-.118],[room-1.971*k,.958,front-.118],.095,.082)
          const u=room+k*1.048
          box('dark',u,2.917,front+.246,.688,1.325,.373)
          box('glass',u,2.917,front+.449,.614,1.236,.037)
          box('brown',u,3.614,front+.265,.775,.077,.483)
        }
        rod('iron',[end+4.308,.002,front+.192],[end+4.308,4.791,front+.192],.093)
        for(const y of [1.21,2.44,3.63])box('zinc',end+4.308,y,front+.192,.164,.049,.17)
      }
      sign(ctx,'station',x,3.887,front+.043,3.218,.579,1,(o.stationName??'駅')+'南口')
    }
    for(const k of [-1,1]){
      const a=z+k*1.49
      beam('green',[1.58,rise-.13,a],[end,.79,a],.24,.39)
      // Vertical ends meet the two landings. A rotated box leaves wedges
      // at both joints, especially beside the raised south entrance.
      const panel=new T.Shape()
      panel.moveTo(1.7,rise-.04);panel.lineTo(1.7,h+1.71)
      panel.lineTo(end,4.643);panel.lineTo(end,.917);panel.closePath()
      const wall=new T.Mesh(new T.ExtrudeGeometry(panel,{depth:.121,bevelEnabled:false}),ctx.mat.soffit)
      wall.position.copy(ctx.pos(0,0,a-.0605));wall.quaternion.copy(ctx.q);ctx.group.add(wall)
      for(let j=1;j<44;j++){
        const t=j/44,x=1.7+(end-1.7)*t,y=h+.08+(2.78-h-.08)*t
        box('white',x,y,a+k*.066,.013,3.145+.566*t,.015,true)
      }
      for(let j=0;j<3;j++){
        const t=(j+.5)/3,x=1.7+(end-1.7)*t,y=h+(2.91-h)*t
        box('white',x,y,a+k*.099,1.14,1.22,.088)
        box('dark',x,y,a+k*.15,1.033,1.127,.017)
        box('glass',x,y,a+k*.172,1.033,1.127,.022)
        box('white',x,y,a+k*.194,.034,1.16,.037)
      }
    }
    beam('blue',[1.57,h+1.73,z],[end+.023,4.687,z],3.19,.192)
    for(const k of [-1,1]){
      const u=z+k*1.24
      beam('green',[1.43,.084,u],[7,rise-.13-(7-1.58)*(rise-.92)/(end-1.58),u],.14,.18)
      box('green',1.43,(rise-.65)*.5,u,.165,rise+.83,.156)
      box('concrete',1.43,-.399,u,.455,1.041,.462)
      rod('dark',[.584,h+1.88,u+k*.367],[.584,rise-.255,u+k*.367],.108)
      rod('dark',[.584,rise-.255,u+k*.367],[3.162,rise-1.669,u+k*.367],.108)
      for(const y of [rise+.27,h,h+.83])box('iron',.584,y,u+k*.322,.17,.053,.183)
    }
    if(s<0)box('ivory',end,2.723,z,.131,3.811,3.1)
    if(s>0){
      for(const offset of [-1.39,1.39]){
        beam('iron',[1.512,.218,z+offset],[1.512,rise-.02,z-offset],.083,.096)
        beam('iron',[1.512,rise-.02,z+offset],[end,.944,z+offset],.144,.193)
      }
    }
  }
}

function shelter(ctx,o,i,count,len){
  const {box,rod,beam}=ctx
  const s=o.side,w=o.width,h=o.height,edge=1.64,z=s*(edge+w/2),rear=s*(edge+w-.14)
  const front=s*(edge-.158)
  box('asphalt',0,h-.065,z,len,.13,w)
  box('concrete',0,h-.175,z,len,.16,w-.04)
  box('concrete',0,h-.075,s*(edge+.099),len,.15,.196)
  box('zinc',0,h+.002,s*(edge+.031),len,.004,.059)
  box('iron',0,h-.169,s*(edge+.024),len,.036,.043)
  box('dark',0,h+.001,rear-s*.267,len,.004,.075)
  if(i%4===0){
    for(let j=0;j<13;j++)box('iron',-.21+.035*j,h+.005,rear-s*.267,.018,.007,.087,true)
  }
  box('dark',-len*.5+.005,h+.001,z,.011,.003,w)
  for(let j=0;j<6;j++)box('tactile',len*((j+.5)/6-.5),h+.006,s*(edge+.67),len/6-.006,.012,.33)
  for(let j=0;j<24;j++)for(let t=-2;t<=2;t++){
    const x=len*((j+.5)/24-.5),u=s*(edge+.67+t*.062)
    rod('tactile',[x,h+.011,u],[x,h+.018,u],.029,true)
  }
  box('dark',0,h-.371,s*(edge+.279),len,.252,.191)
  for(const y of [-.516,-.241])box('rust',0,h+y,s*(edge+.279),len,.038,.265)
  if(i%2===0){
    for(const k of [-1,1])box('iron',0,h-.903,z+k*1.36,.194,1.3,.174)
    beam('iron',[0,h-.34,z-1.39],[0,h-1.33,z+1.39],.084,.09)
    box('zinc',0,h-.3,z,.2,.16,w)
  }
  for(let j=0;j<3;j++)rod('dark',[-len/2,h-.62-j*.16,s*2.13],[len/2,h-.62-j*.16,s*2.13],.054)
  const roof=o.roof&&ctx.pos().x>=o.roof[0]&&ctx.pos().x<=o.roof[1]
  const open=o.openFrom!=null&&ctx.pos().x>=o.openFrom
  if(!roof||open){
    rod('ivory',[0,h,rear],[0,h+1.21,rear],.062)
    for(const level of [.21,.62,1.18])box('ivory',0,h+level,rear,len,.041,.048)
    for(let j=0;j<16;j++)box('ivory',len*(j/16-.5),h+.67,rear,.017,1.016,.02,true)
    if(!roof)return
  }
  const y=h+3.17
  // Sheet roofing, channel fascia, rear downstand, projecting rafters.
  beam('blue',[-len*.5,y,front],[len*.5,y,front],.149,.21)
  box('white',0,y-.106,z,len,.057,w+.46)
  for(let j=0;j<18;j++)box('soffit',len*((j+.5)/18-.5),y-.151,z,.055,.034,w+.452,true)
  box('green',0,y-.157,rear,len,.33,.23)
  for(let j=0;j<10;j++)box('zinc',len*((j+.5)/10-.5),y-.059,z,.041,.043,w+.48,true)
  for(let j=0;j<4;j++)box('iron',0,y-.197,front+s*(.5+j*.875),len,.12,.079)
  const transition=!open&&o.openFrom!=null&&ctx.pos(len).x>=o.openFrom
  const roofEnd=ctx.pos(len).x>o.roof[1]||i===count-1
  if(roofEnd){
    const end=len*.5
    box('blue',end,y-.04,z,.144,.327,w+.49)
    for(const a of [-.24,.24])rod('zinc',[end+.16,h+.19,rear+a],[end+.16,y+.91,rear+a],.044)
    for(let j=0;j<13;j++)rod('zinc',[end+.16,h+.37+j*.284,rear-.24],[end+.16,h+.37+j*.284,rear+.24],.022,true)
  }
  if(transition||roofEnd&&o.openFrom==null){
    const end=len*.5
    box('ivory',end,y-.64,rear-s*.71,.094,.586,.527)
    sign({...ctx,q:ctx.q.clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI/2))},
      'number',end+.053,y-.64,rear-s*.71,.51,.56,1,s>0?'1':'2')
  }
  if(open){
    box('green',0,h+1.536,rear,.138,3.083,.162)
    beam('green',[0,y-.283,rear],[0,y-.243,front],.145,.145)
    beam('green',[0,y-1.038,rear],[0,y-.286,rear-s*1.066],.112,.135)
    return
  }
  const wall=rear+.023*s
  const opening=o.exitX!=null&&Math.abs(ctx.pos().x-o.exitX)<len/2
  if(opening){
    box('soffit',0,h+2.77,wall,len,.712,.094)
    windowBay(ctx,0,h+.026,h+2.414,wall,len-.05,-s,true)
    box('lit',0,h+2.512,wall-.132*s,.939,.121,.133)
  }else box('soffit',0,h+1.57,wall,len,3.14,.07)
  if(!opening)for(const l of [.3,1.21,2.36])box('iron',0,h+l,wall-s*.055,len,.055,.068)
  const col=opening?len/2-.065:0
  box('green',col,h+1.54,rear-s*.13,.127,3.08,.131)
  for(const k of [-1,1])box('green',col,h+1.54,rear-s*.13+.074*k,.179,3.08,.024)
  box('iron',col,h+.116,rear-s*.13,.229,.235,.233)
  for(const u of [.586,1.57]){
    box('dark',0,y-.257,front+s*u,len,.025,.027,true)
    box('zinc',0,y-.221,front+s*u,.038,.092,.078,true)
  }
  box('zinc',0,y-.111,front-.093*s,len,.136,.09)
  box('green',col,y-.451,rear-s*.241,.237,.313,.027)
  for(const k of [-1,1])for(const v of [-1,1])rod('iron',[col+k*.069,y-.461+v*.083,rear-s*.257],[col+k*.069,y-.461+v*.083,rear-s*.278],.031,true)
  beam('green',[0,y-.35,rear],[0,y-.246,front],.14,.167)
  beam('zinc',[0,y-.463,rear],[0,y-.297,front],.197,.038)
  if(!opening)beam('green',[0,y-1.06,rear-s*.12],[0,y-.36,rear-s*1.39],.111,.141)
  if(i%3===0){
    box('zinc',0,y-.352,z-s*.41,1.416,.11,.231)
    for(const k of [-1,1])rod('lit',[-.655,y-.414,z-s*.41+k*.051],[.655,y-.414,z-s*.41+k*.051],.048)
  }
  if(!opening&&i%6===0)rod('zinc',[.161,h-.53,rear-s*.13],[.161,y-.14,rear-s*.13],.092)
  if(!opening)for(let j=0;j<14;j++){
    const x=len*((j+.5)/14-.5)
    box('zinc',x,h+1.57,wall-s*.038,.015,3.111,.012,true)
  }
  if(opening){
    for(let j=0;j<8;j++){
      const a=s*(edge+1.003+j*.326)
      box('tactile',0,h+.007,a,.326,.015,.321)
      for(let k=-1;k<=1;k++)box('tactile',k*.077,h+.019,a,.028,.011,.274,true)
    }
    const u=z-s*.24
    for(const a of [-.568,.568])rod('iron',[0,y-.32,u+a],[0,y-.748,u+a],.023)
    box('blue',0,y-.781,u,.095,.46,1.526)
    for(const k of [-1,1]){
      const turn=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI/2)
      sign({...ctx,q:ctx.q.clone().multiply(turn)},'direction',k*.052,y-.781,u,1.507,.446,k,s>0?'1':'2',o)
    }
  }
  if(!opening&&o.legend&&i%9===1)sign(ctx,'vertical',0,h+1.74,rear-s*.211,.245,1.16,-s,o.legend.kana,o.legend)
  if(!opening&&o.legend&&(i===8||(count>24&&(o.openFrom!=null?transition:i===count-11)))){
    box('green',0,h+1.86,rear-s*.263,1.722,1.37,.091)
    sign(ctx,'platform',0,h+1.86,rear-s*.318,1.637,1.298,-s,o.legend.kana,o.legend)
  }
  if(!opening&&(i%16===11||(count<16&&i===4))){
    const u=rear-s*.573
    for(let j=0;j<4;j++){
      const x=(j-1.5)*.451
      box('seat',x,h+.435,u+s*.13,.428,.094,.462)
      beam('seat',[x,h+.497,u+s*.314],[x,h+.889,u+s*.413],.425,.081)
      box('iron',x,h+.365,u+.132*s,.071,.067,.434)
    }
    box('iron',0,h+.336,u+.14*s,1.714,.071,.094)
    for(const k of [-.65,.65]){
      rod('iron',[k,h,u],[k,h+.45,u],.056)
      rod('iron',[k,h,u+s*.39],[k,h+1,u+s*.39],.056)
    }
  }
}

export function station(ctx,o,routes,frame){
  if(o.kind==='station')return entrance(ctx,o)
  if(o.kind==='passage')return passage(ctx,o)
  if(o.kind==='railSignal'){
    const {rod,box}=ctx,z=o.side*4.18
    rod('concrete',[0,-.5,z],[0,o.height,z],.18)
    const y=o.height-.61
    box('zinc',0,-.037,z,.331,.153,.332)
    for(const h of [y-.492,y+.404])rod('iron',[0,h,z],[-.227,h,z],.109)
    box('dark',-.188,y,z,.082,.95,.462)
    for(const k of [-1,1])rod('dark',[-.23,y+.475*k,z],[-.147,y+.475*k,z],.462)
    for(let i=-1;i<=1;i++){
      const h=y+i*.387
      rod('iron',[-.123,h,z],[.132,h,z],.286)
      rod('pad',[-.278,h,z],[-.228,h,z],.236)
      const hood=new T.CylinderGeometry(.149,.152,.29,18,1,true,-Math.PI*.55,Math.PI*1.1)
      hood.rotateX(-Math.PI/2);hood.rotateY(Math.PI/2)
      const mesh=new T.Mesh(hood,ctx.mat.dark)
      mesh.position.copy(ctx.pos(-.375,h,z));mesh.quaternion.copy(ctx.q);ctx.group.add(mesh)
    }
    return
  }
  const side=o.side,r=side>0?routes.at(-1):routes[0]
  const start=r.near(o.points[0]).d,end=r.near(o.points.at(-1)).d
  const steps=Math.ceil((end-start)/2),length=(end-start)/steps
  for(let i=0;i<steps;i++){
    const {p,dir}=r.at(start+(i+.5)*length)
    shelter(frame(p,dir),o,i,steps,length)
  }
  const knots=[start,...r.s.filter(d=>d>start&&d<end),end].map(d=>r.at(d).p)
  const x=knots.map(p=>p.x),z=knots.map(p=>p.z),extra=o.width+2
  const bounds=[Math.min(...x)-extra,Math.min(...z)-extra,Math.max(...x)+extra,Math.max(...z)+extra]
  ctx.platforms.push({r,start,end,side,width:o.width,height:o.height,bounds})
}
