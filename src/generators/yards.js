import * as T from '../../three.module.min.js'
// Paving is cut directly into the terrain by buildMeadow.
export function furnish(sites,cell,terrain,supports=[]) {
  function frame(x,z,a) {
    const {boxes,obstacles}=cell([x,z])
    const datum=terrain.at(x,z)
    const cos=Math.cos(a),sin=Math.sin(a)
    function at(u,v){return [x+cos*u-sin*v,z+sin*u+cos*v]}
    function box(u,y,v,w,h,d,color,type=0,foot=false) {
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
    const masonry=kind==='block'||kind==='low'
    const h=kind==='block'?1.07:kind==='low'? .52:wood?1.56:1.18
    const n=Math.ceil(length/1.65)
    solid(0,0,length,.16)
    if(kind==='hedge')continue
    box(0,.068,0,length,.17,.2,0x938e86,2)
    if(masonry){
      const rows=kind==='block'?5:2,cols=Math.ceil(length/.4)
      const pitch=length/cols
      box(0,h/2,0,length,h-.05,.132,0x645f59,2)
      for(let k=0;k<rows;k++){
        for(let i=0;i<cols;i++){
          const at=(i+.5)*pitch-length/2
          const color=new T.Color(0xaaa69e).multiplyScalar(.79+.05*((i*71+k*29)%7))
          box(at,.18+k*.189,0,pitch-.007,.183,.153,color,2)
          if(rows===5 && k===4 && i%4===1){
            for(const side of [-1,1]) box(at+side*.081,.18+k*.189,0,.098,.077,.155,0x514e49,2)
          }
        }
      }
      box(0,h-.025,0,length+.045,.069,.204,0x85817b,2)
    }else{
      const c=wood?0x51473a:0x555859
      for(let j=0;j<=n;j++)box((j/n-.5)*length,h*.5,0,.07,h,.076,c,0,true)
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
    box(0,h/2+.09,0,w-.04,h-.21,d-.04,0xc6c3b9,4)
    box(0,h,0,w+.17,.145,d+.21,0x605e59)
    box(0,h+.083,0,w+.08,.035,d+.15,0x9da1a3,4)
    // The edge closest to the street is the shutter or pair of sliding doors.
    const front=-d*.5
    box(0,h/2,front,w*.91,h-.26,.075,0x474641)
    if(d>4){
      if(style==='perforated')for(let i=-2;i<=2;i++)for(let j=0;j<4;j++)
        box(i*w*.16,1.94-j*.086,front-.142,w*.076,.042,.02,0x33373c)
      const rows=Math.ceil((h-.3)/.104)
      for(let i=0;i<rows;i++)
        box(0,.19+i*(h-.3)/rows,front-.069,w*.88,(h-.3)/rows-.009,.045,0xb4b3ad)
    }else for(const s of [-1,1]){
      box(w*.222*s,h*.51,front-.06,w*.437,h-.37,.055,0xb9b9b2,4)
      box(.062*s,.92,front-.113,.022,.23,.032,0x383735)
    }
    for(const s of [-1,1])for(const q of [-1,1])
      box(s*(w/2-.026),h*.5,q*(d/2-.025),.078,h,.076,0x7a7972,0,true)
  }
  for(const [x,z,u,v,turn] of sites.ports) {
    const {box,solid}=frame((x+u)/2,(z+v)/2,turn?Math.PI/2:0)
    const w=turn?v-z:u-x, d=turn?u-x:v-z
    const c=0x514f4c
    for(const side of [-1,1]){
      const s=side*(w/2-.12)
      for(const k of [-1,0,1]){
        const t=k*(d/2-.38)
        box(s,1.25,t,.108,2.5,.108,c,0,true)
        box(s,.09,t,.235,.22,.235,0xbcb6ad,2,true)
        solid(s,t,.18,.18)
        box(0,2.44,t,w,.124,.093,c)
      }
      box(s,2.515,0,.12,.16,d,c)
      box(0,2.577,side*d/2,w,.183,.091,c)
    }
    box(0,2.59,0,w,.071,d,0x868986,4)
    for(let j=0;j<w;j+=.31)box(j-w*.5,2.64,0,.034,.047,d,0x535555)
  }
}
