import { finishes } from './residential-materials.js'
import { furnish } from './yards.js'
import { gardens } from './gardens.js'
import * as T from '../../three.module.min.js'

import {pitchedMass} from './roof-estimate.js'
import {roofReflectance} from './roof-review.js'
import { outline } from './housing-survey.js'

// Keep unknown facades blank. Provisional roofs require a separate evidence record.
function mass(ring,h,batch){
  const tint=new T.Color('#b7bec3')
  if(h.ridgeEstimate)return pitchedMass(ring,h,batch,tint)
  const cap=h.aerialRoof?roofReflectance(h.aerialRoof.color):tint
  const top=ring.map(([x,z])=>[x,h.height,z])
  for(const [i,j,k] of T.ShapeUtils.triangulateShape(ring.map(p=>new T.Vector2(...p)),[]))
    batch.placeholderRoof.tri(top[i],top[j],top[k],cap)
  ring.forEach(([x,z],i)=>{
    const j=(i+1)%ring.length
    const [u,v]=ring[j]
    batch.placeholder.quad([x,-.05,z],[u,-.05,v],top[j],top[i],tint)
  })
  batch.obstacles.push(ring)
}

// A single triangle stream for each material. Only horizontal roofs feed
// meadow subtraction. Trim, glass and steps are instanced by spatial cell.
class Faces {
  pos = []
  colors = []
  uv = []
  tri(a,b,c,tint) {
    for (const p of [a,c,b]) {
      this.pos.push(...p.slice(0,3))
      this.uv.push(p[3]??p[0]/2.4,p[4]??p[2]/2.4)
      this.colors.push(tint.r,tint.g,tint.b)
    }
  }
  quad(a,b,c,d,tint) {
    // The default XZ roof projection collapses the vertical returns of
    // fascia and bay caps. Unroll these faces along their actual edge.
    if (a[3] == null && b[3] == null && c[3] == null && d[3] == null &&
        a[0]===d[0] && a[2]===d[2] && b[0]===c[0] && b[2]===c[2]) {
      const u=Math.hypot(b[0]-a[0],b[2]-a[2])/2.4
      const edge=(p,s)=>[...p,s,p[1]/2.4]
      this.tri(edge(a,0),edge(b,u),edge(c,u),tint)
      this.tri(edge(a,0),edge(c,u),edge(d,0),tint)
      return
    }
    this.tri(a,b,c,tint)
    this.tri(a,c,d,tint)
  }
  add(group,name,material) {
    if (!this.pos.length) return
    const g = new T.BufferGeometry()
    for (const [key,values,n] of [['position',this.pos,3],['uv',this.uv,2],['color',this.colors,3]])
      g.setAttribute(key,new T.Float32BufferAttribute(values,n))
    g.computeVertexNormals()
    const m = new T.Mesh(g,material)
    m.name = name
    m.castShadow = m.receiveShadow = true
    group.add(m)
  }
}

export function nearWall([x,z], ring, radius) {
  let inside = false
  for (let i=0; i<ring.length; i++) {
    const [a,b] = ring[i], [c,d] = ring[(i+1)%ring.length]
    const dx=c-a, dz=d-b
    const t=T.MathUtils.clamp(((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz || 1),0,1)
    if ((x-a-dx*t)**2+(z-b-dz*t)**2 < radius*radius) return true
    if ((b>z)!==(d>z) && x<a+dx*(z-b)/dz) inside=!inside
  }
  return inside
}

const concrete = new T.Color('#99968d')

function buildHouse(ring, h, batch) {
  const {roofs,base,boxes,obstacles} = batch
  const {height}=h
  const paint=new T.Color(h.paint)
  const roof = new T.Color(h.roof || '#686c70').multiplyScalar(.79)
  const flashing = roof.clone().multiplyScalar(.72)
  const sides = ring.map(([x,z],i)=>{
    const [u,v]=ring[(i+1)%ring.length]
    const len=Math.hypot(u-x,v-z)
    const dx=(u-x)/len, dz=(v-z)/len
    const point=(s,y,out=0)=>[x+dx*s+dz*out,y,z+dz*s-dx*out]
    function box(s,y,out,w,t,d,color,type=0,slope=0,yaw=0,lights=0) {
      const mat=new T.Matrix4().makeRotationY(-Math.atan2(dz,dx))
      if(yaw)mat.multiply(new T.Matrix4().makeRotationY(yaw))
      if(slope)mat.multiply(new T.Matrix4().makeRotationZ(slope))
      mat.scale(new T.Vector3(w,t,d)).setPosition(...point(s,y,out))
      boxes[+type].push([mat,new T.Color(color),lights])
    }
    return {len,point,box,dx,dz}
  })
  const gable = h.roofForm==='gable'
  const steppedRoof = h.roofForm==='section'
  const peak = steppedRoof?height-Math.min(...h.section.map(k=>k[1])):h.peak??0
  const end = h.gableEnd??(sides[0].len<sides[1].len ? 0 : 1)
  const eave = height-peak
  const plinth = h.plinth
  const at = (i,y)=>[ring[i%ring.length][0],y,ring[i%ring.length][1]]
  // Split each ear of a concave plan on the ridge so both slopes share
  // identical ridge vertices, even where a return wall cuts into the roof.
  // The roof section may run across either axis of a concave plan.
  const sectionAxis=h.sectionAxis==='x'?0:1
  const atSection=s=>s[sectionAxis===0?0:2]
  const zs = ring.map(p=>p[sectionAxis])
  const span = Math.max(...zs)-Math.min(...zs)
  const section=(h.section??[[0,eave],[.5,height],[1,eave]]).map(([t,y])=>[Math.min(...zs)+t*span,y])
  function roofY(z) {
    const end=Math.max(1,section.findIndex(([u])=>z<=u+1e-6))
    const [a,y]=section[end-1], [b,v]=section[end]
    return T.MathUtils.lerp(y,v,T.MathUtils.clamp((z-a)/(b-a),0,1))
  }
  function splitRoof(points,emit) {
    function clip(poly,at,sign){
      const part=[]
      poly.forEach((p,i)=>{
        const next=poly[(i+1)%poly.length],a=p[sectionAxis],b=next[sectionAxis]
        if ((a-at)*sign>=0) part.push(p)
        if ((a-at)*(b-at)<0) part.push(p.map((value,j)=>j===sectionAxis?at:value+(next[j]-value)*(at-a)/(b-a)))
      })
      return part
    }
    for(let k=1;k<section.length;k++)emit(clip(clip(points,section[k-1][0],1),section[k][0],-1))
  }
  function seams(m,n,width){
    // Follow both edges of each surveyed slope, including non-parallel eaves.
    for(const [side,p,q] of [[(end+1)%4,m,n],[(end+3)%4,n,m]]){
      const pitch=h.facades[side]?.seamPitch
      if(!(pitch>0))continue
      const edge=sides[side], count=Math.ceil(edge.len/pitch)
      for(let j=1;j<count;j++){
        const t=j/count, low=edge.point(edge.len*t,eave)
        const high=p.map((x,k)=>x+(q[k]-x)*t)
        const d=new T.Vector3(...high).sub(new T.Vector3(...low))
        const matrix=new T.Matrix4().makeRotationFromQuaternion(
          new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.clone().normalize()))
        matrix.scale(new T.Vector3(width,d.length(),width))
          .setPosition((low[0]+high[0])/2,(height+eave)/2+.009,(low[2]+high[2])/2)
        boxes[0].push([matrix,flashing,0])
      }
    }
  }
  if (steppedRoof) {
    for (const face of T.ShapeUtils.triangulateShape(ring.map(p=>new T.Vector2(...p)),[])) {
      splitRoof(face.map(i=>ring[i]),part=>{
        const top=part.map(p=>[p[0],roofY(p[sectionAxis]),p[1]])
        // A near-vertical step can be a raised upper wall with its own finish.
        const [lo,hi]=[Math.min,Math.max].map(f=>f(...top.map(atSection)))
        if(h.cladStep && Math.abs(roofY(hi)-roofY(lo))>10*(hi-lo)){
          const panel=top.map(p=>[...p,p[sectionAxis===0?2:0]/1.5,p[1]/1.5])
          for(let k=2;k<panel.length;k++)batch.walls.tri(panel[0],panel[k-1],panel[k],h.stepTint?new T.Color(h.stepTint):paint)
        }else for(let k=2;k<top.length;k++)roofs.tri(top[0],top[k-1],top[k],roof)
      })
    }
  } else if (h.roofForm==='hip' && sides.length===4) {
    // Surveyed four-sided plan. The ridge runs between the short ends.
    const a=sides[end], b=sides[end+2]
    const inset=Math.min(h.hipInset??Math.min(a.len,b.len)/2,
      .48*Math.min(sides[(end+1)%4].len,sides[(end+3)%4].len))
    const m=a.point(a.len/2,height,-inset), n=b.point(b.len/2,height,-inset)
    roofs.tri(at(end,eave),at(end+1,eave),m,roof)
    roofs.quad(m,at(end+1,eave),at(end+2,eave),n,roof)
    seams(m,n,.023)
    roofs.tri(at(end+2,eave),at(end+3,eave),n,roof)
    roofs.quad(at(end+3,eave),at(end,eave),m,n,roof)
  } else if (gable) {
    const a=sides[end], b=sides[end+2]
    const m=a.point(a.len/2,height), n=b.point(b.len/2,height)
    roofs.quad(at(end,eave),m,n,at(end+3,eave),roof)
    roofs.quad(m,at(end+1,eave),at(end+2,eave),n,roof)
    if(h.standingSeams)seams(m,n,.019)
  } else {
    for(const [i,j,k] of T.ShapeUtils.triangulateShape(ring.map(p=>new T.Vector2(...p)),[]))
      roofs.tri(at(i,height),at(j,height),at(k,height),roof)
  }
  obstacles.push(ring)
  sides.forEach(({len,point,box},i)=>{
    // Reveal, sill, upper drip and two tracks around recessed glass.
    function sash(x,y,w,t,depth,divisions,color,frame) {
      const edge=depth+.115
      const dark='#292825'
      box(x,y,depth+.018,w+(observed?.flushTrim ? .135 : .2),t+(observed?.flushTrim ? .149 : .18),.064,dark)
      box(x,y,depth+.062,w,t,.027,color,1,0,0,divisions+1)
      for(const side of [-1,1]){
        box(x+side*(w+.065)/2,y,edge,.072,t+.15,.147,frame)
        box(x,y+side*(t+.061)/2,edge,w+.09,.065,.14,frame)
        box(x,y+side*(t-.031)/2,edge-.023,w,.024,.061,dark)
      }
      for(let k=1;k<=divisions;k++){
        const s=x-w/2+w*k/(divisions+1)
        box(s,y,edge,.053,t,.074,frame)
        box(s-.032,y,edge-.02,.019,t,.047,dark)
      }
      box(x,y-t/2-.088,depth+.107,w+(observed?.flushTrim ? .16:.25),.046,.225,'#959690')
      if(!observed?.flushTrim)box(x,y+t/2+.094,depth+.122,w+.24,.035,.251,flashing)
    }
    const observed=h.facades[i]
    const finish=observed?.finish??h.finish
    const fine=finish==='fineBrick'
    const frame=observed?.frame??h.frame??'#858585'
    const walls=fine||finish==='brick'?batch.brick:finish==='render'?batch.render:batch.walls
    const vertical=observed?.vertical
    function finishUV(s,y,foundation=false) {
      if(foundation)return [s/2,y/2]
      if(fine)return [s/1.12,y/.66]
      return [(vertical ? y : s)/1.5, (vertical ? s : y)/(h.boardRepeat??1.5)]
    }
    const wall=(s,y)=>[...point(s,y),...finishUV(s,y)]
    const foot=(s,y)=>[...point(s,y),...finishUV(s,y,true)]
    if(observed?.garage){
      const plinth=observed.garage.height??h.plinth
      // Continuous upper wall over a recessed ground storey, open between piers.
      const {depth,dividers}=observed.garage
      const back=(u,y)=>[...point(u,y,-depth),...finishUV(u,y,true)]
      base.quad(back(0,-.08),back(len,-.08),back(len,plinth),back(0,plinth),concrete.clone().multiplyScalar(.10))
      box(len/2,.006,-depth/2,len,.056,depth,'#4b4845',2)
      box(len/2,plinth-.14,-depth/2,len,.26,depth,'#86817b',2)
      box(len/2,plinth-.22,0,len,.45,.31,concrete,2)
      for(const u of dividers){
        const width=u===0||u===1 ? .32 : .25
        const x=Math.max(width/2,Math.min(len-width/2,len*u))
        box(x,plinth/2,-.25,width,plinth,.5,concrete,2)
        box(x,plinth/2,-(depth+.5)/2,width,plinth,depth-.5,concrete.clone().multiplyScalar(.21),2)
      }
    }else base.quad(foot(0,-.08),foot(len,-.08),foot(len,plinth),foot(0,plinth),h.baseTint?new T.Color(h.baseTint):concrete)
    // Low splash band and shaded soffits break up the bottom and top edges.
    const panel=observed?.paint?new T.Color(observed.paint):paint
    const band=observed?.garage?.height??plinth
    let bottom=band
    for(const [lo,hi,color] of observed?.colors??[]){
      if(lo>bottom)walls.quad(wall(0,bottom),wall(len,bottom),wall(len,lo),wall(0,lo),panel)
      const upper=lo>=observed.verticalFrom
      const face=upper?(s,y)=>[...point(s,y),y/1.5,s/1.5]:wall
      const layer=upper?batch.walls:walls
      layer.quad(face(0,lo),face(len,lo),face(len,hi),face(0,hi),new T.Color(color))
      bottom=hi
    }
    if(bottom<eave)walls.quad(wall(0,bottom),wall(len,bottom),wall(len,eave),wall(0,eave),panel)
    // Metal edge flashings follow the pitch, including gable ends.
    const cap=(s,t,y,v,depth)=>{
      const angle=Math.atan2(v-y,t-s)
      box((s+t)/2,(y+v)/2-.056,depth*.45,Math.hypot(t-s,v-y)+.082,.137,depth,flashing,0,angle)
      if(!observed?.screen&&!h.capBand)box((s+t)/2,(y+v)/2-.133,depth*.47,Math.hypot(t-s,v-y)+.05,.034,depth*.91,'#c3b7a6',0,angle)
    }
    if (steppedRoof) {
      const z0=atSection(point(0,0)), z1=atSection(point(len,0))
      const cuts=[0,len]
      for(const [z] of section)if((z0-z)*(z1-z)<0)cuts.push(len*(z-z0)/(z1-z0))
      cuts.sort((a,b)=>a-b)
      for(let j=1;j<cuts.length;j++) {
        const a=cuts[j-1], b=cuts[j]
        const ya=roofY(atSection(point(a,0))),yb=roofY(atSection(point(b,0)))
        cap(a,b,ya,yb,.29)
        const siding=observed?.upperCladding
        const mid=(a+b)/(2*len)
        const active=siding && mid>=siding.range[0] && mid<=siding.range[1]
        const tint=active?new T.Color(siding.tint):panel
        const layer=active?batch.walls:walls
        if(yb>eave)layer.tri(wall(a,eave),wall(b,eave),wall(b,yb),tint)
        if(ya>eave)layer.tri(wall(a,eave),wall(b,yb),wall(a,ya),tint)
        if(active){
          const shadow=tint.clone().multiplyScalar(.48)
          for(let y=eave;y<Math.min(ya,yb)-.13;y+=siding.pitch)
            box((a+b)/2,y,.026,b-a,.034,.058,shadow)
        }
      }
    } else if (gable && i%2===end) {
      cap(0,len/2,eave,height,.32)
      cap(len/2,len,height,eave,.32)
      const face=observed?.gableTint?(s,y)=>[...point(s,y),s/1.5,y/1.5]:wall
      walls.tri(face(0,eave),face(len,eave),face(len/2,height),observed?.gableTint?new T.Color(observed.gableTint):panel)
      if(observed?.gableTint)box(len/2,eave,.049,len,.067,.11,flashing)
    } else {
      const depth=gable ? .39 : observed?.screen ? h.soffit : .17
      cap(0,len,eave,eave,depth)
      if(!gable)box(len/2,eave+.033,0,len+.074,.105,.146,flashing)
      else box(len/2,eave-.148,depth-.05,len+.21,.092,.115,flashing)
    }
    if(h.capBand){
      box(len/2,eave-.155,.065,len+.239,.107,.137,h.capBand)
      box(len/2,eave-.102,.085,len+.31,.025,.166,flashing)
    }
    if(h.fascia){
      const {depth,rise,color}=h.fascia
      // Each return owns its starting corner to avoid overlapping soffits.
      box((len-depth)/2,eave-rise/2,depth/2,len+depth,rise,depth,color,4)
      for(const ratio of [.13,.48,.83])box(len/2,eave-rise*ratio,depth+.013,len+depth*2,.026,.031,frame)
    }
    if(!observed)return
    for(const [u,y,w,t,color] of observed.doors??[]){
      const s=len*u
      box(s,y,.042,w+.105,t+.105,.084,frame)
      box(s,y,.095,w,t,.04,color??frame)
    }
    // Only street elevations with explicit field records receive these parts.
    const footprint=(u0,u1,d)=>obstacles.push([[u0,0],[u1,0],[u1,d],[u0,d]].map(([s,v])=>{
      const [x,,z]=point(s,0,v)
      return [x,z]
    }))
    // The wall axis is also the datum for a flue at the eave or behind it.
    for(const [u,out,baseY,top,w,d,tint] of observed.flues??[]){
      const x=len*u
      box(x,(baseY+top)/2,out,w,top-baseY,d,tint)
      box(x,top,out,w+.085,.078,d+.085,'#393737')
      box(x,top-.18,out+d/2,.64*w,.115,.022,'#29282a')
    }
    for(const [u,out,top,w,tint] of observed.porchPosts??[]){
      box(len*u,top/2,out,w,top,w,tint)
    }
    for(const [u,width,depth,top,n] of observed.landings??[]){
      const x=len*u
      for(let j=0;j<n;j++){
        const d=depth-.29*j,t=top*(j+1)/n
        box(x,t/2,d/2,width,t,d,concrete,2)
      }
      footprint(x-width/2,x+width/2,depth)
    }
    // Projecting sheet-metal fascia measured from the original wall line.
    for(const [u,y,w,h,back,d,color] of observed.fascias??[]){
      const x=len*u
      box(x,y,back+d/2,w,h,d,color)
      for(let j=1;j*.175<h;j++)
        box(x,y-h/2+j*.175,back+d,w,.016,.021,flashing)
      box(x,y-h/2,back+d/2,w+.064,.048,d+.055,panel)
    }
    if(observed.fuelTank){
      const [u,d,w,t,tint]=observed.fuelTank,x=len*u,y=.59+t/2
      box(x,y,d,w,t,.488,tint,4)
      for(const sign of [-1,1]){
        box(x+sign*(w/2-.095),.317,d,.061,.651,.056,frame)
        box(x+sign*(w/2-.114),y,d,.039,t+.017,.51,frame)
      }
      box(x,y+t/2,d,w+.022,.028,.509,'#655d54')
      box(x-w*.234,y+t/2+.07,d,.083,.132,.084,'#413f3a')
      footprint(x-w/2,x+w/2,d+.259)
    }
    if(observed.shadeBrow){
      const [u,y,rise,w,d,cap]=observed.shadeBrow
      const tilt=Math.atan2(rise,d)
      for(let j=0;j<4;j++){
        const z=(j+.5)/4,[x,,v]=point(u*len,0,d*z)
        const m=new T.Matrix4().makeRotationY(-Math.atan2(sides[i].dz,sides[i].dx))
        m.multiply(new T.Matrix4().makeRotationX(tilt))
        m.scale(new T.Vector3(w*(.822+.178*z),.086,Math.hypot(d,rise)/4+.011)).setPosition(x,y-rise*z,v)
        boxes[0].push([m,new T.Color(cap),0])
        box(u*len,y-rise*(j+1)/4,d*(j+1)/4,w*(.822+.178*z),.053,.036,frame)
      }
    }
    if(observed.metalRibs){
      const n=Math.round(len/observed.metalRibs)
      for(let j=0;j<n;j++)box((j+.5)*len/n,(eave+plinth)/2,.019,.036,eave-plinth,.045,panel)
    }
    for(const [u,w,t] of observed.shutters??[]){
      const x=u*len
      box(x,t/2,.052,w+.12,t,.115,'#524e4b')
      box(x,t/2,.118,w,t-.05,.034,observed.shutterPaint??'#a3aaa5')
      for(let y=.12;y<t-.05;y+=.108)box(x,y,.14,w,.016,.02,'#747b79')
      for(const side of [-1,1])box(x+side*(w/2+.048),t/2,.12,.095,t,.16,'#c2bdb5')
      box(x,t+.115,.15,w+.27,.25,.36,'#aa9c8d')
      box(x,.073,.142,w,.086,.046,'#5b5654')
    }
    // A guard in front of an obscured opening does not imply a window.
    for(const [u,y,w,t] of observed.guards??[]){
      box(u*len,y,.047,w,t,.091,'#51483c')
      for(const sign of [-1,1])box(u*len+sign*(w/2-.045),y,.114,.085,t,.094,frame)
      for(let j=-1;j<=1;j++)box(u*len,y+j*t*.36,.189,w+.05,.091,.059,'#a39377')
    }
    if(observed.ridgeDish){
      const {diameter,inset,rise,yaw,elevation}=observed.ridgeDish
      const center=len/2, radius=diameter/2, segments=24
      const white=new T.Color('#e5e4df'),grey=new T.Color('#a2a6a8')
      box(center,height+rise*.46,-inset,.039,rise+.073,.039,grey)
      // The dish faces outward in facade space. Local UVs avoid the
      // top-down projection used for the roof itself.
      const dish=(u,v,depth)=>[
        ...point(center+u*Math.cos(yaw)+(depth*Math.cos(elevation)-v*Math.sin(elevation))*Math.sin(yaw),
          height+rise+v*Math.cos(elevation)+depth*Math.sin(elevation),
          -inset+(depth*Math.cos(elevation)-v*Math.sin(elevation))*Math.cos(yaw)-u*Math.sin(yaw)),u,v]
      const rim=(i,d)=>dish(radius*Math.cos(i*2*Math.PI/segments),radius*Math.sin(i*2*Math.PI/segments),d)
      for(let j=0;j<segments;j++){
        roofs.tri(dish(0,0,0),rim(j,.043),rim(j+1,.043),white)
        roofs.tri(dish(0,0,-.014),rim(j+1,.029),rim(j,.029),grey)
        // Unwrap the thin rim by circumference and depth.
        const lip=(i,d)=>[...rim(i,d).slice(0,3),i/segments,d]
        roofs.quad(lip(j+1,.043),lip(j,.043),lip(j,.029),lip(j+1,.029),white)
      }
    }
    // Measured along the directed facade. Only survey records opt in.
    for(const [a,b,tint,top=eave] of observed.stripes??[]){
      box((a+b)*len/2,(top+plinth)/2,.008,(b-a)*len,top-plinth,.015,tint)
    }
    for(const [u,y,w,t,count] of observed.grilles??[]){
      const x=len*u
      for(const sign of [-1,1])box(x,y+sign*t/2,.248,w+.13,.061,.082,frame)
      for(let j=0;j<=count;j++)box(x-w/2+j*w/count,y,.251,.027,t,.031,frame)
    }
    for(const [y,rise,d] of observed.tileBrow??[]){
      const courses=Math.ceil(rise/.29)
      box(len/2,y,d/2,len,rise,d,'#62332b')
      for(let j=0;j<courses;j++){
        const at=y-rise/2+(j+.5)*rise/courses
        box(len/2,at,d,len,rise/courses-.019,.125,'#a64e3e')
        const count=Math.ceil(len/.222)
        for(let k=0;k<count;k++)
          box((k+.5)*len/count,at,d+.067,.052,rise/courses-.01,.055,'#b4604d')
      }
      for(const sign of [-1,1])box(len/2,y+sign*rise/2,d/2,len+.079,.061,d+.23,flashing)
    }
    if(observed.entryArch){
      const [u,w,baseY,top,d,rise]=observed.entryArch,x=len*u
      const thick=Math.min(.379,w*.122),half=w/2-thick
      const archColor=observed.archTrim?new T.Color(observed.archTrim):panel
      for(const side of [-1,1])box(x+side*(w-thick)/2,(baseY+top)/2,d-thick/2,thick,top-baseY,thick,archColor)
      box(x,top+.087,d/2,w+.132,.195,d+.089,archColor)
      function curve(a){
        return [x+half*Math.cos(a),top-.053-rise*(1-Math.sin(a))]
      }
      const vertex=([s,y],v=d)=>[...point(s,y,v),s/1.5,y/1.5]
      for(let j=0;j<20;j++){
        const a=curve(Math.PI*(j+1)/20),b=curve(Math.PI*j/20)
        walls.quad(vertex(a),vertex(b),vertex([b[0],top]),vertex([a[0],top]),archColor)
        const soffit=([s,y],v)=>[...point(s,y,v),s/1.5,v/1.5]
        walls.quad(soffit(a,d-thick),soffit(b,d-thick),soffit(b,d),soffit(a,d),panel)
      }
    }
    if(observed.roofWindow){
      const [u,w,t,d]=observed.roofWindow,x=len*u
      const y=eave+t/2
      box(x,y,-d/2+.063,w,t,d,panel)
      sash(x,y,w*.514,t*.51,.072,0,'#3c4450',frame)
      const v=(s,h)=>[...point(x+s,eave+t+h,.064),s,h]
      walls.tri(v(-w/2,0),v(w/2,0),v(0,.483),panel)
      for(const side of [-1,1])
        box(x+side*w/4,eave+t+.242,-d/2+.095,Math.hypot(w/2,.483)+.154,.132,d+.235,roof,0,-side*Math.atan2(.483,w/2))
    }
    if(observed.porchGable){
      const [u,y,rise,w,d]=observed.porchGable,x=len*u

      const face=(s,h)=>[...point(x+s,y+h,d),s/1.5,h/1.5]
      box(x,y-.046,d/2,w,.095,d,panel)
      walls.tri(face(-w/2,0),face(w/2,0),face(0,rise),panel)
      for(const side of [-1,1])
        box(x+side*w/4,y+rise/2,d/2,Math.hypot(w/2,rise)+.19,.147,d+.306,flashing,0,-side*Math.atan2(rise,w/2))
    }
    if(observed.recess){
      const [u,w,t,d,pier]=observed.recess,x=len*u
      const span=w+2*pier, left=x-span/2, right=x+span/2
      const brick=(s,y,out)=>[...point(s,y,out),(s+out)/1.5,y/1.5]
      function face(a,b,y,h){
        walls.quad(brick(a,y,d),brick(b,y,d),brick(b,y+h,d),brick(a,y+h,d),panel)
      }
      for(const [a,b] of [[left,left+pier],[right-pier,right]]){
        face(a,b,plinth,t)
        for(const [s,near,far] of [[a,0,d],[b,d,0]])
          walls.quad(brick(s,plinth,near),brick(s,plinth,far),
            brick(s,plinth+t,far),brick(s,plinth+t,near),panel)
      }
      face(left,right,t+plinth,.662)
      box(x,t+plinth+.313,d/2,span,.623,d-.026,panel)
      box(x,t+plinth+.691,d/2,span+.097,.107,d+.083,frame)
      box(x,plinth/2,d/2,span,plinth,d,concrete,2)
      footprint(left,right,d)
    }
    // Recessed timber veranda under the projecting end of a pitched roof.
    if(observed.veranda){
      const {reach,deck,peak,edge,tint}=observed.veranda
      const slope=Math.atan2(peak-edge,len*.5)
      const width=Math.hypot(len*.5,peak-edge)+.37
      for(const sign of [-1,1]){
        const centre=len*(.5+.25*sign)
        box(centre,(peak+edge)/2,reach/2,width,.157,reach,roof,0,-sign*slope)
        for(const [lift,d] of [[0,0],[-.209,-.081]])
          box(centre,(peak+edge)/2+lift,reach+d,width,.151,.129,tint,0,-sign*slope)
      }
      box(len*.5,peak-.731,reach-.119,.146,1.389,.153,tint)
      box(len*.5,peak-1.363,reach-.119,2.915,.124,.153,tint)
      box(len/2,deck,reach*.448,len,.216,reach*.896,panel)
      box(len/2,.418,reach*.445,len,.132,reach*.89,'#694735',3)
      for(let j=0;j<3;j++)box(len*.821,.381-j*.14,reach*.89+.14+j*.285,1.471,.113,.287,'#86644c',3)
      for(let j=0;j<10;j++)box(len*(j+.5)/10,.191,reach*.857,.112,.382,.119,'#473326',3)
      for(let j=1;j<11;j++)box(len/2,.488,j*reach*.077,len,.009,.012,'#43302a')
      box(len/2,deck-.154,reach*.837,len,.201,.17,'#3c2920',3)
      for(let j=0;j<=4;j++){
        const x=.14+j*(len-.28)/4
        if(j%2===0)box(x,deck/2,reach*.824,.144,deck,.136,tint)
        box(x,deck+.561,reach*.853,.095,1.125,.092,'#464340')
        if(j<4)box(x+(len-.28)/8,deck+.559,reach*.853,(len-.28)/4-.09,.943,.059,'#c5c4bc')
      }
      for(const y of [.118,1.081])box(len/2,deck+y,reach*.856,len,.081,.094,'#514641')
      footprint(0,len,reach*.85)
    }
    if(observed.openDeck){
      const [a,b,y,d,tint]=observed.openDeck
      const w=(b-a)*len,x=(a+b)*len/2
      box(x,y,d/2,w,.173,d,panel)
      box(x,y-.102,d-.041,w,.062,.096,flashing)
      for(const side of [-1,1]){
        const at=x+side*(w-.126)/2
        box(at,y/2,d-.149,.156,y,.168,panel)
        box(at,y+.54,d-.082,.063,1.083,.066,tint)
        box(at,y+1.064,d/2,.051,.059,d,tint)
        for(let j=1;j<Math.ceil(d/.124);j++)box(at,y+.54,j*.124,.029,1.044,.029,tint)
      }
      for(const h of [.177,1.061])box(x,y+h,d-.072,w,.056,.065,tint)
      const count=Math.ceil(w/.122)
      for(let j=1;j<count;j++)box(a*len+w*j/count,y+.61,d-.072,.023,.87,.027,tint)
    }
    if(observed.loggia){
      const [a,b,y,d]=observed.loggia, w=(b-a)*len, x=(a+b)*len/2
      box(x,y,d/2,w,.18,d,panel)
      box(x,y+.43,d-.06,w,.82,.14,panel)
      for(const sign of [-1,1])box(x+sign*(w-.16)/2,y+1.39,d-.07,.16,2.78,.16,panel)
      box(x,y+1.06,d-.06,w,.047,.062,frame)
      for(const u of observed.balconyColumns??[])box(u*len,y+1.4,d-.081,.129,2.78,.157,panel)
      const bars=Math.ceil(w/.13)
      for(let k=0;k<bars;k++)box(a*len+k*w/bars,y+.91,d-.06,.017,.26,.022,frame)
      box(x,y+2.77,d/2,w+.11,.115,d+.15,flashing)
    }
    if(observed.skirt){
      const h=observed.skirt
      box(len/2,eave-h/2,.112,len+.155,h,.241,flashing)
      for(let x=.05;x<len;x+=.185)box(x,eave-h/2,.24,.017,h,.035,roof)
    }
    // Pairs of triangular lights, with a central mullion gap in wall space.
    if(observed.gableLights){
      const [at,y,w,t,gap]=observed.gableLights
      for (const sign of [-1,1]){
        const x=len*at+sign*gap/2
        const corners=[[x,y],[x+sign*w,y],[x,y+t]]
        const panel=corners.map(([u,v])=>[...point(u,v,.068),u,v])
        if(sign<0)panel.reverse()
        batch.render.tri(...panel,new T.Color('#465363'))
        corners.forEach(([u,v],j)=>{
          const [p,q]=corners[(j+1)%3]
          box((u+p)/2,(q+v)/2,.1,Math.hypot(q-v,p-u)+.06,.083,.106,frame,0,Math.atan2(q-v,p-u))
        })
      }
    }
    for(const [u,y,w,t,rows] of observed.transoms??[]){
      for(let row=1;row<rows;row++)box(u*len,y+t*(row/rows-.5),.148,w,.072,.066,frame)
    }
    if(observed.entryTower){
      const {at,width:w,depth:d,top,accent,bandWidth,landing,stepRun,steps,doorWidth:dw,head,transom,tile}=observed.entryTower
      const x=len*at,metal='#3e3b40',edge='#28252a'
      // The upper cladding is flush. Only the wind lobby projects.
      box(x,(eave+top)/2,.018,bandWidth,eave-top,.034,accent)
      for(let y=top+.126;y<eave-.11;y+=.124)
        box(x,y,.036,bandWidth,.006,.005,edge)
      box(x,landing/2,d/2,w,landing,d,h.baseTint??concrete,2)
      const pier=(w-dw)/2
      for(const sign of [-1,1])
        box(x+sign*(dw+pier)/2,(landing+head)/2,d/2,pier,head-landing,d,accent)
      box(x,(head+top)/2,d/2,w,top-head,d,accent)
      for(let y=head+.12;y<top-.255;y+=.12)box(x,y,d,w,.007,.007,edge)
      for(const [drop,t,extra,col] of [[.239,.043,.092,edge],[.16,.115,.101,metal],[.095,.02,.1,edge],[.04,.09,.134,metal]])
        box(x,top-drop,(d+extra)/2,w+extra*2,t,d+extra,col)
      box(x-w/2,head+.33,d/2,.107,.18,d-.05,edge)
      // Recessed transom, sliding leaves on separate tracks, pull and threshold.
      const depth=d-.037,rail=head-transom
      // The inner face is in shadow. Keep the unobserved interior blank.
      box(x,(head+landing)/2,.06,dw,head-landing,.078,'#23221f')
      box(x,landing+.015,d/2,dw,.028,d,'#625c55',2)
      for(const side of [-1,1]){
        box(x+side*(dw-.042)/2,(landing+head)/2,d/2,.043,head-landing,d-.093,'#675f55')
        box(x+side*(dw-.143)/2,(landing+head)/2,.147,.046,head-landing,.046,'#565450')
      }
      box(x,rail-.046,.159,dw,.068,.054,'#554f49')
      box(x,rail+.085,.2,.123,.091,.073,'#827e76')
      box(x,landing+.022,d+.025,dw,.032,.129,'#948e84')
      box(x,(rail+head)/2,depth-.062,dw-.096,transom-.085,.012,'#59646d',5)
      for(const sign of [-1,1]){
        const cx=x+sign*(dw-.071)/4,track=depth+sign*.022
        box(cx,(rail+landing)/2,track-.042,dw/2-.081,rail-landing-.109,.012,'#536069',5)
        for(const end of [-1,1])
          box(cx+end*(dw/4-.045),(rail+landing)/2,track,.054,rail-landing,.055,frame)
        box(cx,landing+.067,track,dw/2-.038,.126,.059,frame)
        box(x+sign*(dw/2-.03),(head+landing)/2,depth,.069,head-landing,.133,frame)
      }
      for(const [y,h] of [[head-.03,.06],[rail,.114],[landing+.014,.035]])
        box(x,y,depth,dw,h,.128,frame)
      box(x+.083,landing+1.02,d+.012,.043,.39,.055,'#a9a9a4')
      box(x+.083,landing+1.02,d+.04,.024,.29,.011,edge)
      const slot=x+w/2-.091
      box(slot,landing+.739,d+.053,.159,.341,.127,'#d7cfb9')
      box(slot,landing+.926,d+.068,.179,.044,.164,metal)
      box(slot,landing+.865,d+.119,.111,.018,.013,edge)
      box(x+dw/2+.081,rail-.221,d+.012,.055,.103,.031,metal)
      box(x+dw/2+.081,rail-.216,d+.032,.037,.028,.013,'#c9c5bc')
      // Shared grout bed, tiled risers and tread joints, wider at the foot.
      const rise=landing/steps,reach=d+.37+(steps-1)*stepRun
      for(let k=0;k<steps;k++){
        const run=k===0?.37:stepRun,y=landing-k*rise,width=w+.068+k*.074
        const front=reach-(steps-1-k)*stepRun,z=front-run/2
        box(x,(y-.04)/2,z,width,y+.028,run,'#6e5a51',2)
        box(x,y-.009,z+.008,width+.017,.018,run+.013,tile,2)
        const n=Math.round(width/.116)
        for(let j=0;j<n;j++){
          const u=x+width*((j+.5)/n-.5)
          box(u,y-rise/2-.009,front+.006,width/n-.006,rise-.025,.012,tile,2)
          if(j)box(u-width/(2*n),y,z+.008,.004,.002,run+.013,'#74615b')
        }
        for(let j=1;j<3;j++)box(x,y,front-j*run/3,width,.001,.004,'#74615b')
      }
      footprint(x-w/2-.16,x+w/2+.16,reach)
    }
    for(const [u,y,w,t] of observed.sconce??[]){
      box(u*len,y,.066,w,t,.117,'#28272c')
      box(u*len,y,.135,w*.64,t*.79,.036,'#818185')
      box(u*len,y-t*.47,.085,w*1.1,.028,.162,'#252327')
    }
    for(const u of observed.serviceBoxes??[]){
      const s=len*u
      box(s,2.45,.076,.146,.204,.135,'#84847f')
      box(s,2.481,.151,.106,.087,.023,'#3a4343')
      box(s,2.47,.167,.077,.046,.015,'#93a09a')
      box(s,2.603,.065,.028,.122,.041,'#918783')
      box(s,2.29,.092,.044,.133,.05,'#abadab')
      box(s,2.185,.098,.113,.083,.095,'#6a6866')
    }
    if(observed.glassEntry){
      const [u,z,w,t,panes=2]=observed.glassEntry,x=u*len,trim=observed.entryFrame??frame
      box(x,.287+t/2,z+.052,w,t,.091,'#3f4545',1)
      for(let j=0;j<=panes;j++)box(x+(j/panes-.5)*w,.287+t/2,z+.127,.076,t,.072,trim)
      for(const h of [0,t-.424,t])box(x,.287+h,z+.122,w+.072,.069,.088,trim)
      box(x,.144,z+.19,w+.322,.29,.427,concrete,2)
    }
    // Side approach to a raised entrance. Start/end are normalized wall coordinates.
    if(observed.sideFlight){
      const [u,v,y,d,run]=observed.sideFlight,a=u*len,b=v*len
      const metal='#302e31',n=Math.ceil(y/.178)
      box((a+b)/2,y-.102,d/2,a-b,.204,d,concrete,2)
      for(const x of [a,b])box(x,y/2,d-.099,.132,y,.144,metal)
      for(const h of [.135,1.041])box((a+b)/2,y+h,d,a-b,.056,.049,metal)
      const count=Math.ceil((a-b)/.126)
      for(let j=0;j<=count;j++)box(a-j*(a-b)/count,y+.557,d,.026,1.037,.026,metal)
      for(let j=0;j<n;j++)box(b-run*(j+.5)/n,y*(1-j/n)-.066,d/2,run/n,.132,d,concrete,2)
      for(const z of [.066,d]){
        for(let j=0;j<=n;j+=2)box(b-run*j/n,y*(1-j/n)+.474,z,.043,.948,.043,metal)
        for(const h of [.23,.951])box(b-run/2,y/2+h,z,Math.hypot(run,y),.054,.051,metal,0,Math.atan2(y,run))
      }
      footprint(b-run,a,d)
    }
    if(observed.highPorch){
      const [u,y,w,run,open=false]=observed.highPorch
      const x=u*len, depth=open ? .89:1.38, n=Math.ceil(y/.181)
      const metal=observed.highPorch[5]??(open?'#898886':'#393437')
      const span=w*.79, rise=y/n, tread=run/n
      box(x,y/2,depth/2,w,y,depth,concrete,2)
      if(!open){
        const trim='#d2d1c9'
        box(x,y+1.08,depth/2,w,2.16,depth,'#495153',1)
        for(const sign of [-1,1]){
          box(x+sign*w*.5,y+1.1,depth,.08,2.2,.08,trim)
          box(x+sign*w*.5,y+.89,depth/2,.05,.062,depth,trim)
        }
        box(x,y+1.1,depth,.071,2.2,.092,trim)
        box(x,y+2.23,depth/2,w+.18,.166,depth+.23,metal)
      }
      for(let j=0;j<n;j++){
        const H=y-j*rise
        box(x,H/2,depth+(j+.5)*tread,span,H,tread,concrete,2)
        box(x,H-.027,depth+(j+.52)*tread,span+.066,.054,tread+.02,'#777578',2)
      }
      for(const side of [-1,1]){
        const at=x+span*.48*side
        if(observed.stairWall){
          const a=at+side*.077
          for(let j=0;j<n;j++){
            const h=y-j*rise+.734
            box(a,h/2,depth+(j+.5)*tread,.155,h,tread+.001,'#cbc8bf',2)
          }
          const {dx,dz}=sides[i]
          const m=new T.Matrix4().makeRotationY(-Math.atan2(dz,dx))
          m.multiply(new T.Matrix4().makeRotationX(-Math.atan2(y,run)))
          m.scale(new T.Vector3(.191,.231,Math.hypot(run,y)+.06))
            .setPosition(...point(a,y/2+rise/2+.785,depth+run/2))
          boxes[2].push([m,new T.Color('#dfdcd2'),0])
          continue
        }
        for(let j=0;j<n;j+=2)box(at,y-rise*j+.445,depth+(j+.5)*tread,.039,.89,.039,metal)
        // The local +Z direction of box points into the building.
        for(const offset of [.44,.89]){
          const {dx,dz}=sides[i]
          const m=new T.Matrix4().makeRotationY(-Math.atan2(dz,dx))
          m.multiply(new T.Matrix4().makeRotationX(-Math.atan2(y,run)))
          m.scale(new T.Vector3(.048,.048,Math.hypot(run,y)))
            .setPosition(...point(at,y/2+rise/2+offset,depth+run/2))
          boxes[0].push([m,new T.Color(metal),0])
        }
      }
      footprint(x-w/2,x+w/2,depth+run)
    }
    if(observed.condenser){
      const [u,y]=observed.condenser,x=len*u
      box(x,y,.24,.83,.58,.38,'#bcb8aa')
      box(x-.112,y,.441,.488,.468,.026,'#545450')
      for(let k=-6;k<=6;k++)box(x-.112,y+k*.034,.46,.49,.011,.02,'#d3d0c8')
      for(const sign of [-1,1])box(x+sign*.302,(y-.29)/2,.25,.077,y-.29,.317,'#828079')
    }
    if(observed.flue){
      const {at,w,rise}=observed.flue,x=len*at
      box(x,(height+rise)/2,.164,w,height+rise,.366,panel,2)
      box(x,height+rise-.46,.165,w+.055,.93,.407,'#505156')
      box(x,height+rise,.165,w+.12,.086,.445,'#303236')
    }
    if(observed.ridgeFlue){
      const {at,inset,rise,width:w}=observed.ridgeFlue
      const x=len*at, lower=height-peak*.45
      box(x,(height+rise+lower)/2,-inset,w,height+rise-lower,w,'#7e7877',2)
      for(const dy of [rise*.38,rise*.63,rise])
        box(x,height+dy,-inset,w+.06,.069,w+.06,'#595358')
    }
    // Broad, free-standing rectangular vessel. Keep cylindrical services separate.
    for(const [u,offset,width,depth,bottom,t] of observed.oilTanks??[]){
      const x=u*len, tint='#e4e4df', steel='#7d7770'
      box(x,bottom+t/2,offset,width,t,depth,tint)
      for(const sign of [-1,1]){
        const at=x+sign*width*.39
        for(const side of [-1,1])box(at,bottom/2,offset+side*depth*.38,.045,bottom,.049,steel)
        box(at,bottom,offset,.078,.064,depth+.07,steel)
        box(at,bottom+t/2,offset,.026,t+.018,depth+.013,'#c3c3bb')
      }
      box(x-width*.3,bottom+t+.034,offset,.105,.075,.098,steel)
      const hx=width/2,hz=depth/2
      obstacles.push([[-hx,-hz],[hx,-hz],[hx,hz],[-hx,hz]].map(([s,v])=>{
        const [a,,b]=point(x+s,0,offset+v)
        return [a,b]
      }))
    }
    if(observed.stack){
      const {at,inset,width:w,rise:t}=observed.stack
      const x=len*at
      box(x,height+t*.39,-inset,w,t*.78,w,flashing)
      for(const sign of [-1,1])box(x+sign*w*.4,height+t*.87,-inset,w*.16,t*.24,w,flashing)
      box(x,height+t,-inset,w+.091,.053,w+.091,flashing)
    }
    if(observed.ladder){
      const s=len*observed.ladder
      for(const side of [-1,1])box(s+side*.18,eave*.58,.19,.035,eave*.89,.04,frame)
      for(let y=eave*.15;y<eave+.15;y+=.34)box(s,y,.19,.39,.032,.035,frame)
      for(let y=1.56;y<eave;y+=1.8)box(s,y,.093,.38,.035,.19,frame)
    }
    if(observed.gallery){
      const {levels,low,high,depth,span}=observed.gallery
      const metal='#e1ded7',a=low*len,b=high*len,landing=1.02,top=b-landing,run=span
      const floor=(l,r,y,front)=>box((l+r)/2,y-.082,front/2,r-l,.164,front,metal)
      const rail=(l,r,y,d,rise=0)=>{
        const n=Math.ceil((r-l)/.142),slope=Math.atan2(rise,r-l)
        for(const h of [.11,1.02])box((l+r)/2,y+h+rise/2,d,Math.hypot(r-l,rise),.052,.055,metal,0,slope)
        for(let j=0;j<=n;j++)box(l+(r-l)*j/n,y+.55+rise*j/n,d,.022,.93,.024,metal)
      }
      const across=(x,y,d)=>{
        for(const h of [.11,1.02])box(x,y+h,d/2,.05,.05,d,metal)
        const n=Math.ceil(d/.15)
        for(let j=1;j<n;j++)box(x,y+.55,d*j/n,.025,.91,.025,metal)
      }
      const flight=(left,right,from,to,z)=>{
        const n=Math.ceil(Math.abs(to-from)/.185)
        const angle=Math.atan2(to-from,right-left)
        for(let j=0;j<n;j++)box(left+(j+.5)*(right-left)/n,from+(to-from)*(j+.5)/n-.042,z,(right-left)/n+.016,.084,.89,metal)
        for(const side of [-1,1]){
          box((left+right)/2,(from+to)/2-.12,z+side*.435,Math.hypot(to-from,right-left),.18,.068,metal,0,angle)
          rail(left,right,from,z+side*.435,to-from)
        }
      }
      const front=depth+.94
      // Only the visible frame fragments behind the gallery. The partial
      // views do not establish a count of apartments, doors or windows.
      for(const [u,y,w,h] of observed.gallery.reveals??[]){
        const x=u*len
        box(x,y,.041,w,h,.08,'#423c34')
        box(x,y,.092,w-.14,h-.15,.03,'#333738',1)
        for(const j of [-1,0,1])box(x+j*w*.49,y,.121,.058,h,.058,metal)
        box(x,y+h*.49,.121,w,.056,.06,metal)
      }
      for(const u of observed.gallery.piers??[])
        box(len*u,plinth/2,depth/2,.19,plinth,depth,concrete,2)
      if(observed.gallery.braced){
        const y=levels[0]
        box((a+top-run-landing)/2,y-.22,depth*.46,2.36,.078,.19,'#dad5c7')
        for(const floorY of levels){
          box(b-.296,floorY-.46,front-.065,.84,.087,.09,metal,0,Math.PI/4)
          box(top+.296,floorY-.46,front-.065,.84,.087,.09,metal,0,-Math.PI/4)
        }
      }
      for(const x of [a,a+(b-a)*.32,a+(b-a)*.56,top,b])
        box(x,eave/2-.08,depth-.09,.103,eave-.16,.105,metal)
      for(const x of [b,top,top-run,top-run-landing])box(x,levels[1]/2,front-.065,.1,levels[1],.1,metal)
      for(const [k,y] of levels.entries()){
        floor(a,top-run-landing,y,depth)
        floor(top,b,y,front)
        rail(a,top-run-landing,y,depth-.05)
        across(a,y,depth)
        across(b,y,front)
        rail(top,b,y,front-.04)
        const previous=levels[k-1]??0,mid=(y+previous)/2
        // Keep the stairwell open. A narrow continuous strip on the wall
        // side joins the landing to the access deck.
        floor(top-run-landing,top,y,depth-1)
        floor(top-run-landing,top-run,mid,front)
        across(top-run-landing,mid,front)
        rail(top-run-landing,top-run,mid,front-.04)
        flight(top-run,top,mid,previous,depth-.54)
        flight(top-run,top,mid,y,depth+.45)
      }
      box((a+b)/2,eave-.24,depth/2,b-a+.19,.17,depth+.28,metal)
      for(const x of [a,a+(b-a)*.32,a+(b-a)*.56,top,b])box(x,eave-.47,depth/2,.086,.32,depth,metal)
      box((a+b)/2,eave-.24,depth+.07,b-a+.24,.37,.18,panel)
      footprint(top-run-landing,b,front)
    }
    if(observed.entrance){
      const {at,width:w,height:t}=observed.entrance,x=at*len
      box(x,t/2,.068,w,t,.125,frame)
      box(x,t/2+.06,.138,w-.16,t-.19,.022,'#302a38',1)
      for(const s of [-.5,0,.5])box(x+s*w,t/2,.18,.068,t,.09,frame)
      for(const y of [.17,t-.32,t])box(x,y,.18,w,.065,.09,frame)
      for(const side of [-1,1]){
        box(x+side*.098,1.03,.25,.035,.47,.052,'#bbb4a6')
        box(x+side*(w/2+.33),2.02,.102,.135,.226,.204,'#ecd29d')
      }
      box(x,.05,.46,w+.2,.12,.91,concrete,2)
      box(x,t+.05,.26,w+.16,.126,.56,frame)
      if(observed.entrance.emblem){
        box(x,t+.82,.044,.49,.49,.064,'#e9e6dd',0,Math.PI/4)
        box(x,t+.72,.052,.69,.45,.066,'#e9e6dd')
        for(const side of [-1,1]){
          const u=x+side*(w/2+.33)
          box(u,2.02,.055,.24,.28,.107,frame)
          box(u,2.16,.151,.21,.047,.211,frame)
        }
      }else{
        box(x,t+.78,.036,.615,.486,.074,'#cebdac')
        box(x,t+.78,.084,.397,.326,.034,frame)
      }
      footprint(x-w/2,x+w/2,.9)
    }
    for(const [u,y,w] of observed.hoods??[]){
      const rise=.28
      for(const sign of [-1,1])box(len*u+sign*w/4,y+rise/2,.31,Math.hypot(w/2,rise)+.04,.105,.69,frame,0,-sign*Math.atan2(rise,w/2))
    }
    if(observed.atticPanel){
      const x=len*observed.atticPanel
      box(x,eave-.14,.046,.5,.83,.09,frame)
      box(x,eave+.27,.046,.353,.353,.09,frame,0,Math.PI/4)
      for(const u of observed.atticVents??[-.32,0,.32].map(d=>(x+d)/len))box(u*len,eave-.8,.07,.119,.13,.15,frame)
    }
    if(observed.topTrim){
      box(len/2,plinth-.06,.074,len,.107,.165,frame)
      box(len/2,eave-.12,.055,len,.119,.163,flashing)
    }
    // Project only the documented portions of a facade. Both finishes and
    // openings refer to the same wall-local coordinates.
    const bays=observed.bays??[]
    const projection=u=>bays.find(([a,b])=>u>=a&&u<b)?.[2]??0
    // Fixtures follow the actual projected face, including the bay depth.
    for(const [y,positions] of observed.fittings?.caps??[]){
      for(const u of positions){
        const d=projection(u)
        box(len*u,y,d+.054,.107,.093,.106,'#4d4945')
        box(len*u,y+.051,d+.069,.134,.036,.153,frame)
      }
    }
    for(const [u,y,w,t,tint] of observed.fittings?.plates??[])
      box(len*u,y,projection(u)+.052,w,t,.098,tint)
    // On a stepped frontage a return only spans the change in depth.
    // Keep the plinth trim on the exposed faces, including the returns.
    const trimRun=(a,b,d)=>{
      if(b>a)box((a+b)/2,plinth,d+.012,b-a,.055,.032,'#706c66')
    }
    let cursor=0
    for(const [a,b,depth] of [...bays].sort((x,y)=>x[0]-y[0])){
      const start=len*a,end=len*b,mid=(start+end)/2
      const left=bays.find(r=>r[1]===a)?.[2]??0
      const right=bays.find(r=>r[0]===b)?.[2]??0
      const returns=[[start,left,depth],[end,depth,right]]
        .filter(([u])=>depth>(u===start?left:right))
      trimRun(cursor,start,0)
      trimRun(start,end,depth)
      cursor=end
      for(const [u,f,g] of returns){
        const side=u===start?-1:1
        box(u+side*.012,plinth,(f+g)/2,.032,.055,Math.abs(g-f),'#706c66')
      }
      const layers=[[walls,panel,plinth,eave]]
      if(!observed.baysAboveBase)layers.push([base,concrete,-.08,plinth])
      else box(mid,plinth,depth/2,end-start,.105,depth,flashing)
      for(const [layer,col,lo,hi] of layers){
        // Keep courses aligned with the front around both returns.
        const pt=(u,y,d)=>[...point(u,y,d),...finishUV(u+(u===start?d-depth:depth-d),y,layer===base)]
        layer.quad(pt(start,lo,depth),pt(end,lo,depth),pt(end,hi,depth),pt(start,hi,depth),col)
        for(const [u,f,g] of returns)
          layer.quad(pt(u,lo,f),pt(u,lo,g),pt(u,hi,g),pt(u,hi,f),col)
      }
      // Butt adjacent fascia sections together and turn the four ribs around
      // the exposed step instead of ending them in mid-air.
      const fascia=(y,h,d,extra)=>{
        const lo=start-(left?0:extra),hi=end+(right?0:extra)
        box((lo+hi)/2,y,d/2,hi-lo,h,d,flashing)
      }
      fascia(eave-.025,.09,depth+.275,.065)
      if(observed.baysAboveBase)continue
      fascia(eave-.32,.56,depth+.19,.02)
      for(let k=0;k<4;k++){
        const y=eave-.14-k*.11
        box(mid,y,depth+.194,end-start+.04,.04,.04,frame)
        for(const [u,f,g] of returns){
          const lip=Math.min(f,g)>0 ? .012 : .028
          box(u+(u===start?-lip:lip),y,(f+g)/2+.194,.04,.04,Math.abs(g-f),frame)
        }
      }
      if(!observed.baysAboveBase)obstacles.push([[start,0],[end,0],[end,depth],[start,depth]].map(([s,v])=>{
        const [x,,z]=point(s,0,v)
        return [x,z]
      }))
    }
    for(const [a,b,lo,hi] of observed.panels??[]){
      const mid=len*(a+b)/2
      box(mid,(lo+hi)/2,.013,len*(b-a),hi-lo,.024,panel,3)
      box(mid,hi,.04,len*(b-a),.15,.062,frame)
    }
    if(!observed.garage)trimRun(cursor,len,0)
    if (observed.meters) {
      const s=observed.meters*len
      const top=5.68
      const metal='#98968c'
      for(const side of [-1,1]){
        box(s+side*.151,2.21,.094,.233,.315,.158,'#a39f8f')
        box(s+side*.151,2.235,.186,.152,.159,.054,'#454948')
        box(s+side*.151,2.252,.223,.115,.076,.023,'#a0a9a3')
        box(s+side*.151,(top+2.37)/2,.056,.027,top-2.37,.045,metal)
        box(s+side*.154,1.73,.11,.221,.42,.19,side===1?'#ded8c9':'#aaa89c')
      }
      box(s+.15,1.765,.212,.154,.169,.021,'#423d3b')
      box(s,top,.058,.37,.032,.041,metal)
      const pipe=.226*len
      box(pipe,top*.49,.098,.101,top*.98,.135,'#d8d6c9')
      box(pipe,top-.07,.103,.192,.249,.172,'#c3c0b6')
      for(let y=.67;y<top;y+=1.54)box(pipe,y,.118,.133,.038,.152,metal)
      if(observed?.meters){
        box((pipe+s)/2,top-.18,.062,Math.abs(pipe-s),.036,.052,metal)
        box(s+.49,2.4,.039,.025,4.8,.041,metal)
      }
    }
    {
      for (const [u,y,w,t,mullions=1,out=0,trim=frame] of observed.windows) {
        const x = u*len, offset=projection(u)
        if(out>0 && observed.bayReturn?.splay>0){
          // The documented opening is the front light. The cheeks widen
          // toward the wall, independently of the facade's own setbacks.
          const flare=observed.bayReturn.splay
          const half=w/2+.092, span=Math.hypot(flare,out)
          for(const side of [-1,1]){
            const s=x+side*(half+flare/2),z=offset+out/2
            const yaw=Math.atan2(out,-side*flare)
            box(s,y,z,span,t+.14,.054,frame,0,0,yaw)
            box(s+side*.031*out/span,y,z+.031*flare/span,span-.06,t-.034,.014,'#65717a',1,0,yaw)
            box(x+side*(half+flare),y,offset,.076,t+.23,.076,frame)
            box(x+side*half,y,offset+out,.07,t+.21,.08,trim)
          }
          function cap(at,rise,tint){
            const ring=h=>[[-1,0],[1,0],[1,1],[-1,1]].map(([sign,f])=>
              point(x+sign*(half+.07+flare*(1-f)),h,offset+f*(out+.075)))
            const lo=ring(at),hi=ring(at+rise)
            const c=new T.Color(tint)
            batch.roofs.quad(...lo,c)
            batch.roofs.quad(...hi.slice().reverse(),c)
            for(let j=0;j<4;j++){
              const k=(j+1)%4
              batch.roofs.quad(lo[k],lo[j],hi[j],hi[k],c)
            }
          }
          cap(y+t/2+.074,.085,flashing)
          cap(y-t/2-.163,.084,frame)
        }else if (out>0) {
          box(x,y,offset+out/2,w+.24,t+.26,out,panel)
          box(x,y+t/2+.135,offset+out/2,w+.32,.095,out+.14,flashing)
          for (const side of [-1,1]){
            box(x+side*(w/2+.123),y,offset+out/2,.025,t,out*.78,frame)
            box(x+side*(w/2+.141),y,offset+out/2,.021,t-.08,out*.67,'#677582',1)
          }
          box(x,y-t/2-.112,offset+out/2,w+.28,.101,out+.18,frame)
        }
        if(out>0 && observed.bayHood){
          const rise=observed.bayHood, half=w/2+.247
          const bottom=y+t/2+.17, reach=out+.257
          for(const sign of [-1,1])
            box(x+sign*half/2,bottom+rise/2,offset+reach/2,Math.hypot(half,rise)+.075,
              .079,reach,flashing,0,-sign*Math.atan2(rise,half))
          const end=(s,h)=>[...point(x+s,bottom+h,offset+reach-.045),s,h]
          batch.roofs.tri(end(-half,0),end(half,0),end(0,rise),flashing)
        }
        sash(x,y,w,t,offset+out,mullions,observed.curtains?'#969184':'#354759',trim)
        if(observed.transomHeight)box(x,y+t/2-observed.transomHeight,offset+out+.129,w,.067,.074,trim)
        if(observed.splitTransom===u)box(x,y,offset+out+.121,w,.042,.059,trim)
        batch.openings.push({id:h.id,wall:i,u,y,w,t})
      }
      if(observed.screen) {
        // Timber backing under the overhang on the street-facing elevation.
        const reach=h.soffit*.95
        box(len/2,eave-.135,reach/2,len,.031,reach,'#875630',3)
        // Close the exposed ends and lip of the recorded timber soffit.
        for(const u of [-.02,len+.02])box(u,eave-.074,reach/2,.042,.163,reach,flashing)
        box(len/2,eave-.075,reach,len+.082,.167,.025,flashing)
      }
      // Elevated shared entrance with a screened upper stair. Coordinates run along this wall.
    if(observed.stairTower){
      const {at,width,depth,run,landing,top,steps}=observed.stairTower
      const x=at*len,near=x-width/2,far=x+width/2,rail='#424d4b',skin='#838586'
      const floor=landing, head=top-.17, mid=(floor+head)/2
      box(x,floor-.095,depth/2,width,.19,depth,rail)
      for(const a of [near,far])for(const d of [.095,depth-.065])box(a,head/2,d,.084,head,.085,rail)
      for(let j=0;j<steps;j++){
        const rise=floor/steps
        const tread=floor-(j+1)*rise+rise*.65
        box(near-(j+.5)*run/steps,tread/2,depth*.46,run/steps,tread,depth*.81,'#c4c3bc',2)
        box(near-(j+.5)*run/steps,tread,depth*.46,run/steps+.026,.026,depth*.822,'#adaba3',2)
      }
      for(const d of [depth*.067,depth*.855]){
        const angle=Math.atan2(floor,run)
        box(near-run/2,floor/2+.91,d,Math.hypot(run,floor),.043,.05,rail,0,angle)
        for(let j=0;j<=steps;j++){
          const t=j/steps
          const bottom=Math.max(.01,floor*(1-t)-.17),upper=floor*(1-t)+.91
          box(near-t*run,(bottom+upper)/2,d,.035,upper-bottom,.035,rail)
        }
      }
      box(x,mid,depth,width,head-floor,.055,skin,2)
      for(const q of [-.25,0,.25])box(x+q*width,mid,depth+.032,.014,head-floor,.016,'#555c61')
      box(x,floor*.5,depth-.09,width,floor,.074,'#54584e',2)
      box(x,floor+.98,.04,width-.16,1.96,.078,'#302d2b')
      // Keep the unseen inner stair as a shaded recess, without guessing its flights.
      box(x,floor+1.07,depth-.24,width-.08,2.14,.054,'#343a34',2)
      for(const side of [near,far]){
        const h0=side===near?floor+2.14:floor
        box(side,(h0+head)/2,depth/2,.048,head-h0,depth,'#39454b',1)
        for(const d of [.02,depth/2,depth])box(side,(h0+head)/2,d,.083,head-h0,.064,rail)
        for(const y of [h0,(h0+head)/2,head])box(side,y,depth/2,.085,.066,depth,rail)
      }
      box(x,top-.09,depth/2,width+.23,.18,depth+.29,rail)
      for(let j=0;j<Math.ceil(width/.134);j++)box(near+j*.134,top,depth/2,.05,.05,depth+.3,rail)
      for(const a of [near,far])box(a,mid,depth+.041,.056,head-floor,.065,rail)
    }
    if(observed.services){
      const {pipe,tanks}=observed.services
      const bottom=observed.services.downspout?.bottom??eave*.445
      box(len*pipe,(eave+bottom)/2,.125,.074,eave-bottom,.08,frame)
      for(const dy of [.455,.81,.976])box(len*pipe,eave*dy,.072,.117,.045,.165,frame)
      for(const u of tanks){
        const x=u*len
        const tint=new T.Color('#acb0b5')
        const rim=(j,y,r)=>[...point(x+r*Math.cos(j*Math.PI/8),y,.247+r*Math.sin(j*Math.PI/8)),j/16,y]
        for(let j=0;j<16;j++){
          base.quad(rim(j,0,.186),rim(j,1.1,.186),rim(j+1,1.1,.186),rim(j+1,0,.186),tint)
          base.quad(rim(j,1.1,.186),rim(j,1.19,.069),rim(j+1,1.19,.069),rim(j+1,1.1,.186),tint)
        }
        box(x,1.235,.247,.143,.144,.136,'#797e80')
        box(x,1.335,.144,.044,.051,.28,frame)
      }
    }
    if (observed.balcony) {
        box(len/2,3.69,.48,len,.15,1.03,'#b5b4aa')
        for (let k=0;k<5;k++) box(len/2,3.89+k*.168,.96,len,.05,.049,'#c7c9bd')
        if(observed.balcony.returns){
          for(const edge of [0,len]){
            for(let k=0;k<5;k++)box(edge,3.89+k*.168,.48,.045,.05,.96,'#c7c9bd')
            box(edge,4.18,.045,.047,.9,.052,frame)
          }
        }
        const posts = Math.ceil(len/1.6)
        for (let k=0;k<=posts;k++) box(k*len/posts,4.18,.96,.047,.9,.052,frame)
      }
      if (observed.lamp) {
        const s=observed.lamp*len
        box(s,2.65,.105,.21,.25,.2,frame)
        box(s,2.55,.19,.16,.05,.1,'#efebda')
      }
      for(const u of observed.ventLocations??Array.from({length:observed.vents??0},(_,i)=>(i+1)/(observed.vents+1))){
        const x=u*len,y=plinth*.58
        if(observed.ventLocations){
          box(x,y,.016,.396,.126,.038,'#333331')
          for(let k=-4;k<=4;k++)box(x+k*.04,y,.046,.013,.126,.029,'#777670')
          continue
        }
        box(x,y,.018,.26,.095,.05,frame)
        for(const offset of [-.029,0,.029])box(x,y+offset,.044,.239,.009,.019,concrete)
      }
      if(observed.band==='plaster'){
        box(len/2,eave-.39,.056,len+.12,.73,.217,panel,2)
        for(const y of [.07,.62,.78])box(len/2,eave-y,.161,len+.17,.072,.15,flashing)
      }else if (observed.band) {
        box(len/2,eave-.31,.06,len+.18,.51,.21,flashing)
        for(let k=0;k<4;k++) box(len/2,eave-.14-k*.11,.174,len+.2,.04,.04,frame)
      }
      if (observed.canopy) {
        const [u,y,w,d,thickness=.115]=observed.canopy
        box(u*len,y,d/2,w,thickness,d,flashing)
        box(u*len,y-thickness/2-.0255,d/2,w-.09,.05,d-.07,panel)
      }
    }
    if(observed.ac){
      const x=len*observed.ac
      box(x,.57,.255,.89,.58,.35,'#dbdad0')
      box(x,.57,.44,.52,.49,.018,'#343a3c')
      for(let k=0;k<12;k++)box(x,.349+.04*k,.455,.52,.011,.024,'#c6c7bc')
      for(const s of [-1,1]){
        box(x+s*.29,.134,.24,.112,.268,.35,'#95908a',2)
        box(x+s*.29,.274,.255,.105,.012,.31,frame)
      }
      box(x+.47,1.53,.045,.066,2.42,.09,'#b8b7b0')
      box(x+.47,.57,.126,.066,.078,.11,'#b8b7b0')
    }
    if(observed.timberEntry){
      const {at,width,depth,top,wood}=observed.timberEntry
      const x=at*len
      box(x,top/2,depth/2,width,top,depth,panel)
      const deck=observed.timberEntry.deck
      if(deck){
        const [u,span,reach,y]=deck
        const n=Math.ceil(span/.128)
        for(let j=0;j<n;j++)box(u*len+((j+.5)/n-.5)*span,y,reach/2,span/n-.005,.059,reach,'#84634e',3)
        box(u*len,y-.06,reach-.079,span,.088,.109,'#634e3a',3)
        footprint(u*len-span/2,u*len+span/2,reach)
      }
      box(x,top+.04,depth/2,width+.38,.187,depth+.46,flashing)
      for(let j=1;j<11;j++)box(x-width/2+width*j/11,top/2,depth+.003,.013,top,.011,'#b9b5ab')
      for(const a of [-1,1])box(x+a*(width*.5-.13),top-.298,depth+.133,.096,.663,.105,'#d5d2c9',0,0,0)
      box(x,top-.085,depth/2,width+.36,.09,depth+.44,'#c4b9a3')
      box(x,.064,depth+.145,width+.04,.13,.33,concrete,2)
      box(x,1.23,depth+.045,1.135,2.24,.086,'#602a20',3)
      box(x,1.22,depth+.104,.982,2.15,.048,wood,3)
      box(x,1.788,depth+.133,.861,.874,.034,'#644d45',1)
      for(let i=-4;i<=4;i++)box(x+i*.104,.762,depth+.136,.011,1.012,.013,'#733323')
      box(x-.386,1.122,depth+.18,.038,.175,.1,'#a79786')
      box(x-.764,1.392,depth+.07,.092,.186,.049,'#322d29')
      box(x-.849,2.429,depth+.044,.122,.213,.095,'#d6d3c3')
      obstacles.push([[x-width/2,0],[x+width/2,0],[x+width/2,depth],[x-width/2,depth]].map(([u,v])=>{
        const [px,,pz]=point(u,0,v)
        return [px,pz]
      }))
    }
    for(const [u,y,w,t] of observed.pvPanels??[]){
      const x=u*len
      box(x,y,.094,w+.044,t+.04,.087,'#979792')
      box(x,y,.148,w,t,.025,'#26273b',1)
      for(let j=1;j<6;j++)box(x+(j/6-.5)*w,y,.164,.008,t,.007,'#a0a0a2')
      for(let j=1;j<10;j++)box(x,y+(j/10-.5)*t,.164,w,.009,.007,'#88898b')
    }
    if(observed.openEaves){
      const {reach,pitch}=observed.openEaves
      const segments=Math.round(len/pitch)
      box(len/2,eave-.094,reach/2,len+.25,.107,reach,flashing,4)
      box(len/2,eave-.189,reach-.038,len+.25,.082,.086,frame,3)
      for(let j=0;j<=segments;j++)
        box(j*len/segments,eave-.219,reach/2,.068,.133,reach-.04,'#8f7865',3)
    }
    if(observed.woodSlats){
      const {at,width,depth,top}=observed.woodSlats
      const x=len*at,wood='#644439'
      for(const side of [-1,1])box(x+side*(width/2-.09),top/2,depth,.129,top,.13,wood,3)
      for(let j=0;j<7;j++)box(x,.33+j*.282,depth+.083,width,.16,.076,wood,3)
      box(x,top,depth/2,width+.44,.15,depth+.61,wood,3)
      box(x,top+.108,depth/2,width+.48,.07,depth+.64,flashing)
    }
    if(observed.vestibule && len>3) {
      const s=len*observed.vestibule
      const color=observed.vestibuleFrame??(observed.vestibuleStyle?frame:'#604d3d')
      for (let n=0;n<4;n++)box(s-.98+n*.65,1.325,.89,.058,2.65,.058,color)
      for (const y of [.185,.93,2.23,2.57])box(s,y,.89,2.06,.068,.066,color)
      box(s,1.39,.834,1.94,2.29,.034,'#677470',1)
      for(const side of [-1,1])for(const y of [.185,.93,2.23,2.57])
        box(s+side*.995,y,.44,.072,.069,.88,color)
      for (const side of [-1,1]) {
        if(observed.vestibuleCheeks)box(s+side*.967,1.34,.42,.084,2.56,.83,observed.vestibuleCheeks)
        else box(s+side*.967,1.39,.42,.044,2.34,.83,'#485254',1)
      }
      if(observed.vestibuleStyle==='gable'){
        for(const side of [-1,1])box(s+side*.56,2.856,.54,1.203,.12,1.14,flashing,0,-side*.35)
        for(let j=0;j<5;j++)box(s,2.688+j*.072,.88,2.065-j*.393,.073,.074,panel)
      }else if(observed.vestibuleStyle==='boxed'){
        box(s,2.835,.491,2.084,.43,1.041,observed.vestibuleCap)
        box(s,3.068,.497,2.136,.058,1.12,color)
        box(s,2.617,.491,2.122,.043,1.088,color)
        for(const side of [-1,1])box(s+side*.979,1.317,.035,.057,2.624,.07,color)
      }else if(observed.vestibuleStyle==='slope'){
        // Tilt the canopy about its long axis, toward the street.
        const [x,,z]=point(s,0,.51)
        const mat=new T.Matrix4().makeRotationY(-Math.atan2(sides[i].dz,sides[i].dx))
        mat.multiply(new T.Matrix4().makeRotationX(.479))
        mat.scale(new T.Vector3(2.17,.1,1.21)).setPosition(x,observed.vestibuleRoof?2.917:2.937,z)
        if(observed.vestibuleRoof)for(const sign of [-1,1])box(s+sign*.969,2.635,.429,.085,.19,.84,color)
        boxes[0].push([mat,new T.Color(observed.vestibuleRoof??'#263659'),0])
      }else box(s,2.65,.45,2.21,.095,1.04,flashing)
      box(s,.078,.44,2,.16,.91,concrete,2)
      obstacles.push([[s-1,0],[s+1,0],[s+1,.94],[s-1,.94]].map(([u,v])=>{
        const [x,,z]=point(u,0,v)
        return [x,z]
      }))
    }
    if (observed.porch) {
      const mid=len*observed.porch
      for(let k=0;k<3;k++)box(mid,.1+k*.2,1.72-k*.16,2.08,.2,1.38-k*.32,'#aaa69e',2)
      box(mid,1.68,.14,1.89,2.48,.25,'#292322',3)
      for (const side of [-1,1]){
        box(mid+side*1.47,1.96,.77,1.02,3.92,1.64,panel,2)
        box(mid+side*1.47,.34,.79,1.04,.68,1.66,concrete,2)
        for(let j=0;j<4;j++) box(mid+side*1.92,4.07+.178*j,.8,.044,.04,1.68,frame)
      }
      const postPoly=(s,t)=>[point(s,0),point(s,0,1.62),point(t,0,1.62),point(t,0)].map(([x,,z])=>[x,z])
      obstacles.push(postPoly(mid-1.98,mid-.96),postPoly(mid+.96,mid+1.98))
      box(mid,3.52,.77,4.01,.91,1.65,panel,2)
      box(mid,4.002,.77,4.08,.066,1.72,flashing)
      for(let j=0;j<4;j++) box(mid,4.07+.178*j,1.6,3.91,.04,.045,frame)
      for(let j=-2;j<=2;j++) box(mid+j*.96,4.3,1.6,.051,.73,.052,frame)
      for(const side of [-1,1]){
        box(mid+side*.462,1.77,1.24,.88,2.49,.061,'#444847',1)
        box(mid+side*.928,1.77,1.28,.085,2.53,.11,frame)
      }
      box(mid,1.77,1.28,.054,2.52,.11,frame)
      box(mid,1.61,1.28,1.88,.067,.09,frame)
      box(mid,2.5,1.28,1.88,.067,.09,frame)
      obstacles.push([[mid-1,0],[mid+1,0],[mid+1,2.42],[mid-1,2.42]].map(([s,d])=>{
        const [x,,z]=point(s,0,d)
        return [x,z]
      }))
      const rise=1.36,half=2.26
      const a=wall(mid-half,eave),b=wall(mid+half,eave),c=wall(mid,eave+rise)
      const face=[a,b,c].map(([x,y,z,u,v])=>[x+sides[i].dz*.29,y,z-sides[i].dx*.29,u,v])
      walls.tri(...face,panel)
      for (let j=0;j<2;j++){
        const k=j===0?0:2,l=j===0?2:1
        const back=k=>point([mid-half,mid+half,mid][k],face[k][1],-2.4)
        walls.quad(face[k],face[l],back(l),back(k),roof)
        box(mid+(j-.5)*half,eave+rise/2,.337,Math.hypot(half,rise)+.18,.116,.144,flashing,0,Math.atan2(j?-rise:rise,half))
      }
    }
  })
}

export function residences(fgd, profiles, models={}, sites=null, terrain={at:()=>0}, previous=null) {
  const group = new T.Group()
  group.name = 'Residential district'
  const cells = new Map()
  const neutral=new T.MeshStandardMaterial({vertexColors:true,roughness:1})
  const openings=group.userData.openings=[]
  const shared = new T.BoxGeometry()
  const materials=previous?.userData.surfaces??finishes()
  group.userData.sites=sites
  const bases=group.userData.bases=[]
  group.userData.surfaces=materials
  const {board,brick,base,tin,timber,glass,aluminum,block,seam}=materials
  const lobby=materials.lobby??=new T.MeshStandardMaterial({
    roughness:.13,metalness:0,envMapIntensity:1.05,transparent:true,opacity:.43,depthWrite:false
  })
  const surfaces=[aluminum,glass,block,timber,seam,lobby]
  const cell=p=>{
    const key=p.map(v=>Math.floor(v/55)).join()
    if(!cells.has(key))cells.set(key,{
      openings,placeholder:new Faces(),placeholderRoof:new Faces(),render:new Faces(),
      eaves:new Faces(),brick:new Faces(),walls:new Faces(),roofs:new Faces(),base:new Faces(),
      boxes:surfaces.map(()=>[]),obstacles:[]
    })
    return cells.get(key)
  }
  let count=0
  const contextBases=group.userData.contextBases=[]
  const context=sites?.context??[]
  for(const h of [...profiles,...context]) {
    const ring=outline(fgd,h)
    if (!ring) continue
    const model=models[h.id]
    const shape=model?.shape??ring,batch=cell(ring[0])
    const levels=shape.map(([x,z])=>terrain.at(x,z))
    const y=levels.reduce((a,b)=>a+b)/levels.length
    if(h.contextOnly)contextBases.push({id:h.id,shape,y,target:h.target,height:h.height})
    else bases.push({id:h.id,shape,y,height:model?.height??h.height,ridgeEstimate:!model&&h.ridgeEstimate?.no,aerialRoof:!model&&h.aerialRoof?.color})
    // Use a rigid datum. Only the buried foundation edge follows local grade.
    const faces=Object.values(batch).filter(v=>v instanceof Faces)
    const starts=faces.map(v=>v.pos.length),first=batch.boxes.map(v=>v.length)
    if(model?.shape)buildHouse(shape,{...h,...model},batch)
    else mass(shape,h,batch)
    faces.forEach(({pos},k)=>{
      for(let i=starts[k];i<pos.length;i+=3){
        const delta=pos[i+1]<0?Math.min(y,terrain.at(pos[i],pos[i+2])):y
        pos[i+1]+=delta
      }
    })
    batch.boxes.forEach((items,j)=>{
      for(let i=first[j];i<items.length;i++)items[i][0].elements[13]+=y
    })
    // Stripe endpoints use the same grade as the apron, independently of the house datum.
    for(const [i,wall] of Object.entries(model?.facades??{})){
      if(!wall.parking)continue
      const [x,z]=shape[i],[u,v]=shape[(Number(i)+1)%shape.length],a=Math.atan2(v-z,u-x)
      for(const f of wall.parking){
        const at=d=>{
          const px=x+f*(u-x)+d*Math.sin(a),pz=z+f*(v-z)-d*Math.cos(a)
          return new T.Vector3(px,terrain.at(px,pz)+.009,pz)
        }
        const start=at(1.4),end=at(6.35)
        const rot=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,0,1),end.clone().sub(start).normalize())
        const mat=new T.Matrix4().compose(start.clone().lerp(end,.5),rot,new T.Vector3(.101,.01,start.distanceTo(end)))
        batch.boxes[0].push([mat,new T.Color('#e6e4dc')])
      }
    }
    if(!h.contextOnly)count++
  }
  const details=[], colliders=[], trunks=[]
  if(sites){
    furnish(sites,cell,terrain,group.userData.supports=[])
    gardens(group,sites,details,trunks,terrain)
  }
  for (const chunk of cells.values()) {
    chunk.placeholder.add(group,'unsurveyed',neutral)
    chunk.placeholderRoof.add(group,'block-building',neutral)
    chunk.render.add(group,'stucco',base)
    chunk.walls.add(group,'siding',board)
    chunk.brick.add(group,'masonry',brick)
    chunk.roofs.add(group,'building',tin)
    chunk.eaves.add(group,'roof-edge',tin)
    chunk.base.add(group,'foundation',base)
    for(const poly of chunk.obstacles) {
      const bounds=new T.Box2().setFromPoints(poly.map(p=>new T.Vector2(...p))).expandByScalar(.22)
      colliders.push({poly,bounds})
    }
    chunk.boxes.forEach((instances,k)=>{
      if (!instances.length) return
      const geometry=k===1?shared.clone():shared
      if(k===1){
        // Only sash glass has a known count. Door and side glass use zero.
        const counts=Float32Array.from(instances,v=>v[2]??0)
        geometry.setAttribute('sashLights',new T.InstancedBufferAttribute(counts,1))
      }
      const mesh=new T.InstancedMesh(geometry,surfaces[k],instances.length)
      mesh.name=['facade','windows','concrete-trim','timber','sheet-metal','lobby-glass'][k]
      instances.forEach(([matrix,color],i)=>{
        mesh.setMatrixAt(i,matrix)
        mesh.setColorAt(i,color)
      })
      mesh.computeBoundingBox()
      mesh.castShadow=k!==1&&k!==5
      mesh.receiveShadow=true
      group.add(mesh)
      details.push(mesh)
    })
  }
  group.userData.count=count
  group.userData.blocked=(x,z)=>trunks.some(t=>(t.x-x)**2+(t.z-z)**2<t.r*t.r) || colliders.some(({bounds:b,poly})=>
    x>=b.min.x && x<=b.max.x && z>=b.min.y && z<=b.max.y && nearWall([x,z],poly,.22))
  group.userData.detail=camera=>{
    for(const mesh of details)
      mesh.visible=camera.isOrthographicCamera || mesh.boundingBox.distanceToPoint(camera.position)<
        (mesh.name==='foliage'||mesh.name==='branches'?165:320)
  }
  return group
}
