import * as T from '../../three.module.min.js'

// 50N reference section, metres. Rail x origin is half the head width
// outside the gauge face. No joints unless their stations are surveyed.
export const halfHead=.0325
export function runningRail(strip,a,b,gauge){
  const foot=[[-.0635,-.153],[-.0635,-.141],[-.058,-.139],[-.022,-.132],[-.014,-.129],
    [-.0095,-.122],[-.0078,-.111],[-.0076,-.06],[-.009,-.051],[-.012,-.047],
    [-.029,-.042],[-.0325,-.038],[-.0325,-.011],[-.031,-.007]]
  const head=[[-.031,-.007],[-.028,-.003],[-.023,-.0012],[0,0],[.023,-.0012],[.028,-.003],[.031,-.007]]
  for(const side of [-1,1]){
    const emit=(m,profile)=>strip(m,a,b,profile.map(([x,y])=>[side*(gauge+halfHead)+x,y]))
    for(const [surface,start,end] of [['iron',0,6],['rust',5,11],['iron',10,14]]){
      const segment=foot.slice(start,end)
      emit(surface,segment)
      emit(surface,segment.map(([x,y])=>[-x,y]).reverse())
    }
    emit('iron',[[.0635,-.153],[-.0635,-.153]])
    emit('steel',head)
  }
}

// Loft independent transverse profiles through the lowered waist,
// reinforced rail seats and chamfered end faces of a PC tie.
export function sleeperGeometry(gauge){
  const xyz=[],uv=[],rgb=[]
  const u=gauge+halfHead
  const rings=[[-1.075,.026,.011],[-1.055,.019,0],[-u-.18,0,0],[-u+.18,0,0],[-.235,.033,.012],
    [.235,.033,.012],[u-.18,0,0],[u+.18,0,0],[1.055,.019,0],[1.075,.026,.011]].map(([z,d,n])=>{
      const y=-.17-d,w=.092-n
      return [[-w+.01,y],[w-.01,y],[w,y-.011],[.121-n,-.329],[.112-n,-.345],[-.112+n,-.345],[-.121+n,-.329],[-w,y-.011]].map(([x,h])=>[x,h,z])
    })
  function tri(...v){
    for(const [x,y,z] of v){
      xyz.push(x,y,z);uv.push((x+y*.6)*2,z*1.4)
      const dirt=(.7+.3*Math.min(1,(y+.35)/.13))*(1-.32*Math.exp(-(((Math.abs(z)-u)*6)**2)))
      rgb.push(dirt,dirt,dirt)
    }
  }
  rings.forEach((r,i)=>{
    if(i)for(let j=0;j<8;j++){
      const k=(j+1)%8,a=rings[i-1]
      tri(a[j],r[j],r[k]);tri(a[j],r[k],a[k])
    }
    if(i===0||i===rings.length-1)for(let j=1;j<7;j++)tri(r[0],r[i?j+1:j],r[i?j:j+1])
  })
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  g.computeVertexNormals()
  return g
}

export function tie(ctx,gauge,tieId){
  const {shape,box,rod,beam}=ctx
  shape('pc',tieId,0,0,0)
  for(const side of [-1,1]){
    const u=side*(gauge+halfHead)
    box('pad',0,-.1615,u,.18,.017,.17)
    for(const s of [-1,1]){
      const z=u+s*.106
      box('iron',0,-.16,z,.132,.02,.082,true)
      // Bent spring and raised toe bear on the rail foot.
      const path=[[.049,-.137],[.065,-.121],[.085,-.123],[.104,-.135],[.132,-.137],[.143,-.15]]
      for(let i=1;i<path.length;i++){
        const end=([v,y])=>[0,y,u+s*v]
        beam('iron',end(path[i-1]),end(path[i]),.076,.009,true)
      }
      rod('rust',[0,-.154,z],[0,-.101,z],.023,true)
      rod('zinc',[0,-.134,z],[0,-.128,z],.056,true)
      shape('iron','hex',0,-.117,z,.042,.021,.042,true)
    }
  }
}

export function pavement(strip,a,b,gauge,deck,left,right){
  const timber=deck.type==='pedestrian'
  const edges=[left,-gauge-.08,-gauge+.06,gauge-.06,gauge+.08,right]
  for(let i=0;i<edges.length;i+=2){
    const start=edges[i],end=edges[i+1]
    // At Kato the dark insert spans the gauge. Keep the transverse
    // joints at each panel end and both flangeways. No centre groove.
    const onePiece=deck.paving==='north-slab'&&i===2
    const n=onePiece?1:Math.round((end-start)/(timber?.204:.58))
    for(let j=0;j<n;j++){
      const u=start+(end-start)*j/n,v=start+(end-start)*(j+1)/n
      const mat=timber?'wood':deck.pale?'concrete':'rubber'
      if(!timber&&deck.pale&&i!==2&&Math.min(Math.abs(u),Math.abs(v))<gauge+.09){
        const k=i===0?-1:1,r=k*(gauge+.08),e=r+k*.139
        strip('rubber',a,b,[[r,-.011],[r+k*.004,-.005],[e,-.005],[e,-.011]])
        strip(mat,a,b,[[e,-.011],[e+k*.004,-.005],[k<0?u+.004:v-.004,-.005],[k<0?u:v,-.011]])
        continue
      }
      strip(mat,a,b,[[u,-.011],[u+.004,-.005],[v-.004,-.005],[v,-.011]])
    }
  }
  for(const s of [-1,1]){
    strip('dark',a,b,[[s*(gauge-.06),-.011],[s*gauge,-.011]])
    strip('iron',a,b,[[s*(gauge+.065),-.011],[s*(gauge+.08),-.011]])
  }
}

// Small angular fragments are local to the camera, using a fixed pool.
// Anchor to track distance (not camera space) to keep stones stationary.
export function stones(group,mat,beds){
  const grain=new T.IcosahedronGeometry(1,0)
  // Fracture the regular silhouette without opening seams between facets.
  const xyz=grain.attributes.position
  for(let i=0;i<xyz.count;i++){
    const x=xyz.getX(i),y=xyz.getY(i),z=xyz.getZ(i)
    const r=.912+.219*Math.sin(47*x+56*y-23*z)
    xyz.setXYZ(i,x*r+.183*y,y*r,z*r)
  }
  grain.computeVertexNormals()
  const mesh=new T.InstancedMesh(grain,mat.stone,6800)
  mesh.name='ballast-grains';mesh.frustumCulled=false;mesh.count=0
  mesh.userData.rail=true;mesh.receiveShadow=true
  group.add(mesh)
  const base=new T.Object3D(),color=new T.Color()
  // Sample the same two triangles per band as strip(), including the
  // track-facing shoulder that extends to the midpoint of a double line.
  const vertex=new T.Vector3()
  function place(v,[u,y],weight){
    vertex.copy(v.p).addScaledVector(v.n,u)
    vertex.y+=y
    base.position.addScaledVector(vertex,weight)
  }
  let last=''
  return camera=>{
    const {x,z}=camera.position,cell=Math.round(x/4)+','+Math.round(z/4)
    if(cell===last)return
    last=cell
    const cx=Math.round(x/4)*4,cz=Math.round(z/4)*4
    const near=beds.filter(o=>!o.level&&Math.hypot(o.a.p.x-cx,o.a.p.z-cz)<10).sort((u,v)=>u.a.p.distanceToSquared(camera.position)-v.a.p.distanceToSquared(camera.position))
    let n=0
    for(const {a,b,pitch,surface} of near){
      const [start,end]=surface
      const span=Math.min(Math.abs(start[0][0]),Math.abs(end[0][0]))
      const width=span+1.39
      let seed=Math.floor(a.d*71329+a.p.x*1199)>>>0
      const rnd=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
      for(let i=0;i<146*width*(b.d-a.d)&&n<mesh.instanceMatrix.count;i++){
        const t=rnd(),u=rnd()*width-span,d=a.d+t*(b.d-a.d)
        if(Math.abs((d%pitch)-.3)<.145&&Math.abs(u)<1.12)continue
        const sign=Math.sign(start.at(-1)[0])
        const j=start.findIndex(p=>p[0]*sign>u)
        if(j<1)continue
        const f=(u-start[j-1][0]*sign)/((start[j][0]-start[j-1][0])*sign)
        base.position.set(0,0,0)
        if(t+f<=1){
          place(a,start[j-1],1-t-f);place(a,start[j],f);place(b,end[j-1],t)
        }else{
          place(b,end[j-1],1-f);place(a,start[j],1-t);place(b,end[j],t+f-1)
        }
        base.position.y-=.003+.005*rnd()
        base.scale.set(.013+rnd()*.027,.011+rnd()*.014,.013+rnd()*.021)
        base.rotation.set(rnd(),rnd()*6.28,rnd())
        base.updateMatrix()
        mesh.setMatrixAt(n,base.matrix)
        mesh.setColorAt(n++,color.setHSL(.045+rnd()*.07,.019+rnd()*.102,.295+.21*rnd(),T.SRGBColorSpace))
      }
    }
    mesh.count=n
    mesh.instanceMatrix.needsUpdate=true
    if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
    mesh.computeBoundingSphere()
  }
}
