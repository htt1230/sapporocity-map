import {northAlignment} from '../north-extension.js'
import {arterialLayout} from '../arterial.js'
import {planVergePoles} from '../barato-fukui-fixtures.js'

// One inventory for the map and the existing detailed hardware renderer.
// A circuit is edited as a bundle, never as individual strands.
export function utilityPlan(data){
  const poles=[],wires=[]
  function pole(key,scope,p,angle=0,cans=[],extra={}){
    const row={id:'legacy:pole:'+key,scope,p,angle,cans,...extra}
    poles.push(row)
    return row
  }
  function connect(a,b,options={},kinds=['high','low','communications']){
    for(const modelId of kinds)wires.push({id:'legacy:wire:'+a.id+':'+b.id+':'+modelId,
      scope:b.scope,from:a.id,to:b.id,modelId,...options})
  }
  const core='takuhoku-junction',north='himawari',quarter=-Math.PI/2
  const nw=pole('nw',core,[-5.58,-14.3],0,[1])
  const sw=pole('sw',core,[-5.45,14.55],0,[-1,1],{lamp:true})
  const west=pole('west',core,[-16.75,-5.21],quarter,[],{lamp:true})
  const east=pole('east',core,[17.5,-5.07],quarter,[1])
  const ne=pole('ne',core,[5.02,-16.6],0,[],{height:8.1})
  const se=pole('se',core,[5.12,17.15],0,[],{height:8.45})
  pole('anchor',core,[-17.4,5.31],0,[],{height:8.3,stay:true})
  connect(nw,sw,{run:true})
  connect(west,east,{run:true,alongX:true})
  connect(ne,se,{run:true,telecom:true},['communications'])
  if(!data.northExtension)return {poles,wires}
  const {section}=northAlignment(data),layout=data.northExtension.utilities
  const feeders=layout.west.map(([d,inset,cans],i)=>
    pole('north:w:'+d,north,[section(d)[0]-inset,-d],0,cans,{stay:[0,4,8].includes(i)}))
  const telecom=layout.east.map(([d,inset])=>
    pole('north:e:'+d,north,[section(d)[1]+inset,-d],0,[],{height:8.1}))
  feeders.forEach((b,i)=>connect(feeders[i-1]??nw,b))
  telecom.forEach((b,i)=>connect(telecom[i-1]??ne,b,{telecom:true},['communications']))
  for(const [a,b] of layout.crossings)connect(feeders[a],telecom[b],{cross:true},['communications'])
  const tap=pole('branch',north,[section(184.7)[3]-.45,-184.7],quarter)
  connect(feeders[5],tap,{tap:true},['high','communications'])
  const left=pole('far-west',north,[-16.2,-322.55],quarter)
  const right=pole('far-east',north,[17.35,-322.45],quarter)
  connect(left,right)
  connect(feeders.at(-1),left,{turn:true},['high'])
  for(const side of ['west','east']){
    const westward=side==='west'
    if(!data[side+'Arterial'])continue
    const layout=arterialLayout(data,westward)
    let prev=westward?left:right
    for(const {s,inset,transformers,connect:linked} of planVergePoles(layout,side)){
      const [dx,dz]=layout.axis.frame(s).tangent,[x,z]=layout.edges(s)[2],sign=layout.sign
      const next=pole(side+':'+s.toFixed(3),'barato-fukui-'+side,
        [x-sign*dz*inset,z+sign*dx*inset],Math.atan2(-sign*dx,-sign*dz),
        transformers,{verge:{layout,side,station:s}})
      if(linked)connect(prev,next,{chunk:side+Math.floor(s/160)})
      prev=next
    }
  }
  return {poles,wires}
}
