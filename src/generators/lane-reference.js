// Fit only paired, ordinary curb sections. Stations supply order, never
// lateral paint coordinates. All distances and residuals are in metres.
const plus=([x,z],[u,v],d)=>[x+d*u,z+d*v]
const delta=([x,z],[u,v])=>[x-u,z-v]
const dot=([x,z],[u,v])=>x*u+z*v
const perp=([x,z])=>[-z,x]
const unit=v=>v.map(a=>a/(Math.hypot(...v)||1))
const quantile=(a,q=.5)=>a.sort((x,y)=>x-y)[Math.floor(q*(a.length-1))]
const frame=(p,t)=>({p,t,offset:d=>plus(p,perp(t),d)})

// Bounded Theil–Sen fit. A single bad end section cannot rotate a run.
export function fitLane(rows){
  if(rows.length<2) return
  const origin=rows[0].p,axis=unit(delta(rows.at(-1).p,origin)),side=perp(axis)
  const samples=rows.map(({p})=>[dot(delta(p,origin),axis),dot(delta(p,origin),side)])
  const step=Math.ceil(rows.length/65),slopes=[]
  for(let i=0;i<samples.length;i+=step){
    const [x,y]=samples[i]
    for(let j=i+step;j<samples.length;j+=step){
      const [u,v]=samples[j]
      if(Math.abs(u-x)>.1) slopes.push((v-y)/(u-x))
    }
  }
  if(!slopes.length)return
  const slope=quantile(slopes), intercept=quantile(samples.map(([x,y])=>y-slope*x))
  const t=unit(plus(axis,side,slope)),n=perp(t),p=plus(origin,side,intercept)
  const residual=point=>dot(delta(point,p),n)
  const errors=rows.map(o=>Math.abs(residual(o.p)))
  return {p,t,residual,straight:quantile(errors,.9)<=.12,project:(point,normal=n)=>{
    const scale=dot(normal,n)
    return plus(point,Math.abs(scale)>.6?normal:n,-residual(point)/(Math.abs(scale)>.6?scale:1))
  }}
}

export function ordinarySections(observations){
  if(!observations.length)return []
  const width=quantile(observations.map(r=>r.width))
  const rows=observations.filter(r=>Math.abs(r.width-width)<=.32)
  // Median in the transverse direction, not in X and Z separately.
  return rows.map(({s,p,n},i)=>{
    const nearby=rows.slice(Math.max(0,i-3),i+4).filter(r=>Math.abs(r.s-s)<=1.6)
    return {s,n,p:plus(p,n,quantile(nearby.map(o=>dot(delta(o.p,p),n))))}
  })
}

export function laneCurve(rows,line=fitLane(rows)){
  if(!line)return
  if(line.straight)return (s,f)=>frame(line.project(f.p,perp(f.tangent)),line.t)
  // Smooth only genuine bends. Local weighted regression reproduces a
  // straight slope exactly, including at the ends of the observation set.
  const smooth=s=>{
    let w=0,u=0,v=0,x=0,z=0,dx=0,dz=0
    for(const row of rows){
      const h=row.s-s
      if(Math.abs(h)>6)continue
      const k=(1-(h/6)**2)**2
      w+=k; u+=k*h; v+=k*h*h
      x+=k*row.p[0];z+=k*row.p[1];dx+=k*h*row.p[0];dz+=k*h*row.p[1]
    }
    const det=w*v-u*u
    if(det<1e-6)return
    return frame([(x*v-dx*u)/det,(z*v-dz*u)/det],unit([dx*w-x*u,dz*w-z*u]))
  }
  const nodes=rows.map(o=>({...smooth(o.s),s:o.s})).filter(o=>o.p)
  if(nodes.length<2)return
  return s=>{
    const a=nodes[0],b=nodes.at(-1)
    if(s<a.s||s>b.s){
      const k=s<a.s?a:b
      return frame(plus(k.p,k.t,s-k.s),k.t)
    }
    const i=Math.max(1,nodes.findIndex(o=>o.s>=s))
    return bridge(nodes[i-1],nodes[i],(s-nodes[i-1].s)/(nodes[i].s-nodes[i-1].s))
  }
}

// Cubic Hermite connection with shared endpoint positions and tangents.
export function bridge(a,b,u){
  const chord=delta(b.p,a.p),length=Math.hypot(...chord)
  const p=plus(plus(plus(a.p,chord,u*u*(3-2*u)),a.t,length*u*(1-u)**2),b.t,length*u*u*(u-1))
  const t=unit(plus(plus(chord.map(v=>6*u*(1-u)*v),a.t,length*(1-4*u+3*u*u)),b.t,length*u*(3*u-2)))
  return frame(p,t)
}
