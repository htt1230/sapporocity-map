import {authoredPaint} from './generators/marking-engine.js'
import {point} from '../surface.js'
import {armAxis} from '../model.js'
import {local,geo,distance} from './geo.js'
import {northAlignment,projectNorth} from '../north-extension.js'
import {arterialLayout} from '../arterial.js'
import {alignment} from '../alignment.js'
import {surface} from './generators/ground.js'

export const core='takuhoku-junction',north='himawari'
export const arterialId=side=>'barato-fukui-'+side
export const armId=i=>'legacy:arm:'+i
const middle=([a,b])=>a.map((x,i)=>(x+b[i])/2)
export function roadEdits(data,changes){
  data.roadChanges=changes
  for(const [i,arm] of data.arms.entries()){
    const edit=changes[armId(i)]
    if(!edit)continue
    const [l,r]=arm.edges,delta=((edit.width??r-l)-(r-l))/2
    arm.edges=[l-delta,r+delta]
    arm.back=[l-delta-(edit.left??l-arm.back[0]),r+delta+(edit.right??arm.back[1]-r)]
    if(edit.centerOffset!=null)arm.center=edit.centerOffset
    if(edit.points&&i)data.vectors.arms[i]=edit.points.slice(1).map(local)
    arm.edit=edit
  }
  const corridor=data.northExtension
  if(corridor&&changes[north]?.points)data.vectors.north=changes[north].points.map(local)
  for(const side of ['west','east']){
    const edit=changes[arterialId(side)]
    if(edit?.points)data.vectors[side]=edit.points.map(local)
  }
}

// Descriptors are sampled from the exact generator frames, never from a
// second centreline file. Keep cut endpoints for branch edits.
export function corridors(data){
  const roads=[],nodes=[],names=new Map()
  const add=(scope,id,points,width,left,right,extra={})=>{
    const edit=data.roadChanges?.[id]
    roads.push({scope,id,width,left,right,...extra,...edit,points:points.map(geo)})
  }
  const sample=(length,at,step=30)=>{
    const count=Math.max(1,Math.ceil(length/step))
    return Array.from({length:count+1},(_,i)=>at(length*i/count))
  }
  const node=(id,p,ids)=>nodes.push({id:'junction:'+id,p,ids})
  names.set(core,'拓北6・7条交差点と周辺')
  for(const [i,arm] of (data.connections?.sections?.arms??data.arms).entries()){
    const [l,r]=arm.edges,pts=[[0,0],point(i,arm.center,arm.end)]
    const port=data.connections?.arms.get(i)
    if(i||!data.northExtension){
      const axis=port?.axis??armAxis(data,i)
      const length=port?.length??data.extension.meters
      if(length>0)pts.push(...sample(length,s=>axis.frame(s).p).slice(1))
    }
    add(core,armId(i),pts,r-l,l-arm.back[0],arm.back[1]-r,{arm:i,centerOffset:arm.center,stop:arm.stop,cross:arm.cross})
  }
  node(core,[0,0],data.arms.map((_,i)=>armId(i)))
  if(!data.northExtension)return {roads,nodes,names}
  names.set(north,'ひまわり通・北側延伸')
  const {end,section,center}=northAlignment(data),start=data.arms[0].end
  const [l,r,a,b]=section((start+end)/2)
  add(north,north,sample(end-start,s=>[center(start+s),-start-s]),r-l,l-a,b-r)
  function branch(scope,i,p,tips){
    const id=scope+':branch:'+i
    add(scope,id,[p,middle(tips)],distance(...tips),0,0,{branch:i})
    const junction=nodes.find(n=>n.ids.includes(scope)&&distance(p,n.p)<2)
    if(junction)junction.ids.push(id)
    else node(id,p,[scope,id])
  }
  for(const [i,row] of data.northExtension.branches.entries()){
    const tips=row.slice(3,5).map(q=>projectNorth(data.northExtension,q))
    const z=middle(tips)[1]
    branch(north,i,[center(-z),z],tips)
  }
  const terminal=[north]
  for(const side of ['west','east']){
    if(!data[side+'Arterial'])continue
    const id=arterialId(side),layout=arterialLayout(data,side==='west')
    const [a,b,l,r]=layout.width(layout.length/2)
    names.set(id,'茨戸福移通・'+(side==='west'?'西側延伸':'東側延伸'))
    add(id,id,sample(layout.length,layout.axis.point),a+b,side==='west'?r:l,side==='west'?l:r)
    terminal.push(id)
    layout.branches.forEach(({a,b,tips},i)=>branch(id,i,layout.axis.point((a+b)/2),tips))
  }
  node(north,[center(end),data.northExtension.arterialJoin.medianZ],terminal)
  return {roads,nodes,names}
}

// Explicit replacement stripes are cut against the finished surface by
// trimMarkings, exactly like native markings.
export function editedMarkings(network,roads,mats){
  const edited=roads.filter(r=>r.paint?.length)
  if(!edited.length)return
  const floor=surface(network,n=>/(^|-)road$/.test(n))
  for(const r of edited){
    const axis=alignment(r.points.map(local),{tolerance:.05,blend:8})
    for(const center of [false,true]){
      const marks=r.paint.filter(m=>(m.kind==='center')===center)
      if(marks.length)authoredPaint(axis,marks,network,mats,floor,center)
    }
  }
}
