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

function paint({road,axis,crossings,stops,startPaint,endPaint},layer){
  const L=axis.length, j=road.junction, half=road.width/2
  function rect(a,b,u,v){
    const low=Math.max(-half,u), high=Math.min(half,v)
    if(low>=high || a>=L || b<=0 || b<=a) return
    const left=a<=0 && startPaint ? startPaint : axis.frame(Math.max(0,a))
    const right=b>=L && endPaint ? endPaint : axis.frame(Math.min(b,L))
    const pos=(f,d)=>xyz(f.offset(d),.002)
    layer.quad(pos(left,low),pos(left,high),pos(right,high),pos(right,low))
  }
  for(const {s,depth,count,offset} of crossings){
    for(let i=0;i<count;i++){
      const x=offset+(i-(count-1)/2)*.9
      rect(s-depth/2,s+depth/2,x-.225,x+.225)
    }
  }
  if(j){
    const [d,w]=j.stop,s=j.start?d:L-d
    rect(s-.225,s+.225,j.start ? .075 : -w,j.start?w:-.075)
  }
  for(const r of stops){
    const p=local(r.points[0]),s=axis.nearest(p)
    if(s<.25 || s>L-.25 || dist(p,axis.point(s))>2 || !r.direction) continue
    if(r.direction>0) rect(s-.225,s+.225,-half+.2,-.1)
    else rect(s-.225,s+.225,.1,half-.2)
  }
  if(road.centerLine){
    const skip=crossings.map(c=>[c.s-c.depth/2,c.s+c.depth/2]).sort((a,b)=>a[0]-b[0])
    let a=0,b=L
    if(j){
      const end=j.cross[0]+j.cross[1]/2
      const limit=Math.min(L,end+20)
      rect(j.start?end:L-limit,j.start?limit:L-end,-.075,.075)
      if(j.start) a=limit
      else b=L-limit
    }
    for(const [x,y] of stripes(a,b,5,5,road.phase??0,skip)) rect(x,y,-.075,.075)
  }
}

function ramp({road,crossings,curb},s,side){
  return curbRamp(curb,side===1?1:0,s,crossings,road.driveways??[])
}

function section(edge,s,side){
  const [half,left,right]=edge.profile(s), f=edge.axis.frame(s)
  const width=side<0?left:right
  return {inner:f.offset(side*half),outer:f.offset(side*(half+width)),...ramp(edge,s,side)}
}

function wall(layer,a,b) {
  layer.quad(a,b,[b[0],-.44,b[2]],[a[0],-.44,a[2]])
}

// Sample the same kerb profile used by the detailed junction. Retain the
// actual inner vertices for triangulation, including joints and chipped blocks.
function rim(layers,path,startCap,endCap,tangent){
  const first=path(0),last=path(1)
  const width=p=>dist(p.inner,p.outer)
  const outline=[]
  if(width(first) || width(last)){
    sidewalk(path,layers,layers.curb,layers.segment++,null,[],0,{
      startCap,endCap,outline,tangent,taper:true,
    })
  } else {
    const n=Math.max(8,Math.ceil(dist(first.inner,last.inner)/.32))
    for(let i=0;i<=n;i++){
      const p=path(i/n).inner
      if(i) wall(layers.slab,xyz(outline.at(-1)),xyz(p))
      outline.push(p)
    }
  }
  return outline
}

function graph({roads,regulations=[],openings=[]},curb,connections){
  const nodes=new Map(),edges=[]
  function addArm(key,arm){
    if(!nodes.has(key)) nodes.set(key,[])
    nodes.get(key).push(arm)
  }
  for(const road of roads){
    if(connections?.owned.has(road.id)||connections?.inherited.has(road.id)) continue
    const cut=connections?.cuts.get(road.id)
    const axis=cut?.axis??alignment(road.points.map(local),{tolerance:.36,blend:12})
    const edge={road,axis,curb,cut,profile:cut?.profile??profile([road.width/2,road.left,road.right],road.transitions),
      stops:regulations.filter(r=>r.type==='stop' && r.roadId===road.id && r.points?.length),
      crossings:markings(road,axis,regulations),start:0,end:axis.length}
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
        const cut=Math.min(size+3,edge.axis.length*(road.connector ? .86 : .42))
        const d=s+dir*cut
        edge[dir===1?'start':'end']=d
        arm.left=section(edge,d,-dir)
        arm.right=section(edge,d,dir)
        arm.t=edge.axis.frame(d).tangent.map(x=>x*dir)
        arm.at=d
      } else if(!arm.existing) {
        const center=add(arm.p,arm.t,size+.2)
        for(const side of [-1,1]){
          const label=side===1?'right':'left'
          const inner=add(center,normal(arm.t),side*road.width/2)
          arm[label]={inner,outer:add(inner,normal(arm.t),side*road[label]),amount:0,low:curb.low}
        }
      }
      arm.angle=Math.atan2(arm.t[1],arm.t[0])
    }
    // Use an identical transverse seam where the dashed centreline spans nodes.
    for(const a of arms){
      if(!a.edge || !a.road.centerLine) continue
      const b=arms.find(b=>(b.edge||b.existing) && b.road.centerLine && dot(a.t,b.t)<-.95)
      if(!b) continue
      const t=sub(a.t,b.t), p=a.edge.axis.point(a.s)
      const n=normal(t).map(v=>v*a.dir/Math.hypot(...t))
      a.edge[a.dir===1?'startPaint':'endPaint']={offset:d=>add(p,n,d)}
      if(b.existing) b.join={p,n:n.map(v=>-v*a.dir)}
    }
    junctions.push(arms.sort((a,b)=>a.angle-b.angle))
  }
  return {edges,junctions}
}

function corner(layers,a,b){
  const start=a.right, end=b.left, curb=layers.curb
  // A cubic with approach-aligned handles leaves the shared cut tangent intact.
  function curve(key,t){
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
  const tangent=t=>t===0?a.t.map(v=>-v):t===1?b.t:null
  return rim(layers,path,!a.edge&&!a.existing,!b.edge&&!b.existing,tangent)
}

function paintConnection(layer,{center,t,join,road,lineWidth}){
  const length=dist(join.p,center)
  const point=(s,side)=>{
    const d=side*lineWidth/2
    return xyz(mix2(add(join.p,join.n,d),add(center,normal(t),d),s/length),.002-.0014*s/length)
  }
  for(const [a,b] of stripes(0,length,5,5,road.phase??0)){
    const end=length-b<1?length:b
    layer.quad(point(a,-1),point(a,1),point(end,1),point(end,-1))
  }
}

function intersection(layers,arms){
  const outline=[]
  arms.forEach((a,i)=>{
    outline.push(a.left.inner)
    if(a.face) outline.push(...a.face)
    if(a.join) paintConnection(layers.line,a)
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
  const count=Math.ceil((end-start)/(road.left || road.right ? .4 : 1))
  const left=[],right=[]
  for(let i=0;i<=count;i++){
    const s=i===count ? end : start+(end-start)*i/count
    const l=section(edge,s,-1),r=section(edge,s,1)
    if(i) layers.road.quad(xyz(left.at(-1).inner),xyz(l.inner),xyz(r.inner),xyz(right.at(-1).inner))
    left.push(l)
    right.push(r)
    if((!i && !start)||(i===count && end===axis.length && !edge.cut)) wall(layers.slab,xyz(l.inner),xyz(r.inner))
  }
  for(const [side,rows] of [[-1,left],[1,right]]){
    const at=t=>start+(end-start)*t
    if(rows.some(p=>dist(p.inner,p.outer))){
      rim(layers,t=>section(edge,at(t),side),!start,end===axis.length&&!edge.cut,
        t=>axis.frame(at(t)).tangent)
    } else {
      for(let i=1;i<rows.length;i++) wall(layers.slab,xyz(rows[i-1].inner),xyz(rows[i].inner))
    }
  }
  paint(edge,layers.line)
}

export function buildRoads(data,mats,network){
  const group=new T.Group()
  const curb={...defaultCurb,...(network?.curb??data.curb)}
  if(!(curb.length>=.05 && curb.transition>0)) throw Error("Invalid curb dimensions")
  const {edges,junctions}=graph(data,curb,network?.connections)
  const layers=Object.fromEntries(['road','walk','concrete','line','slab','joint',...(mats.grass?['grass']:[])].map(k=>[k,new Layer()]))
  const context={...layers,curb,segment:12}
  for(const edge of edges) pavement(context,edge)
  for(const arms of junctions) intersection(context,arms)
  for(const [k,layer] of Object.entries(layers))
    if(layer.positions.length) group.add(layer.mesh(k,mats[k]))
  return group
}
