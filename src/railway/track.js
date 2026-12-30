import * as T from '../../three.module.min.js'
import { overhead, crossing } from './equipment.js'
import { signsReady } from './signs.js'
import { station } from './station.js'
import { materials } from './materials.js'
import { runningRail, sleeperGeometry, tie, pavement, stones } from './permanent-way.js'

const V=(x,y,z)=>new T.Vector3(x,y,z)
const mix=(a,b,t)=>a+(b-a)*t
export function profile(knots,x){
  for(let i=1;i<knots.length;i++){
    const [a,h]=knots[i-1],[b,k]=knots[i]
    if(x<=b)return mix(h,k,Math.max(0,(x-a)/(b-a)))
  }
  return knots.at(-1)[1]
}
function route(points,h){
  const curve=points.map(([x,z])=>V(x,h(x),z))
  const s=[0]
  for(let i=1;i<curve.length;i++)s.push(s.at(-1)+curve[i].distanceTo(curve[i-1]))
  const length=s.at(-1)
  function at(d){
    const i=T.MathUtils.clamp(s.findLastIndex(v=>v<=d),0,s.length-2)
    const a=curve[i],b=curve[i+1],dir=b.clone().sub(a).normalize()
    const p=a.clone().addScaledVector(dir,d-s[i])
    p.y=h(p.x)
    return {p,dir,n:V(-dir.z,0,dir.x).normalize(),d}
  }
  function near([x,z]){
    let best=Infinity,pos=0
    for(let i=1;i<s.length;i++){
      const a=curve[i-1],b=curve[i],u=b.x-a.x,v=b.z-a.z
      const t=T.MathUtils.clamp(((x-a.x)*u+(z-a.z)*v)/(u*u+v*v),0,1)
      const r=(a.x-x+u*t)**2+(a.z-z+v*t)**2
      if(r<best){best=r;pos=mix(s[i-1],s[i],t)}
    }
    return at(pos)
  }
  return {length,s,at,near}
}
// One instance buffer per material, primitive and spatial chunk. No
// per-sleeper scene nodes. The visible running edge never switches LOD.
export function railway(network,world,mats,preview=''){
  const lines=world.parts.map(p=>p.area.railway).filter(Boolean)
  if(!lines.length)return
  const group=new T.Group(),mat=mats.railMaterials??materials(mats),batches=new Map(),paths=new Map(),details=[]
  const geometry={box:new T.BoxGeometry(),round:new T.CylinderGeometry(.5,.5,1,12),hex:new T.CylinderGeometry(.5,.5,1,6),mast:new T.CylinderGeometry(.36,.52,1,16)}
  const up=V(0,1,0),X=V(1,0,0)
  group.name='railway'
  const crossings=new Map(),platforms=[],beds=[],pathsAcross=[]
  mat.pc.vertexColors=true
  let unit='rail'
  function part(m,p,size,q,shape='box',detail=false){
    if(preview&&!preview.includes(unit))return
    const key=[m,shape,Math.floor(p.x/65),Math.floor(p.z/65),+detail].join('/')
    if(!batches.has(key))batches.set(key,{m,shape,detail,rows:[]})
    batches.get(key).rows.push(new T.Matrix4().compose(p,q,size))
  }
  function bar(m,a,b,w,h=w,round=false,detail=false){
    const v=b.clone().sub(a),d=v.length()
    if(d<.00001)return
    const q=new T.Quaternion().setFromUnitVectors(round?up:X,v.normalize())
    if(!round&&Math.abs(v.y)<.9999){
      const side=V(-v.z,0,v.x).normalize()
      q.setFromRotationMatrix(new T.Matrix4().makeBasis(v,side.clone().cross(v),side))
    }
    part(m,a.clone().lerp(b,.5),round?V(w,d,w):V(d,h,w),q,round?'round':'box',detail)
  }
  function frame(p,t){
    const x=V(t.x,0,t.z).normalize(),z=V(-x.z,0,x.x)
    const pos=(a=0,b=0,c=0)=>p.clone().addScaledVector(x,a).addScaledVector(up,b).addScaledVector(z,c)
    const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,up,z))
    const box=(m,a,b,c,l,h,w,detail=false)=>part(m,pos(a,b,c),V(l,h,w),q,'box',detail)
    const rod=(m,a,b,d,detail=false)=>bar(m,pos(...a),pos(...b),d,d,true,detail)
    const shape=(m,k,a,b,c,l=1,h=1,w=1,detail=false)=>part(m,pos(a,b,c),V(l,h,w),q,k,detail)
    const beam=(m,a,b,w,h,detail=false)=>bar(m,pos(...a),pos(...b),w,h,false,detail)
    function apron(samples,front){
      for(let i=1;i<samples.length;i++){
        const [a,b]=[samples[i-1],samples[i]].map(([u])=>({p:pos(u,0,0),n:z,d:u}))
        const profile=([,v])=>[[front,-.1],[v,-p.y+.015],[v,-p.y-.24]]
        strip('apron',a,b,profile(samples[i-1]),profile(samples[i]))
      }
    }
    return {box,rod,pos,q,bar,group,mat,crossings,platforms,apron,shape,beam,preview}
  }
  function strip(m,a,b,section,end=section){
    if(preview&&!preview.includes(unit))return
    const key=[m,Math.floor(a.p.x/64),Math.floor(a.p.z/64)].join('/')
    if(!paths.has(key))paths.set(key,{m,xyz:[],uv:[]})
    const {xyz,uv}=paths.get(key)
    // Arc length on sloping shoulders avoids collapsing the stone UVs
    // where the old horizontal and vertical projections cancelled.
    const slope=points=>{
      const station=[0]
      for(let j=1;j<points.length;j++){
        const [u,h]=points[j-1],[v,k]=points[j]
        station.push(station.at(-1)+Math.hypot(v-u,k-h))
      }
      const anchor=points.findIndex(p=>p[0]===0)
      const origin=anchor<0?points[0][0]:-station[anchor]
      return station.map(t=>t+origin)
    }
    const ua=m==='gravel'?slope(section):null,ub=ua?slope(end):null
    for(let i=1;i<section.length;i++){
      for(const [k,j] of [[a,i-1],[a,i],[b,i-1],[b,i-1],[a,i],[b,i]]){
        const [u,y]=(k===a?section:end)[j]
        xyz.push(k.p.x+k.n.x*u,k.p.y+y,k.p.z+k.n.z*u)
        const size=m==='gravel'?2.62:m==='rubber'?.82:1.35
        uv.push(k.d/size,(ua?(k===a?ua:ub)[j]:u+y*.88)/size)
      }
    }
  }
  for(const record of lines){
    const tieId='sleeper-'+record.gauge
    geometry[tieId]??=sleeperGeometry(record.gauge/2)
    const features=record.features,h=x=>profile(record.heightProfile,x)
    const by=k=>features.filter(f=>f.kind===k)
    const routes=by('track').map(f=>route(f.points,x=>h(x)+(f.height??0)))
    if(!routes.length)continue
    const center=p=>{
      const frames=routes.map(r=>r.near(p))
      const c=frames.reduce((sum,s)=>sum.add(s.p),V(0,0,0)).multiplyScalar(1/frames.length)
      return {...frames[0],p:c}
    }
    const ix=by('crossing')
    for(const [track,r] of routes.entries()){
      const crossings=ix.map(o=>({d:r.near(o.points[0]).d,w:o.width/2,type:o.type,paving:o.paving}))
      const deck=d=>crossings.find(c=>Math.abs(c.d-d)<c.w)
      const hand=track?1:-1
      const inner=v=>{
        if(routes.length===1)return -2.04
        const other=routes[track?0:1].near([v.p.x,v.p.z])
        return -v.p.distanceTo(other.p)/2
      }
      const stations=new Set(r.s)
      for(let d=0;d<r.length;d+=2)stations.add(d)
      for(const c of crossings){
        const count=Math.ceil(c.w*2/(c.type==='gated'?1.13:1.55))
        const step=2*c.w/count
        if(c.paving==='north-slab')stations.add(c.d-c.w+2.11)
        for(let j=1;j<count;j++)stations.add(c.d-c.w+j*step)
        unit='deck'
        for(let j=0;j<count;j++){
          const {p,dir}=r.at(c.d-c.w+j*step)
          const {box,shape,rod}=frame(p,dir)
          // Separate the estimated walking edge panels without adding paint.
          const edge=c.type==='gated'&&(j<2||j>=count-2)
          for(const [l,u] of [[-1.97,-.614],[-.472,.472],[.614,1.97]]){
            if(edge)box('iron',step*.5,-.004,l+.125,step-.013,.002,.022)
            box('pad',.003,-.004,(l+u)/2,.012,.002,u-l)
            for(const z of [l+.115,u-.115]){
              rod('dark',[.07,-.005,z],[.07,-.003,z],.049,true)
              shape('iron','hex',.07,-.002,z,.029,.004,.029,true)
            }
          }
        }
      }
      for(const c of crossings)for(const sign of [-1,1])stations.add(T.MathUtils.clamp(c.d+c.w*sign,0,r.length))
      const ends=[...stations].sort((a,b)=>a-b)
      const gauge=record.gauge/2
      for(let i=1;i<ends.length;i++){
        const a=r.at(ends[i-1]),b=r.at(ends[i]),mid=(a.d+b.d)/2,level=deck(mid)
        if(b.d-a.d<.00001)continue
        unit='rail'
        runningRail(strip,a,b,gauge)
        let surface
        if(level){
          unit='deck'
          const left=hand<0?-2.04:inner(a),right=hand>0?2.04:-inner(a)
          const slab=level.paving==='north-slab'?hand<0&&mid>level.d-level.w+2.11:hand>0
          pavement(strip,a,b,gauge,{...level,pale:slab},left,right)
        }else{
          unit='gravel'
          const sectionAt=v=>[[inner(v),-.27],[-1.27,-.245],[-1.03,-.228],[-.72,-.219],
            [-.34,-.225],[0,-.238],[.33,-.229],[.74,-.222],[1.09,-.229],[1.39,-.26],[2.04,-.53]].map(([u,y])=>[u*hand,y])
          surface=[sectionAt(a),sectionAt(b)]
          strip('gravel',a,b,...surface)
          // Seal the exposed bed end and its outer shoulder where the
          // public crossing is at grade but the ballast is below grade.
          for(const v of [a,b])if(deck(v.d+(v===a?-.001:.001))){
            const u=inner(v)*hand,w=2.04*hand
            frame(v.p,v.dir).box('rubber',0,-.269,(u+w)/2,.025,.522,Math.abs(w-u))
          }
          if(Math.min(a.p.y,b.p.y)<=.54){
            const side=v=>[[hand*2.04,-.53],[hand*2.04,.18-v.p.y]]
            strip('gravel',a,b,side(a),side(b))
          }
          const section=by('bridge').some(o=>a.p.x>=o.points[0][0]&&a.p.x<o.points.at(-1)[0])
          if(a.p.y>.54||section){
            const base=section?-.99:-a.p.y-.35
            strip(section?'concrete':'gravel',a,b,[[2.04*hand,-.53],[hand*(section?2.04:2.9),base]])
            strip('concrete',a,b,[[inner(a)*hand,base],[2.04*hand,base]])
          }
        }
        beds.push({a,b,level,surface,pitch:record.tiePitch??.61})
      }
      unit='tie'
      for(let d=.3;d<r.length;d+=record.tiePitch??.61){
        if(deck(d)||deck(d-.13)||deck(d+.13))continue
        const {p,dir}=r.at(d)
        tie(frame(p,dir),gauge,tieId)
      }
      unit='fence'
      for(let d=0;d<r.length-3;d+=3){
        if(deck(d)||crossings.some(c=>Math.abs(d-c.d)<c.w+4))continue
        const a=r.at(d),b=r.at(d+3)
        if(by('platform').some(o=>o.side===hand&&a.p.x>o.points[0][0]-5&&a.p.x<o.points.at(-1)[0]+5))continue
        const pos=(v,height)=>frame(v.p,v.dir).pos(0,height,hand*2.4)
        const y=a.p.y>2?-.52:Math.max(-.31,.14-a.p.y)
        bar('zinc',pos(a,y-.27),pos(a,y+1.15),.057)
        for(let j=0;j<6;j++)bar('zinc',pos(a,y+j*.217),pos(b,y+j*.217),.016,.016,false,j>0&&j<5)
        for(let j=1;j<12;j++){
          const v=r.at(d+j*.25)
          bar('zinc',pos(v,y),pos(v,y+1.1),.013,.013,false,true)
        }
        if(a.p.y<1.65&&Math.sin(.29*d)>.36)for(let j=0;j<13;j++){
          const {pos}=frame(a.p,a.dir)
          const base=Math.max(-.55,.135-a.p.y)
          for(let k=-1;k<=1;k++)bar('grass',pos(j*.16,base,hand*2.19),pos(j*.16+k*.065,base+.164+.09*Math.sin(d+j+k),hand*(2.2+.046*k)),.019,.009,false,true)
        }
      }
    }
    const locate=o=>{
      const a=center(o.points[0]),rot=-(o.rotation??0)*Math.PI/180
      const t=o.rotation==null?a.dir:V(Math.cos(rot),0,Math.sin(rot))
      return frame(V(o.points[0][0],h(o.points[0][0])+(o.kind==='crossing'?o.height??0:0),o.points[0][1]),t)
    }
    for(const o of ix){
      const {pos}=locate(o),p=pos()
      pathsAcross.push({p,t:pos(1).sub(p),half:o.width/2,foot:o.type==='pedestrian'})
    }
    for(const o of [...ix,...by('arm'),...by('warning')]){
      unit=o.kind
      if(!preview||preview.includes(unit))crossing(locate(o),o)
    }
    for(const o of features.filter(o=>['station','passage','platform','railSignal'].includes(o.kind))){
      unit=o.kind
      if(!preview||preview.includes(unit))station(locate(o),o.kind==='passage'?{stationName:by('station')[0]?.stationName,...o}:o,routes,frame)
    }
    unit='mast'
    overhead(by('mast').sort((a,b)=>routes[0].near(a.points[0]).d-routes[0].near(b.points[0]).d),routes,locate)
  }
  for(const {m,xyz,uv} of paths.values()){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    if(m==='gravel'){
      // Check winding after Float32 conversion. Mirrored shoulders and
      // tight joins can reverse individual triangles. Keep UVs attached.
      const {position,uv:tex}=g.attributes
      const ab=V(),ac=V(),a=V()
      for(let i=0;i<position.count;i+=3){
        a.fromBufferAttribute(position,i)
        ab.fromBufferAttribute(position,i+1).sub(a)
        ac.fromBufferAttribute(position,i+2).sub(a)
        if(ab.cross(ac).y>=0)continue
        const u=tex.getX(i),v=tex.getY(i)
        position.copyAt(i,position,i+1)
        position.setXYZ(i+1,a.x,a.y,a.z)
        tex.copyAt(i,tex,i+1)
        tex.setXY(i+1,u,v)
      }
    }
    g.computeVertexNormals()
    mat[m].side=T.DoubleSide
    const mesh=new T.Mesh(g,mat[m])
    mesh.name=m==='gravel'?'rail-bed':'rail-'+m
    group.add(mesh)
  }
  for(const {m,shape,rows,detail} of batches.values()){
    const mesh=new T.InstancedMesh(geometry[shape],mat[m],rows.length)
    rows.forEach((t,i)=>mesh.setMatrixAt(i,t))
    mesh.computeBoundingSphere()
    mesh.name='rail-instance-'+m
    if(detail)details.push(mesh)
    group.add(mesh)
  }
  const updateStones=!preview||preview.includes('gravel')?stones(group,mat,beds):null
  group.traverse(o=>{if(o.isMesh){o.userData.rail=true;o.receiveShadow=true;o.castShadow=!details.includes(o)}})
  network.add(group)
  // Query only the nearest platform strip, not every piece of furniture.
  function floor(x,z,ground){
    for(const {p,t,half,foot} of pathsAcross){
      const dx=x-p.x,dz=z-p.z
      const u=Math.abs(t.x*dx+t.z*dz),d=Math.abs(t.x*dz-t.z*dx)
      if(u>half)continue
      if(d<=4.04)return Math.max(ground,p.y-.005)
      if(!foot||d>6.58)continue
      const rise=u<.76?-.02-.13*Math.min(6,Math.max(0,Math.floor((d-4.04)/.34))):
        .01-(d-3.95)*.977/2.63
      return Math.max(ground,p.y+rise)
    }
    for(const {r,start,end,side,width,height,bounds} of platforms){
      if(x<bounds[0]||x>bounds[2]||z<bounds[1]||z>bounds[3])continue
      const {p,n,d}=r.near([x,z])
      const u=side*((x-p.x)*n.x+(z-p.z)*n.z)
      if(d>=start&&d<=end&&u>=1.64&&u<=1.64+width)return Math.max(ground,p.y+height)
    }
    return ground
  }
  group.userData={ready:Promise.all([mat.ready,signsReady()]),floor,crossings,platforms,beds,update(camera,time,night,water){
    updateStones?.(camera)
    for(const m of details)m.visible=m.boundingSphere.distanceToPoint(camera.position)<70
    for(const c of crossings.values())c.update(time)
    mat.lit.emissiveIntensity=night?1.6:.06
    mat.glass.emissive.set(0xffdb9a).multiplyScalar(night?.48:0)
    mat.gravel.roughness=.97-.42*water
    mat.gravel.color.set(0xffe6cb).multiplyScalar(1-.31*water)
    mat.steel.roughness=.34-.11*water
    mat.rubber.roughness=.92-.31*water
    mat.rubber.color.set(0x605f5c).multiplyScalar(1-.24*water)
    mat.concrete.color.set(0xaaa293).multiplyScalar(1-.3*water)
    mat.asphalt.roughness=.98-.3*water
    mat.asphalt.color.set(0xaba18e).multiplyScalar(1-.35*water)
  }}
  return group
}
