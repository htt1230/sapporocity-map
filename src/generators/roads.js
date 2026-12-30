import {laneStroke} from './marking-engine.js'
import { fitLane, ordinarySections, laneCurve, bridge } from './lane-reference.js'
import { surveyedSurface } from './surveyed-surface.js'
import { trace } from './fgd.js'
import * as T from '../../three.module.min.js'
import {alignment, dist, mix2, profile, stripes} from '../../alignment.js'
import {Layer, sidewalk, curbRamp} from '../../model.js'
import {geo, local} from '../geo.js'

const dot = ([x,z],[u,v]) => x*u+z*v
const sub = ([x,z],[u,v]) => [x-u,z-v]
const add = ([x,z],[u,v],s) => [x+u*s,z+v*s]
const xyz = ([x,z],h=0) => [x,h,z]
const normal = ([u,v]) => [-v,u]
const defaultCurb = {height:.18,walk:.17,width:.26,bevel:.03,low:.02,transition:1.5,length:.8,joint:.01}

// Project the part of the census ring inside the road strip onto each segment.
// Between events (vertices and rail intersections), frontage cannot change.
function ranges(points,ring,road) {
  const runs=[]
  let length=0
  const low=-road.width/2-road.left, high=road.width/2+road.right
  for(let i=1;i<points.length;i++){
    const a=points[i-1], b=points[i], d=dist(a,b)
    if(d<1e-6) continue
    const t=sub(b,a).map(v=>v/d), n=normal(t)
    const poly=ring.map(p=>[dot(sub(p,a),t),dot(sub(p,a),n)])
    const edges=poly.map((p,j)=>[p,poly[(j+1)%poly.length]])
    const events=[0,d]
    for(const [[x,y],[u,v]] of edges){
      events.push(x)
      for(const rail of [low,high]) if((y<rail)!==(v<rail)) events.push(x+(u-x)*(rail-y)/(v-y))
    }
    const sorted=events.filter(s=>s>=0 && s<=d).sort((a,b)=>a-b)
    for(let j=1;j<sorted.length;j++){
      const start=sorted[j-1], end=sorted[j], mid=(start+end)/2
      if(end-start<1e-8) continue
      const hits=[]
      for(const [[x,y],[u,v]] of edges) if((x<mid)!==(u<mid)) hits.push(y+(mid-x)*(v-y)/(u-x))
      hits.sort((a,b)=>a-b)
      if(!hits.some((v,k)=>k%2===0 && v<high && hits[k+1]>low)) continue
      if(runs.length && length+start-runs.at(-1)[1]<.001) runs.at(-1)[1]=length+end
      else runs.push([length+start,length+end])
    }
    length+=d
  }
  return {runs,length}
}

export function clipRoads({roads,boundary}) {
  const result=[], ring=boundary.map(local), joined=new Set()
  for(const road of roads){
    if(road.connector) continue
    const points=road.points.map(local), {runs,length}=ranges(points,ring,road)
    const half=road.width/2+Math.max(road.left,road.right)
    for(const [index,[a,b]] of runs.entries()){
      const from=a<half?0:a, to=length-b<half?length:b
      if(to-from<.06) continue
      if(!from && to===length) result.push(road)
      else {
        const part=[]
        let s=0
        for(let i=1;i<points.length;i++){
          const d=dist(points[i-1],points[i])
          if(s+d>from && s<to && d){
            const at=t=>geo(mix2(points[i-1],points[i],t))
            if(!part.length) part.push(from<=s?road.points[i-1]:at((from-s)/d))
            part.push(to>=s+d?road.points[i]:at((to-s)/d))
          }
          s+=d
        }
        const junction=road.junction
        result.push({...road,id:road.id+(index?'~'+index:''),points:part,
          cutStart:from>0||road.cutStart,cutEnd:to<length||road.cutEnd,
          phase:(road.phase??0)-from,driveways:road.driveways?.map(([i,p,q])=>[i,p-from,q-from]),
          junction:junction && (junction.start?!from:to===length)?junction:null})
      }
      if(!from) joined.add(String(road.points[0]))
      if(to===length) joined.add(String(road.points.at(-1)))
    }
  }
  return result.concat(roads.filter(r=>r.connector && joined.has(String(r.points[r.junction.start?0:r.points.length-1]))))
}

function markings(road,axis,regs){
  const j=road.junction, L=axis.length, crossings=[]
  if(j){
    const [d,depth,offset,count]=j.cross
    crossings.push({s:j.start?d:L-d,depth,count,offset:j.start?offset:-offset})
  }
  for(const reg of regs){
    if(reg.type!=='crossing'||reg.roadId!==road.id||!reg.points?.length) continue
    const p=local(reg.points[0]), s=axis.nearest(p)
    // Surveyed offsets take precedence over nominal regulatory points.
    if(dist(axis.point(s),p)>2 || crossings.some(c=>Math.abs(c.s-s)<7) || s<2 || s>L-2) continue
    crossings.push({s,depth:4,offset:0,count:Math.floor(road.width/.9)})
  }
  return crossings
}

// The alignment locates cross-sections. Only paired carriageway boundaries
// determine their lateral centre. Do not change the source pavement mesh.
function centerSections(edge){
  if(!edge.samples||!(edge.road.centerLine||edge.stops.length||edge.road.junction||edge.road.markings?.length))return
  const {start,end,road,axis}=edge
  const {rows:left,count}=edge.samples.get(-1),right=edge.samples.get(1).rows
  const observations=[]
  for(let i=0;i<=count;i++){
    const s=axis.length*i/count
    if(s<=start||s>=end||!left[i].hit||!right[i].hit)continue
    if(road.centerExclusions?.some(([a,b])=>a<=s&&s<=b)||
       road.driveways?.some(([,a,b])=>a<=s&&s<=b))continue
    const l=left[i].hit.inner,r=right[i].hit.inner
    if(l.parallel<.97||r.parallel<.97)continue
    const f=axis.frame(s)
    observations.push({s,width:l.d+r.d,p:f.offset((r.d-l.d)/2),n:normal(f.tangent)})
  }
  const rows=ordinarySections(observations),fit=fitLane(rows)
  if(!fit)return
  const curve=laneCurve(rows,fit)
  if(!curve)return
  edge.lane={rows,fit}
  edge.center=s=>curve(s,axis.frame(s))
}

// Join consistent straight runs before paint is segmented. A real bend,
// lateral shift or incompatible pair keeps its own reference.
function alignRuns(edges,junctions){
  edges.forEach(centerSections)
  const runs=new Map()
  for(const e of edges)if(e.lane?.fit.straight&&e.road.centerLine)runs.set(e,[e])
  for(const arms of junctions)for(const a of arms){
    const b=arms.find(o=>o.edge&&o.road.centerLine&&dot(a.t,o.t)<-.98)
    const left=runs.get(a.edge),right=runs.get(b?.edge)
    if(!left||!right||left===right)continue
    const all=left.concat(right),ref=a.edge.lane.fit.t
    const rows=all.flatMap(e=>e.lane.rows).sort((a,b)=>dot(sub(a.p,b.p),ref))
    const fit=fitLane(rows)
    if(!fit?.straight||all.some(e=>e.lane.rows.filter(r=>Math.abs(fit.residual(r.p))>.15).length>e.lane.rows.length*.1))continue
    for(const e of all){
      const t=fit.t.map(x=>x*Math.sign(dot(fit.t,e.lane.fit.t)))
      const curve=laneCurve(e.lane.rows,{...fit,t})
      e.center=s=>curve(s,e.axis.frame(s))
      runs.set(e,all)
    }
  }
}

function joinFrame(arm){
  const f=arm.edge?.center?.(arm.at)
  const p=f?.offset(arm.road.centerOffset??0)??arm.paint?.p??arm.center??mix2(arm.left.inner,arm.right.inner,.5)
  const t=f?f.t.map(x=>x*arm.dir):arm.paint?.t??arm.t
  return {p,t}
}

function paint(edge,layer,centerLine){
  const {road,axis,crossings,stops,startPaint,endPaint}=edge
  const paintFrame=s=>{
    if(!edge.samples) return axis.frame(s)
    const left=section(edge,s,-1).inner,right=section(edge,s,1).inner
    const mid=mix2(left,right,.5)
    const width=dist(left,right)
    return {offset:d=>width ? mix2(left,right,.5+d/width) : mid}
  }
  const L=axis.length,j=road.junction,half=road.width/2
  const shift=road.centerOffset??0
  const reference=s=>{
    if(s<edge.start&&startPaint)return startPaint(s/edge.start)
    if(s>edge.end&&endPaint)return endPaint((L-s)/(L-edge.end))
    const f=edge.center?.(s)??paintFrame(s)
    return {offset:d=>f.offset(d+shift)}
  }
  function rect(a,b,u,v,sample=reference,target=layer){
    const low=Math.max(-half,u),high=Math.min(half,v)
    if(low>=high||a>=L||b<=0||b<=a)return
    const from=Math.max(0,a),to=Math.min(L,b)
    if(target===centerLine||sample===reference&&to-from>.5)
      return laneStroke(target,sample,L,from,to,low,high)
    const n=edge.samples||startPaint||endPaint?Math.ceil((to-from)/.5):1
    const pos=(f,d)=>xyz(f.offset(d),.002)
    let left=sample(from)
    for(let i=1;i<=n;i++){
      const right=sample(from+(to-from)*i/n)
      target.quad(pos(left,low),pos(left,high),pos(right,high),pos(right,low))
      left=right
    }
  }
  const centerStripe=(a,b)=>rect(a,b,-.075,.075,reference,centerLine)
  const stop=(s,side,w)=>{
    const f=reference(s),p=f.offset(0),n=sub(f.offset(side),p)
    const available=Math.min(...[-.225,0,.225].map(ds=>
      dot(sub(section(edge,s+ds,side).inner,p),n)))-.05
    const width=Math.min(w,available)
    if(width>.075)rect(s-.225,s+.225,side>0?.075:-width,side>0?width:-.075)
  }
  for(const {s,depth,count,offset} of crossings){
    for(let i=0;i<count;i++){
      const x=offset+(i-(count-1)/2)*.9
      rect(s-depth/2,s+depth/2,x-.225,x+.225,paintFrame)
    }
  }
  if(j){
    const [d,w]=j.stop,s=j.start?d:L-d
    stop(s,j.start?1:-1,w)
  }
  for(const r of stops){
    const p=local(r.points[0]),s=axis.nearest(p)
    if(s<.25 || s>L-.25 || dist(p,axis.point(s))>2 || !r.direction) continue
    if(!j||Math.abs(s-(j.start?j.stop[0]:L-j.stop[0]))>.45)stop(s,r.direction>0?-1:1,half-.2)
  }
  for(const mark of road.markings??[]){
    const {from=0,to=L,offset,width=.15,dash,gap}=mark
    if(!['lane','edge'].includes(mark.kind)||!Number.isFinite(offset)) continue
    for(const [a,b] of dash>0&&gap>0?stripes(from,to,dash,gap,0):[[from,to]])
      rect(a,b,offset-width/2,offset+width/2)
  }
  if(edge.hasCenter){
    const skip=crossings.map(c=>[c.s-c.depth/2,c.s+c.depth/2]).sort((a,b)=>a[0]-b[0])
    let a=0,b=L
    if(j){
      const end=j.cross[0]+j.cross[1]/2
      const limit=Math.min(L,end+20)
      centerStripe(j.start?end:L-limit,j.start?limit:L-end)
      if(j.start) a=limit
      else b=L-limit
    }
    if(edge.samples){
      if(!startPaint) a=Math.max(a,edge.start)
      if(!endPaint) b=Math.min(b,edge.end)
    }
    for(const [x,y] of stripes(a,b,5,5,road.phase??0,skip)) centerStripe(x,y)
  }
}

function ramp({road,crossings,curb},s,side){
  return curbRamp(curb,side===1?1:0,s,crossings,road.driveways??[])
}

function surveySection(f,side,hit){
  return {inner:f.offset(side*hit.inner.d),outer:f.offset(side*hit.outer.d),hit}
}

function section(edge,s,side){
  const [half,left,right]=edge.profile(s), f=edge.axis.frame(s)
  const width=side<0?left:right
  if(edge.samples){
    const {count,rows}=edge.samples.get(side)
    const t=Math.min(count,Math.max(0,s/edge.axis.length*count)), i=Math.min(count-1,Math.floor(t))
    const [inner,outer]=mix2(rows[i].d,rows[i+1].d,t-i)
    const seam=s===edge.start||s===edge.end
    const hit=seam ? edge.query?.(f,side,edge.cut?.surveyed?edge.road.width/2:half+width,width) : null
    const credible=hit&&(hit.manual||hit.inner!==hit.outer||outer-inner<.1)
    const p=credible?surveySection(f,side,hit):{inner:f.offset(side*inner),outer:f.offset(side*outer)}
    return {...p,...ramp(edge,s,side)}
  }
  return {inner:f.offset(side*half),outer:f.offset(side*(half+width)),...ramp(edge,s,side)}
}

function wall(layer,a,b) {
  layer.quad(a,b,[b[0],-.44,b[2]],[a[0],-.44,a[2]])
}

// Sample the same kerb profile used by the detailed junction. Retain the
// actual inner vertices for triangulation, including joints and chipped blocks.
function rim(layers,path,startCap,endCap,tangent,knots,parameters){
  const first=path(0),last=path(1)
  const width=p=>dist(p.inner,p.outer)
  const outline=[]
  if(width(first) || width(last) || width(path(.5)) || knots?.some(t=>width(path(t))>.01)){
    sidewalk(path,layers,layers.curb,layers.segment++,null,[],0,{
      startCap,endCap,outline,tangent,taper:true,knots,parameters,
      ...(layers.compact?{compact:true,simple:true,continuous:!!knots?.length,spacing:knots?.length ? .9 : .3}:{}),
    })
  } else {
    const n=Math.max(8,Math.ceil(dist(first.inner,last.inner)/.32))
    const steps=[...Array.from({length:n+1},(_,i)=>i/n),...knots??[]].sort((a,b)=>a-b)
    for(const [i,t] of steps.entries()){
      const p=path(t).inner
      if(i) wall(layers.slab,xyz(outline.at(-1)),xyz(p))
      outline.push(p)
    }
  }
  return outline
}

function graph({roads,regulations=[],openings=[]},curb,connections,query){
  const nodes=new Map(),edges=[]
  function addArm(key,arm){
    if(!nodes.has(key)) nodes.set(key,[])
    nodes.get(key).push(arm)
  }
  for(const road of roads){
    if(connections?.owned.has(road.id)||connections?.inherited.has(road.id)) continue
    const cut=connections?.cuts.get(road.id)
    const axis=cut?.axis??alignment(road.points.map(local),{tolerance:.36,blend:12})
    const roadCurb={...curb,width:road.curbWidth??curb.width,height:road.curbHeight??curb.height}
    const edge={road,axis,curb:roadCurb,cut,profile:cut?.profile??profile([road.width/2,road.left,road.right],road.transitions),
      stops:regulations.filter(r=>r.type==='stop' && r.roadId===road.id && r.points?.length),
      crossings:markings(road,axis,regulations),start:0,end:axis.length}
    if(query && !road.manualGeometry){
      edge.query=query
      edge.samples=new Map()
      for(const side of [-1,1]){
        const count=Math.ceil(axis.length*2)
        const rows=Array.from({length:count+1},(_,i)=>{
          const s=axis.length*i/count, f=axis.frame(s)
          const [half,l,r]=edge.profile(s)
          const fallback=[half,half+(side<0?l:r)]
          const hit=query(f,side,fallback[1],side<0?l:r)
          return {hit,fallback}
        })
        // Reject side-street returns, and interpolate only isolated misses
        // bracketed by matching sections of this same road.
        rows.forEach(({hit,fallback},i)=>{
          const pair=h=>[h.inner.d,h.outer.d]
          const near=rows.slice(Math.max(0,i-3),i+4).filter(r=>r.hit)
          const valid=hit&&(hit.manual||near.filter(r=>pair(hit).every((d,k)=>Math.abs(pair(r.hit)[k]-d)<.45)).length>=3)
          const isolated=hit&&!hit.manual&&hit.inner===hit.outer&&near.some(r=>r.hit.inner!==r.hit.outer)
          let distances=valid&&!isolated?pair(hit):fallback
          if(!valid && i>0 && i<count){
            const a=rows[i-1].hit,b=rows[i+1].hit
            if(a&&b&&pair(a).every((d,k)=>Math.abs(d-pair(b)[k])<.25))
              distances=mix2(pair(a),pair(b),.5)
          }
          const weight=cut&&!cut.surveyed?Math.min(1,(count-i)*axis.length/count/10):1
          rows[i].d=mix2(fallback,distances,weight)
        })
        edge.samples.set(side,{count,rows})
      }
    }
    edges.push(edge)
    for(const dir of [1,-1]){
      if(cut && dir===-1) continue
      const p=road.points[dir===1?0:road.points.length-1]
      const s=dir===1?0:axis.length
      const frame=axis.frame(s)
      const t=frame.tangent.map(v=>dir*v)
      addArm(String(p),{t,edge,dir,road,s})
    }
  }
  for(const [key,port] of connections?.ports??[]) if(nodes.has(key)) addArm(key,port)
  // A non-facing street supplies a port in the junction outline only.
  for(const {node,direction,...road} of openings){
    if(!nodes.has(String(node))) continue
    const p=local(node), v=sub(local(direction),p), length=Math.hypot(...v)
    addArm(String(node),{p,road,t:v.map(a=>a/length)})
  }
  const junctions=[]
  for(const arms of nodes.values()){
    if(arms.length<2 || !arms.some(a=>a.edge)) continue
    const size=Math.max(...arms.map(({road:r})=>r.width/2+Math.max(r.left,r.right)))
    for(const arm of arms){
      const {edge,dir,s,road}=arm
      if(edge){
        const limit=edge.axis.length*(road.connector ? .86 : .42)
        let cut=Math.min(size+3,limit)
        // Move the transverse seam out of the corner, never the source edges.
        if(edge.samples) for(let q=cut;q<=Math.min(limit,size+10);q++){
          const f=edge.axis.frame(s+dir*q)
          if([-1,1].every(side=>{
            const walk=side<0?road.left:road.right
            const h=query(f,side,road.width/2+walk,walk)
            return h&&(h.manual||h.inner.parallel>.98&&h.outer.parallel>.98)
          })){
            cut=q
            break
          }
        }
        const d=s+dir*cut
        edge[dir===1?'start':'end']=d
        arm.left=section(edge,d,-dir)
        arm.right=section(edge,d,dir)
        arm.t=edge.axis.frame(d).tangent.map(x=>x*dir)
        arm.at=d
      } else if(!arm.existing) {
        // The district boundary may cut across a junction. End the entire
        // section together, beyond the return, while both edges are recorded.
        const sample=d=>{
          const p=add(arm.p,arm.t,d)
          const f={p,tangent:arm.t,offset:v=>add(p,normal(arm.t),v)}
          return [-1,1].map(side=>{
            const width=road.width/2+road[side===1?'right':'left']
            const hit=query?.(f,side,width,width-road.width/2)
            return {...(hit?surveySection(f,side,hit):
              {inner:f.offset(side*road.width/2),outer:f.offset(side*width)}),amount:0,low:curb.low}
          })
        }
        let pair=sample(size+.2)
        if(query){
          for(let d=size+3;d<=size+12;d++){
            const next=sample(d)
            if(!next.every(o=>o.hit)) continue
            pair=next
          }
        }
        ;[arm.left,arm.right]=pair
      }
      arm.angle=Math.atan2(arm.t[1],arm.t[0])
    }
    junctions.push(arms.sort((a,b)=>a.angle-b.angle))
  }
  alignRuns(edges,junctions)
  // A missing boundary pair is a survey gap. Never substitute RdCL
  // for a painted centre on a surveyed road.
  for(const edge of edges)edge.hasCenter=edge.road.centerLine&&(!edge.samples||!!edge.center)
  for(const arms of junctions){
    // Use an identical transverse seam where the dashed centreline spans nodes.
    for(const a of arms){
      if(!a.edge?.hasCenter) continue
      const b=arms.find(b=>(b.edge?.hasCenter||b.existing) && b.road.centerLine && dot(a.t,b.t)<-.95)
      if(!b) continue
      const first=joinFrame(a),last=joinFrame(b)
      if(dist(first.p,last.p)<.001)continue
      const toward={p:last.p,t:last.t.map(v=>-v)}
      const across=u=>bridge(toward,first,u)
      a.edge[a.dir===1?'startPaint':'endPaint']=u=>{
        const f=across(.5+.5*u)
        return {offset:d=>f.offset(d*a.dir)}
      }
      if(b.existing)b.join={p:across(.5).p,at:u=>across(.5-.5*u)}
    }
  }
  return {edges,junctions}
}

// At an unkerbed street the curb terminates on the lot edge. Split both
// paths there instead of stretching a second curb across the side street.
function endOfWalk(start,end,outer){
  if(!outer||!start.hit||!end.hit) return
  const reversed=start.hit.inner===start.hit.outer
  const h=(reversed?end:start).hit
  if(h.inner===h.outer) return
  const {path}=h.inner
  const stops=[0,...outer.knots,1].sort((a,b)=>a-b)
  for(const s of [0,path.chain.at(-1)]){
    const target=path.points[s===0?0:path.points.length-1]
    for(let i=1;i<stops.length;i++){
      const p=outer(stops[i-1]),q=outer(stops[i]),v=sub(q,p)
      const t=Math.max(0,Math.min(1,dot(sub(target,p),v)/dot(v,v)))
      if(!(dist(add(p,v,t),target)<.025)) continue
      const u=stops[i-1]+t*(stops[i]-stops[i-1])
      const cap={path,s}
      const line=reversed?trace(cap,h.inner):trace(h.inner,cap)
      if(!line||u<=0||u>=1) continue
      const at=x=>reversed?(x<=u?outer(x):line((x-u)/(1-u))):(x>=u?outer(x):line(x/u))
      return Object.assign(at,{knots:[u,...line.knots.map(x=>reversed?u+(1-u)*x:u*x)]})
    }
  }
}

function corner(layers,a,b){
  const start=a.right, end=b.left, curb=layers.curb
  // A cubic with approach-aligned handles leaves the shared cut tangent intact.
  const paths={}
  for(const key of ['inner','outer']){
    const line=trace(start.hit?.[key],end.hit?.[key])
    if(line && dist(line(0),start[key])<.02 && dist(line(1),end[key])<.02) paths[key]=line
  }
  if(!paths.inner) paths.inner=endOfWalk(start,end,paths.outer)
  const knots=Object.values(paths).flatMap(line=>line?.knots??[])
  function curve(key,t){
    if(paths[key]) return paths[key](Math.max(0,Math.min(1,t)))
    const p=start[key], q=end[key], d=dist(p,q)
    const u=add(p,a.t,-.38*d),v=add(q,b.t,-.38*d)
    const m=mix2(u,v,t)
    return mix2(mix2(mix2(p,u,t),m,t),mix2(m,mix2(v,q,t),t),t)
  }
  const path=t=>{
    if(t===0) return start
    if(t===1) return end
    const inner=curve('inner',t), outer=curve('outer',t)
    let drop={amount:0,low:curb.low}
    for(const [arm,side] of [[a,1],[b,-1]]){
      if(!arm.edge) continue
      const s=arm.at+arm.dir*dot(sub(inner,arm[side===1?'right':'left'].inner),arm.t)
      const candidate=ramp(arm.edge,s,side*arm.dir)
      if(candidate.amount>drop.amount) drop=candidate
    }
    return {inner,outer,...drop}
  }
  // Keep the measured breakpoints. Bound the chord error even when just
  // one side has knots and the other is a return curve.
  for(const key of ['inner','outer'])if(!paths[key]){
    function refine(a,b,depth){
      const m=(a+b)/2,p=curve(key,a),q=curve(key,b)
      if(depth<12&&[.25,.5,.75].some(t=>dist(mix2(p,q,t),curve(key,a+t*(b-a)))>.008)){
        knots.push(m);refine(a,m,depth+1);refine(m,b,depth+1)
      }
    }
    refine(0,1,0)
  }
  const tangent=t=>t===0?a.t.map(v=>-v):t===1?b.t:null
  return rim(layers,path,!a.edge&&!a.existing,!b.edge&&!b.existing,tangent,knots)
}

function paintConnection(layer,{center,join,road,lineWidth}){
  const length=dist(join.p,center)
  const point=(s,side)=>{
    const d=side*lineWidth/2
    return xyz(join.at(s/length).offset(d),.002-.0014*s/length)
  }
  for(const [a,b] of stripes(0,length,5,5,road.phase??0)){
    const end=length-b<1?length:b
    for(let s=a;s<end;s+=.5){
      const next=Math.min(s+.5,end)
      layer.quad(point(s,-1),point(s,1),point(next,1),point(next,-1))
    }
  }
}

function intersection(layers,arms){
  const outline=[]
  arms.forEach((a,i)=>{
    outline.push(a.left.inner)
    if(a.face) outline.push(...a.face)
    if(a.join) paintConnection(layers.centerLine,a)
    if(!a.edge&&!a.existing) wall(layers.slab,xyz(a.left.inner),xyz(a.right.inner))
    const path=corner(layers,a,arms[(i+1)%arms.length])
    outline.push(...path.slice(0,-1))
  })
  const contour=outline.map(([x,z])=>new T.Vector2(Math.fround(x),Math.fround(z)))
  for(const [a,b,c] of T.ShapeUtils.triangulateShape(contour,[]))
    layers.road.triangle(xyz(outline[a]),xyz(outline[b]),xyz(outline[c]))
}

function pavement(layers,edge){
  const {start,end,road,axis}=edge
  const count=Math.ceil((end-start)/(layers.compact ? .9 : road.left || road.right ? .4 : 1))
  // Zip the two station lists, including the extra joints and ramp vertices
  // inserted by sidewalk(). Every triangle touches the actual curb toe.
  const sides=[-1,1].map(side=>{
    const at=t=>t===1?end:start+(end-start)*t
    const first=section(edge,start,side),last=section(edge,end,side)
    const length=end-start
    const edited=edge.samples?.get(side).rows.some(({hit})=>hit?.manual&&
      (hit.inner.path!==first.hit?.inner.path||hit.outer.path!==first.hit?.outer.path))
    const along=key=>!edited&&trace(first.hit?.[key],last.hit?.[key],length+5)
    const inner=along('inner'),outer=along('outer')
    const path=t=>{
      if(!inner||!outer) return section(edge,at(t),side)
      const u=Math.max(0,Math.min(1,t))
      return {inner:inner(u),outer:outer(u),...ramp(edge,at(t),side)}
    }
    const ts=Array.from({length:count+1},(_,i)=>i/count)
    if(inner&&outer) ts.push(...inner.knots,...outer.knots)
    ts.sort((a,b)=>a-b)
    const rows=ts.map(path)
    if(rows.some(p=>dist(p.inner,p.outer)>.01)){
      const parameters=[]
      const points=rim(layers,path,!start,end===axis.length&&!edge.cut,
        t=>inner&&outer&&t>0&&t<1?null:axis.frame(at(t)).tangent,ts,parameters)
      if(parameters.length) return {ts:parameters,points}
    }
    const points=rows.map(p=>p.inner)
    for(let i=1;i<points.length;i++) wall(layers.slab,xyz(points[i-1]),xyz(points[i]))
    return {ts,points}
  })
  const [left,right]=sides
  let i=0,j=0
  if(!start) wall(layers.slab,xyz(left.points[i]),xyz(right.points[j]))
  while(i+1<left.ts.length||j+1<right.ts.length){
    const a=xyz(left.points[i]), b=xyz(right.points[j])
    const next=(left.ts[i+1]??Infinity)<(right.ts[j+1]??Infinity)?left.points[++i]:right.points[++j]
    layers.road.triangle(a,b,xyz(next))
  }
  if(end===axis.length&&!edge.cut) wall(layers.slab,xyz(left.points[i]),xyz(right.points[j]))
  if(!road.paint)paint(edge,layers.line,layers.centerLine)
}

export function buildRoads(data,mats,network){
  const group=new T.Group()
  const curb={...defaultCurb,...(network?.curb??data.curb)}
  if(!(curb.length>=.05 && curb.transition>0)) throw Error("Invalid curb dimensions")
  const {edges,junctions}=graph(data,curb,network?.connections,network?.boundaries)
  const layers=Object.fromEntries(['road','walk','concrete','line','centerLine','slab','joint',...(mats.grass?['grass']:[])].map(k=>[k,new Layer()]))
  group.userData.boundaryIssues=network?.boundaries?.issues??[]
  group.userData.missingCenters=edges.filter(e=>e.road.centerLine&&!e.hasCenter).map(e=>e.road.id)
  group.userData.centers=edges.filter(e=>e.road.centerLine&&e.lane).map(e=>({
    id:e.road.id,straight:e.lane.fit.straight,
    start:e.center(e.start).offset(e.road.centerOffset??0),end:e.center(e.end).offset(e.road.centerOffset??0),
  }))
  // Audit each side independently, including seams in dashed gaps.
  group.userData.paintSeams=[]
  for(const arms of junctions){
    const ends=[]
    for(const a of arms){
      const at=a.join?.at??(a.dir===1?a.edge?.startPaint:a.edge?.endPaint)
      if(at)ends.push({id:a.road.id,t:a.t,at:at(0).offset(0),inside:at(.01).offset(0),
        end:at(1).offset(0),expected:joinFrame(a).p})
    }
    if(ends.length)group.userData.paintSeams.push(ends)
  }
  const context={...layers,curb,segment:12,compact:data.secondary}
  const surveyed=surveyedSurface(data,edges,context)
  if(surveyed)Object.defineProperty(group.userData,'frontage',{value:data.fgd})
  group.userData.generator='src/generators/roads.js'
  group.userData.surfaceMode=surveyed?'surveyed':'legacy'
  group.userData.pendingEdits=data.fgd?.pending??[]
  for(const edge of edges){
    if(surveyed){
      if(!edge.road.paint)paint(edge,layers.line,layers.centerLine)
      continue
    }
    context.curb=edge.curb
    pavement(context,edge)
  }
  context.curb=curb
  for(const arms of junctions){
    if(!surveyed)intersection(context,arms)
    else for(const arm of arms)if(arm.join)paintConnection(layers.centerLine,arm)
  }
  for(const [k,layer] of Object.entries(layers))
    if(layer.positions.length) group.add(k==='centerLine'?layer.mesh('center-line',mats.line):layer.mesh(k,mats[k]))
  if(surveyed)for(const o of group.children)if(['walk','road','concrete','joint','slab'].includes(o.name))
    o.userData.generator='src/generators/surveyed-surface.js'
  return group
}
