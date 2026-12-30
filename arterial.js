import {boundaries} from './src/generators/fgd.js'
import {surveyProfile} from './src/generators/frontage.js'
import {local as localPoint} from './src/geo.js'
import { fitVerge } from './src/generators/fgd.js'
import * as T from './three.module.min.js'
import { clamp, mix } from './surface.js'
import { projectNorth, throughVerge } from './north-extension.js'
import { addMedian } from './median.js'
import { approach, dist, ease, mix2 as blend, profile, stripes } from './alignment.js'

// Photo stations locate features only. The carriageway is fitted to the GSI
// route, not to the midpoints of successive photo measurements.
export function arterialLayout(data,west) {
  const id='barato-fukui-'+(west?'west':'east'),edit=data.roadChanges?.[id]??{}
  const survey=west ? data.westArterial : data.eastArterial
  const corridor=data.northExtension
  const [zoom,x0,y0]=survey.tileOrigin
  const scale=2**(corridor.tile[0]-zoom)
  const sign=west?-1:1
  const local=p=>projectNorth(corridor,p)
  const project=([x,y])=>local([(scale*x0-corridor.tile[1])*256+sign*x*scale,
    (scale*y0-corridor.tile[2])*256+y*scale])
  const outline=corridor.terminalOutline.map(local)
  const north=outline[west?4:5], south=outline[west?3:6]
  const tie=corridor.arterialJoin
  const join=[north,south,[north[0],tie.farBack],local(tie.nearBack[west?0:1])]
  const origin=[tie.cuts[west?0:1][0],tie.medianZ]
  const axis=approach(west?data.vectors.west:data.vectors.east,origin,[sign,0],
    {tolerance:1.1,blend:42,joinLength:65,registrationTolerance:4.3})
  const rows=survey.sections
  function photo(x) {
    const i=rows.findIndex(r=>r[0]>=x)
    if(i===0) return project([x,(rows[0][1]+rows[0][2])/2])
    const a=rows[(i<0?rows.length-1:i)-1],b=rows[i<0?rows.length-1:i]
    return project([x,mix(a[1]+a[2],b[1]+b[2],(x-a[0])/(b[0]-a[0]))/2])
  }
  const at=x=>x===rows[0][0]?0:axis.nearest(photo(x))
  const length=edit.points?axis.length:at(rows.at(-1)[0])
  const [base,tapers]=survey.widths
  const changes=[...tapers]
  if(survey.endTaper) {
    const [a,b,widths]=survey.endTaper
    changes.push([length-a,length-b,widths])
  }
  const originalWidth=profile(base,changes)
  const width=s=>{
    const [l,r,a,b,m]=originalWidth(s)
    const w=ease(s/32)
    const delta=((edit.width??(l+r))-l-r)/2*w
    return [l+delta,r+delta,mix(a,(west?edit.right:edit.left)??a,w),mix(b,(west?edit.left:edit.right)??b,w),m]
  }
  function originalEdges(s) {
    const [l,r,a,b]=width(s)
    const frame=axis.frame(s)
    return [-l,r,-l-a,r+b].map((d,i)=>{
      const target=frame.offset(sign*d)
      if(s>=65) return target
      // Hermite residual for a skew cut. Match both position and tangent,
      // without continuing the skew into an ordinary constant-width section.
      const p=join[i]
      const weight=1-ease(s/65)
      return [target[0]+weight*(p[0]-origin[0]),
        target[1]+weight*(p[1]-origin[1]-d)]
    })
  }
  const fitted=fitVerge(s=>({frame:axis.frame(s),points:originalEdges(s)}),65,length,edit.width||edit.points||edit.left!=null||edit.right!=null?null:data.boundaries,sign)
  // Outside owned faces, compare the paired RdEdg and RdCompt on the
  // same axis. Exclude opening returns and explicitly edited alignments.
  let frontages=data.frontages
  if(data.arterialBoundaries&&frontages){
    const query=boundaries(data.arterialBoundaries)
    frontages=[...frontages,{query:(frame,side,outer,walk)=>{
      const hit=query(frame,side,outer,walk)
      if(!hit||hit.inner===hit.outer)return
      const w=hit.outer.d-hit.inner.d
      if(w<.5||w>6||Math.abs(hit.outer.d-outer)>2.4)return
      return hit
    }}]
  }
  const profileAt=!(edit.width||edit.points||edit.left!=null||edit.right!=null)&&
    surveyProfile(frontages,s=>({frame:axis.frame(s+65),points:fitted(s+65).points}),length-65,0)
  // Carry the surveyed position AND tangent back through the approach.
  // Starting a second taper at the end of the Hermite join creates a kink.
  const shift=s=>{
    const p=fitted(s).points
    const reference=originalEdges(s)
    return profileAt?.(s-65,p).map((q,i)=>q.map((x,j)=>x-reference[i][j]))
  }
  const start=shift(65),next=shift(66)
  const through=throughVerge(data)
  const edges=s=>{
    const p=fitted(s).points
    if(!profileAt)return p
    if(s>=65)return profileAt(s-65,p)
    const u=clamp(s/65)
    const out=p.map((q,i)=>q.map((x,j)=>{
      const a=start[i][j],b=next[i][j]
      return x+a*u*u*(3-2*u)+(b-a)*65*u*u*(u-1)
    }))
    if(through){
      const [inner,outer]=through(out[0],out[2],ease((65-s)/10))
      out[0]=inner
      out[2]=outer
    }
    return out
  }
  const intervals=xs=>xs.map(pair=>pair.map(at))
  const medians=intervals(survey.medians), gaps=intervals(survey.lineGaps)
  const missing=intervals(survey.walkGaps??[])
  const branches=survey.branches.map(({side,opening,cut},index)=>{
    let [a,b]=opening.map(at)
    const initial=(a+b)/2
    const route=data.vectors.branches[west?'west':'east']
    const outward=(side?1:-1)*sign
    const [dx,dz]=axis.frame(initial).tangent
    const candidates=route.filter(([p,q])=>dist(p,axis.point(initial))<12 &&
      outward*(dx*(q[1]-p[1])-dz*(q[0]-p[0]))>0.65*dist(p,q))
    const branch=candidates.length===1?candidates[0]:null
    if(branch) {
      const shift=axis.nearest(branch[0])-initial
      a=Math.max(0,a+shift)
      b=Math.min(length,b+shift)
    }
    const mid=(a+b)/2
    const old=photo((opening[0]+opening[1])/2)
    const p=axis.point(mid)
    const measured=cut.map(project)
    const center=blend(...measured,0.5)
    const edge=edges(mid)[side]
    const delta=center.map((x,i)=>x-old[i]+p[i]-edge[i])
    const reach=Math.hypot(...delta)
    let tips=measured.map(v=>v.map((x,i)=>x-center[i]+edge[i]+delta[i]*Math.min(1,11/reach)))
    const [tx,tz]=axis.frame(mid).tangent
    const along=p=>(p[0]-edge[0])*tx+(p[1]-edge[1])*tz
    const depth=p=>outward*((p[1]-edge[1])*tx-(p[0]-edge[0])*tz)
    tips.sort((p,q)=>along(p)-along(q))
    // A map-axis cut can run down the branch instead of across it on
    // steep bends. Never triangulate that cut through the through lanes.
    if(branch) {
      const [from,to]=branch
      const [ux,uz]=to.map((v,i)=>(v-from[i])/dist(from,to))
      const half=Math.min(dist(...measured)/2,(b-a)*0.4)
      const run=dist(edge,p)/Math.abs(tx*uz-tz*ux)+10
      tips=[-half,half].map(u=>[p[0]+ux*run-uz*u,p[1]+uz*run+ux*u]).sort((p,q)=>along(p)-along(q))
    } else if(tips.some(p=>depth(p)<2) || along(tips[1])-along(tips[0])<2) {
      const half=Math.min(dist(...measured)/2,(b-a)*0.4)
      tips=[-half,half].map(u=>[edge[0]-outward*10*tz+tx*u,edge[1]+outward*10*tx+tz*u])
    }
    const correction=data.roadChanges?.[id+':branch:'+index]
    if(correction){
      const base=blend(...tips,.5),dest=correction.points?localPoint(correction.points.at(-1)):base
      const scale=correction.width?correction.width/dist(...tips):1
      tips=tips.map(t=>t.map((x,i)=>dest[i]+(x-base[i])*scale))
    }
    return {side,a,b,tips,branch,correction}
  })
  return {axis,length,edges,width,profileAt,sign,branches,missing,gaps,medians,project,survey,tie,join,edit}
}

function buildArterial(group,layout,mats,curb,Layer,sidewalk,wall) {
  const {axis,length,edges,width,sign,branches,missing,gaps,medians,project,survey,tie}=layout
  const {edit}=layout
  curb={...curb,width:edit.curbWidth??curb.width,height:edit.curbHeight??curb.height}
  const onGround=([x,z],h=0)=>[x,h,z]
  function polygon(layer,points,h=0) {
    const vertices=points.map(p=>new T.Vector2(...p))
    for(const face of T.ShapeUtils.triangulateShape(vertices,[]))
      layer.triangle(...face.map(i=>onGround(points[i],h)))
  }
  const layers={}
  function flush() {
    for(const name of ['road','line','walk','concrete','slab','joint']) {
      if(layers[name]?.positions.length) {
        const mesh=layers[name].mesh(name,mats[name])
        mesh.name='arterial-'+name
        mesh.userData.generator='arterial.js'
        group.add(mesh)
      }
      layers[name]=new Layer()
    }
  }
  flush()
  const cuts=[0,length,...branches.flatMap(b=>[b.a,b.b]),...missing.flat(),...medians.flat(),...gaps.flat()]
  // Bound the change in orientation on bends without oversampling straights.
  for(let s=0;s<length;) {
    const turn=dist(axis.frame(s).tangent,axis.frame(s+2).tangent)
    s+=turn>0.012?0.5:turn>0.006?1:2
    if(s<length) cuts.push(s)
  }
  const stations=[...new Set(cuts)].sort((a,b)=>a-b)
  const inside=(s,pairs)=>pairs.some(([a,b])=>s>=a && s<=b)
  const boundary=(s,side,delta)=>{
    // Inherit the exact paint edge at the junction, even on a skew cut.
    const mark=tie.lines[side<0?0:1]+tie.lineWidth/2-tie.medianZ
    const offset=mix(mark,side*width(s)[side<0?0:1]/2,ease(s/65))
    const [left,right]=edges(s)
    const mid=axis.frame(s).offset(sign*side*width(s)[4])
    // Reject isolated bays for lane placement. The actual kerb still
    // follows the survey, and a persistent taper follows the lane profile.
    const border=side<0?left:right
    const h=side<0?0:1
    const ordinary=[-18,-12,-6,0,6,12,18].map(delta=>{
      const t=Math.max(0,Math.min(length,s+delta))
      return dist(edges(t)[h],axis.frame(t).p)-width(t)[h]
    }).sort((a,b)=>a-b)[3]
    const corrected=axis.frame(s).offset(sign*side*(width(s)[h]+ordinary))
    const outlier=ease(clamp((dist(border,corrected)-.12)/.23))
    const observed=blend(blend(border,corrected,outlier),mid,.5)
    const target=axis.frame(s).offset(sign*offset)
    const p=blend(target,observed,ease(s/65))
    const q=axis.frame(s).offset(sign*(offset+delta))
    return [p[0]+q[0]-target[0],p[1]+q[1]-target[1]]
  }
  let chunk=0
  function finishChunk(to) {
    for(const [lo,hi] of medians)
      addMedian(layers,curb,axis.frame,s=>width(s)[4],lo,hi,{startNose:lo!==0,from:chunk,to})
    flush()
    chunk=to
  }
  for(let i=1;i<stations.length;i++) {
    const a=stations[i-1], b=stations[i], mid=(a+b)/2
    if(a-chunk>=80) finishChunk(a)
    const A=edges(a), B=edges(b)
    layers.road.quad(onGround(A[0]),onGround(B[0]),onGround(B[1]),onGround(A[1]))
    for(const side of [0,1]) {
      const mouths=branches.filter(item=>item.side===side)
      if(mouths.some(o=>mid>=o.a && mid<=o.b)) continue
      if(inside(mid,missing)) {
        wall(layers.slab,onGround(A[side]),onGround(B[side]))
        continue
      }
      const distance=s=>Math.min(...mouths.flatMap(o=>[Math.abs(o.a-s),Math.abs(o.b-s)]),
        ...missing.flat().map(end=>Math.abs(end-s)))
      sidewalk(t=>({
        inner:blend(A[side],B[side],t),outer:blend(A[side+2],B[side+2],t),
        amount:clamp(1-distance(mix(a,b,t))/curb.transition),low:curb.low,
      }),layers,curb,side,null,[],a,{
        sharedGrade:t=>{
          const s=mix(a,b,t)
          return (layout.profileAt?.shared(Math.max(0,s-65),side)??0)*ease(Math.min(1,s/12))
        },
        simple:true,endCap:b===length,endRamp:true,spacing:0.4,continuous:true,
        tangent:t=>{
          const s=mix(a,b,t), p=edges(s-0.01)[side], q=edges(s+0.01)[side]
          return [q[0]-p[0],q[1]-p[1]]
        }})
    }
    const halfLine=tie.lineWidth/2
    if(!edit.paint)for(const [lo,hi] of stripes(a,b,5,5,0,gaps)) {
      for(const side of [-1,1]) {
        const line=(s,n)=>onGround(boundary(s,side,n),0.001)
        layers.line.quad(line(lo,-halfLine),line(hi,-halfLine),line(hi,halfLine),line(lo,halfLine))
      }
    }
  }
  wall(layers.slab,...edges(length).slice(0,2).map(p=>onGround(p)))
  finishChunk(length)
  for(const {side,a,b,tips} of branches) {
    const mouth=stations.filter(s=>s>=a && s<=b).map(s=>edges(s)[side])
    const corners=[mouth[0],mouth.at(-1)].map((p,i)=>{
      const q=tips[i]
      const tangent=axis.frame(i?b:a).tangent
      const control=p.map((x,j)=>x+(i?-1:1)*tangent[j]*Math.min(4,(b-a)/3))
      return Array.from({length:16},(_,j)=>{
        const t=(j+1)/16
        return blend(blend(p,control,t),blend(control,q,t),t)
      })
    })
    const outside=[...corners[1],...corners[0].reverse()]
    polygon(layers.road,[...mouth,...outside])
    const rim=[mouth.at(-1),...outside,mouth[0]]
    rim.slice(1).forEach((p,i)=>wall(layers.slab,onGround(rim[i]),onGround(p)))
  }
  if(!edit.paint)for(const {quad,count,along} of survey.crossings) {
    const [a,b,c,d]=(along==='x'?quad:[quad[0],quad[3],quad[2],quad[1]]).map(project)
    const center=blend(blend(a,b,0.5),blend(c,d,0.5),0.5)
    const s=axis.nearest(center)
    const anchor=axis.point(s)
    const band=(t,far)=>{
      if(along==='x') {
        const branch=branches.filter(o=>o.side===(center[1]<anchor[1]?0:1))
          .sort((l,r)=>Math.abs(l.a+l.b-2*s)-Math.abs(r.a+r.b-2*s))[0]
        const mid=(branch.a+branch.b)/2
        const p=blend(branch.tips[0],branch.tips[1],t)
        return blend(edges(mid)[branch.side],p,far?0.52:0.18)
      }
      const row=edges(s+(far?1:-1)*dist(a,d)/2)
      return blend(row[0],row[1],t)
    }
    for(let i=0;i<count;i++) {
      const lo=i/count,hi=(i+0.58)/count
      polygon(layers.line,[band(lo,false),band(hi,false),band(hi,true),band(lo,true)],0.001)
    }
  }
  flush()
}

export function addEastArterial(group,data,mats,Layer,sidewalk,wall) {
  buildArterial(group,arterialLayout(data,false),mats,data.curb,Layer,sidewalk,wall)
}

export function addWestArterial(group,data,mats,Layer,sidewalk,wall) {
  buildArterial(group,arterialLayout(data,true),mats,data.curb,Layer,sidewalk,wall)
}
