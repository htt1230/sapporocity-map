import { boundaries, fitVerge, trace } from './src/generators/fgd.js'
import { approach, profile, ease, stripes as dashIntervals } from './alignment.js'
import * as T from './three.module.min.js'
import { clamp, mix } from './surface.js'
import { addMedian } from './median.js'

export function projectNorth(corridor, [px, py]) {
  const [ox, oy] = corridor.originPixel
  const east = (px - ox) * corridor.metresPerPixel
  const north = (oy - py) * corridor.metresPerPixel
  // Same local grid as junction.json, with -Z along the north approach.
  const angle = T.MathUtils.degToRad(corridor.bearing)
  return [east * Math.cos(angle) - north * Math.sin(angle),
    -east * Math.sin(angle) - north * Math.cos(angle)]
}

// One transverse survey for the far verge of a T junction and both arms.
// Work in the junction frame until the approach has reached its own axis.
// Never extrapolate across turns or use it over an edited approach.
export function throughVerge(data) {
  const corridor=data.northExtension
  if(!data.arterialBoundaries||!data.frontages||!data.eastArterial||!data.westArterial)return
  for(const id of ['barato-fukui-east','barato-fukui-west']){
    const e=data.roadChanges?.[id]
    if(e&&(e.width||e.points||e.left!=null||e.right!=null))return
  }
  const query=boundaries(data.arterialBoundaries)
  const {medianZ,farBack,cuts}=corridor.arterialJoin
  const lo=Math.floor(cuts[0][0])-68,hi=Math.ceil(cuts[1][0])+68
  const rows=[]
  let last
  for(let x=lo;x<=hi;x++){
    const h=query({p:[x,medianZ],tangent:[1,0]},-1,medianZ-farBack,5)
    if(!h||h.inner===h.outer||Math.min(h.inner.parallel,h.outer.parallel)<.98)continue
    const pair=[medianZ-h.inner.d,medianZ-h.outer.d]
    if(Math.abs(pair[1]-farBack)>1.5||h.outer.d-h.inner.d<.5)continue
    if(last!==undefined){
      const n=x-last
      if(n>10||pair.some((v,i)=>Math.abs(v-rows[last-lo][i])>.12*n))return
      for(let k=1;k<n;k++)rows[last+k-lo]=pair.map((v,i)=>mix(rows[last-lo][i],v,k/n))
    }
    rows[x-lo]=pair
    last=x
  }
  if(!rows[0]||last!==hi)return
  return (inner,outer,t=1)=>[inner,outer].map(([x,z],i)=>{
    const n=Math.floor(x)
    if(n<lo||n>=hi)return [x,z]
    const measured=mix(rows[n-lo][i],rows[n+1-lo][i],x-n)
    return [x,mix(z,measured,t)]
  })
}

export function northAlignment(data) {
  const corridor = data.northExtension
  const arm = data.arms[0]
  const project = (p) => projectNorth(corridor, p)
  const last = corridor.sections.at(-1)
  const end = -project([(last[1] + last[2]) / 2, last[0]])[1]
  const origin = (arm.edges[0] + arm.edges[1]) / 2
  const half = (arm.edges[1] - arm.edges[0]) / 2
  const target=project([(last[1]+last[2])/2,last[0]])[0]
  const raw=data.vectors.north.filter(p=>-p[1]<end)
  const axis = approach([...raw,[target,-end]],[origin,-arm.end],[0,-1],{tolerance:0.85,registrationTolerance:1.25})
  const edit=data.roadChanges?.himawari??{}
  const widths = profile([half,half,arm.edges[0]-arm.back[0],arm.back[1]-arm.edges[1]],corridor.widths)
  // This arm's fixed junctions and pole records are indexed by local northing.
  // Invert the monotone northing rather than treating raw vertices as stations.
  function station(d) {
    let s=d-arm.end
    for(let i=0;i<3;i++) s+=axis.point(s)[1]+d
    return s
  }
  function center(d) {
    return mix(axis.point(station(d))[0],target,ease((d-end+65)/65))
  }
  function originalSection(d) {
    const x = center(d)
    const [left,right,west,east]=widths(station(d))
    const w=ease((d-arm.end)/18)*ease((end-d)/18)
    const delta=((edit.width??(left+right))-left-right)*w/2
    return [x-left-delta,x+right+delta,x-left-delta-mix(west,edit.left??west,w),x+right+delta+mix(east,edit.right??east,w)]
  }
  const fitted=fitVerge(d=>{
    const x=center(d)
    return {frame:{p:[x,-d],tangent:[0,-1],offset:u=>[x+u,-d]},
      points:originalSection(d).map(u=>[u,-d])}
  },arm.end,end,edit.width||edit.points||edit.left!=null||edit.right!=null?null:data.boundaries)
  // The primary district ends before the alignment does. Use both traces
  // from adjoining surveys before creating the carriageway and paint.
  const neighbors=data.frontages?.filter(f=>!f.primary)
  const adjacent=!(edit.width||edit.points||edit.left!=null||edit.right!=null)
    &&surveyProfile(neighbors,s=>fitted(s+arm.end),end-arm.end,10,true)
  const section=d=>{
    const p=fitted(d).points
    const s=d-arm.end
    if(!adjacent||s<=0||d>=end)return p.map(q=>q[0])
    const adjusted=adjacent(s,p)
    const weight=ease(Math.min(1,(end-d)/12))
    return p.map(([x],i)=>mix(x,adjusted[i][0],weight))
  }
  return { center, section, end, axis }
}

import {crownWeight,surveyProfile} from './src/generators/frontage.js'
export function addNorthExtension(group, data, mats, Layer, sidewalk, wall) {
  const corridor = data.northExtension
  const arm = data.arms[0]
  const edit=data.roadChanges?.himawari??{}
  const k={...data.curb,width:edit.curbWidth??data.curb.width,height:edit.curbHeight??data.curb.height}
  const project = (p) => projectNorth(corridor, p)
  const { center, section:original, end } = northAlignment(data)
  // Retain the surveyed crown and approach outside the branch connections.
  // Both the main road rows and the side-street return use the same seam.
  const seams=[]
  function section(d){
    const row=original(d)
    for(const side of [0,1]){
      const bank=seams.filter(s=>s.side===side)
      if(!bank.length||d<=arm.end||d>bank.at(-1).to+24) continue
      const {from,to,fromPath:a,toPath:b}=bank.find(s=>s.to>=d)??bank.at(-1)
      if(d>=from&&d<=to){
        // Put the internal triangulation seam inside the carriageway.
        // The outer contour still consists solely of the two measured returns.
        const t=(d-from)/(to-from)
        row[side]=mix(a.inner(0)[0],b.inner(0)[0],t)+(side?-1:1)*k.width*4*t*(1-t)
        row[side+2]=mix(a.outer(0)[0],b.outer(0)[0],(d-from)/(to-from))
        continue
      }
      const hit=data.boundaries({p:[center(d),-d],tangent:[0,-1]},side?1:-1,Math.abs(row[side+2]-center(d)))
      if(!hit||hit.inner===hit.outer) continue
      const w=1-T.MathUtils.smoothstep(d-bank.at(-1).to,12,24)
      row[side]=mix(row[side],center(d)+(side?1:-1)*hit.inner.d,w)
      row[side+2]=mix(row[side+2],center(d)+(side?1:-1)*hit.outer.d,w)
    }
    return row
  }
  const branches = corridor.branches.map(([side, south, north, cutSouth, cutNorth],index) => {
    const station = (y) => {
      const distance = (corridor.originPixel[1] - y) * corridor.metresPerPixel
      const angle = T.MathUtils.degToRad(corridor.bearing)
      return (distance + section(distance)[side] * Math.sin(angle)) / Math.cos(angle)
    }
    const branch={side,from:station(south),to:station(north),cutSouth:project(cutSouth),cutNorth:project(cutNorth)}
    const cut=data.connections?.branches.get(index)
    if(cut?.surveyed){
      const sides=side?cut.surveyed:cut.surveyed.slice().reverse()
      for(const [i,key] of ['from','to'].entries()){
        const end=sides[i]
        branch[i?'cutNorth':'cutSouth']=end.inner
        const direction=i?1:-1
        for(let j=0;j<=12;j++){
          const d=branch[key]+direction*j
          const h=data.boundaries({p:[center(d),-d],tangent:[0,-1]},side?1:-1,Math.abs(section(d)[side+2]-center(d)))
          const inner=trace(h?.inner,end.hit.inner),outer=trace(h?.outer,end.hit.outer)
          if(!inner||!outer||Math.abs(inner(.02)[0]-inner(0)[0])>.01) continue
          branch[key]=d
          branch[key+'Path']={inner,outer}
          break
        }
      }
    }
    return branch
  })
  for(const b of branches) if(b.fromPath&&b.toPath) seams.push(b)
  const makeLayers = () => Object.fromEntries(
    ['road', 'walk', 'concrete', 'slab', 'line', 'center-line', 'joint'].map((name) => [name, new Layer()]),
  )
  function flush(layers) {
    for (const [name, layer] of Object.entries(layers)) {
      if (!layer.positions.length) continue
      const mesh = layer.mesh(name, mats[name==='center-line'?'line':name])
      mesh.name = 'north-' + name
      mesh.userData.generator='north-extension.js'
      group.add(mesh)
    }
  }
  const grade=crownWeight(data.frontages,{frame(s){
    const d=arm.end+s, x=center(d)
    return {p:[x,-d],offset:u=>[x+u,-d]}
  }},Math.max(...arm.edges.map(Math.abs)),end-arm.end)
  function height(x, d, edges = section(d)) {
    const inset = Math.max(0, Math.min(x - edges[0], edges[1] - x))
    return (data.slope * inset + 0.018 * Math.min(1, inset / 1.2)) * clamp((end - d) / 9) * grade(d-arm.end)
  }
  function roadRow(d) {
    const edges = section(d)
    const reach = (edges[1] - edges[0]) / 2
    return [0, 0.06, 0.28, 0.63, 1.2, reach, 2*reach-1.2, 2*reach-0.63, 2*reach-0.28, 2*reach-0.06, 2*reach]
      .map((offset) => [edges[0]+offset, height(edges[0]+offset, d, edges), -d])
  }
  const samples = [arm.end, end, end - 9, ...branches.flatMap(({ from, to }) => [from, to])]
  for (let d = arm.end + 2; d < end; d += 2) samples.push(d)
  const stations = [...new Set(samples)].sort((a, b) => a - b)
  const roadCenter=d=>{
    const [left,right]=original(d)
    return (left+right)/2
  }
  const chainage = [0]
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i-1], b = stations[i]
    chainage.push(chainage.at(-1) + Math.hypot(b - a, roadCenter(b) - roadCenter(a)))
  }
  const { dash, gap, firstSolid, lastSolid } = corridor.marking
  const limit = chainage.at(-1) - 5.6
  const count = Math.round((limit - lastSolid - firstSolid - gap) / (dash + gap))
  const solidStart = firstSolid + count * (dash + gap) + gap
  const stripes = [[0, firstSolid], [solidStart, limit]]
  stripes.push(...dashIntervals(firstSolid + gap, solidStart, dash, gap, firstSolid + gap))

  for (let start = 0; start < stations.length-1; start += 10) {
    const layers = makeLayers()
    for (let j = start; j < Math.min(start+10, stations.length-1); j++) {
      const from = stations[j], to = stations[j+1]
      const a = roadRow(from), b = roadRow(to)
      for (let i = 1; i < a.length; i++) {
        const rim = Math.min(i, a.length-i)
        layers.road.quad(a[i-1], a[i], b[i], b[i-1], rim < 3 ? 0.8 : 1)
      }
      // Clip a single continuous marking schedule to each pavement segment.
      // Follow both faces of the crown, including the transition to the old line.
      const offset = (d) => (arm.center - roadCenter(arm.end)) * (1 - T.MathUtils.smoothstep(d, arm.end, 45))
      const paintPoint = (s, lateral) => {
        const t = (s - chainage[j]) / (chainage[j+1] - chainage[j])
        const d = mix(from, to, t)
        const x = mix(roadCenter(from) + offset(from), roadCenter(to) + offset(to), t) + lateral
        const crown = mix(a[5][1], b[5][1], t)
        const slope = data.slope * clamp((end - d) / 9) * grade(d-arm.end)
        return [x, crown - Math.abs(x - mix(a[5][0], b[5][0], t)) * slope + 0.001, -d]
      }
      if(!edit.paint)for (const [begin, finish] of stripes) {
        const lo = Math.max(begin, chainage[j]), hi = Math.min(finish, chainage[j+1])
        if (hi <= lo) continue
        for (const edge of [-1, 1]) {
          const w = edge * data.markings.centerWidth / 2
          layers['center-line'].quad(paintPoint(lo, 0), paintPoint(lo, w), paintPoint(hi, w), paintPoint(hi, 0))
        }
      }
    }
    flush(layers)
  }
  for (const side of [0,1]) {
    const openings = branches.filter((branch) => branch.side === side)
    let start = arm.end
    for (const stop of [...openings.map(b => b.from), end]) {
      const opening = openings.find(b => b.from === stop)
      let layers = makeLayers()
      let chunkStart = start
      for (const [a,b] of stations.slice(1).map((d,j) => [stations[j],d]).filter(([a,b]) => a >= start && b <= stop)) {
        if (a - chunkStart > 35) {
          flush(layers)
          layers = makeLayers()
          chunkStart = a
        }
        const near = section(a), far = section(b)
        sidewalk((t) => {
          const d = mix(a,b,t)
          const row = near.map((x, i) => mix(x, far[i], t))
          const distance = Math.min(...openings.flatMap(({from,to}) => [Math.abs(d-from), Math.abs(d-to)]), Math.abs(end-d))
          let amount = clamp(1-distance / k.transition)
          let low = k.low
          for (const [bank, begin, finish] of corridor.driveways) {
            if (bank !== side) continue
            const drop = clamp(1 - Math.max(0, begin - d, d - finish) / k.transition)
            if (drop > amount) {
              amount = drop
              low = Math.min(0.05, k.low + 0.02)
            }
          }
          return { inner: [row[side],-d], outer: [row[side+2],-d], amount, low }
        }, layers, k, side, null, [], a, { simple: true, endCap: false, endRamp: true, tangent:()=>[0,-1] })
      }
      flush(layers)
      start = opening?.to ?? end
    }
  }

  function fill(layer, outline, y = 0) {
    const contour = outline.map(([x,z]) => new T.Vector2(x,z))
    for (const face of T.ShapeUtils.triangulateShape(contour, [])) {
      layer.triangle(...face.map((i) => [outline[i][0],y,outline[i][1]]))
    }
  }
  function paint(outline, followRoad = false) {
    const points = outline.map(project)
    if (!followRoad) return fill(layers.line, points, 0.001)
    const [a,b,c,d] = points.map(([x,z]) => [x, height(x,-z) + 0.002, z])
    layers.line.quad(a,b,c,d)
  }
  for (const [index,{side,from,to,cutSouth,cutNorth}] of branches.entries()) {
    const layers = makeLayers()
    const mouth = stations.filter(d => d >= from && d <= to).map(d => [section(d)[side],-d])
    function corner(a, b, sign) {
      const path=branches[index][sign>0?'fromPath':'toPath']
      if(path){
        const {inner,outer}=path,outline=[]
        const axis=data.connections.branches.get(index).axis
        const tangent=t=>t===0?[0,sign]:t===1?axis.frame(axis.length).tangent.map(x=>-x):null
        sidewalk(t=>({inner:inner(clamp(t)),outer:outer(clamp(t)),amount:1,low:k.low}),
          layers,k,side,null,[],0,{simple:true,spacing:.14,outline,endCap:false,tangent,knots:[...inner.knots,...outer.knots]})
        return outline.slice(1)
      }
      const back = section(-a[1])[side+2]
      const tip = [mix(a[0], b[0], 0.48), b[1]]
      const outline = []
      sidewalk((t) => {
        const inner = [mix(a[0], tip[0], t*t), mix(a[1], tip[1], t*(2-t))]
        const outer = [mix(back, tip[0], t), mix(a[1], tip[1] + sign*0.55, t)]
        return { inner, outer, amount: 1, low: k.low }
      }, layers, k, side, null, [], 0, { simple: true, outline, endRamp: true })
      return [...outline.slice(1), b]
    }
    const south = corner(mouth[0],cutSouth,1)
    const north = corner(mouth.at(-1),cutNorth,-1)
    const outer = [...north, ...south.reverse()]
    fill(layers.road, [...mouth,...outer])
    // Stop bars on the two incoming side streets at the staggered crossroads.
    if (!data.roadChanges?.['himawari:branch:'+index]?.paint&&from>165&&from<180) {
      const x = section((from + to) / 2)[side] + (side ? 1 : -1) * 5.4
      const z = (cutNorth[1] + cutSouth[1]) / 2
      const edge = side ? cutSouth[1] - 0.2 : cutNorth[1] + 0.2
      layers.line.quad([x,0.001,z], [x+0.45,0.001,z], [x+0.45,0.001,edge], [x,0.001,edge])
    }
    let prev = mouth.at(-1)
    for (const p of [...outer,mouth[0]]) {
      if (!(prev === north.at(-1) && p === south[0] && data.connections?.branches.has(index)))
        wall(layers.slab, [prev[0],0,prev[1]], [p[0],0,p[1]])
      prev = p
    }
    flush(layers)
  }

  const layers = makeLayers()
  // Turn from the north approach into the two independently surveyed arms.
  // Sample the roadway from the actual curb vertices to share the inside edge.
  const outline = corridor.terminalOutline.map(project)
  const tie=corridor.arterialJoin
  function terminalCorner(side) {
    const start = [section(end)[side], -end]
    const startBack = [section(end)[side+2], -end]
    const tip = outline[side ? 7 : 2]
    const cut = outline[side ? 6 : 3]
    const cutBack = project(tie.nearBack[side])
    const tipBack = project(side ? [389,150] : [325,144])
    const edge = []
    const lerp = (a,b,t) => a.map((x,i) => mix(x,b[i],t))
    const control = [start[0], tip[1]]
    sidewalk((t) => {
      const inner = lerp(lerp(start,control,t),lerp(control,tip,t),t)
      return { inner, outer: lerp(startBack,tipBack,t), amount: 1, low: k.low }
    }, layers, k, side, null, [], 0, { simple: true, outline: edge, endRamp: true, endCap: false })
    const exit=[]
    const approachPoint=(p,q,t)=>[mix(p[0],q[0],t),mix(p[1],q[1],ease(t))]
    sidewalk((t) => ({
      inner: approachPoint(tip,cut,t), outer: approachPoint(tipBack,cutBack,t),
      amount: clamp(1 - t * Math.hypot(cut[0]-tip[0], cut[1]-tip[1]) / k.transition), low: k.low,
    }), layers, k, side, null, [], 0, { simple: true, outline: exit, spacing: 0.4, endCap: side === 0 ? !data.westArterial : !data.eastArterial })
    return edge.concat(exit.slice(1))
  }
  const farEdge=[]
  const through=throughVerge(data)
  // Across the T junction the far sidewalk and both median noses follow the arterial.
  sidewalk(t => {
    const x=mix(outline[4][0],outline[5][0],t)
    const inner=[x,mix(outline[4][1],outline[5][1],ease(t))],outer=[x,tie.farBack]
    const pair=through?.(inner,outer)
    return {inner:pair?.[0]??inner,outer:pair?.[1]??outer,
    amount: clamp(1 - (Math.min(Math.abs(t-0.30),Math.abs(t-0.72))*47 - 2) / k.transition),
    low: k.low,
    }
  }, layers, k, 0, null, [], 0, { simple: true, outline: farEdge, spacing: 0.3, endCap: !data.eastArterial })
  const leftExit=terminalCorner(0), rightExit=terminalCorner(1).reverse()
  const terminal=[...leftExit,...farEdge,...rightExit]
  fill(layers.road,terminal)
  const {medianZ,halfWidth}=tie
  for (const [cut, nose, stop] of tie.cuts) {
    const sign = Math.sign(cut)
    const frame = s => ({p:[cut + sign*s, medianZ], tangent:[sign,0]})
    addMedian(layers, k, frame, () => halfWidth, -Math.abs(cut-nose), 0, {endNose:false})
    for (const z of tie.lines) {
      const finish = (z < medianZ) === (sign < 0) ? stop : nose
      layers.line.quad([cut,0.001,z], [finish,0.001,z], [finish,0.001,z+tie.lineWidth], [cut,0.001,z+tie.lineWidth])
    }
  }
  for (let i=1;i<terminal.length;i++) {
    const a = terminal[i-1], b = terminal[i]
    if (data.eastArterial && a === farEdge.at(-1) && b === rightExit[0]) continue
    if (data.westArterial && a === leftExit.at(-1) && b === farEdge[0]) continue
    wall(layers.slab, [a[0],0,a[1]], [b[0],0,b[1]])
  }
  if(!edit.paint)for (const [a,b,c,d] of corridor.terminalCrossings) {
    const blend = (a,b,t) => a.map((v,i) => mix(v,b[i],t))
    const bars = a[0] === 343 ? 12 : 18
    for (let i=0;i<bars;i++) {
      const from = i / bars, to = (i+0.54) / bars
      const band = a[0] === 343
        ? [blend(a,b,from),blend(a,b,to),blend(d,c,to),blend(d,c,from)]
        : [blend(a,d,from),blend(b,c,from),blend(b,c,to),blend(a,d,to)]
      paint(band, a[0] === 343)
    }
  }
  if(!edit.paint)for (const line of corridor.terminalStopLines) {
    if (line[0][1] < 149) {
      paint(line)
      continue
    }
    // End the stop bar on the crown, following the same crossfall as the lane.
    const station = -project(line[1])[1]
    const left = section(station)[0] + 0.38
    const right = center(station) - data.markings.centerWidth / 2
    const stopPoint = (x, side) => {
      const d = station + side * data.markings.stopWidth / 2
      return [x, height(x, d) + 0.001, -d]
    }
    for (const x of [left, left + 0.82]) {
      const other = x === left ? left + 0.82 : right
      layers.line.quad(stopPoint(x,-1), stopPoint(other,-1), stopPoint(other,1), stopPoint(x,1))
    }
  }
  flush(layers)
}
