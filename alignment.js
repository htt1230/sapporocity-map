import {dashIntervals} from './src/vendor/road-marking-engine/geometry.js'
// Local metres, X/Z. Station s always increases away from the start node.
export const mix2 = (a,b,t) => a.map((v,i)=>v+(b[i]-v)*t)
export const dist = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1])
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]
const sub = (a,b) => [a[0]-b[0],a[1]-b[1]]
const unit = v => v.map(x=>x/Math.hypot(...v))
const clamp = t => Math.max(0,Math.min(1,t))
export const ease = t => clamp(t)**2*(3-2*clamp(t))
function foot(p,a,b) {
  const ab=sub(b,a)
  const t=clamp(dot(sub(p,a),ab)/(dot(ab,ab)||1))
  return {t,error:dist(p,mix2(a,b,t))}
}

// Only pass a single through road here. Intersection outlines are never simplified.
export function normalize(raw,tolerance=0.55) {
  const clean=[]
  for(const p of raw) {
    if(p?.length!==2 || !p.every(Number.isFinite) || (clean.length && dist(p,clean.at(-1))<0.05)) continue
    clean.push(p)
  }
  const points=clean.filter((p,i)=>{
    if(!i || i===clean.length-1) return true
    const a=clean[i-1], b=clean[i+1]
    // A single excursion that doubles back. Do not discard ordinary turning arcs.
    return dot(unit(sub(p,a)),unit(sub(b,p))) > -0.5 || foot(p,a,b).error < tolerance
  })
  if(points.length<2) throw Error('Road needs two distinct stations')
  const result=[points[0]]
  function fit(i,j) {
    let worst=tolerance, split
    for(let k=i+1;k<j;k++) {
      const {error}=foot(points[k],points[i],points[j])
      if(error>worst) { worst=error; split=k }
    }
    if(split) { fit(i,split); fit(split,j) }
    else result.push(points[j])
  }
  fit(0,points.length-1)
  return result
}

// Integrate a smoothstep change of tangent at each retained bend. Outside the
// compact supports this is exactly the input tangent, even on very long lines.
export function alignment(raw,{tolerance,blend=36,start,heading,joinLength=65}={}) {
  const controls=normalize(raw,tolerance)
  const knots=[0], directions=[]
  for(let i=1;i<controls.length;i++) {
    directions.push(unit(sub(controls[i],controls[i-1])))
    knots.push(knots.at(-1)+dist(controls[i],controls[i-1]))
  }
  const end=knots.at(-1)
  const bends=directions.slice(1).map((v,i)=>{
    const change=sub(v,directions[i])
    const r=Math.min(blend,knots[i+1],end-knots[i+1],8/Math.hypot(...change))
    return {at:knots[i+1],change,r}
  })
  function base(u) {
    let x=controls[0][0]+directions[0][0]*u, z=controls[0][1]+directions[0][1]*u
    for(const {at,change,r} of bends) {
      if(u<=at-r) continue
      const t=(u-at+r)/(2*r)
      const d=t>=1 ? u-at : 2*r*t**3*(1-t/2)
      x+=change[0]*d
      z+=change[1]*d
    }
    return [x,z]
  }
  const join=Math.min(end,joinLength)
  function curve(u) {
    if(!start || u>=join) return base(u)
    const t=u/join
    return mix2([start[0]+heading[0]*u,start[1]+heading[1]*u],base(u),ease(t))
  }
  // Reparameterize the fitted path by arc length before placing any objects.
  const samples=[curve(0)], chain=[0], n=Math.ceil(end/0.5)
  for(let i=1;i<=n;i++) {
    const p=curve(end*i/n)
    chain.push(chain.at(-1)+dist(p,samples.at(-1)))
    samples.push(p)
  }
  const length=chain[n]
  function point(s) {
    let lo=0, hi=n
    while(hi-lo>1) {
      const m=(lo+hi)>>1
      if(chain[m]<s) lo=m
      else hi=m
    }
    return curve(end*(lo+(s-chain[lo])/(chain[hi]-chain[lo]))/n)
  }
  function frame(s) {
    const p=point(s)
    const [x,z]=unit(sub(point(s+0.01),point(s-0.01)))
    return {p,tangent:[x,z],offset:d=>[p[0]-z*d,p[1]+x*d]}
  }
  function nearest(p) {
    let s=0, error=Infinity
    for(let i=1;i<=n;i++) {
      const f=foot(p,samples[i-1],samples[i])
      if(f.error<error) { error=f.error; s=chain[i-1]+f.t*(chain[i]-chain[i-1]) }
    }
    return s
  }
  return {controls,length,point,frame,nearest}
}

// Sparse, evidence-based [start,end,target] transitions, not raw edge samples.
// Widths are independent per side. A constant profile needs no control points.
export function profile(initial,transitions=[]) {
  let end=0, prior=initial
  for(const [a,b,target] of transitions) {
    if(a<end || !(b>a) || target.length!==prior.length ||
      target.some((v,i)=>!Number.isFinite(v) || v<0 || Math.abs(v-prior[i])*10>b-a+1e-6))
      throw Error('Invalid or abrupt width taper '+a+'…'+b)
    end=b
    prior=target
  }
  return s=>{
    let values=initial
    for(const [a,b,target] of transitions) {
      if(s<=a) break
      if(s<b) return mix2(values,target,ease((s-a)/(b-a)))
      values=target
    }
    return values
  }
}

export function* stripes(from,to,dash,gap,phase=0,holes=[]) {
  if(!(dash>0 && gap>=0)) throw Error('Invalid stripe period')
  if(to<=from)return
  const intervals=gap===0?[[from,to]]:dashIntervals(from,to,{dash,gap,phase})
  for(let [a,b] of intervals) {
    for(const [lo,hi] of holes) {
      if(hi<=a || lo>=b) continue
      if(lo>a) yield [a,lo]
      a=Math.max(a,hi)
    }
    if(b>a) yield [a,b]
  }
}

// Cut a through route at an existing node. Keep the surveyed line direction
// beyond the tie, even if the source has no vertex near that intersection.
export function approach(raw,start,heading,options={}) {
  const line=alignment(raw,options)
  const cut=line.nearest(start)
  const points=[line.point(cut),...line.controls.filter(p=>line.nearest(p)>cut+0.1)]
  // Register a generalized map centre to a more precise intersection. When
  // the discrepancy is a lateral datum shift, forcing a quick return to
  // the first map point would create a false S bend on the approach.
  const limit=options.registrationTolerance ?? 0
  if(limit) {
    let last=1
    for(let i=2;i<points.length;i++) {
      const a=unit(sub(points[i-1],points[i-2])), b=unit(sub(points[i],points[i-1]))
      if(dot(a,b)<Math.cos(0.04)) break
      if(points.slice(0,i).some(p=>foot(p,start,points[i]).error>limit)) break
      last=i
    }
    if(foot(points[0],start,points[last]).error<=limit) points.splice(0,last,start)
  }
  return alignment(points,{...options,start,heading})
}
