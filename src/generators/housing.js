import { finishes } from './residential-materials.js'
import { furnish } from './yards.js'
import { gardens } from './gardens.js'
import * as T from '../../three.module.min.js'

import { outline } from './housing-survey.js'

// Intentionally blank massing. No inferred openings or roof types.
function mass(ring,h,batch){
  const tint=new T.Color('#b7bec3')
  const top=ring.map(([x,z])=>[x,h.height,z])
  for(const [i,j,k] of T.ShapeUtils.triangulateShape(ring.map(p=>new T.Vector2(...p)),[]))
    batch.placeholderRoof.tri(top[i],top[j],top[k],tint)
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

function nearWall([x,z], ring, radius) {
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
    function box(s,y,out,w,t,d,color,type=0,slope=0) {
      const mat=new T.Matrix4().makeRotationY(-Math.atan2(dz,dx))
      if(slope)mat.multiply(new T.Matrix4().makeRotationZ(slope))
      mat.scale(new T.Vector3(w,t,d)).setPosition(...point(s,y,out))
      boxes[+type].push([mat,new T.Color(color)])
    }
    return {len,point,box,dx,dz}
  })
  const gable = h.roofForm==='gable'
  const steppedRoof = h.roofForm==='section'
  const peak = steppedRoof?height-Math.min(...h.section.map(k=>k[1])):h.peak??0
  const end = sides[0].len<sides[1].len ? 0 : 1
  const eave = height-peak
  const plinth = h.plinth
  const at = (i,y)=>[ring[i%ring.length][0],y,ring[i%ring.length][1]]
  // Split each ear of a concave plan on the ridge so both slopes share
  // identical ridge vertices, even where a return wall cuts into the roof.
  const zs = ring.map(p=>p[1])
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
      poly.forEach(([x,z],i)=>{
        const [u,v]=poly[(i+1)%poly.length]
        if ((z-at)*sign>=0) part.push([x,z])
        if ((z-at)*(v-at)<0) part.push([x+(u-x)*(at-z)/(v-z),at])
      })
      return part
    }
    for(let k=1;k<section.length;k++)emit(clip(clip(points,section[k-1][0],1),section[k][0],-1))
  }
  if (steppedRoof) {
    for (const face of T.ShapeUtils.triangulateShape(ring.map(p=>new T.Vector2(...p)),[])) {
      splitRoof(face.map(i=>ring[i]),part=>{
        const top=part.map(([x,z])=>[x,roofY(z),z])
        for(let k=2;k<top.length;k++) roofs.tri(top[0],top[k-1],top[k],roof)
      })
    }
  } else if (gable) {
    const a=sides[end], b=sides[end+2]
    const m=a.point(a.len/2,height), n=b.point(b.len/2,height)
    roofs.quad(at(end,eave),m,n,at(end+3,eave),roof)
    roofs.quad(m,at(end+1,eave),at(end+2,eave),n,roof)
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
      box(x,y,depth+.018,w+.2,t+.18,.064,dark)
      box(x,y,depth+.062,w,t,.027,color,1)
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
      box(x,y-t/2-.088,depth+.107,w+.25,.046,.225,'#959690')
      box(x,y+t/2+.094,depth+.122,w+.24,.035,.251,flashing)
    }
    const observed=h.facades[i]
    const finish=observed?.finish??h.finish
    const fine=finish==='fineBrick'
    const frame=observed?.frame??h.frame??'#858585'
    const walls=fine||finish==='brick'?batch.brick:finish==='render'?batch.render:batch.walls
    const vertical=observed?.vertical
    function wall(s,y) {
      if(fine)return [...point(s,y),s/1.12,y/.66]
      return [...point(s,y), (vertical ? y : s)/1.5, (vertical ? s : y)/1.5]
    }
    const foot=(s,y)=>[...point(s,y),s/2,y/2]
    base.quad(foot(0,-.08),foot(len,-.08),foot(len,plinth),foot(0,plinth),concrete)
    // Low splash band and shaded soffits break up the bottom and top edges.
    const panel=observed?.paint?new T.Color(observed.paint):paint
    const band=plinth
    let bottom=band
    for(const [lo,hi,color] of observed?.colors??[]){
      if(lo>bottom)walls.quad(wall(0,bottom),wall(len,bottom),wall(len,lo),wall(0,lo),panel)
      walls.quad(wall(0,lo),wall(len,lo),wall(len,hi),wall(0,hi),new T.Color(color))
      bottom=hi
    }
    if(bottom<eave)walls.quad(wall(0,bottom),wall(len,bottom),wall(len,eave),wall(0,eave),panel)
    // Metal edge flashings follow the pitch, including gable ends.
    const cap=(s,t,y,v,depth)=>{
      const angle=Math.atan2(v-y,t-s)
      box((s+t)/2,(y+v)/2-.056,depth*.45,Math.hypot(t-s,v-y)+.082,.137,depth,flashing,0,angle)
      box((s+t)/2,(y+v)/2-.133,depth*.47,Math.hypot(t-s,v-y)+.05,.034,depth*.91,'#c3b7a6',0,angle)
    }
    if (steppedRoof) {
      const z0=point(0,0)[2], z1=point(len,0)[2]
      const cuts=[0,len]
      for(const [z] of section)if((z0-z)*(z1-z)<0)cuts.push(len*(z-z0)/(z1-z0))
      cuts.sort((a,b)=>a-b)
      for(let j=1;j<cuts.length;j++) {
        const a=cuts[j-1], b=cuts[j]
        cap(a,b,roofY(point(a,0)[2]),roofY(point(b,0)[2]),.29)
        walls.quad(wall(a,eave),wall(b,eave),wall(b,roofY(point(b,0)[2])),wall(a,roofY(point(a,0)[2])),panel)
      }
    } else if (gable && i%2===end) {
      cap(0,len/2,eave,height,.32)
      cap(len/2,len,height,eave,.32)
      walls.tri(wall(0,eave),wall(len,eave),wall(len/2,height),panel)
    } else {
      const depth=gable ? .39 : observed?.screen ? h.soffit : .17
      cap(0,len,eave,eave,depth)
      if(!gable)box(len/2,eave+.033,0,len+.074,.105,.146,flashing)
      else box(len/2,eave-.148,depth-.05,len+.21,.092,.115,flashing)
    }
    if(!observed)return
    for(const [u,y,w,t,color] of observed.doors??[]){
      const s=len*u
      box(s,y,.042,w+.105,t+.105,.084,frame)
      box(s,y,.095,w,t,.04,color??frame)
    }
    // Project only the documented portions of a facade. Both finishes and
    // openings refer to the same wall-local coordinates.
    const bays=observed.bays??[]
    const projection=u=>bays.find(([a,b])=>u>=a&&u<b)?.[2]??0
    for(const [a,b,depth] of bays){
      const start=len*a,end=len*b,mid=(start+end)/2
      const pt=(u,y,d)=>[...point(u,y,d),u/1.5,y/1.5]
      for(const [layer,col,lo,hi] of [[walls,panel,plinth,eave],[base,concrete,0,plinth]]){
        layer.quad(pt(start,lo,depth),pt(end,lo,depth),pt(end,hi,depth),pt(start,hi,depth),col)
        for(const [u,f,g] of [[start,0,depth],[end,depth,0]])
          layer.quad(pt(u,lo,f),pt(u,lo,g),pt(u,hi,g),pt(u,hi,f),col)
      }
      box(mid,eave-.025,depth/2+.13,end-start+.13,.09,depth+.29,flashing)
      box(mid,eave-.32,depth/2+.08,end-start+.04,.56,depth+.22,flashing)
      for(let k=0;k<4;k++)box(mid,eave-.14-k*.11,depth+.194,end-start+.05,.04,.04,frame)
      obstacles.push([[start,0],[end,0],[end,depth],[start,depth]].map(([s,v])=>{
        const [x,,z]=point(s,0,v)
        return [x,z]
      }))
    }
    for(const [a,b,lo,hi] of observed.panels??[]){
      const mid=len*(a+b)/2
      box(mid,(lo+hi)/2,.013,len*(b-a),hi-lo,.024,panel,3)
      box(mid,hi,.04,len*(b-a),.15,.062,frame)
    }
    box(len/2,plinth,.012,len,.055,.032,'#706c66')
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
        if (out) {
          box(x,y,offset+out/2,w+.24,t+.26,out,panel)
          box(x,y+t/2+.135,offset+out/2,w+.32,.095,out+.14,flashing)
          for (const side of [-1,1]){
            box(x+side*(w/2+.123),y,offset+out/2,.025,t,out*.78,frame)
            box(x+side*(w/2+.141),y,offset+out/2,.021,t-.08,out*.67,'#677582',1)
          }
          box(x,y-t/2-.112,offset+out/2,w+.28,.101,out+.18,frame)
        }
        sash(x,y,w,t,offset+out,mullions,observed.curtains?'#969184':'#354759',trim)
        batch.openings.push({id:h.id,wall:i,u,y,w,t})
      }
      if(observed.screen) {
        // Timber backing under the overhang on the street-facing elevation.
        box(len/2,eave-.135,h.soffit/2,len,.031,h.soffit-.04,'#875630',3)
      }
      if (observed.balcony) {
        box(len/2,3.69,.48,len,.15,1.03,'#b5b4aa')
        for (let k=0;k<5;k++) box(len/2,3.89+k*.168,.96,len,.05,.049,'#c7c9bd')
        const posts = Math.ceil(len/1.6)
        for (let k=0;k<=posts;k++) box(k*len/posts,4.18,.96,.047,.9,.052,frame)
      }
      if (observed.lamp) {
        const s=observed.lamp*len
        box(s,2.65,.105,.21,.25,.2,frame)
        box(s,2.55,.19,.16,.05,.1,'#efebda')
      }
      if (observed.vents)
        for(let j=1;j<=observed.vents;j++) box(j*len/(observed.vents+1),plinth*.58,.018,.26,.095,.05,frame)
      if(observed.band==='plaster'){
        box(len/2,eave-.39,.056,len+.12,.73,.217,panel,2)
        for(const y of [.07,.62,.78])box(len/2,eave-y,.161,len+.17,.072,.15,flashing)
      }else if (observed.band) {
        box(len/2,eave-.31,.06,len+.18,.51,.21,flashing)
        for(let k=0;k<4;k++) box(len/2,eave-.14-k*.11,.174,len+.2,.04,.04,frame)
      }
      if (observed.canopy) {
        const [u,y,w,d]=observed.canopy
        box(u*len,y,d/2,w,.115,d,flashing)
        box(u*len,y-.083,d/2,w-.09,.05,d-.07,panel)
      }
    }
    if(observed.ac){
      const x=len*observed.ac
      box(x,.57,.255,.89,.58,.35,'#dbdad0')
      box(x,.57,.44,.52,.49,.018,'#343a3c')
      for(let k=0;k<12;k++)box(x,.349+.04*k,.455,.52,.011,.024,'#c6c7bc')
      for(const s of [-1,1])box(x+s*.29,.134,.24,.112,.268,.35,'#95908a',2)
      box(x+.47,1.53,.086,.066,2.42,.082,'#b8b7b0')
    }
    if(observed.vestibule && len>3) {
      const s=len*observed.vestibule
      const color='#604d3d'
      for (let n=0;n<4;n++)box(s-.98+n*.65,1.325,.89,.058,2.65,.058,color)
      for (const y of [.185,.93,2.23,2.57])box(s,y,.89,2.06,.068,.066,color)
      box(s,1.39,.834,1.94,2.29,.034,'#677470',1)
      for(const side of [-1,1])for(const y of [.185,.93,2.23,2.57])
        box(s+side*.995,y,.44,.072,.069,.88,color)
      for (const side of [-1,1])box(s+side*.967,1.39,.42,.044,2.34,.83,'#485254',1)
      box(s,2.65,.45,2.21,.095,1.04,flashing)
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
  const surfaces=[aluminum,glass,block,timber,seam]
  const cell=p=>{
    const key=p.map(v=>Math.floor(v/55)).join()
    if(!cells.has(key))cells.set(key,{
      openings,placeholder:new Faces(),placeholderRoof:new Faces(),render:new Faces(),
      brick:new Faces(),walls:new Faces(),roofs:new Faces(),base:new Faces(),
      boxes:surfaces.map(()=>[]),obstacles:[]
    })
    return cells.get(key)
  }
  let count=0
  for(const h of profiles) {
    const ring=outline(fgd,h)
    if (!ring) continue
    const model=models[h.id]
    const shape=model?.shape??ring,batch=cell(ring[0])
    const levels=shape.map(([x,z])=>terrain.at(x,z))
    const y=levels.reduce((a,b)=>a+b)/levels.length
    bases.push({id:h.id,shape,y,height:model?.height??h.height})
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
    count++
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
    chunk.base.add(group,'foundation',base)
    for(const poly of chunk.obstacles) {
      const bounds=new T.Box2().setFromPoints(poly.map(p=>new T.Vector2(...p))).expandByScalar(.22)
      colliders.push({poly,bounds})
    }
    chunk.boxes.forEach((instances,k)=>{
      if (!instances.length) return
      const mesh=new T.InstancedMesh(shared,surfaces[k],instances.length)
      mesh.name=['facade','windows','concrete-trim','timber','sheet-metal'][k]
      instances.forEach(([matrix,color],i)=>{
        mesh.setMatrixAt(i,matrix)
        mesh.setColorAt(i,color)
      })
      mesh.computeBoundingBox()
      mesh.castShadow=k!==1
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
