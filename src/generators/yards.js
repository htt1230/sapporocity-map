import * as T from '../../three.module.min.js'
// Paving is cut directly into the terrain by buildMeadow.
export function furnish(sites,cell,terrain,supports=[]) {
  function frame(x,z,a) {
    const {boxes,obstacles}=cell([x,z])
    const datum=terrain.at(x,z)
    const cos=Math.cos(a),sin=Math.sin(a)
    function at(u,v){return [x+cos*u-sin*v,z+sin*u+cos*v]}
    function box(u,y,v,w,h,d,color,type=0,foot=false,angle=0,pitch=0) {
      const [px,pz]=at(u,v)
      const matrix=new T.Matrix4().makeRotationY(-a)
      // Keep lintels horizontal and extend the bottom of posts to local grade.
      if(foot){
        const lower=terrain.at(px,pz)-.025
        const top=datum+y+h*.5
        h=Math.max(.01,top-lower)
        y=top-datum-h/2
        supports.push({x:px,z:pz,bottom:top-h})
      }
      if(angle)matrix.multiply(new T.Matrix4().makeRotationZ(angle))
      if(pitch)matrix.multiply(new T.Matrix4().makeRotationX(pitch))
      matrix.scale(new T.Vector3(w,h,d)).setPosition(px,datum+y,pz)
      boxes[type].push([matrix,new T.Color(color)])
    }
    function solid(u,v,w,d){
      obstacles.push([at(u-w/2,v-d/2),at(u+w/2,v-d/2),at(u+w/2,v+d/2),at(u-w/2,v+d/2)])
    }
    return {box,solid}
  }

  for(const [x,z,u,v,kind] of sites.fences){
    const length=Math.hypot(u-x,v-z)
    const {box,solid}=frame((x+u)/2,(z+v)/2,Math.atan2(v-z,u-x))
    const wood=kind==='wood'||kind==='cedar'
    const masonry=['block','low','redBlock','stone','stoneLow'].includes(kind)
    const h=kind==='stone'?1.16:kind==='stoneLow'? .49:kind==='redBlock'? .877:kind==='block'?1.07:kind==='low'? .52:wood?1.56:1.18
    const n=Math.ceil(length/1.65)
    solid(0,0,length,.16)
    if(kind==='hedge')continue
    if(kind==='trellis'){
      const n=Math.ceil(length/.223),step=length/n
      for(const side of [-1,1])for(let j=0;j<n;j++){
        for(let k=0;k<3;k++){
          box(-length/2+(j+.5)*step,.53+(k+.5)*step,side*.023,step*1.46,.035,.034,0x77533b,0,false,side*Math.PI/4)
        }
      }
      for(const a of [-1,1])box(a*(length/2-.025),.53+1.5*step,0,.069,step*3+.054,.082,0x643e28)
      continue
    }
    if(kind==='tileWall'){
      box(0,.48,0,length,.99,.167,0x684f44,2)
      for(let j=0;j<12;j++)box(0,.045+j*.081,0,length,.076,.19,0xa88870,2)
      box(0,1,0,length+.025,.045,.216,0xb29a81,2)
      continue
    }
    if(kind==='pierced'){
      const count=Math.ceil(length/.4), step=length/count
      for(let i=0;i<count;i++){
        const x=(i+.5)*step-length/2
        for(let j=0;j<5;j++){
          const y=.101+j*.193, tint=0x99958c
          if(j===3&&i%3===1){
            for(const sign of [-1,1]){
              box(x,y+sign*.079,0,step-.005,.029,.162,tint,2)
              box(x+sign*(step/2-.02),y,0,.034,.143,.162,tint,2)
              box(x,y,0,Math.hypot(step-.07,.114),.024,.149,tint,2,false,sign*Math.atan2(.114,step-.07))
            }
          }else box(x,y,0,step-.005,.188,.162,tint,2)
        }
      }
      box(0,.99,0,length,.055,.179,0x85817e,2)
      continue
    }
    if(kind==='blockRail'){
      for(let j=0;j<4;j++)box(0,.11+j*.198,0,length,.193,.171,0x89877f,2)
      const spans=Math.ceil(length/2.86)
      for(let j=0;j<=spans;j++){
        const x=length*(j/spans-.5)
        box(x,1.052,0,.362,.543,.225,0x85837d,2)
        box(x,1.353,0,.419,.065,.263,0xb2ae9f,2)
      }
      for(const y of [.839,1.201])box(0,y,0,length,.041,.049,0xf1ede4)
      const bars=Math.ceil(length/.154)
      for(let j=0;j<bars;j++){
        const x=(j+.5)*length/bars-length/2
        box(x,1.066,0,.024,.516,.027,0xf3efe5)
        for(const sign of [-1,1])box(x+sign*.038,1.235,0,.099,.019,.026,0xf3efe5,0,false,-sign*.69)
      }
      continue
    }
    if(kind==='whiteRail'){
      box(0,.237,0,length,.48,.173,0x90877b,2)
      for(const y of [.49,.62,1.09])box(0,y,0,length,.047,.078,0xdeddd6)
      for(let i=0;i<=n;i++)box(length*(i/n-.5),.79,0,.055,.625,.062,0xdeddd6)
      const count=Math.ceil(length/.144)
      for(let i=1;i<count;i++)box(length*(i/count-.5),.86,0,.022,.47,.028,0xdeddd6)
      continue
    }
    box(0,.068,0,length,.17,.2,0x938e86,2)
    if(masonry){
      const rows=kind==='block'?5:kind==='redBlock'?4:kind==='stone'?5:2
      const cols=Math.ceil(length/(kind==='stone'? .51:.4))
      const pitch=length/cols
      box(0,h/2,0,length,h-.05,.132,0x645f59,2)
      for(let k=0;k<rows;k++){
        for(let i=0;i<cols;i++){
          const at=(i+.5)*pitch-length/2
          const color=new T.Color(kind==='redBlock'?0xa25241:kind.startsWith('stone')?0x655f58:0xaaa69e).multiplyScalar(.79+.05*((i*71+k*29)%7))
          box(at,.18+k*.189,0,pitch-.007,.183,.153,color,2)
          if(kind==='block' && k===4 && i%4===1){
            for(const side of [-1,1]) box(at+side*.081,.18+k*.189,0,.098,.077,.155,0x514e49,2)
          }
        }
      }
      box(0,h-.025,0,length+.045,.069,.204,0x85817b,2)
    }else{
      const c=wood?0x51473a:0x555859
      for(let j=0;j<=n;j++){
        if(kind==='cedar' && j===0 && sites.fences.some(f=>f[4]===kind && f[2]===x && f[3]===z))continue
        box((j/n-.5)*length,h*.5,0,.07,h,.076,c,0,true)
      }
      for(const y of [.24,h-.094])box(0,y,0,length,.046,.061,c)
      if(wood){
        for(let j=0;j<10;j++){
          const tone=new T.Color(kind==='wood'?0x79543a:0xd3a571).multiplyScalar(.83+(j*13%5)*.074)
          box(0,.253+j*.131,.053,length,.12,.032,tone,3)
        }
      } else {
        const bars=Math.ceil(length/.115)
        for(let j=1;j<bars;j++)box((j/bars-.5)*length,h*.56,0,.018,h*.76,.019,c)
      }
    }
  }

  for(const [x,z,w,d,a,style] of sites.garages) {
    const {box,solid}=frame(x,z,a)
    const h=d>4?2.48:2.06
    solid(0,0,w,d)
    box(0,.102,0,w,.23,d,0x8d8983,2)
    if(style==='graphite'||style==='ivory'){
      const pale=style==='ivory'
      // Corrugated open-front shelter with rounded shoulders.
      for(let j=0;j<Math.ceil(d/.174);j++){
        const pitch=d/Math.ceil(d/.174),z=(j+.5)*pitch-d/2
        const tint=pale?(j%2?0xc9c6be:0xbebbb3):j%2?0x403f40:0x3b3a3b,r=.264
        box(0,h,z,w-2*r,.06,pitch,tint,4)
        for(const sign of [-1,1]){
          box(sign*w/2,(h-r)/2,z,.054,h-r,pitch,tint,4)
          box(sign*(w/2+.032),(h-r)/2,z,.026,h-r,.022,pale?0xd6d3ca:0x565658,4)
          for(let i=0;i<5;i++){
            const a=(i+.5)*Math.PI/10
            box(sign*(w/2-r+r*Math.cos(a)),h-r+r*Math.sin(a),z,.056,2*r*Math.tan(Math.PI/20)+.006,pitch,tint,4,false,sign*a)
          }
        }
      }
      box(0,(h-.24)/2,d/2,w,h-.24,.056,pale?0xbebbb3:0x3b3939,4)
      if(pale){
        box(0,(h-.24)/2,-d/2,w,h-.24,.065,0xb3b1ab,4)
        for(let y=.12;y<h-.24;y+=.098)box(0,y,-d/2-.033,w-.055,.012,.018,0x888785)
      }
      continue
    }
    box(0,h/2+.09,0,w-.04,h-.21,d-.04,style==='brown'?0x503e36:style==='wine'?0x802f3a:0xc6c3b9,4)
    box(0,h,0,w+.17,.145,d+.21,0x605e59)
    box(0,h+.083,0,w+.08,.035,d+.15,0x9da1a3,4)
    // The edge closest to the street is the shutter or pair of sliding doors.
    if(style==='ribbed'){
      for(let side of [-1,1])for(let i=0;i<Math.ceil(d/.121);i++){
        const z=i*.121-d/2+.055
        box(side*w/2,h/2,z,.052,h-.159,.035,0xb2b1a7)
        box(side*(w/2-.042),h-.071,z,.044,.202,.035,0xb2b1a7,0,false,side*.578)
      }
    }
    const front=-d*.5
    box(0,h/2,front,w*.91,h-.26,.075,0x474641)
    if(style==='brown'){
      for(let i=0;i<21;i++)box(0,.17+i*.1,front-.064,w*.89,.094,.049,0xb79473)
      for(let s=-d/2;s<d/2;s+=.163)for(let sign of [-1,1])box(sign*w/2,h/2,s,.04,h-.066,.04,0x372e2b)
    }else if(style==='dark'){
      for(let i=0;i<22;i++)box(0,.17+i*.1,front-.064,w*.89,.094,.049,0x313336)
    }else if(d>4 || style==='perforated'){
      if(style==='perforated')for(let i=-2;i<=2;i++)for(let j=0;j<4;j++)
        box(i*w*.16,1.94-j*.086,front-.142,w*.076,.042,.02,0x33373c)
      if(style==='wine'){
        box(0,h-.184,front-.084,w+.037,.443,.212,0x782c38)
        for(const sign of [-1,1])box(sign*w*.444,h/2,front-.071,w*.119,h,.185,0x792b35)
      }
      if(style==='fascia'){
        box(0,h-.088,front-.08,w+.09,.424,.19,0x3f493e)
        box(0,h-.137,front-.193,.143,.066,.044,0xc5bfa6)
      }
      const rows=Math.ceil((h-.3)/.104)
      for(let i=0;i<rows;i++)
        box(0,.19+i*(h-.3)/rows,front-.069,w*.88,(h-.3)/rows-.009,.045,style==='fascia'?0xdcd4bd:0xb4b3ad)
    }else for(const s of [-1,1]){
      box(w*.222*s,h*.51,front-.06,w*.437,h-.37,.055,0xb9b9b2,4)
      box(.062*s,.92,front-.113,.022,.23,.032,0x383735)
    }
    for(const s of [-1,1])for(const q of [-1,1])
      box(s*(w/2-.026),h*.5,q*(d/2-.025),.078,h,.076,0x7a7972,0,true)
  }
  for(const [x,z,u,v,turn,style,bracing] of sites.ports) {
    const {box,solid}=frame((x+u)/2,(z+v)/2,turn?Math.PI/2:0)
    const w=turn?v-z:u-x, d=turn?u-x:v-z
    const wood=style==='timber'
    const c=wood?0x743c30:0x514f4c
    if(wood){
      for(const k of [-1,0,1]){
        const z=k*(d/2-.38)
        for(const sign of [-1,1]){
          box(sign*(w/2-.435),2.073,z,.946,.113,.121,c,3,false,-sign*Math.PI/4)
          box(sign*(w/2-.12),2.393,z,.188,.216,.172,0x514845)
        }
      }
      for(const sign of [-1,1])box(sign*(w/2-.12),.292,0,.14,.113,d-.74,c,3)
      for(let j=-3;j<=3;j++)box(0,2.48,j*d/8,w,.105,.09,c,3)
      // Endpoints in post-grid coordinates, low end first. Local Z runs
      // along the carport, even for a lot rotated through a quarter turn.
      const span=d/2-.38
      for(const [sign,low,high] of bracing??[]){
        const run=(high-low)*span, rise=2.44-.292
        box(sign*(w/2-.12),.292+rise/2,(low+high)*span/2,
          .103,.115,Math.hypot(run,rise),c,3,false,0,-Math.atan2(rise,run))
      }
      if(bracing){
        for(const end of [-1,1]){
          box(0,2.34,end*span,w-.17,.176,.142,c,3)
          for(const s of [-1,1])box(s*(w/2-.12),2.342,end*(span+.109),.134,.221,.073,0x89908e,4)
        }
      }
    }
    for(const side of [-1,1]){
      const s=side*(w/2-.12)
      for(const k of [-1,0,1]){
        const t=k*(d/2-.38)
        box(s,1.25,t,.108,2.5,.108,c,wood?3:0,true)
        box(s,.09,t,.235,.22,.235,0xbcb6ad,2,true)
        solid(s,t,.18,.18)
      }
      box(s,2.515,0,.12,.16,d,c)
      box(0,2.577,side*d/2,w,.183,.091,c)
    }
    for(const k of [-1,0,1])box(0,2.44,k*(d/2-.38),w,.124,.093,c)
    box(0,2.59,0,w,.071,d,0x868986,4)
    if(wood)for(const sign of [-1,1])box(0,2.661,sign*d/2,w+.05,.059,.119,0x41484c,4)
    for(let j=0;j<w;j+=.31)box(j-w*.5,2.64,0,.034,.047,d,0x535555)
  }
}
